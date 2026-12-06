import { describe, it, expect } from 'vitest';
import {
  isMediaRecorderSupported,
  pickSupportedRecorderMimeType
} from '../audio/voiceRecorder.js';

describe('voiceRecorder utilities', () => {
  it('isMediaRecorderSupported safely returns false in Node without throwing', () => {
    expect(() => isMediaRecorderSupported()).not.toThrow();
    expect(isMediaRecorderSupported()).toBe(false);
  });

  it('pickSupportedRecorderMimeType prioritizes audio/mp4 on Safari-like support maps', () => {
    const safariSupported = new Set(['audio/mp4', 'audio/webm']);
    const picked = pickSupportedRecorderMimeType((mime) => safariSupported.has(mime));
    expect(picked).toBe('audio/mp4');

    const safariMp4Only = pickSupportedRecorderMimeType((mime) => mime === 'audio/mp4');
    expect(safariMp4Only).toBe('audio/mp4');
  });

  it('pickSupportedRecorderMimeType selects audio/webm;codecs=opus on Chrome/Android-like support maps', () => {
    const chromeSupported = new Set([
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus'
    ]);
    const picked = pickSupportedRecorderMimeType((mime) => chromeSupported.has(mime));
    expect(picked).toBe('audio/webm;codecs=opus');
  });

  it('pickSupportedRecorderMimeType falls back through audio/webm and audio/ogg;codecs=opus and returns empty string when none match', () => {
    expect(pickSupportedRecorderMimeType((mime) => mime === 'audio/webm')).toBe('audio/webm');
    expect(pickSupportedRecorderMimeType((mime) => mime === 'audio/ogg;codecs=opus')).toBe(
      'audio/ogg;codecs=opus'
    );
    expect(pickSupportedRecorderMimeType(() => false)).toBe('');
    expect(pickSupportedRecorderMimeType()).toBe('');
  });

  it('pickSupportedRecorderMimeType tolerates exceptions from isTypeSupportedFn', () => {
    const picked = pickSupportedRecorderMimeType((mime) => {
      if (mime === 'audio/mp4') throw new Error('Unsupported query');
      return mime === 'audio/webm;codecs=opus';
    });
    expect(picked).toBe('audio/webm;codecs=opus');
  });
});
