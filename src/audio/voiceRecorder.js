import { useState, useRef, useEffect, useCallback } from 'react';
import { speakMandarinGlobal } from './soundEngine.js';

export const RECORDER_MIME_CANDIDATES = [
  'audio/mp4',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus'
];

/**
 * Safely checks whether MediaRecorder + getUserMedia are available in the current runtime.
 * Never throws in Node / SSR / restricted WebViews.
 */
export function isMediaRecorderSupported() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  return Boolean(
    navigator?.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window.MediaRecorder === 'function'
  );
}

/**
 * Picks the best supported audio MIME type in cross-browser priority order:
 * iOS Safari -> audio/mp4; Android/Chrome -> audio/webm;codecs=opus -> audio/webm -> audio/ogg;codecs=opus.
 * Returns '' if none match (letting the browser pick its default container).
 * @param {(mimeType: string) => boolean} [isTypeSupportedFn]
 * @returns {string}
 */
export function pickSupportedRecorderMimeType(isTypeSupportedFn) {
  let checker = typeof isTypeSupportedFn === 'function' ? isTypeSupportedFn : null;
  if (
    !checker &&
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder === 'function' &&
    typeof window.MediaRecorder.isTypeSupported === 'function'
  ) {
    checker = (mime) => window.MediaRecorder.isTypeSupported(mime);
  }
  if (!checker) return '';

  for (let i = 0; i < RECORDER_MIME_CANDIDATES.length; i++) {
    const candidate = RECORDER_MIME_CANDIDATES[i];
    try {
      if (checker(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore browser-specific MIME query exceptions
    }
  }
  return '';
}

function mapMicrophoneErrorMessage(err) {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'Microphone requires a secure HTTPS connection.';
  }
  const name = String(err?.name || '').trim();
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Microphone permission denied. Allow mic access in browser settings.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone is currently busy. Try again in a moment.';
  }
  if (name === 'AbortError') {
    return 'Recording was interrupted. Tap to try again.';
  }
  return 'Could not access microphone. Check permission and try again.';
}

/**
 * Offline, RAM-only voice recorder and Model -> User A/B comparator hook.
 * Zero localStorage writes, strict MediaStream track cleanup, automatic URL revocation.
 *
 * @param {{ itemKey?: string | number, maxDurationMs?: number, onBeforeRecord?: () => void }} [options]
 */
export function useOfflineVoiceRecorder({
  itemKey = '',
  maxDurationMs = 12000,
  onBeforeRecord
} = {}) {
  const isSupported = isMediaRecorderSupported();
  const safeMaxDurationMs =
    typeof maxDurationMs === 'number' && Number.isFinite(maxDurationMs) && maxDurationMs >= 1000
      ? maxDurationMs
      : 12000;

  const [status, setStatus] = useState('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [audioUrl, setAudioUrl] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const chunksRef = useRef([]);
  const audioElRef = useRef(null);
  const audioUrlRef = useRef(null);
  const elapsedTimerRef = useRef(null);
  const maxDurationTimerRef = useRef(null);
  const stopFallbackTimerRef = useRef(null);
  const compareTimersRef = useRef([]);
  const compareIntervalsRef = useRef([]);
  const compareRunIdRef = useRef(0);
  const recordSessionIdRef = useRef(0);
  const isMountedRef = useRef(true);
  const onBeforeRecordRef = useRef(onBeforeRecord);
  onBeforeRecordRef.current = onBeforeRecord;

  const clearRecordingTimers = useCallback(() => {
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (maxDurationTimerRef.current) {
      clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
    if (stopFallbackTimerRef.current) {
      clearTimeout(stopFallbackTimerRef.current);
      stopFallbackTimerRef.current = null;
    }
  }, []);

  const clearCompareTimers = useCallback(() => {
    compareRunIdRef.current += 1;
    compareTimersRef.current.forEach((id) => clearTimeout(id));
    compareTimersRef.current = [];
    compareIntervalsRef.current.forEach((id) => clearInterval(id));
    compareIntervalsRef.current = [];
  }, []);

  const stopStreamTracks = useCallback((streamOverride) => {
    const targetStream = streamOverride || mediaStreamRef.current;
    if (targetStream && typeof targetStream.getTracks === 'function') {
      try {
        targetStream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // Ignore track stop errors
          }
        });
      } catch {
        // Ignore stream cleanup errors
      }
    }
    if (!streamOverride || streamOverride === mediaStreamRef.current) {
      mediaStreamRef.current = null;
    }
  }, []);

  const stopAudioPlayback = useCallback(() => {
    const el = audioElRef.current;
    if (el) {
      try {
        el.onended = null;
        el.onerror = null;
        el.pause();
        el.currentTime = 0;
      } catch {
        // Ignore HTMLAudioElement pause errors
      }
      audioElRef.current = null;
    }
  }, []);

  const revokeCurrentAudioUrl = useCallback(() => {
    const existing = audioUrlRef.current;
    audioUrlRef.current = null;
    if (existing && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // Ignore revoke errors
      }
    }
  }, []);

  const clearRecording = useCallback(() => {
    recordSessionIdRef.current += 1;
    clearRecordingTimers();
    clearCompareTimers();
    stopAudioPlayback();

    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder) {
      try {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state && recorder.state !== 'inactive') {
          recorder.stop();
        }
      } catch {
        // Ignore recorder stop errors
      }
    }

    stopStreamTracks();
    chunksRef.current = [];
    revokeCurrentAudioUrl();

    if (isMountedRef.current) {
      setAudioUrl(null);
      setElapsedMs(0);
      setErrorMessage('');
      setStatus('idle');
    }
  }, [
    clearRecordingTimers,
    clearCompareTimers,
    stopAudioPlayback,
    stopStreamTracks,
    revokeCurrentAudioUrl
  ]);

  // Reset & clean up all RAM blobs, timers, audio elements, and mic tracks on itemKey change or unmount
  useEffect(() => {
    isMountedRef.current = true;
    clearRecording();
    return () => {
      clearRecording();
    };
  }, [itemKey, clearRecording]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearRecording();
    };
  }, [clearRecording]);

  const stopRecording = useCallback(() => {
    clearRecordingTimers();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state && recorder.state !== 'inactive') {
      try {
        recorder.stop();
        // Let recorder.onstop flush the final trailing audio chunk (critical on iOS Safari)
        // before stopping stream tracks, with a 600ms safety fallback so the mic never stays open.
        stopFallbackTimerRef.current = setTimeout(() => {
          stopFallbackTimerRef.current = null;
          stopStreamTracks();
        }, 600);
      } catch {
        stopStreamTracks();
      }
    } else {
      stopStreamTracks();
    }
  }, [clearRecordingTimers, stopStreamTracks]);

  const startRecording = useCallback(async () => {
    if (!isSupported) {
      setErrorMessage('Voice recording is not supported in this browser.');
      setStatus('error');
      return;
    }

    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setErrorMessage('Microphone requires a secure HTTPS connection.');
      setStatus('error');
      return;
    }

    // Cancel active TTS / SpeechRecognition / shadowing loops before opening the microphone
    try {
      onBeforeRecordRef.current?.();
    } catch {
      // Ignore parent callback errors
    }

    clearRecordingTimers();
    clearCompareTimers();
    stopAudioPlayback();

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    mediaRecorderRef.current = null;
    stopStreamTracks();

    const sessionId = ++recordSessionIdRef.current;
    chunksRef.current = [];
    setErrorMessage('');
    setElapsedMs(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      // If itemKey changed, unmounted, or another recording started while awaiting mic permission
      if (!isMountedRef.current || recordSessionIdRef.current !== sessionId) {
        stopStreamTracks(stream);
        return;
      }

      mediaStreamRef.current = stream;
      const preferredMime = pickSupportedRecorderMimeType();
      let recorder;
      try {
        recorder = preferredMime
          ? new window.MediaRecorder(stream, { mimeType: preferredMime })
          : new window.MediaRecorder(stream);
      } catch {
        recorder = new window.MediaRecorder(stream);
      }

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (recordSessionIdRef.current !== sessionId) return;
        if (ev?.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        clearRecordingTimers();
        stopStreamTracks(stream);
        if (mediaRecorderRef.current === recorder) {
          mediaRecorderRef.current = null;
        }
        if (isMountedRef.current && recordSessionIdRef.current === sessionId) {
          setErrorMessage('Recording failed. Tap to try again.');
          setStatus('error');
        }
      };

      recorder.onstop = () => {
        clearRecordingTimers();
        stopStreamTracks(stream);
        if (mediaRecorderRef.current === recorder) {
          mediaRecorderRef.current = null;
        }

        if (!isMountedRef.current || recordSessionIdRef.current !== sessionId) {
          chunksRef.current = [];
          return;
        }

        const recordedChunks = chunksRef.current;
        chunksRef.current = [];

        if (!recordedChunks || recordedChunks.length === 0) {
          setErrorMessage('No audio captured. Hold closer and try again.');
          setStatus('error');
          return;
        }

        const blobType = recorder.mimeType || preferredMime || recordedChunks[0]?.type || 'audio/webm';
        try {
          const blob = new Blob(recordedChunks, { type: blobType });
          if (blob.size === 0) {
            setErrorMessage('Recording was empty. Tap to try again.');
            setStatus('error');
            return;
          }
          revokeCurrentAudioUrl();
          const nextUrl = URL.createObjectURL(blob);
          audioUrlRef.current = nextUrl;
          setAudioUrl(nextUrl);
          setErrorMessage('');
          setStatus('recorded');
        } catch {
          setErrorMessage('Could not process audio clip. Try again.');
          setStatus('error');
        }
      };

      const startedAt = Date.now();
      recorder.start(200);
      setStatus('recording');

      elapsedTimerRef.current = setInterval(() => {
        if (!isMountedRef.current || recordSessionIdRef.current !== sessionId) {
          clearRecordingTimers();
          return;
        }
        const nextElapsed = Math.min(safeMaxDurationMs, Date.now() - startedAt);
        setElapsedMs(nextElapsed);
      }, 100);

      maxDurationTimerRef.current = setTimeout(() => {
        if (recordSessionIdRef.current === sessionId) {
          setElapsedMs(safeMaxDurationMs);
          stopRecording();
        }
      }, safeMaxDurationMs);
    } catch (err) {
      stopStreamTracks();
      if (isMountedRef.current && recordSessionIdRef.current === sessionId) {
        setErrorMessage(mapMicrophoneErrorMessage(err));
        setStatus('error');
      }
    }
  }, [
    isSupported,
    safeMaxDurationMs,
    clearRecordingTimers,
    clearCompareTimers,
    stopAudioPlayback,
    stopStreamTracks,
    revokeCurrentAudioUrl,
    stopRecording
  ]);

  const playUserRecording = useCallback(() => {
    const url = audioUrlRef.current;
    if (!url || typeof Audio === 'undefined') return;

    clearCompareTimers();
    stopAudioPlayback();

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }

    try {
      const el = new Audio(url);
      audioElRef.current = el;
      setErrorMessage('');
      setStatus('playing_user');

      el.onended = () => {
        if (audioElRef.current === el) {
          audioElRef.current = null;
        }
        if (isMountedRef.current && audioUrlRef.current === url) {
          setStatus('recorded');
        }
      };

      el.onerror = () => {
        if (audioElRef.current === el) {
          audioElRef.current = null;
        }
        if (isMountedRef.current && audioUrlRef.current === url) {
          setStatus('recorded');
        }
      };

      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (audioElRef.current === el) {
            audioElRef.current = null;
          }
          if (isMountedRef.current && audioUrlRef.current === url) {
            setStatus('recorded');
          }
        });
      }
    } catch {
      if (isMountedRef.current) {
        setStatus('recorded');
      }
    }
  }, [clearCompareTimers, stopAudioPlayback]);

  const compareModelThenUser = useCallback(
    ({ targetText = '', speakMandarin, rate = 1.0 } = {}) => {
      const url = audioUrlRef.current;
      if (!url) return;

      clearCompareTimers();
      stopAudioPlayback();

      const runId = compareRunIdRef.current;
      const cleanText = String(targetText || '').trim();
      setErrorMessage('');
      setStatus('comparing');

      const playClipAfterGap = () => {
        if (!isMountedRef.current || compareRunIdRef.current !== runId) return;
        const gapTimerId = setTimeout(() => {
          if (!isMountedRef.current || compareRunIdRef.current !== runId) return;
          const activeUrl = audioUrlRef.current;
          if (!activeUrl || typeof Audio === 'undefined') {
            setStatus('recorded');
            return;
          }

          try {
            const el = new Audio(activeUrl);
            audioElRef.current = el;
            el.onended = () => {
              if (audioElRef.current === el) {
                audioElRef.current = null;
              }
              if (isMountedRef.current && compareRunIdRef.current === runId) {
                setStatus('recorded');
              }
            };
            el.onerror = () => {
              if (audioElRef.current === el) {
                audioElRef.current = null;
              }
              if (isMountedRef.current && compareRunIdRef.current === runId) {
                setStatus('recorded');
              }
            };
            const p = el.play();
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                if (audioElRef.current === el) {
                  audioElRef.current = null;
                }
                if (isMountedRef.current && compareRunIdRef.current === runId) {
                  setStatus('recorded');
                }
              });
            }
          } catch {
            if (isMountedRef.current && compareRunIdRef.current === runId) {
              setStatus('recorded');
            }
          }
        }, 350);
        compareTimersRef.current.push(gapTimerId);
      };

      if (!cleanText || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        playClipAfterGap();
        return;
      }

      const safeRate = typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : 1.0;
      const charCount = Math.max(1, Array.from(cleanText).length);
      const estimatedSpeechMs = Math.max(
        900,
        Math.min(8500, Math.round((charCount * 360) / safeRate + 550))
      );

      let modelFinished = false;
      let pollIntervalId = null;
      let fallbackTimerId = null;
      let maxWatchdogId = null;

      const finishModelPhase = () => {
        if (modelFinished || compareRunIdRef.current !== runId) return;
        modelFinished = true;
        if (pollIntervalId) {
          clearInterval(pollIntervalId);
          pollIntervalId = null;
        }
        if (fallbackTimerId) {
          clearTimeout(fallbackTimerId);
          fallbackTimerId = null;
        }
        if (maxWatchdogId) {
          clearTimeout(maxWatchdogId);
          maxWatchdogId = null;
        }
        playClipAfterGap();
      };

      if (typeof speakMandarin === 'function') {
        try {
          speakMandarin(cleanText, safeRate);
        } catch {
          finishModelPhase();
          return;
        }

        let observedSpeaking = false;
        const startedAt = Date.now();
        pollIntervalId = setInterval(() => {
          if (compareRunIdRef.current !== runId) {
            clearInterval(pollIntervalId);
            pollIntervalId = null;
            return;
          }
          const synth = window.speechSynthesis;
          const active = Boolean(synth?.speaking || synth?.pending);
          if (active) {
            observedSpeaking = true;
          } else if (observedSpeaking && Date.now() - startedAt >= 180) {
            finishModelPhase();
          }
        }, 80);
        compareIntervalsRef.current.push(pollIntervalId);

        // If mobile Web Speech never exposes speaking=true, fall back to duration estimate
        fallbackTimerId = setTimeout(() => {
          if (!observedSpeaking) {
            finishModelPhase();
          }
        }, estimatedSpeechMs);
        compareTimersRef.current.push(fallbackTimerId);

        // Hard ceiling in case mobile Web Speech never emits completion / stays stuck
        maxWatchdogId = setTimeout(() => {
          finishModelPhase();
        }, Math.max(estimatedSpeechMs + 2800, 4800));
        compareTimersRef.current.push(maxWatchdogId);
      } else {
        fallbackTimerId = setTimeout(finishModelPhase, Math.max(estimatedSpeechMs + 2000, 4000));
        compareTimersRef.current.push(fallbackTimerId);

        speakMandarinGlobal(cleanText, safeRate, {
          onEnd: finishModelPhase,
          onError: finishModelPhase,
          onUnsupported: finishModelPhase
        });
      }
    },
    [clearCompareTimers, stopAudioPlayback]
  );

  return {
    isSupported,
    status,
    elapsedMs,
    maxDurationMs: safeMaxDurationMs,
    audioUrl,
    errorMessage,
    startRecording,
    stopRecording,
    playUserRecording,
    compareModelThenUser,
    clearRecording
  };
}
