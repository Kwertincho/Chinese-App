import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import {
  Volume2,
  VolumeX,
  Map as MapIcon,
  Dumbbell,
  BookOpen,
  User,
  Sparkles,
  Turtle,
  Swords,
  ChevronRight,
  Compass
} from 'lucide-react';
import {
  PixelFlameSprite,
  PixelCoinSprite,
  PixelCrownSprite,
  PixelBlockGauge,
  InspectorPrefsContext
} from './components/SharedHudAndAudio.jsx';
import {
  NORMAL_SPEECH_RATE,
  SLOW_SPEECH_RATE,
  getGlobalIsSlowMode,
  setGlobalIsSlowMode,
  getGlobalPreferredVoiceURI,
  speakMandarinGlobal,
  soundFX
} from './audio/soundEngine.js';
import {
  UNIT_1_WORDS,
  DEFAULT_COURSES,
  DEFAULT_CUSTOM_DECKS,
  STORAGE_KEY_PROGRESS,
  STORAGE_KEY_COURSES,
  STORAGE_KEY_DECKS,
  CURRENT_SCHEMA_VERSION,
  INITIAL_PROGRESS_STATE,
  MODALITY_META,
  getPlayerTitle,
  computePlayerLevelProgress
} from './data/curriculumData.js';
import {
  normalizeWordEntry,
  buildDynamicModalityQueue,
  partitionLessonWordsIntoChunks,
  buildProportionalUnitNodes,
  collectPastLessonWords,
  getWordMasteryLevel,
  getNodeCompletionLevel,
  migrateProgressState,
  normalizeReviewSessionSize,
  computeNodeLevelXpMultiplier,
  getWordSrsEntry,
  writeWordSrsEntry,
  getSrsTrackForModality,
  computeDualSrsBreakdown,
  diagnoseWeakestStudyTarget,
  sampleWeightedWordsWithoutReplacement,
  SRS_ACTIVATION_MIN_WORDS,
  isWordSrsDue,
  getLeechWords,
  countWordsAtLeastLevel,
  buildConfusableDrillItems,
  getCourseHskBandNumber,
  sortCourseLessonsNumerically,
  sortCoursesCanonically,
  isWordDiscovered,
  getCompletedMapWordHanziSet,
  isWordEligibleForReview,
  rankWeakestDiscoveredWords,
  MIN_REAL_SENTENCES_FOR_CONTEXT_MODES,
  filterWordsWithRealSentenceBuilder,
  filterWordsWithRealCloze,
  fisherYatesShuffle
} from './utils/mandarinHelpers.js';
import {
  ProgressionMapView,
  SmartReviewArenaView,
  LibraryView,
  ProfileView
} from './components/TabViews.jsx';

const FlashcardStageModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/StageModals.jsx').then((m: any) => ({ default: m.FlashcardStageModal }))
);
const WritingStageModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/StageModals.jsx').then((m: any) => ({ default: m.WritingStageModal }))
);
const AudioSpeechStageModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/StageModals.jsx').then((m: any) => ({ default: m.AudioSpeechStageModal }))
);
const BossChallengeModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/StageModals.jsx').then((m: any) => ({ default: m.BossChallengeModal }))
);
const ToneSandhiDrillModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/PracticeAndExamModals.jsx').then((m: any) => ({
    default: m.ToneSandhiDrillModal
  }))
);
const TonePairDrillModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/PracticeAndExamModals.jsx').then((m: any) => ({
    default: m.TonePairDrillModal
  }))
);
const LessonDialogueReaderModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/PracticeAndExamModals.jsx').then((m: any) => ({
    default: m.LessonDialogueReaderModal
  }))
);
const HskMockExamModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/PracticeAndExamModals.jsx').then((m: any) => ({
    default: m.HskMockExamModal
  }))
);
const AdaptiveMixedSessionModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/PracticeAndExamModals.jsx').then((m: any) => ({
    default: m.AdaptiveMixedSessionModal
  }))
);
const BlitzMatchModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/PracticeAndExamModals.jsx').then((m: any) => ({
    default: m.BlitzMatchModal
  }))
);
const NumbersTimeLabModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/PracticeAndExamModals.jsx').then((m: any) => ({
    default: m.NumbersTimeLabModal
  }))
);
const ShadowingAudioModal = React.lazy<React.ComponentType<any>>(() =>
  import('./components/ShadowingAudioModal.jsx').then((m: any) => ({
    default: m.ShadowingAudioModal
  }))
);
const StudyModesHub = React.lazy<React.ComponentType<any>>(() =>
  import('./components/StudyModesHub.jsx').then((m: any) => ({ default: m.StudyModesHub }))
);
import { PWAInstallButton, OfflineIndicator, PWAUpdateBanner } from './components/PWAInstallPrompt.jsx';
import {
  loadStaticLinguisticData,
  getPreloadedCurriculum,
  getMasterLexiconMap,
  getLinguisticDataStatus,
  getDataBaseUrl,
  setDataBaseUrl,
  DEFAULT_REMOTE_DATA_BASE_URL
} from './engine/linguisticDataLoader.js';
import { enrichWordEntry, enrichWordsCollection } from './engine/lexiconEnricher.js';
import {
  generateGenerativeBatch,
  generateSentenceForWord,
  generateSyntaxTransformItem,
  generateErrorSpotterItem,
  generateSeparableVerbLabItem,
  generateMicroReadingPassage,
  generateParagraphClozeItem
} from './engine/grammarEngine.js';
import {
  adaptContextualWritingItem,
  normalizeGrammarLabItem,
  buildParticleContrastLabItem
} from './components/Phase4GenerativeCards.jsx';
import {
  getGenerativeEngineReadiness,
  createLockedGenerativeReadiness
} from './engine/translationGrader.js';
import {
  getAllCorpusSentences,
  getCorpusReadinessStats,
  mineCorpusSentences,
  minedSentenceToOpenClozeItem,
  minedSentenceToTranslationItem
} from './engine/corpusMiner.js';

export { speakMandarinGlobal };

const STORAGE_KEY_ACTIVE_SELECTION = 'hanziapp_active_selection';

function getLocalIsoDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getLocalYesterdayIsoDate(now = new Date()) {
  return getLocalIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
}

export default function App() {
  const [showTitleScreen, setShowTitleScreen] = useState(true);
  const [activeTab, setActiveTab] = useState('map'); // 'map' | 'practice' | 'library' | 'profile'

  // Persistent Progress State
  const [progress, setProgress] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROGRESS);
      if (saved) {
        const parsed = JSON.parse(saved);
        const migrated = migrateProgressState(parsed);
        setGlobalIsSlowMode(Boolean(migrated.isSlowMode));
        soundFX.setMuted(Boolean(migrated.soundMuted));
        return migrated;
      }
    } catch (e) {
      // Ignore storage errors
    }
    return migrateProgressState(null);
  });

  // Courses State (always canonically ordered with strictly numeric lesson order)
  const [courses, setCourses] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_COURSES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered =
            parsed.length > 1
              ? parsed.filter(
                  (c: any) => c?.id !== 'course_default_unit1' && c?.sourceType !== 'built-in'
                )
              : parsed;
          const effective = filtered.length > 0 ? filtered : parsed;
          return sortCoursesCanonically(
            effective.map((c: any) => sortCourseLessonsNumerically(c))
          );
        }
      }
    } catch (e) {
      // Ignore
    }
    return sortCoursesCanonically(DEFAULT_COURSES.map((c: any) => sortCourseLessonsNumerically(c)));
  });

  // Custom Decks State (one-time migration strips legacy test seed ids from Custom Vocabulary)
  const [customDecks, setCustomDecks] = useState(() => {
    const LEGACY_SEED_WORD_IDS = new Set(['nihao', 'xiexie', 'zaijian']);
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DECKS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((deck: any) => {
            if (deck?.id !== 'deck_custom_default' || !Array.isArray(deck.words)) {
              return deck;
            }
            return {
              ...deck,
              words: deck.words.filter((w: any) => !LEGACY_SEED_WORD_IDS.has(w?.id))
            };
          });
        }
      }
    } catch (e) {
      // Ignore
    }
    return DEFAULT_CUSTOM_DECKS;
  });

  const [activeCourseId, setActiveCourseId] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ACTIVE_SELECTION);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.courseId && courses.some((c: any) => c.id === parsed.courseId)) {
          return parsed.courseId;
        }
      }
    } catch (e) {
      // Ignore storage errors
    }
    return courses[0]?.id || DEFAULT_COURSES[0].id;
  });

  const [activeLessonId, setActiveLessonId] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ACTIVE_SELECTION);
      if (saved) {
        const parsed = JSON.parse(saved);
        const rawMatchedCourse =
          courses.find((c: any) => c.id === parsed?.courseId) || courses[0] || DEFAULT_COURSES[0];
        const matchedCourse = sortCourseLessonsNumerically(rawMatchedCourse);
        const sortedLessons = matchedCourse?.lessons || [];
        const firstLessonId = sortedLessons[0]?.id || DEFAULT_COURSES[0].lessons[0].id;

        if (parsed?.lessonId && sortedLessons.some((l: any) => l.id === parsed.lessonId)) {
          // If the course has zero recorded progress yet, always land on the numerically first lesson
          // (heals any legacy selection saved when lessons were lexicographically ordered, e.g. nhsk1-l11).
          const courseHasProgress = Object.entries(progress.lessonProgress || {}).some(
            ([k, lp]: [string, any]) =>
              k.startsWith(`${matchedCourse.id}__`) &&
              lp &&
              ((lp.unlockedStage || 1) > 1 ||
                (Array.isArray(lp.completedStages) && lp.completedStages.length > 0) ||
                Object.values(lp.nodeLevels || {}).some((lv: any) => Number(lv) >= 1))
          );
          if (!courseHasProgress && parsed.lessonId !== firstLessonId) {
            return firstLessonId;
          }
          return parsed.lessonId;
        }
        return firstLessonId;
      }
    } catch (e) {
      // Ignore storage errors
    }
    const firstCourse = sortCourseLessonsNumerically(courses[0] || DEFAULT_COURSES[0]);
    return firstCourse?.lessons?.[0]?.id || DEFAULT_COURSES[0].lessons[0].id;
  });

  // Active Study / Game Modal State
  const [activeModal, setActiveModal] = useState<any>(null);
  const modalOpenedAtRef = useRef<number | null>(null);
  useEffect(() => {
    modalOpenedAtRef.current = activeModal ? Date.now() : null;
  }, [activeModal]);
  const [isShadowingOpen, setIsShadowingOpen] = useState(false);
  const [isModesGuideOpen, setIsModesGuideOpen] = useState(false);
  const [libraryNavTarget, setLibraryNavTarget] = useState<any>(null);

  const [speakingState, setSpeakingState] = useState({
    active: false,
    text: '',
    rate: NORMAL_SPEECH_RATE
  });
  const [toastBanner, setToastBanner] = useState<{ id: number; title: string; subtitle: string } | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [linguisticDataStatus, setLinguisticDataStatus] = useState(() =>
    getLinguisticDataStatus()
  );
  const [isSyncingData, setIsSyncingData] = useState(false);

  const prunedCourseBandByIdRef = useRef<Record<string, number | null>>({});

  const mergePreloadedCourses = useCallback((preloaded: any, forceRefresh = false) => {
    if (!preloaded || !Array.isArray(preloaded.courses) || preloaded.courses.length === 0) {
      return;
    }
    const incomingVersion = preloaded.version || null;
    const incomingIds = new Set<string>(
      preloaded.courses.map((c: any) => c?.id).filter(Boolean)
    );

    const isUserPreservedCourse = (c: any) =>
      Boolean(c) &&
      c.id !== 'course_default_unit1' &&
      c.sourceType !== 'built-in' &&
      c.sourceType !== 'preloaded-hsk' &&
      !String(c.id || '').startsWith('preloaded_') &&
      !String(c.courseName || '').endsWith('• Gradual Path');

    setCourses((prevCourses: any[]) => {
      const userCourses: any[] = [];
      const userCourseIds = new Set<string>();
      const existingPreloadedById: Record<string, any> = {};

      prevCourses.forEach((existingCourse: any) => {
        if (!existingCourse?.id) return;
        if (isUserPreservedCourse(existingCourse)) {
          userCourses.push(existingCourse);
          userCourseIds.add(existingCourse.id);
          return;
        }
        existingPreloadedById[existingCourse.id] = existingCourse;
        if (!incomingIds.has(existingCourse.id)) {
          prunedCourseBandByIdRef.current[existingCourse.id] =
            getCourseHskBandNumber(existingCourse);
        }
      });

      // Rebuild preloaded courses in the exact canonical array order returned by hsk_curriculum.json
      const canonicalPreloadedCourses: any[] = [];
      preloaded.courses.forEach((preCourse: any) => {
        if (!preCourse?.id || userCourseIds.has(preCourse.id)) return;
        const stampedCourse = {
          ...preCourse,
          sourceType: 'preloaded-hsk',
          curriculumVersion: incomingVersion || preCourse.curriculumVersion || null
        };
        const existingPre = existingPreloadedById[preCourse.id];
        const shouldKeepExisting =
          existingPre &&
          existingPre.sourceType === 'preloaded-hsk' &&
          !forceRefresh &&
          (!incomingVersion || existingPre.curriculumVersion === incomingVersion) &&
          existingPre.hskBand === stampedCourse.hskBand;

        canonicalPreloadedCourses.push(
          sortCourseLessonsNumerically(shouldKeepExisting ? existingPre : stampedCourse)
        );
      });

      const nextCourses = sortCoursesCanonically([
        ...userCourses.map((c: any) => sortCourseLessonsNumerically(c)),
        ...canonicalPreloadedCourses
      ]);
      const didChange =
        nextCourses.length !== prevCourses.length ||
        nextCourses.some((course, idx) => {
          const prev = prevCourses[idx];
          if (!prev || course.id !== prev.id || course.curriculumVersion !== prev.curriculumVersion) {
            return true;
          }
          const nextLessons = course.lessons || [];
          const prevLessons = prev.lessons || [];
          if (nextLessons.length !== prevLessons.length) return true;
          return nextLessons.some((l: any, lIdx: number) => l?.id !== prevLessons[lIdx]?.id);
        });

      return didChange ? nextCourses : prevCourses;
    });
  }, []);

  // Smoothly switch activeCourseId if a superseded preloaded course was pruned on sync
  useEffect(() => {
    if (!Array.isArray(courses) || courses.length === 0) return;
    if (courses.some((c: any) => c.id === activeCourseId)) return;

    const prunedBand = prunedCourseBandByIdRef.current[activeCourseId];
    const bandReplacement =
      prunedBand != null
        ? courses.find((c: any) => getCourseHskBandNumber(c) === prunedBand)
        : null;
    const replacement = bandReplacement || courses[0] || DEFAULT_COURSES[0];

    if (replacement?.id) {
      setActiveCourseId(replacement.id);
      if (replacement.lessons?.[0]?.id) {
        setActiveLessonId(replacement.lessons[0].id);
      }
    }
  }, [courses, activeCourseId]);

  // Lazy non-blocking load of optional offline static linguistic data (remote GitHub CDN -> /data/*.json)
  useEffect(() => {
    let cancelled = false;
    loadStaticLinguisticData().then((status) => {
      if (cancelled) return;
      setLinguisticDataStatus(status);
      mergePreloadedCourses(getPreloadedCurriculum(), false);
    });
    return () => {
      cancelled = true;
    };
  }, [mergePreloadedCourses]);

  // One-time background pre-warm of lazy modal chunks when online so sw.js caches 100% of split bundles for offline use
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    let idleHandle: number | null = null;
    const prewarmChunks = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void import('./components/StageModals.jsx').catch(() => {});
      void import('./components/PracticeAndExamModals.jsx').catch(() => {});
      void import('./components/ShadowingAudioModal.jsx').catch(() => {});
      void import('./components/StudyModesHub.jsx').catch(() => {});
    };

    const timerId = window.setTimeout(() => {
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleHandle = win.requestIdleCallback(prewarmChunks, { timeout: 4000 });
      } else {
        prewarmChunks();
      }
    }, 2500);

    return () => {
      window.clearTimeout(timerId);
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleHandle !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleHandle);
      }
    };
  }, []);

  // Sync progress, courses, and decks to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_PROGRESS, JSON.stringify(progress));
    } catch (e) {
      // Ignore
    }
  }, [progress]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_COURSES, JSON.stringify(courses));
    } catch (e) {
      // Ignore
    }
  }, [courses]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_DECKS, JSON.stringify(customDecks));
    } catch (e) {
      // Ignore
    }
  }, [customDecks]);

  const triggerToast = useCallback((title: string, subtitle = '') => {
    setToastBanner({ id: Date.now(), title, subtitle });
    setTimeout(() => {
      setToastBanner((prev) => (prev && Date.now() - prev.id >= 2900 ? null : prev));
    }, 3100);
  }, []);

  const handleSyncLinguisticData = useCallback(
    async (customUrl?: string) => {
      const hasCustomUrl = typeof customUrl === 'string';
      const trimmedUrl = hasCustomUrl ? customUrl.trim() : '';
      let previousUrl: string | null = null;

      if (hasCustomUrl && trimmedUrl.length > 0) {
        if (!/^https?:\/\//i.test(trimmedUrl)) {
          triggerToast('Invalid Repository URL', 'URL must start with https:// or http://');
          return getLinguisticDataStatus();
        }
        previousUrl = getDataBaseUrl();
        setDataBaseUrl(trimmedUrl);
      } else if (hasCustomUrl && trimmedUrl.length === 0) {
        setDataBaseUrl('');
      }

      setIsSyncingData(true);
      try {
        const status = await loadStaticLinguisticData({ forceRefresh: true });
        if (previousUrl !== null && status.source !== 'remote') {
          setDataBaseUrl(previousUrl);
          const revertedStatus = getLinguisticDataStatus();
          setLinguisticDataStatus(revertedStatus);
          triggerToast(
            'Custom URL Failed — Reverted',
            'Could not reach remote dataset; restored previous repository URL.'
          );
          return revertedStatus;
        }
        setLinguisticDataStatus(status);
        mergePreloadedCourses(getPreloadedCurriculum(), true);
        const sourceLabel =
          status.source === 'remote'
            ? 'Remote CDN'
            : status.source === 'local'
            ? 'Local /data/'
            : 'Built-in Fallback';
        const versionLabel = status.curriculumVersion
          ? `v${String(status.curriculumVersion).replace(/^v/i, '')}`
          : 'built-in';
        triggerToast(
          `Data Synced • ${versionLabel} (${status.source})`,
          `${sourceLabel} • ${status.lexiconCount.toLocaleString()} lexicon • ${status.preloadedCoursesCount} HSK course(s) • ${status.corpusCount} corpus • Dialogues: ${status.dialoguesLessonCount || 0} lessons`
        );
        return status;
      } catch {
        if (previousUrl !== null) {
          setDataBaseUrl(previousUrl);
        }
        const fallbackStatus = getLinguisticDataStatus();
        setLinguisticDataStatus(fallbackStatus);
        triggerToast(
          previousUrl !== null ? 'Custom URL Failed — Reverted' : 'Offline Fallback Active',
          previousUrl !== null
            ? 'Could not reach remote dataset; restored previous repository URL.'
            : `Using cached/built-in datasets (${fallbackStatus.corpusCount} corpus sentences)`
        );
        return fallbackStatus;
      } finally {
        setIsSyncingData(false);
      }
    },
    [mergePreloadedCourses, triggerToast]
  );

  // Centralized Mandarin Speech wrapper
  const speakMandarin = useCallback((text: string, overrideRate: any = undefined) => {
    speakMandarinGlobal(text, overrideRate, {
      onStart: (cleanText: string, resolvedRate: number) => {
        setSpeakingState({ active: true, text: cleanText, rate: resolvedRate });
      },
      onEnd: () => {
        setSpeakingState({ active: false, text: '', rate: NORMAL_SPEECH_RATE });
      },
      onError: () => {
        setSpeakingState({ active: false, text: '', rate: NORMAL_SPEECH_RATE });
      }
    });
  }, []);

  const handleSetSlowMode = useCallback(
    (nextSlowBoolean: boolean, sampleText = '你好') => {
      const isSlow = Boolean(nextSlowBoolean);
      setGlobalIsSlowMode(isSlow);
      const numericRate = isSlow ? SLOW_SPEECH_RATE : NORMAL_SPEECH_RATE;

      setProgress((prev: any) => ({
        ...prev,
        isSlowMode: isSlow,
        preferredSpeed: numericRate
      }));

      if (sampleText) {
        speakMandarin(sampleText, numericRate);
      }
    },
    [speakMandarin]
  );

  const handleToggleSpeed = useCallback(
    (sampleText = '你好') => {
      const nextSlow = !getGlobalIsSlowMode();
      handleSetSlowMode(nextSlow, sampleText);
      triggerToast(
        nextSlow ? '0.65x Slow Audio Enabled' : '1.0x Normal Audio Enabled',
        nextSlow
          ? 'Playing Mandarin speech at 0.65x natural slow speed'
          : 'Playing Mandarin speech at 1.0x normal speed'
      );
    },
    [handleSetSlowMode, triggerToast]
  );

  const handleToggleMuteSfx = () => {
    setProgress((prev: any) => {
      const nextMuted = !prev.soundMuted;
      soundFX.setMuted(nextMuted);
      if (!nextMuted) soundFX.playPop();
      return { ...prev, soundMuted: nextMuted };
    });
  };

  const handleToggleShowTraditional = useCallback(() => {
    soundFX.playPop();
    setProgress((prev: any) => ({
      ...prev,
      showTraditional: !prev.showTraditional
    }));
  }, []);

  const inspectorPrefsValue = useMemo(
    () => ({
      showTraditional: Boolean(progress.showTraditional),
      progress
    }),
    [progress]
  );

  // Resolve Active Course and Active Lesson (always numerically sorted)
  const activeCourse = useMemo(() => {
    const found =
      courses.find((c: any) => c.id === activeCourseId) || courses[0] || DEFAULT_COURSES[0];
    return sortCourseLessonsNumerically(found);
  }, [courses, activeCourseId]);

  const activeLessonIndex = useMemo(() => {
    const idx = (activeCourse.lessons || []).findIndex((l: any) => l.id === activeLessonId);
    return idx >= 0 ? idx : 0;
  }, [activeCourse, activeLessonId]);

  const activeLesson = useMemo(() => {
    return (
      activeCourse.lessons?.[activeLessonIndex] ||
      activeCourse.lessons?.[0] ||
      DEFAULT_COURSES[0].lessons[0]
    );
  }, [activeCourse, activeLessonIndex]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY_ACTIVE_SELECTION,
        JSON.stringify({
          courseId: activeCourse.id,
          lessonId: activeLesson.id
        })
      );
    } catch (e) {
      // Ignore storage errors
    }
  }, [activeCourse.id, activeLesson.id]);

  const activeWords = useMemo(() => {
    const raw = activeLesson?.words || UNIT_1_WORDS;
    return raw.map((w: any, idx: number) => normalizeWordEntry(w, idx));
  }, [activeLesson]);

  const completedMapHanziSet = useMemo(
    () => getCompletedMapWordHanziSet(courses, progress),
    [courses, progress.lessonProgress, progress.completedStages]
  );

  const customDeckHanziSet = useMemo(() => {
    const set = new Set<string>();
    (customDecks || []).forEach((d: any) => {
      (d?.words || []).forEach((w: any) => {
        const h = String(w?.hanzi || w?.simplified || '').trim();
        if (h) set.add(h);
      });
    });
    return set;
  }, [customDecks]);

  // Single source of truth for EVERY practice mode, review queue, generative lab, exam, and shadowing deck:
  // ONLY words actually studied/discovered by the learner in completed Map groups, knownWords, or practiced custom decks.
  const discoveredWords = useMemo(() => {
    const discoverySlice = {
      mastery: progress.mastery,
      srsData: progress.srsData,
      skillTelemetry: progress.skillTelemetry,
      knownWords: progress.knownWords,
      lessonProgress: progress.lessonProgress
    };
    const map = new globalThis.Map<string, any>();
    const canonicalCourses = sortCoursesCanonically(courses);
    canonicalCourses.forEach((c: any) => {
      (c.lessons || []).forEach((l: any) => {
        (l.words || []).forEach((w: any, idx: number) => {
          const norm = normalizeWordEntry(w, idx);
          if (
            norm.hanzi &&
            !map.has(norm.hanzi) &&
            isWordEligibleForReview(norm, discoverySlice, completedMapHanziSet, customDeckHanziSet)
          ) {
            map.set(norm.hanzi, norm);
          }
        });
      });
    });
    customDecks.forEach((d: any) => {
      (d.words || []).forEach((w: any, idx: number) => {
        const norm = normalizeWordEntry(w, idx);
        if (
          norm.hanzi &&
          !map.has(norm.hanzi) &&
          isWordEligibleForReview(norm, discoverySlice, completedMapHanziSet, customDeckHanziSet)
        ) {
          map.set(norm.hanzi, norm);
        }
      });
    });
    return Array.from(map.values());
  }, [
    courses,
    customDecks,
    progress.mastery,
    progress.srsData,
    progress.skillTelemetry,
    progress.knownWords,
    progress.lessonProgress,
    completedMapHanziSet,
    customDeckHanziSet
  ]);

  const discoveredWordsCount = discoveredWords.length;

  // Enrich ONLY studied/discovered words (strictly isolating unstudied words & master lexicon from practice pools)
  const enrichedDiscoveredWords = useMemo(() => {
    try {
      return enrichWordsCollection(
        discoveredWords,
        progress.wordLinguisticOverrides,
        progress.wordPriorityOverrides
      );
    } catch (err) {
      console.warn('[App] enrichWordsCollection failed, falling back to raw studied words:', err);
      return Array.isArray(discoveredWords) ? discoveredWords : [];
    }
  }, [
    discoveredWords,
    progress.wordLinguisticOverrides,
    progress.wordPriorityOverrides,
    linguisticDataStatus.loaded,
    linguisticDataStatus.lexiconCount,
    linguisticDataStatus.lastSyncedAt
  ]);

  // Memoized readiness metadata for Phase 3 & Phase 4 generative exercise modes (strictly studied words)
  const generativeReadiness = useMemo(() => {
    try {
      return getGenerativeEngineReadiness(enrichedDiscoveredWords);
    } catch (err) {
      console.warn('[App] getGenerativeEngineReadiness failed, using locked fallback:', err);
      return createLockedGenerativeReadiness(discoveredWordsCount);
    }
  }, [enrichedDiscoveredWords, discoveredWordsCount]);

  // Memoized bilingual corpus i+0 / i+1 readiness statistics (strictly studied words)
  const corpusStats = useMemo(() => {
    try {
      return getCorpusReadinessStats(enrichedDiscoveredWords);
    } catch (err) {
      console.warn('[App] getCorpusReadinessStats failed:', err);
      return { totalCorpusSentences: 0, i0Count: 0, i1Count: 0 };
    }
  }, [enrichedDiscoveredWords, linguisticDataStatus.corpusCount]);

  const allCorpusSentences = useMemo(
    () => getAllCorpusSentences(),
    [linguisticDataStatus.corpusCount, linguisticDataStatus.lastSyncedAt]
  );

  const todayCalendarDate = getLocalIsoDate();

  useEffect(() => {
    const needsStudyTimerReset = progress.dailyStudySeconds?.date !== todayCalendarDate;
    if (needsStudyTimerReset) {
      setProgress((prev: any) => ({
        ...prev,
        dailyStudySeconds:
          prev.dailyStudySeconds?.date === todayCalendarDate
            ? prev.dailyStudySeconds
            : {
                date: todayCalendarDate,
                seconds: 0
              }
      }));
    }
  }, [progress.dailyStudySeconds?.date, todayCalendarDate]);

  const handleRecordStudySeconds = useCallback((secondsDelta: number) => {
    const cleanDelta = Math.max(0, Math.round(Number(secondsDelta) || 0));
    if (cleanDelta <= 0) return;
    const today = getLocalIsoDate();
    setProgress((prev: any) => {
      const prevTotal = Math.max(0, Number(prev.totalStudySeconds) || 0);
      const prevDailySecs =
        prev.dailyStudySeconds?.date === today
          ? Math.max(0, Number(prev.dailyStudySeconds?.seconds) || 0)
          : 0;
      return {
        ...prev,
        totalStudySeconds: prevTotal + cleanDelta,
        dailyStudySeconds: {
          date: today,
          seconds: prevDailySecs + cleanDelta
        }
      };
    });
  }, []);

  const handleRecordSkillEvent = useCallback(
    (word: any, modalityKey: string, { mistakesDelta = 0, completionsDelta = 0 } = {}) => {
      if (!word) return;
      const key = word.hanzi || word.id;
      if (!key) return;

      setProgress((prev: any) => {
        const prevTelemetry = prev.skillTelemetry || {};
        const prevWordEntry = prevTelemetry[key] || {};
        const prevModality = prevWordEntry[modalityKey] || {
          mistakes: 0,
          completions: 0
        };

        const prevLv = getWordMasteryLevel(prev.mastery, word);
        const nextMastery = { ...(prev.mastery || {}) };
        if (mistakesDelta > 0 && completionsDelta === 0) {
          const nextLv = Math.max(0, Math.min(10, prevLv - 1));
          if (word.id) nextMastery[word.id] = nextLv;
          if (word.hanzi) nextMastery[word.hanzi] = nextLv;
        }

        const nextSrsData = { ...(prev.srsData || {}) };
        if (mistakesDelta > 0 || completionsDelta > 0) {
          const updatedLv = getWordMasteryLevel(nextMastery, word);
          const outcome = mistakesDelta > 0 ? 'fail' : 'pass';
          const srsMasteryLv = outcome === 'fail' ? Math.max(prevLv, updatedLv) : updatedLv;
          const enrichedForSrs =
            typeof word.srsMultiplier === 'number'
              ? word
              : enrichWordEntry(
                  word,
                  prev.wordLinguisticOverrides,
                  prev.wordPriorityOverrides
                );
          writeWordSrsEntry(
            nextSrsData,
            enrichedForSrs,
            srsMasteryLv,
            Date.now(),
            enrichedForSrs.srsMultiplier,
            outcome,
            modalityKey
          );
        }

        return {
          ...prev,
          mastery: nextMastery,
          srsData: nextSrsData,
          skillTelemetry: {
            ...prevTelemetry,
            [key]: {
              ...prevWordEntry,
              [modalityKey]: {
                mistakes: Math.max(0, (prevModality.mistakes || 0) + mistakesDelta),
                completions: Math.max(
                  0,
                  (prevModality.completions || 0) + completionsDelta
                )
              }
            }
          }
        };
      });
    },
    []
  );

  const handleCompleteStageSession = useCallback(
    ({
      stageId = null,
      wordsPracticed = activeWords,
      xpEarned = 50,
      maxCombo = 1,
      isBossWin = false,
      heartsRemaining = 3,
      completedModeKeys = [],
      failedWordKeys = [],
      sessionStartedAt = null
    }: any) => {
      soundFX.playVictory();
      const now = new Date();
      const today = getLocalIsoDate(now);
      const yesterday = getLocalYesterdayIsoDate(now);
      const lessonKey = `${activeCourse.id}__${activeLesson.id}`;
      const isDefaultUnit1 =
        activeCourse.id === 'course_default_unit1' && activeLesson.id === 'lesson_unit_1';

      const currentLessonSnapshot = progress.lessonProgress?.[lessonKey] || {
        unlockedStage: isDefaultUnit1 ? progress.unlockedStage : 1,
        completedStages: isDefaultUnit1 ? progress.completedStages : [],
        nodeLevels: {}
      };
      const prevNodeLvForToast = stageId
        ? getNodeCompletionLevel(currentLessonSnapshot, stageId)
        : 0;
      const xpMultiplierForToast = stageId
        ? computeNodeLevelXpMultiplier(prevNodeLvForToast)
        : 1.0;
      const finalStageXpForToast = Math.round(xpEarned * xpMultiplierForToast);
      const nextNodeLvForToast = stageId ? Math.min(3, prevNodeLvForToast + 1) : 0;

      setProgress((prev: any) => {
        const nextMastery = { ...(prev.mastery || {}) };
        const nextSrsData = { ...(prev.srsData || {}) };
        const masteryStep = isBossWin ? 2 : 1;
        const reviewTimestamp = Date.now();
        const TEN_MINUTES_MS = 10 * 60 * 1000;
        const tenMinWindowStart = reviewTimestamp - TEN_MINUTES_MS;
        const sessionWindowStart =
          typeof sessionStartedAt === 'number' &&
          Number.isFinite(sessionStartedAt) &&
          sessionStartedAt > 0
            ? sessionStartedAt
            : tenMinWindowStart;
        const failWindowStart = Math.min(tenMinWindowStart, sessionWindowStart);
        const failedKeySet = new Set(
          (Array.isArray(failedWordKeys) ? failedWordKeys : [])
            .map((k: any) => String(k || '').trim())
            .filter(Boolean)
        );
        const modeKeysArr = Array.isArray(completedModeKeys) ? completedModeKeys : [];
        const hasProductiveMode = modeKeysArr.some(
          (mk: any) => getSrsTrackForModality(String(mk || '')) === 'productive'
        );
        const hasReceptiveMode = modeKeysArr.some(
          (mk: any) => getSrsTrackForModality(String(mk || '')) === 'receptive'
        );
        const sessionSrsTrack =
          hasProductiveMode && hasReceptiveMode
            ? 'both'
            : hasProductiveMode
            ? 'productive'
            : 'receptive';

        const seenWordKeys = new Set<string>();
        (Array.isArray(wordsPracticed) ? wordsPracticed : []).forEach((w: any) => {
          if (!w) return;
          const wordHanzi = String(w.hanzi || '').trim();
          const wordId = String(w.id || '').trim();
          const dedupeKey = wordHanzi || wordId;
          if (!dedupeKey || seenWordKeys.has(dedupeKey)) return;
          seenWordKeys.add(dedupeKey);

          const existingSrs = getWordSrsEntry(prev.srsData, w);
          const existingLastReviewedAt = Number(existingSrs?.lastReviewedAt || 0);
          const failedExplicitly =
            (wordHanzi && failedKeySet.has(wordHanzi)) || (wordId && failedKeySet.has(wordId));
          const failedInCurrentSession =
            Boolean(existingSrs) &&
            existingSrs?.consecutiveCorrect === 0 &&
            existingLastReviewedAt > 0 &&
            existingLastReviewedAt >= failWindowStart;

          // Never grant mastery boost or overwrite a recent SRS fail with a pass
          if (failedExplicitly || failedInCurrentSession) {
            return;
          }

          const curLv = getWordMasteryLevel(nextMastery, w);
          const nextLv = Math.max(0, Math.min(10, curLv + masteryStep));
          if (w.id) nextMastery[w.id] = nextLv;
          if (w.hanzi) nextMastery[w.hanzi] = nextLv;

          // Avoid double-boosting easeFactor/consecutiveCorrect when per-step telemetry already wrote this SRS track in this session
          const trackLastReviewedAt =
            sessionSrsTrack === 'productive'
              ? Number(existingSrs?.productive?.lastReviewedAt || 0)
              : sessionSrsTrack === 'receptive'
              ? Number(existingSrs?.receptive?.lastReviewedAt || 0)
              : existingLastReviewedAt;
          const srsAlreadyWrittenThisSession =
            trackLastReviewedAt > 0 && trackLastReviewedAt >= sessionWindowStart;
          if (!srsAlreadyWrittenThisSession) {
            const enrichedForSrs =
              typeof w.srsMultiplier === 'number'
                ? w
                : enrichWordEntry(w, prev.wordLinguisticOverrides, prev.wordPriorityOverrides);
            writeWordSrsEntry(
              nextSrsData,
              enrichedForSrs,
              nextLv,
              reviewTimestamp,
              enrichedForSrs.srsMultiplier,
              'pass',
              sessionSrsTrack
            );
          }
        });

        const prevLessonProg = prev.lessonProgress?.[lessonKey] || {
          unlockedStage: isDefaultUnit1 ? prev.unlockedStage : 1,
          completedStages: isDefaultUnit1 ? prev.completedStages : [],
          nodeLevels: {}
        };

        const totalLessonNodes = buildProportionalUnitNodes(activeWords).length;
        let nextUnlocked = prevLessonProg.unlockedStage || 1;
        const nextCompleted = [...(prevLessonProg.completedStages || [])];
        const nextNodeLevels: Record<string, number> = {
          ...(prevLessonProg.nodeLevels || {})
        };
        // Preserve any legacy completed stages as Level 3
        nextCompleted.forEach((sid: any) => {
          const sidKey = String(sid);
          if (typeof nextNodeLevels[sidKey] !== 'number') {
            nextNodeLevels[sidKey] = 3;
          }
        });

        let appliedXpEarned = xpEarned;

        if (stageId) {
          const prevNodeLv = getNodeCompletionLevel(
            { ...prevLessonProg, nodeLevels: nextNodeLevels },
            stageId
          );
          const xpMultiplier = computeNodeLevelXpMultiplier(prevNodeLv);
          appliedXpEarned = Math.round(xpEarned * xpMultiplier);

          const nextNodeLv = Math.min(3, prevNodeLv + 1);
          nextNodeLevels[String(stageId)] = nextNodeLv;

          if (nextNodeLv >= 1) {
            if (!nextCompleted.includes(stageId)) {
              nextCompleted.push(stageId);
            }
            if (stageId >= nextUnlocked && stageId < totalLessonNodes) {
              nextUnlocked = stageId + 1;
            }
          }
        }

        const nextStreak =
          prev.lastStudyDate === today
            ? Math.max(1, prev.streak || 0)
            : prev.lastStudyDate === yesterday
            ? (prev.streak || 0) + 1
            : 1;
        const prevTodayXp =
          prev.dailyXpDate === today
            ? Number(prev.dailyXpEarned ?? prev.dailyXp ?? 0)
            : 0;

        const nextTotalXp = (prev.xp || 0) + appliedXpEarned;
        const completedWriting =
          Array.isArray(completedModeKeys) && completedModeKeys.includes('writing');

        return {
          ...prev,
          xp: nextTotalXp,
          playerLevel: computePlayerLevelProgress(nextTotalXp).level,
          dailyXpDate: today,
          dailyXp: prevTodayXp + appliedXpEarned,
          dailyXpEarned: prevTodayXp + appliedXpEarned,
          streak: nextStreak,
          lastStudyDate: today,
          unlockedStage: isDefaultUnit1 ? nextUnlocked : prev.unlockedStage,
          completedStages: isDefaultUnit1 ? nextCompleted : prev.completedStages,
          lessonProgress: {
            ...(prev.lessonProgress || {}),
            [lessonKey]: {
              unlockedStage: nextUnlocked,
              completedStages: nextCompleted,
              nodeLevels: nextNodeLevels
            }
          },
          mastery: nextMastery,
          srsData: nextSrsData,
          stats: {
            ...(prev.stats || {}),
            writingStagesCompleted:
              (prev.stats?.writingStagesCompleted || 0) + (completedWriting ? 1 : 0),
            perfectBossWins:
              (prev.stats?.perfectBossWins || 0) + (isBossWin && heartsRemaining === 3 ? 1 : 0),
            highestCombo: Math.max(prev.stats?.highestCombo || 0, maxCombo)
          }
        };
      });

      setActiveModal(null);
      if (stageId) {
        const bonusTag =
          xpMultiplierForToast >= 1.5
            ? ' (+50%)'
            : xpMultiplierForToast >= 1.25
            ? ' (+25%)'
            : '';
        const toastTitle =
          nextNodeLvForToast >= 3
            ? prevNodeLvForToast < 3
              ? `Node MAXED (3/3)! +${finalStageXpForToast} XP${bonusTag}`
              : `MAX Mastery Replay! +${finalStageXpForToast} XP${bonusTag}`
            : `Node Level ${nextNodeLvForToast}/3! +${finalStageXpForToast} XP${bonusTag}`;
        const toastSub =
          nextNodeLvForToast === 1
            ? 'Next map node unlocked! Replay for Lv.2/3 (+25% XP).'
            : nextNodeLvForToast === 2
            ? 'Replay for Mastery Trial 3/3 (+50% XP & Golden Crown)!'
            : 'Golden Crown mastered! Character mastery levels updated.';
        triggerToast(toastTitle, toastSub);
      } else {
        triggerToast(`Stage Complete! +${xpEarned} XP`, 'Character mastery levels updated!');
      }
    },
    [
      activeCourse.id,
      activeLesson.id,
      activeWords,
      progress.completedStages,
      progress.lessonProgress,
      progress.unlockedStage,
      triggerToast
    ]
  );

  const handleSaveWordNote = useCallback((word: any, noteText: string) => {
    if (!word) return;
    setProgress((prev: any) => {
      const nextNotes = { ...(prev.wordNotes || {}) };
      if (word.hanzi) nextNotes[word.hanzi] = noteText;
      if (word.id) nextNotes[word.id] = noteText;
      return {
        ...prev,
        wordNotes: nextNotes
      };
    });
  }, []);

  const handleSaveWordLinguisticOverride = useCallback((word: any, overrideObj: any) => {
    const hanziKey = String(typeof word === 'string' ? word : word?.hanzi || '').trim();
    if (!hanziKey) return;
    setProgress((prev: any) => {
      const nextOverrides = { ...(prev.wordLinguisticOverrides || {}) };
      if (!overrideObj || typeof overrideObj !== 'object') {
        delete nextOverrides[hanziKey];
      } else {
        nextOverrides[hanziKey] = {
          ...(nextOverrides[hanziKey] || {}),
          ...overrideObj
        };
      }
      return {
        ...prev,
        wordLinguisticOverrides: nextOverrides
      };
    });
  }, []);

  const handleCycleWordPriority = useCallback((word: any) => {
    const hanziKey = String(typeof word === 'string' ? word : word?.hanzi || word?.id || '').trim();
    if (!hanziKey) return;
    soundFX.playPop();
    setProgress((prev: any) => {
      const nextPriorityOverrides = { ...(prev.wordPriorityOverrides || {}) };
      const currentOverride = nextPriorityOverrides[hanziKey] || null;
      // Cycle: auto (null) -> core -> niche -> standard -> auto (null)
      const nextState =
        currentOverride === null
          ? 'core'
          : currentOverride === 'core'
          ? 'niche'
          : currentOverride === 'niche'
          ? 'standard'
          : null;

      if (nextState === null) {
        delete nextPriorityOverrides[hanziKey];
      } else {
        nextPriorityOverrides[hanziKey] = nextState;
      }

      return {
        ...prev,
        wordPriorityOverrides: nextPriorityOverrides
      };
    });
  }, []);

  const handleSetReviewSessionSize = useCallback((size: number) => {
    const clamped = normalizeReviewSessionSize(size);
    setProgress((prev: any) => ({
      ...prev,
      reviewSessionSize: clamped
    }));
  }, []);

  const handleToggleMarkWordKnown = useCallback(
    (word: any) => {
      if (!word) return;
      const norm = normalizeWordEntry(word, 0);
      const hanzi = norm.hanzi;
      if (!hanzi) return;

      const nowMs = Date.now();
      const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
      const alreadyKnown = Boolean(progress?.knownWords?.[hanzi]);

      setProgress((prev: any) => {
        const prevKnown =
          prev.knownWords && typeof prev.knownWords === 'object' ? { ...prev.knownWords } : {};
        const existingKnown = prevKnown[hanzi];
        const nextMastery = { ...(prev.mastery || {}) };
        const nextSrsData = { ...(prev.srsData || {}) };

        if (existingKnown) {
          const restoredMastery = Math.max(
            0,
            Math.min(10, Math.floor(Number(existingKnown.prevMastery ?? 0) || 0))
          );
          delete prevKnown[hanzi];

          if (restoredMastery === 0) {
            delete nextMastery[hanzi];
            if (word?.id) delete nextMastery[word.id];
            if (norm.id) delete nextMastery[norm.id];
          } else {
            nextMastery[hanzi] = restoredMastery;
            if (word?.id) nextMastery[word.id] = restoredMastery;
            if (norm.id) nextMastery[norm.id] = restoredMastery;
          }

          if (existingKnown.prevSrs) {
            const restoredSrs = JSON.parse(JSON.stringify(existingKnown.prevSrs));
            nextSrsData[hanzi] = restoredSrs;
            if (word?.id) nextSrsData[word.id] = restoredSrs;
            if (norm.id) nextSrsData[norm.id] = restoredSrs;
          } else {
            delete nextSrsData[hanzi];
            if (word?.id) delete nextSrsData[word.id];
            if (norm.id) delete nextSrsData[norm.id];
          }
        } else {
          const prevMastery = getWordMasteryLevel(prev.mastery, word);
          const prevSrs = prev.srsData?.[hanzi]
            ? JSON.parse(JSON.stringify(prev.srsData[hanzi]))
            : null;
          prevKnown[hanzi] = {
            markedAt: nowMs,
            prevMastery,
            prevSrs
          };
          nextMastery[hanzi] = 10;
          if (word?.id) nextMastery[word.id] = 10;
          if (norm.id) nextMastery[norm.id] = 10;

          const trackSnapshot = {
            lastReviewedAt: nowMs,
            nextReviewAt: nowMs + THIRTY_DAYS_MS,
            nextDueAt: nowMs + THIRTY_DAYS_MS,
            intervalDays: 30,
            intervalMs: THIRTY_DAYS_MS,
            easeFactor: 2.5,
            lapseCount: 0,
            consecutiveCorrect: 5,
            isLeech: false
          };
          const consolidatedSrs = {
            ...trackSnapshot,
            receptive: { ...trackSnapshot },
            productive: { ...trackSnapshot }
          };
          nextSrsData[hanzi] = consolidatedSrs;
          if (word?.id) nextSrsData[word.id] = consolidatedSrs;
          if (norm.id) nextSrsData[norm.id] = consolidatedSrs;
        }

        return {
          ...prev,
          knownWords: prevKnown,
          mastery: nextMastery,
          srsData: nextSrsData
        };
      });

      soundFX.playPop();
      if (alreadyKnown) {
        triggerToast('Unmarked Known', `${hanzi} returned to normal learning flow.`);
      } else {
        triggerToast('Marked as Known ✓', `${hanzi} set to Lv.10 (next SRS review in 30d).`);
      }
    },
    [progress?.knownWords, triggerToast]
  );

  const handleExportAllData = useCallback(() => {
    const exportNowMs = Date.now();
    const payload = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: new Date(exportNowMs).toISOString(),
      progress: {
        ...progress,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        lastBackupAt: exportNowMs,
        srsData: progress.srsData || {},
        tonePairStats: progress.tonePairStats || {},
        wordLinguisticOverrides: progress.wordLinguisticOverrides || {},
        wordPriorityOverrides: progress.wordPriorityOverrides || {},
        knownWords: progress.knownWords || {}
      },
      courses,
      customDecks
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hanziapp-backup-${getLocalIsoDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setProgress((prev: any) => ({
      ...prev,
      lastBackupAt: exportNowMs
    }));
    triggerToast('Backup Exported!', 'Saved JSON snapshot of courses, decks & mastery.');
  }, [progress, courses, customDecks, triggerToast]);

  const handleImportBackupData = useCallback(
    (parsedBackup: any) => {
      if (
        !parsedBackup ||
        typeof parsedBackup !== 'object' ||
        Array.isArray(parsedBackup) ||
        (!parsedBackup.progress && !parsedBackup.courses && !parsedBackup.customDecks)
      ) {
        triggerToast('Invalid Backup', 'Backup file structure was not recognized.');
        return;
      }

      if (
        parsedBackup.progress &&
        typeof parsedBackup.progress === 'object' &&
        !Array.isArray(parsedBackup.progress)
      ) {
        const migrated = migrateProgressState(parsedBackup.progress);
        setGlobalIsSlowMode(Boolean(migrated.isSlowMode));
        soundFX.setMuted(Boolean(migrated.soundMuted));
        setProgress(migrated);
      }

      if (Array.isArray(parsedBackup.courses) && parsedBackup.courses.length > 0) {
        setCourses(
          sortCoursesCanonically(
            parsedBackup.courses.map((c: any) => sortCourseLessonsNumerically(c))
          )
        );
      }
      if (Array.isArray(parsedBackup.customDecks)) {
        setCustomDecks(parsedBackup.customDecks);
      }
      triggerToast('Backup Restored!', 'Courses, custom decks, and mastery levels loaded.');
    },
    [triggerToast]
  );

  const handleRecordTonePairResult = useCallback((pairKey: string, isCorrect: boolean) => {
    const cleanKey = String(pairKey || '').trim();
    if (!cleanKey) return;
    setProgress((prev: any) => {
      const existing = prev.tonePairStats?.[cleanKey] || { correct: 0, total: 0 };
      return {
        ...prev,
        tonePairStats: {
          ...(prev.tonePairStats || {}),
          [cleanKey]: {
            correct: Math.max(0, Number(existing.correct) || 0) + (isCorrect ? 1 : 0),
            total: Math.max(0, Number(existing.total) || 0) + 1
          }
        }
      };
    });
  }, []);

  const handleSelectStageNode = (stage: any) => {
    soundFX.playPop();
    const targetWords =
      Array.isArray(stage.words) && stage.words.length > 0 ? stage.words : activeWords;
    const pastLessonWords = collectPastLessonWords(
      activeCourse,
      activeLessonIndex,
      targetWords
    );
    const lessonKey = `${activeCourse.id}__${activeLesson.id}`;
    const isDefaultUnit1 =
      activeCourse.id === 'course_default_unit1' && activeLesson.id === 'lesson_unit_1';
    const currentLessonProg = progress.lessonProgress?.[lessonKey] || {
      unlockedStage: isDefaultUnit1 ? progress.unlockedStage : 1,
      completedStages: isDefaultUnit1 ? progress.completedStages : [],
      nodeLevels: {}
    };
    const currentNodeLevel = getNodeCompletionLevel(currentLessonProg, stage.id);

    // Compute strictly scoped vocabulary up to the current node in activeCourse ONLY
    const scopedMap = new globalThis.Map<string, any>();
    const registerScopedWord = (w: any, idx: number) => {
      if (!w) return;
      const norm = normalizeWordEntry(w, idx);
      if (norm.hanzi && !scopedMap.has(norm.hanzi)) {
        scopedMap.set(norm.hanzi, norm);
      }
    };

    const courseLessons = Array.isArray(activeCourse?.lessons) ? activeCourse.lessons : [];
    for (let li = 0; li < activeLessonIndex; li++) {
      const pastLesson = courseLessons[li];
      if (pastLesson && Array.isArray(pastLesson.words)) {
        pastLesson.words.forEach((w: any, wIdx: number) => registerScopedWord(w, wIdx));
      }
    }

    const lessonChunks = partitionLessonWordsIntoChunks(activeWords);
    const rawChunkIndex =
      typeof stage?.chunkIndex === 'number' && Number.isFinite(stage.chunkIndex)
        ? Math.floor(stage.chunkIndex)
        : null;

    // Track current-lesson-only scoped words (chunks 0..maxChunkIdx, or all activeWords for Boss)
    // so unreached later groups of activeLesson are NEVER leaked as distractors
    const currentLessonScopedMap = new globalThis.Map<string, any>();
    const registerCurrentLessonScoped = (w: any, idx: number) => {
      if (!w) return;
      const norm = normalizeWordEntry(w, idx);
      if (norm.hanzi && !currentLessonScopedMap.has(norm.hanzi)) {
        currentLessonScopedMap.set(norm.hanzi, norm);
      }
      registerScopedWord(w, idx);
    };

    if (stage.launchType === 'boss') {
      activeWords.forEach((w: any, wIdx: number) => registerCurrentLessonScoped(w, wIdx));
    } else if (rawChunkIndex !== null && rawChunkIndex >= 0 && lessonChunks.length > 0) {
      const maxChunkIdx = Math.min(rawChunkIndex, lessonChunks.length - 1);
      for (let ci = 0; ci <= maxChunkIdx; ci++) {
        (lessonChunks[ci] || []).forEach((w: any, wIdx: number) =>
          registerCurrentLessonScoped(w, wIdx)
        );
      }
    } else {
      targetWords.forEach((w: any, wIdx: number) => registerCurrentLessonScoped(w, wIdx));
    }
    targetWords.forEach((w: any, wIdx: number) => registerCurrentLessonScoped(w, wIdx));

    const currentLessonScopedWords = Array.from(currentLessonScopedMap.values());
    const nodeScopedWords = Array.from(scopedMap.values());
    const scopedEnrichedPool = (() => {
      try {
        return enrichWordsCollection(
          nodeScopedWords,
          progress.wordLinguisticOverrides,
          progress.wordPriorityOverrides
        );
      } catch {
        return nodeScopedWords;
      }
    })();
    const scopedGenerativeReadiness = (() => {
      try {
        return getGenerativeEngineReadiness(scopedEnrichedPool);
      } catch {
        return createLockedGenerativeReadiness(scopedEnrichedPool.length);
      }
    })();

    // Run 2+ adds +1 past-lesson review item to non-writing nodes (strictly excluding writing)
    const enrichedPastLessonWords = pastLessonWords.map((pw: any) =>
      enrichWordEntry(pw, progress.wordLinguisticOverrides, progress.wordPriorityOverrides)
    );
    const wordsWithRun2Review =
      currentNodeLevel >= 1 && enrichedPastLessonWords.length > 0
        ? [
            ...targetWords,
            ...sampleWeightedWordsWithoutReplacement(enrichedPastLessonWords, 1)
          ]
        : targetWords;

    if (stage.launchType === 'flashcards') {
      if (currentNodeLevel === 0) {
        setActiveModal({
          type: 'flashcards',
          stageId: stage.id,
          nodeLevel: currentNodeLevel,
          words: targetWords
        });
      } else {
        const discoveryModalities =
          currentNodeLevel === 1
            ? ['listening', 'reverse_meaning_mc', 'meaning_mc']
            : ['sentence_builder', 'cloze', 'listening'];
        const queue = buildDynamicModalityQueue(
          targetWords,
          discoveryModalities,
          currentNodeLevel === 1
            ? `${stage.badgeText} • Active Recall`
            : `${stage.badgeText} • Context Mastery`,
          activeLessonIndex,
          enrichedPastLessonWords,
          currentNodeLevel,
          scopedEnrichedPool,
          scopedGenerativeReadiness
        );
        setActiveModal({
          type: 'mixed_session',
          stageId: stage.id,
          nodeLevel: currentNodeLevel,
          scopedUnlockedWords: scopedEnrichedPool,
          currentLessonWords: currentLessonScopedWords,
          pastLessonWords,
          sessionConfig: {
            title: stage.title,
            badgeText: stage.badgeText,
            xpReward: stage.xpReward || 15,
            nodeLevel: currentNodeLevel,
            queue
          }
        });
      }
    } else if (stage.launchType === 'writing') {
      let writingWords = [...targetWords];
      if (currentNodeLevel >= 1 && writingWords.length > 1) {
        const shuffled = [...writingWords];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = shuffled[i];
          shuffled[i] = shuffled[j];
          shuffled[j] = tmp;
        }
        const isSameOrder = shuffled.every((w, idx) => w?.hanzi === writingWords[idx]?.hanzi);
        writingWords = isSameOrder
          ? writingWords.map(
              (_, idx) =>
                writingWords[(idx + (currentNodeLevel === 1 ? 1 : 2)) % writingWords.length]
            )
          : shuffled;
      }
      setActiveModal({
        type: 'writing',
        stageId: stage.id,
        nodeLevel: currentNodeLevel,
        words: writingWords
      });
    } else if (stage.launchType === 'dictation_only') {
      setActiveModal({
        type: 'audio_speech',
        stageId: stage.id,
        nodeLevel: currentNodeLevel,
        words: wordsWithRun2Review,
        focusMode: 'dictation'
      });
    } else if (stage.launchType === 'speaking_only') {
      setActiveModal({
        type: 'audio_speech',
        stageId: stage.id,
        nodeLevel: currentNodeLevel,
        words: wordsWithRun2Review,
        focusMode: 'speaking'
      });
    } else if (stage.launchType === 'boss') {
      setActiveModal({
        type: 'boss',
        stageId: stage.id,
        nodeLevel: currentNodeLevel,
        words: targetWords,
        currentLessonWords: currentLessonScopedWords,
        pastLessonWords,
        isPractice: false
      });
    } else {
      const modalitiesForNode =
        stage.launchType === 'meaning_mc'
          ? currentNodeLevel === 0
            ? ['meaning_mc']
            : currentNodeLevel === 1
            ? ['reverse_meaning_mc', 'meaning_mc']
            : ['reverse_meaning_mc', 'cloze', 'meaning_mc']
          : stage.allowedModalities;
      const queue = buildDynamicModalityQueue(
        targetWords,
        modalitiesForNode,
        stage.badgeText,
        activeLessonIndex,
        enrichedPastLessonWords,
        currentNodeLevel,
        scopedEnrichedPool,
        scopedGenerativeReadiness
      );
      setActiveModal({
        type: 'mixed_session',
        stageId: stage.id,
        nodeLevel: currentNodeLevel,
        scopedUnlockedWords: scopedEnrichedPool,
        currentLessonWords: currentLessonScopedWords,
        pastLessonWords,
        sessionConfig: {
          title: stage.title,
          badgeText: stage.badgeText,
          xpReward: stage.xpReward || 25,
          nodeLevel: currentNodeLevel,
          queue
        }
      });
    }
  };

  const allUniqueWordsMap = useMemo(() => {
    const map = new globalThis.Map();
    sortCoursesCanonically(courses).forEach((c: any) => {
      (c.lessons || []).forEach((l: any) => {
        (l.words || []).forEach((w: any, idx: number) => {
          const norm = normalizeWordEntry(w, idx);
          if (norm.hanzi && !map.has(norm.hanzi)) {
            map.set(norm.hanzi, norm);
          }
        });
      });
    });
    customDecks.forEach((d: any) => {
      (d.words || []).forEach((w: any, idx: number) => {
        const norm = normalizeWordEntry(w, idx);
        if (norm.hanzi && !map.has(norm.hanzi)) {
          map.set(norm.hanzi, norm);
        }
      });
    });
    return map;
  }, [courses, customDecks]);

  const allUniqueWordsArray = useMemo(
    () => Array.from(allUniqueWordsMap.values()),
    [allUniqueWordsMap]
  );

  const globalStats = useMemo(() => {
    let masteredWordsCount = 0; // Lv. 8–10
    let grandmasterWordsCount = 0; // Lv. 9–10
    let level10WordsCount = 0; // Lv. 10
    let learningWordsCount = 0; // Lv. 1–7
    let totalStarsEarned = 0;
    const totalTrackedWords = allUniqueWordsMap.size;

    allUniqueWordsMap.forEach((word: any) => {
      const lv = getWordMasteryLevel(progress.mastery, word);
      totalStarsEarned += lv;
      if (lv >= 8) {
        masteredWordsCount += 1;
        if (lv >= 9) grandmasterWordsCount += 1;
        if (lv >= 10) level10WordsCount += 1;
      } else if (lv >= 1) {
        learningWordsCount += 1;
      }
    });

    return {
      totalTrackedWords,
      masteredWordsCount,
      grandmasterWordsCount,
      level10WordsCount,
      learningWordsCount,
      totalStarsEarned,
      maxStarsPossible: totalTrackedWords * 10
    };
  }, [allUniqueWordsMap, progress.mastery]);

  const {
    level: currentLevel,
    xpIntoLevel,
    xpForNextLevel
  } = computePlayerLevelProgress(progress.xp);
  const nowForDates = new Date();
  const todayIso = getLocalIsoDate(nowForDates);
  const yesterdayIso = getLocalYesterdayIsoDate(nowForDates);
  const rawStreak = Math.max(0, Number(progress.streak) || 0);
  const studiedToday = progress.lastStudyDate === todayIso && rawStreak > 0;
  const streakAtRisk = progress.lastStudyDate === yesterdayIso && rawStreak > 0;
  const effectiveStreak = studiedToday || streakAtRisk ? rawStreak : 0;

  const activeCourseAllWords = useMemo(() => {
    const map = new globalThis.Map<string, any>();
    (activeCourse?.lessons || []).forEach((lesson: any) => {
      (lesson.words || []).forEach((w: any, idx: number) => {
        const norm = normalizeWordEntry(w, idx);
        if (norm.hanzi && !map.has(norm.hanzi)) {
          map.set(norm.hanzi, norm);
        }
      });
    });
    return Array.from(map.values());
  }, [activeCourse]);

  const sameHskBandWords = useMemo(() => {
    const activeBand = getCourseHskBandNumber(activeCourse);
    if (activeBand === null) return activeCourseAllWords;
    const map = new globalThis.Map<string, any>();
    courses.forEach((c: any) => {
      if (getCourseHskBandNumber(c) !== activeBand) return;
      (c.lessons || []).forEach((l: any) => {
        (l.words || []).forEach((w: any, idx: number) => {
          const norm = normalizeWordEntry(w, idx);
          if (norm.hanzi && !map.has(norm.hanzi)) {
            map.set(norm.hanzi, norm);
          }
        });
      });
    });
    return Array.from(map.values());
  }, [courses, activeCourse, activeCourseAllWords]);

  const distractorContext = useMemo(() => {
    const pastWords = collectPastLessonWords(activeCourse, activeLessonIndex, activeWords);
    return {
      currentLessonWords: activeWords,
      pastLessonWords: pastWords,
      lessonWords: activeWords,
      sameCourseWords: activeCourseAllWords,
      sameHskBandWords,
      discoveredWords,
      unlockedWords: discoveredWords
    };
  }, [
    activeCourse,
    activeLessonIndex,
    activeWords,
    activeCourseAllWords,
    sameHskBandWords,
    discoveredWords
  ]);

  const reviewDistractorContext = useMemo(() => {
    const studiedActiveWords = activeWords.filter((w: any) =>
      isWordEligibleForReview(w, progress, completedMapHanziSet, customDeckHanziSet)
    );
    const activeHanziSet = new Set(
      studiedActiveWords.map((w: any) => w?.hanzi).filter(Boolean)
    );
    const pastReviewWords = discoveredWords.filter(
      (w: any) => w?.hanzi && !activeHanziSet.has(w.hanzi)
    );
    return {
      currentLessonWords: studiedActiveWords,
      pastLessonWords: pastReviewWords,
      lessonWords: studiedActiveWords,
      sameCourseWords: [],
      sameHskBandWords: [],
      discoveredWords,
      unlockedWords: discoveredWords
    };
  }, [activeWords, progress, completedMapHanziSet, customDeckHanziSet, discoveredWords]);

  const mixedSessionDistractorContext = useMemo(() => {
    if (!activeModal?.stageId) return reviewDistractorContext;
    const scopedCurrent =
      Array.isArray(activeModal.currentLessonWords) && activeModal.currentLessonWords.length > 0
        ? activeModal.currentLessonWords
        : distractorContext.currentLessonWords;
    const scopedPast = Array.isArray(activeModal.pastLessonWords)
      ? activeModal.pastLessonWords
      : distractorContext.pastLessonWords;
    return {
      ...distractorContext,
      currentLessonWords: scopedCurrent,
      pastLessonWords: scopedPast,
      lessonWords: scopedCurrent
    };
  }, [
    activeModal?.stageId,
    activeModal?.currentLessonWords,
    activeModal?.pastLessonWords,
    distractorContext,
    reviewDistractorContext
  ]);

  const stableEmptyArray = useMemo<any[]>(() => [], []);
  const stableEmptyRecord = useMemo<Record<string, any>>(() => ({}), []);

  const leechWordsList = useMemo(
    () => getLeechWords(discoveredWords, progress.srsData),
    [discoveredWords, progress.srsData]
  );

  const dualSrsBreakdown = useMemo(
    () => computeDualSrsBreakdown(discoveredWords, progress.srsData),
    [discoveredWords, progress.srsData]
  );

  const srsDueCount = dualSrsBreakdown.dueTotal;

  const weakestStudyDiagnosis = useMemo(
    () =>
      diagnoseWeakestStudyTarget({
        discoveredWords,
        srsMap: progress.srsData,
        skillTelemetry: progress.skillTelemetry,
        tonePairStats: progress.tonePairStats,
        leechWords: leechWordsList,
        generativeReadiness
      }),
    [
      discoveredWords,
      progress.srsData,
      progress.skillTelemetry,
      progress.tonePairStats,
      leechWordsList,
      generativeReadiness
    ]
  );

  const confusableReadyCount = useMemo(
    () => buildConfusableDrillItems(discoveredWords, getMasterLexiconMap(), 8).length,
    [discoveredWords, linguisticDataStatus.lexiconCount]
  );

  const handleLaunchGenerativeDrill = useCallback(
    (modeKey: string) => {
      if (modeKey === 'corpus_immersion') {
        if ((corpusStats?.i0Count || 0) < 6) {
          soundFX.playMistake();
          triggerToast(
            'Corpus Immersion Locked',
            `Unlocks at 6 i+0 sentences (${corpusStats?.i0Count || 0}/6 ready).`
          );
          return;
        }
      } else if (modeKey === 'confusable_chars') {
        const previewConfusable = buildConfusableDrillItems(
          discoveredWords,
          getMasterLexiconMap(),
          8
        );
        if (previewConfusable.length < 3) {
          soundFX.playMistake();
          triggerToast(
            'Confusable Twins Locked',
            `Unlocks at 3 confusable sets (${previewConfusable.length}/3 ready).`
          );
          return;
        }
      } else {
        const modeStatus = (generativeReadiness as any)?.[modeKey];
        if (!modeStatus?.unlocked) {
          soundFX.playMistake();
          triggerToast(
            'Generative Mode Locked',
            modeStatus?.detailProgressText ||
              'Study more vocabulary words on the Map to activate this lab.'
          );
          return;
        }
      }

      const pool = Array.isArray(enrichedDiscoveredWords) ? enrichedDiscoveredWords : [];
      if (pool.length === 0) return;

      const nowMs = Date.now();
      const learnedCount = countWordsAtLeastLevel(progress?.mastery, allUniqueWordsArray, 1);
      const srsActive = learnedCount >= SRS_ACTIVATION_MIN_WORDS;
      const srsDueHanziSet = new Set<string>();
      const srsDueWords: any[] = [];

      if (srsActive) {
        pool.forEach((w: any) => {
          const lv = getWordMasteryLevel(progress?.mastery, w);
          if (isWordSrsDue(progress?.srsData, w, lv, nowMs)) {
            if (w?.hanzi) srsDueHanziSet.add(w.hanzi);
            srsDueWords.push(w);
          }
        });
      }

      const activeLessonHanziSet = new Set<string>(
        (Array.isArray(activeWords) ? activeWords : [])
          .map((w: any) => w?.hanzi)
          .filter(Boolean)
      );
      const activeStudiedInPool = pool.filter(
        (w: any) => w?.hanzi && activeLessonHanziSet.has(w.hanzi)
      );
      const seenFocusHanzi = new Set<string>();
      const focusWords: any[] = [];
      [
        ...fisherYatesShuffle(activeStudiedInPool),
        ...fisherYatesShuffle(srsDueWords)
      ].forEach((w: any) => {
        const h = w?.hanzi;
        if (h && !seenFocusHanzi.has(h)) {
          seenFocusHanzi.add(h);
          focusWords.push(w);
        }
      });
      const focusHanziSet = new Set<string>(
        focusWords.map((w: any) => w?.hanzi).filter(Boolean)
      );
      const seenAnchorHanzi = new Set<string>(seenFocusHanzi);
      const anchorPool: any[] = [...focusWords];
      fisherYatesShuffle(pool).forEach((w: any) => {
        const h = w?.hanzi;
        if (h && !seenAnchorHanzi.has(h)) {
          seenAnchorHanzi.add(h);
          anchorPool.push(w);
        }
      });
      const modeMeta =
        modeKey === 'corpus_immersion'
          ? {
              label: 'Corpus Immersion (i+0)',
              shortLabel: 'Corpus i+0'
            }
          : (MODALITY_META as any)[modeKey] || {
              label: 'Generative Grammar Drill',
              shortLabel: 'Grammar'
            };
      const queue: any[] = [];

      try {
        if (modeKey === 'corpus_immersion') {
          const minedList = mineCorpusSentences(pool, {
            mode: 'i0_only',
            srsDueHanziSet,
            focusHanziSet: focusHanziSet.size > 0 ? focusHanziSet : null,
            limit: 6
          });
          minedList.forEach((mined: any, idx: number) => {
            const preferOpenCloze = idx % 2 === 0;
            let chosenModality = preferOpenCloze ? 'open_cloze' : 'translation_prod';
            let genItem = preferOpenCloze
              ? minedSentenceToOpenClozeItem(mined, pool)
              : minedSentenceToTranslationItem(mined, pool);
            if (!genItem) {
              chosenModality = preferOpenCloze ? 'translation_prod' : 'open_cloze';
              genItem = preferOpenCloze
                ? minedSentenceToTranslationItem(mined, pool)
                : minedSentenceToOpenClozeItem(mined, pool);
            }
            if (genItem) {
              queue.push({
                stepId: `corp_imm_${mined.id}_${idx}`,
                word: genItem.targetWord || pool[idx % pool.length],
                modality: chosenModality,
                generativeItem: genItem,
                reason: `Corpus Immersion (i+0) • ${
                  chosenModality === 'open_cloze' ? 'Open Cloze' : 'EN → ZH'
                }`
              });
            }
          });
        } else if (modeKey === 'translation_prod' || modeKey === 'open_cloze') {
          const batch = generateGenerativeBatch(pool, {
            count: 6,
            focusWords,
            srsDueHanziSet,
            mode: modeKey
          });
          batch.forEach((genItem: any, idx: number) => {
            queue.push({
              stepId: `${modeKey}_${genItem.id}_${idx}`,
              word: genItem.targetWord || pool[idx % pool.length],
              modality: modeKey,
              generativeItem: genItem,
              reason: `${modeMeta.shortLabel} • ${genItem.grammarPoint?.title || 'Grammar Pattern'}`
            });
          });
        } else if (modeKey === 'syntax_transform') {
          const seenTargets = new Set<string>();
          for (let attempt = 0; attempt < 24 && queue.length < 6; attempt++) {
            const focusWord = anchorPool.length > 0 ? anchorPool[attempt % anchorPool.length] : null;
            const xform =
              generateSyntaxTransformItem(pool, focusWord) ||
              generateSyntaxTransformItem(pool, null);
            const keyHanzi = xform?.expectedSentence?.hanzi || '';
            if (xform && keyHanzi && !seenTargets.has(keyHanzi)) {
              seenTargets.add(keyHanzi);
              queue.push({
                stepId: `xform_${xform.id}_${queue.length}`,
                word:
                  xform.expectedSentence?.targetWord ||
                  focusWord ||
                  pool[queue.length % pool.length],
                modality: 'syntax_transform',
                generativeItem: xform,
                reason: `Transform • ${xform.targetGrammarPoint?.title || 'Sentence Syntax'}`
              });
            }
          }
        } else if (modeKey === 'error_spotter') {
          const seenBroken = new Set<string>();
          for (let attempt = 0; attempt < 24 && queue.length < 6; attempt++) {
            const focusWord = anchorPool.length > 0 ? anchorPool[attempt % anchorPool.length] : null;
            const errItem =
              generateErrorSpotterItem(pool, focusWord) ||
              generateErrorSpotterItem(pool, null);
            const keyBroken = errItem?.brokenHanzi || '';
            if (errItem && keyBroken && !seenBroken.has(keyBroken)) {
              seenBroken.add(keyBroken);
              const tokenWord =
                errItem.correctedTokens?.find((t: any) => t?.isTarget)?.sourceWord ||
                focusWord ||
                pool[queue.length % pool.length];
              queue.push({
                stepId: `err_${errItem.id}_${queue.length}`,
                word: tokenWord,
                modality: 'error_spotter',
                generativeItem: errItem,
                reason: 'Error Spotter • 病句修改'
              });
            }
          }
        } else if (modeKey === 'contextual_writing') {
          const seenTargets = new Set<string>();
          const batch = generateGenerativeBatch(pool, {
            count: 10,
            focusWords,
            srsDueHanziSet
          });
          for (let i = 0; i < batch.length && queue.length < 5; i++) {
            const adapted = adaptContextualWritingItem(batch[i]);
            const targetKey = `${adapted?.targetWord?.hanzi || ''}__${adapted?.hanzi || ''}`;
            if (adapted && adapted.targetWord?.hanzi && !seenTargets.has(targetKey)) {
              seenTargets.add(targetKey);
              queue.push({
                stepId: `ctxw_${adapted.id || i}_${queue.length}`,
                word: adapted.targetWord,
                modality: 'contextual_writing',
                generativeItem: adapted,
                reason: `Context Write • ${adapted.grammarPoint?.title || 'Hanzi in Context'}`
              });
            }
          }
          // Top up to 4-5 items if batch had fewer contiguous targets
          for (let attempt = 0; attempt < 16 && queue.length < 4; attempt++) {
            const focusWord = anchorPool.length > 0 ? anchorPool[attempt % anchorPool.length] : null;
            const sent =
              generateSentenceForWord(focusWord, pool, { focusWords, srsDueHanziSet }) ||
              generateSentenceForWord(null, pool, { focusWords, srsDueHanziSet });
            const adapted = adaptContextualWritingItem(sent);
            const targetKey = `${adapted?.targetWord?.hanzi || ''}__${adapted?.hanzi || ''}`;
            if (adapted && adapted.targetWord?.hanzi && !seenTargets.has(targetKey)) {
              seenTargets.add(targetKey);
              queue.push({
                stepId: `ctxw_top_${queue.length}_${attempt}`,
                word: adapted.targetWord,
                modality: 'contextual_writing',
                generativeItem: adapted,
                reason: `Context Write • ${adapted.grammarPoint?.title || 'Hanzi in Context'}`
              });
            }
          }
        } else if (modeKey === 'grammar_lab') {
          const seenCompleted = new Set<string>();
          // First pull separable verb (离合词) drills when unlocked
          for (let attempt = 0; attempt < 16 && queue.length < 6; attempt++) {
            const rawSep = generateSeparableVerbLabItem(pool, focusWords);
            const normSep = normalizeGrammarLabItem(rawSep);
            const key = normSep?.completedHanzi || '';
            if (normSep && key && !seenCompleted.has(key)) {
              seenCompleted.add(key);
              queue.push({
                stepId: `glab_sep_${queue.length}_${attempt}`,
                word: normSep.targetWord || pool[queue.length % pool.length],
                modality: 'grammar_lab',
                generativeItem: normSep,
                reason: `Grammar Lab • ${normSep.ruleTitle || '离合词'}`
              });
            }
          }
          // Fill remaining slots (up to 6) with aspect & negation particle contrast drills
          for (let attempt = 0; attempt < 24 && queue.length < 6; attempt++) {
            const focusWord = anchorPool.length > 0 ? anchorPool[attempt % anchorPool.length] : null;
            const sent =
              generateSentenceForWord(focusWord, pool, { focusWords, srsDueHanziSet }) ||
              generateSentenceForWord(null, pool, { focusWords, srsDueHanziSet });
            const particleLab = buildParticleContrastLabItem(sent, pool);
            const key = particleLab?.completedHanzi || '';
            if (particleLab && key && !seenCompleted.has(key)) {
              seenCompleted.add(key);
              queue.push({
                stepId: `glab_part_${queue.length}_${attempt}`,
                word: particleLab.targetWord || focusWord || pool[queue.length % pool.length],
                modality: 'grammar_lab',
                generativeItem: particleLab,
                reason: `Grammar Lab • ${particleLab.ruleTitle || 'Aspect & Particles'}`
              });
            }
          }
        } else if (modeKey === 'micro_reading') {
          const seenPassages = new Set<string>();
          for (let attempt = 0; attempt < 12 && queue.length < 3; attempt++) {
            const passage = generateMicroReadingPassage(pool, null, focusWords);
            const key = passage?.fullHanzi || '';
            if (passage && key && !seenPassages.has(key)) {
              seenPassages.add(key);
              queue.push({
                stepId: `mread_${passage.id || queue.length}_${attempt}`,
                word: passage.protagonist || pool[queue.length % pool.length],
                modality: 'micro_reading',
                generativeItem: passage,
                reason: `Micro-Reading • ${passage.title || 'Short Story'}`
              });
            }
          }
        } else if (modeKey === 'paragraph_cloze') {
          const seenClozePassages = new Set<string>();
          const baseSeed = Math.floor(Math.random() * 1000000);
          for (let attempt = 0; attempt < 12 && queue.length < 3; attempt++) {
            const clozeItem = generateParagraphClozeItem(pool, {
              seed: baseSeed + attempt,
              focusWords
            });
            const key = Array.isArray(clozeItem?.sentences)
              ? clozeItem.sentences.map((s: any) => s?.hanzi || '').join('')
              : '';
            if (clozeItem && key && !seenClozePassages.has(key)) {
              seenClozePassages.add(key);
              const firstBlankHanzi = clozeItem.blanks?.[0]?.answerHanzi;
              const matchedWord =
                pool.find((w: any) => w?.hanzi === firstBlankHanzi) ||
                pool[queue.length % pool.length];
              queue.push({
                stepId: `pcloze_${clozeItem.id || queue.length}_${attempt}`,
                word: matchedWord,
                modality: 'paragraph_cloze',
                generativeItem: clozeItem,
                reason: `Paragraph Cloze • ${clozeItem.tierLabel || '短文填空'}`
              });
            }
          }
        } else if (modeKey === 'confusable_chars') {
          const confusableItems = buildConfusableDrillItems(
            discoveredWords,
            getMasterLexiconMap(),
            8,
            activeWords
          );
          confusableItems.slice(0, 8).forEach((item: any, idx: number) => {
            queue.push({
              stepId: `conf_${item.id || idx}_${idx}`,
              word: item.targetWord || pool[idx % pool.length],
              modality: 'confusable_chars',
              confusableItem: item,
              reason:
                item.contrastType === 'homophone'
                  ? '同音字 • Homophones'
                  : '形近字 • Visual Twins'
            });
          });
        }
      } catch (err) {
        console.warn('[App] handleLaunchGenerativeDrill failed:', modeKey, err);
      }

      if (queue.length === 0) {
        soundFX.playMistake();
        triggerToast(
          'Not Enough Grammar Variety Yet',
          'Study a few more words on the Map to build a full generative drill session.'
        );
        return;
      }

      soundFX.playPop();
      setActiveModal({
        type: 'mixed_session',
        stageId: null,
        sessionConfig: {
          title: modeMeta.label,
          badgeText:
            modeKey === 'confusable_chars'
              ? 'Visual & Homophone Contrast'
              : srsDueWords.length > 0
              ? 'SRS-Weighted Lab'
              : 'Generative Grammar Lab',
          xpReward: 30,
          queue
        }
      });
    },
    [
      generativeReadiness,
      corpusStats,
      activeWords,
      discoveredWords,
      enrichedDiscoveredWords,
      progress?.mastery,
      progress?.srsData,
      allUniqueWordsArray,
      triggerToast
    ]
  );

  const handleLaunchLeechRemediationSession = useCallback(
    (leechPool: any[]) => {
      const safeLeeches = Array.isArray(leechPool)
        ? leechPool.filter((w: any) => w && isWordDiscovered(w, progress))
        : [];
      if (safeLeeches.length === 0) {
        triggerToast('Memory Stable!', 'No leech words currently need remediation.');
        return;
      }
      soundFX.playPop();
      const openClozeUnlocked = Boolean(generativeReadiness?.open_cloze?.unlocked);
      const activeModes = [
        'listening',
        'reverse_meaning_mc',
        'cloze',
        'writing',
        ...(openClozeUnlocked ? ['open_cloze'] : [])
      ];

      const sessionCap = normalizeReviewSessionSize(progress?.reviewSessionSize);
      const targetLeeches = safeLeeches.slice(0, sessionCap);

      const openClozeByHanzi: Record<string, any> = {};
      if (openClozeUnlocked && enrichedDiscoveredWords.length > 0) {
        try {
          const enrichedLeeches = targetLeeches.map((w: any) =>
            enrichWordEntry(
              w,
              progress.wordLinguisticOverrides,
              progress.wordPriorityOverrides
            )
          );
          const batch = generateGenerativeBatch(enrichedDiscoveredWords, {
            count: Math.min(sessionCap, targetLeeches.length),
            focusWords: enrichedLeeches,
            mode: 'open_cloze'
          });
          (Array.isArray(batch) ? batch : []).forEach((item: any) => {
            const targetH = item?.targetWord?.hanzi;
            if (targetH && !openClozeByHanzi[targetH]) {
              openClozeByHanzi[targetH] = item;
            }
          });
          enrichedLeeches.forEach((lw: any) => {
            if (lw?.hanzi && !openClozeByHanzi[lw.hanzi]) {
              const single = generateSentenceForWord(lw, enrichedDiscoveredWords);
              if (single && single.targetWord?.hanzi) {
                openClozeByHanzi[lw.hanzi] = single;
              }
            }
          });
        } catch {
          // Gracefully fall back to standard high-retention modalities
        }
      }

      const targetSteps = Math.min(sessionCap, targetLeeches.length);
      const queue: any[] = [];
      for (let i = 0; i < targetSteps; i++) {
        const targetWord = targetLeeches[i];
        const preferredMode = activeModes[i % activeModes.length];
        const genItem =
          preferredMode === 'open_cloze' ? openClozeByHanzi[targetWord.hanzi] || null : null;
        const finalModality =
          preferredMode === 'open_cloze' && !genItem ? 'cloze' : preferredMode;
        const meta = (MODALITY_META as any)[finalModality] || {
          shortLabel: finalModality
        };
        queue.push({
          stepId: `leech_${targetWord.hanzi || targetWord.id}_${finalModality}_${i}`,
          word: targetWord,
          modality: finalModality,
          ...(genItem ? { generativeItem: genItem } : {}),
          reason: `Leech Attack • ${meta.shortLabel}`
        });
      }

      setActiveModal({
        type: 'mixed_session',
        stageId: null,
        sessionConfig: {
          title: 'Leech Remediation • 难点攻坚',
          badgeText: `${targetLeeches.length} Stubborn Word${
            targetLeeches.length === 1 ? '' : 's'
          }`,
          xpReward: 35,
          queue
        }
      });
    },
    [
      generativeReadiness,
      enrichedDiscoveredWords,
      progress,
      triggerToast
    ]
  );

  const handleLaunchTodayPlanReview = useCallback(() => {
    const sessionCap = normalizeReviewSessionSize(progress?.reviewSessionSize);
    const activeLessonHanziSet = new Set(
      (activeWords || []).map((w: any) => String(w?.hanzi || '').trim()).filter(Boolean)
    );
    const srsMap = progress?.srsData || {};
    const nowMs = Date.now();
    const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

    // Shuffle within overdue tiers (3+ days overdue vs recently due) so equal-urgency words rotate uniformly
    const orderByOverdueTiers = (items: any[]) => {
      const severeOverdue: any[] = [];
      const standardDue: any[] = [];
      items.forEach((item) => {
        const entry = getWordSrsEntry(srsMap, item.word);
        const nextDueAt = Number(entry?.nextDueAt || 0);
        const overdueMs = nextDueAt > 0 ? Math.max(0, nowMs - nextDueAt) : 0;
        if (overdueMs >= THREE_DAYS_MS) {
          severeOverdue.push(item);
        } else {
          standardDue.push(item);
        }
      });
      return [...fisherYatesShuffle(severeOverdue), ...fisherYatesShuffle(standardDue)];
    };

    const prodDue = Array.isArray(dualSrsBreakdown?.productiveWords)
      ? dualSrsBreakdown.productiveWords.filter((w: any) => w && isWordDiscovered(w, progress))
      : [];
    const recDue = Array.isArray(dualSrsBreakdown?.receptiveWords)
      ? dualSrsBreakdown.receptiveWords.filter((w: any) => w && isWordDiscovered(w, progress))
      : [];

    const dedupMap = new globalThis.Map<string, { word: any; track: 'prod' | 'rec' }>();
    prodDue.forEach((w: any) => {
      const key = String(w?.hanzi || w?.id || '').trim();
      if (key && !dedupMap.has(key)) dedupMap.set(key, { word: w, track: 'prod' });
    });
    recDue.forEach((w: any) => {
      const key = String(w?.hanzi || w?.id || '').trim();
      if (key && !dedupMap.has(key)) dedupMap.set(key, { word: w, track: 'rec' });
    });

    const allDueEntries = Array.from(dedupMap.values());
    const activeDueEntries = orderByOverdueTiers(
      allDueEntries.filter((e) => activeLessonHanziSet.has(String(e.word?.hanzi || '').trim()))
    );
    const pastDueEntries = orderByOverdueTiers(
      allDueEntries.filter((e) => !activeLessonHanziSet.has(String(e.word?.hanzi || '').trim()))
    );

    const activeQuota = Math.ceil(sessionCap * 0.75);
    const chosenActive = activeDueEntries.slice(0, activeQuota);
    const remainingAfterActive = sessionCap - chosenActive.length;
    const chosenPast = pastDueEntries.slice(0, remainingAfterActive);
    const leftoverSlots = sessionCap - (chosenActive.length + chosenPast.length);
    const backfillActive =
      leftoverSlots > 0 ? activeDueEntries.slice(chosenActive.length, chosenActive.length + leftoverSlots) : [];

    const selectedEntries = [...chosenActive, ...chosenPast, ...backfillActive];

    const prodModes = [
      'writing',
      'reverse_meaning_mc',
      'dictation',
      ...(discoveredWordsCount >= 12 ? ['sentence_builder'] : [])
    ];
    const recModes = [
      'recognition',
      'tone_choice',
      ...(discoveredWordsCount >= 6 ? ['cloze'] : [])
    ];

    let prodIdx = 0;
    let recIdx = 0;
    const queue: any[] = selectedEntries.map(({ word: w, track }) => {
      const key = String(w.hanzi || w.id || '');
      if (track === 'prod') {
        const modality = prodModes[prodIdx % prodModes.length];
        const step = {
          stepId: `today_prod_${key}_${modality}_${prodIdx}`,
          word: w,
          modality,
          reason: `Today's Plan • Active Recall`
        };
        prodIdx += 1;
        return step;
      }
      const modality = recModes[recIdx % recModes.length];
      const step = {
        stepId: `today_rec_${key}_${modality}_${recIdx}`,
        word: w,
        modality,
        reason: `Today's Plan • Recognition`
      };
      recIdx += 1;
      return step;
    });

    if (queue.length === 0) {
      soundFX.playMistake();
      triggerToast('All Caught Up!', 'No due reviews right now.');
      return;
    }

    soundFX.playPop();
    setActiveModal({
      type: 'mixed_session',
      stageId: null,
      sessionConfig: {
        title: "Today's Plan Review",
        badgeText: `${queue.length} Due Review${queue.length === 1 ? '' : 's'}`,
        xpReward: 25,
        queue
      }
    });
  }, [progress, activeWords, dualSrsBreakdown, discoveredWordsCount, triggerToast]);

  const selectActivePriorityWeakWords = useCallback(
    (rankedWords: any[], sessionCap: number) => {
      const safeRanked = Array.isArray(rankedWords) ? rankedWords : [];
      const cap = Math.max(1, Number(sessionCap) || 1);
      if (safeRanked.length <= 1) return safeRanked.slice(0, cap);

      const activeSet = new Set<string>(
        (Array.isArray(activeWords) ? activeWords : [])
          .map((w: any) => w?.hanzi)
          .filter(Boolean)
      );

      // Shuffle within narrow weakness bands so weakest words stay near the top without locking onto word #1
      const shuffleInWeaknessBands = (list: any[], bandSize = 4) => {
        const out: any[] = [];
        for (let i = 0; i < list.length; i += bandSize) {
          out.push(...fisherYatesShuffle(list.slice(i, i + bandSize)));
        }
        return out;
      };

      const activeBucket = shuffleInWeaknessBands(
        safeRanked.filter((w: any) => w?.hanzi && activeSet.has(w.hanzi))
      );
      const pastBucket = shuffleInWeaknessBands(
        safeRanked.filter((w: any) => !w?.hanzi || !activeSet.has(w.hanzi))
      );

      const activeQuota = Math.min(activeBucket.length, Math.ceil(cap * 0.75));
      const chosen: any[] = activeBucket.slice(0, activeQuota);
      const pastNeeded = Math.max(0, cap - chosen.length);
      if (pastNeeded > 0) {
        chosen.push(...pastBucket.slice(0, pastNeeded));
      }
      if (chosen.length < cap && activeBucket.length > activeQuota) {
        chosen.push(...activeBucket.slice(activeQuota, activeQuota + (cap - chosen.length)));
      }
      return fisherYatesShuffle(chosen.slice(0, cap));
    },
    [activeWords]
  );

  const handleLaunchWeakestTarget = useCallback(
    (diagnosis: any) => {
      const target = diagnosis || weakestStudyDiagnosis;
      if (!target) return;
      const sessionCap = normalizeReviewSessionSize(progress?.reviewSessionSize);

      if (target.actionKey === 'start_map') {
        soundFX.playPop();
        setActiveTab('map');
        return;
      }

      if (target.actionKey === 'leech_remediation') {
        handleLaunchLeechRemediationSession(
          Array.isArray(target.words) && target.words.length > 0 ? target.words : leechWordsList
        );
        return;
      }

      if (target.actionKey === 'tone_pair_drill') {
        if (discoveredWords.length === 0) {
          soundFX.playMistake();
          triggerToast('Tone Pair Drill Locked', 'Complete a lesson node on the Map first.');
          return;
        }
        soundFX.playPop();
        setActiveModal({
          type: 'tone_pair_drill',
          words: discoveredWords,
          initialPairFilter: target.pairKey || null
        });
        return;
      }

      const activeLessonHanziSet = new Set<string>(
        (Array.isArray(activeWords) ? activeWords : [])
          .map((w: any) => w?.hanzi)
          .filter(Boolean)
      );
      const selectActiveFirstReviewPool = (rawCandidates: any[]) => {
        const eligible = (Array.isArray(rawCandidates) ? rawCandidates : []).filter(
          (w: any) => w && isWordDiscovered(w, progress)
        );
        const activeBucket: any[] = [];
        const pastBucket: any[] = [];
        eligible.forEach((w: any) => {
          if (w?.hanzi && activeLessonHanziSet.has(w.hanzi)) activeBucket.push(w);
          else pastBucket.push(w);
        });
        const shuffledActive = fisherYatesShuffle(activeBucket);
        const shuffledPast = fisherYatesShuffle(pastBucket);
        const activeQuota = Math.min(shuffledActive.length, Math.ceil(sessionCap * 0.75));
        const activeSlice = shuffledActive.slice(0, activeQuota);
        const pastNeeded = Math.max(0, sessionCap - activeSlice.length);
        const pastSlice = shuffledPast.slice(0, pastNeeded);
        const backfillNeeded = Math.max(0, sessionCap - activeSlice.length - pastSlice.length);
        const backfillActive =
          backfillNeeded > 0
            ? shuffledActive.slice(activeQuota, activeQuota + backfillNeeded)
            : [];
        return fisherYatesShuffle([...activeSlice, ...pastSlice, ...backfillActive]);
      };

      if (target.actionKey === 'productive_review') {
        const pool = selectActiveFirstReviewPool(
          Array.isArray(target.words) && target.words.length > 0 ? target.words : discoveredWords
        );
        if (pool.length === 0) {
          setActiveTab('map');
          return;
        }
        const rawModes =
          Array.isArray(target.modalities) && target.modalities.length > 0
            ? target.modalities
            : [
                'writing',
                'reverse_meaning_mc',
                'dictation',
                ...(discoveredWords.length >= 12 ? ['sentence_builder'] : []),
                ...(generativeReadiness?.open_cloze?.unlocked ? ['open_cloze'] : []),
                ...(generativeReadiness?.contextual_writing?.unlocked ? ['contextual_writing'] : [])
              ];
        const safeModes = rawModes.filter((m: string) => {
          if (m === 'open_cloze') return Boolean(generativeReadiness?.open_cloze?.unlocked);
          if (m === 'contextual_writing') {
            return Boolean(generativeReadiness?.contextual_writing?.unlocked);
          }
          return true;
        });
        const effectiveModes =
          safeModes.length > 0 ? safeModes : ['writing', 'reverse_meaning_mc', 'dictation'];
        const queue = pool.map((w: any, idx: number) => {
          const modality = effectiveModes[idx % effectiveModes.length];
          return {
            stepId: `prod_weak_${w.hanzi || w.id}_${modality}_${idx}`,
            word: w,
            modality,
            reason: 'Active Recall & Production'
          };
        });
        soundFX.playPop();
        setActiveModal({
          type: 'mixed_session',
          stageId: null,
          sessionConfig: {
            title: 'Active Recall & Production',
            badgeText: `${queue.length} Productive Review${queue.length === 1 ? '' : 's'}`,
            xpReward: 30,
            queue
          }
        });
        return;
      }

      if (target.actionKey === 'receptive_review') {
        const pool = selectActiveFirstReviewPool(
          Array.isArray(target.words) && target.words.length > 0 ? target.words : discoveredWords
        );
        if (pool.length === 0) {
          setActiveTab('map');
          return;
        }
        const safeModes =
          Array.isArray(target.modalities) && target.modalities.length > 0
            ? target.modalities
            : ['recognition', 'listening'];
        const queue = pool.map((w: any, idx: number) => {
          const modality = safeModes[idx % safeModes.length];
          return {
            stepId: `rec_weak_${w.hanzi || w.id}_${modality}_${idx}`,
            word: w,
            modality,
            reason: 'Due Recognition Review'
          };
        });
        soundFX.playPop();
        setActiveModal({
          type: 'mixed_session',
          stageId: null,
          sessionConfig: {
            title: 'Due Recognition Review',
            badgeText: `${queue.length} Receptive Review${queue.length === 1 ? '' : 's'}`,
            xpReward: 25,
            queue
          }
        });
        return;
      }

      if (target.actionKey === 'weak_modality' && target.modalityKey) {
        const modKey = String(target.modalityKey);
        const generativeKeys = new Set([
          'translation_prod',
          'open_cloze',
          'syntax_transform',
          'error_spotter',
          'contextual_writing',
          'grammar_lab',
          'micro_reading',
          'paragraph_cloze',
          'confusable_chars'
        ]);
        if (generativeKeys.has(modKey)) {
          handleLaunchGenerativeDrill(modKey);
          return;
        }
        const rankedPool = selectActivePriorityWeakWords(
          rankWeakestDiscoveredWords(enrichedDiscoveredWords, progress),
          sessionCap
        );
        if (rankedPool.length === 0) {
          setActiveTab('map');
          return;
        }
        const mappedModality = modKey;
        const queue = rankedPool.map((w: any, idx: number) => ({
          stepId: `weak_mod_${w.hanzi || w.id}_${mappedModality}_${idx}`,
          word: w,
          modality: mappedModality,
          reason: target.title || 'Targeted Skill Drill'
        }));
        soundFX.playPop();
        setActiveModal({
          type: 'mixed_session',
          stageId: null,
          sessionConfig: {
            title: target.title || 'Targeted Skill Drill',
            badgeText: `${queue.length} Word${queue.length === 1 ? '' : 's'}`,
            xpReward: 25,
            queue
          }
        });
        return;
      }

      // Fallback: Weakest Words mixed review
      const discoveredPool = rankWeakestDiscoveredWords(enrichedDiscoveredWords, progress);
      if (discoveredPool.length < 1) {
        soundFX.playMistake();
        triggerToast(
          'Weakest Word Review Locked',
          'Complete a lesson on the Map to unlock Weakest Word Review'
        );
        return;
      }
      const prioritizedWeakPool = selectActivePriorityWeakWords(discoveredPool, sessionCap);
      const queue = buildDynamicModalityQueue(
        prioritizedWeakPool,
        ['recognition', 'writing', 'listening', 'speaking'],
        'Weakest Word Review',
        activeLessonIndex,
        [],
        0,
        enrichedDiscoveredWords,
        generativeReadiness,
        { maxSteps: sessionCap }
      );
      soundFX.playPop();
      setActiveModal({
        type: 'mixed_session',
        stageId: null,
        sessionConfig: {
          title: 'Weakest Word Review',
          badgeText: srsDueCount > 0 ? `${srsDueCount} SRS Due` : 'Discovered Weakest',
          xpReward: 25,
          queue
        }
      });
    },
    [
      weakestStudyDiagnosis,
      progress,
      activeWords,
      selectActivePriorityWeakWords,
      handleLaunchLeechRemediationSession,
      leechWordsList,
      discoveredWords,
      triggerToast,
      handleLaunchGenerativeDrill,
      enrichedDiscoveredWords,
      activeLessonIndex,
      generativeReadiness,
      srsDueCount
    ]
  );

  const studyModesHubProps = useMemo(
    () => ({
      unlockedWordsCount: discoveredWordsCount,
      discoveredWordsCount,
      srsDueCount,
      leechCount: leechWordsList.length,
      generativeReadiness,
      corpusStats,
      confusableCount: confusableReadyCount,
      onNavigateTab: (tabId: string) => setActiveTab(tabId),
      onLaunchSmartReview: () => {
        const discoveredPool = rankWeakestDiscoveredWords(enrichedDiscoveredWords, progress);
        if (discoveredPool.length < 1) {
          soundFX.playMistake();
          triggerToast(
            'Weakest Word Review Locked',
            'Complete a lesson on the Map to unlock Weakest Word Review'
          );
          setActiveTab('practice');
          return;
        }
        const sessionCap = normalizeReviewSessionSize(progress?.reviewSessionSize);
        const prioritizedWeakPool = selectActivePriorityWeakWords(discoveredPool, sessionCap);
        const queue = buildDynamicModalityQueue(
          prioritizedWeakPool,
          ['recognition', 'writing', 'listening', 'speaking'],
          'Weakest Word Review',
          activeLessonIndex,
          [],
          0,
          enrichedDiscoveredWords,
          generativeReadiness,
          { maxSteps: sessionCap }
        );
        setActiveModal({
          type: 'mixed_session',
          stageId: null,
          sessionConfig: {
            title: 'Weakest Word Review',
            badgeText: srsDueCount > 0 ? `${srsDueCount} SRS Due` : 'Discovered Weakest',
            xpReward: 25,
            queue
          }
        });
      },
      onLaunchLeechRemediation: () => handleLaunchLeechRemediationSession(leechWordsList),
      onOpenShadowing: () => setIsShadowingOpen(true),
      onLaunchBlitz: () => {
        if (discoveredWords.length < 4) {
          soundFX.playMistake();
          triggerToast('60s Blitz Locked', 'Complete a lesson node on the Map first.');
          return;
        }
        setActiveModal({
          type: 'blitz_match',
          words: discoveredWords
        });
      },
      onLaunchGenerativeMode: (modeKey: string) => handleLaunchGenerativeDrill(modeKey),
      onLaunchConfusable: () => handleLaunchGenerativeDrill('confusable_chars'),
      onLaunchTonePairDrill: () => {
        if (discoveredWords.length === 0) {
          soundFX.playMistake();
          triggerToast('Tone Pair Drill Locked', 'Complete a lesson node on the Map first.');
          return;
        }
        setActiveModal({
          type: 'tone_pair_drill',
          words: discoveredWords
        });
      },
      onOpenLibrarySection: (targetKey: string) => {
        if (targetKey === 'corpus') {
          setLibraryNavTarget({ section: 'decks', studioToolMode: 'none', referenceTab: 'corpus' });
        } else {
          setLibraryNavTarget({ section: targetKey });
        }
        setActiveTab('library');
      }
    }),
    [
      discoveredWordsCount,
      srsDueCount,
      leechWordsList,
      generativeReadiness,
      corpusStats,
      confusableReadyCount,
      discoveredWords,
      activeLessonIndex,
      enrichedDiscoveredWords,
      progress,
      triggerToast,
      selectActivePriorityWeakWords,
      handleLaunchLeechRemediationSession,
      handleLaunchGenerativeDrill
    ]
  );

  if (showTitleScreen) {
    return (
      <div className="min-h-dvh bg-slate-900 text-slate-100 flex justify-center font-sans select-none">
        <div className="w-full max-w-md min-h-dvh bg-slate-900 border-x border-slate-800/80 flex flex-col justify-between px-5 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] relative overflow-hidden">
          <OfflineIndicator />
          <PWAUpdateBanner />

          {/* Ambient Pixel Dojo Glow */}
          <div className="w-56 h-56 rounded-full bg-red-600/10 blur-3xl absolute -top-10 left-1/2 -translate-x-1/2 pointer-events-none" />
          <div className="w-56 h-56 rounded-full bg-amber-500/10 blur-3xl absolute bottom-8 left-1/2 -translate-x-1/2 pointer-events-none" />

          {/* Top RPG Edition Banner */}
          <div className="flex items-center justify-between gap-2 relative z-10">
            <span className="px-2.5 py-1 rounded-[2px] bg-slate-950 border-2 border-slate-700 font-pixel-header text-[8px] text-amber-300 uppercase tracking-wider">
              16-Bit Edition
            </span>
            <div className="flex items-center gap-1.5">
              <PWAInstallButton />
              <button
                type="button"
                onClick={handleToggleMuteSfx}
                title={progress.soundMuted ? 'Unmute UI Sound FX' : 'Mute UI Sound FX'}
                className="game-btn-3d p-1.5 rounded-[2px] bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 text-slate-300"
              >
                {progress.soundMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
              </button>
            </div>
          </div>

          {/* Center Hero: 汉 App Icon + HanziApp Title + HSK 1 Mandarin RPG Subtitle */}
          <div className="my-auto py-4 flex flex-col items-center text-center space-y-5 relative z-10">
            {/* Crimson-Red (#dc2626) Square 汉 App Icon with Gold Pixel Border */}
            <div className="relative">
              <div className="w-24 h-24 rounded-[2px] bg-[#dc2626] border-4 border-amber-400 shadow-[0_6px_0_#020617] flex items-center justify-center relative overflow-hidden">
                <div className="absolute inset-1.5 border border-amber-200/40 pointer-events-none" />
                <span className="font-hanzi text-6xl font-black text-white drop-shadow-[0_3px_0_#7f1d1d] select-none">
                  汉
                </span>
              </div>
              <div className=" -bottom-2.5 left-1/2 -translate-x-1/2 absolute px-2 py-0.5 rounded-[2px] bg-slate-950 border-2 border-amber-400 font-pixel-header text-[8px] text-amber-300 whitespace-nowrap shadow">
                Lv.{currentLevel}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <h1 className="font-pixel-header text-2xl text-white tracking-wider drop-shadow-[0_3px_0_#020617]">
                HanziApp
              </h1>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[2px] bg-slate-950 border-2 border-amber-500/70">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-pixel-ui text-xs font-bold uppercase tracking-widest text-amber-300">
                  New HSK 1–9 Mandarin RPG
                </span>
              </div>
              <p className="font-clarity text-sm text-slate-300 max-w-xs mx-auto pt-0.5">
                Master Chinese characters, stroke calligraphy, tone sandhi, and active recall.
              </p>
            </div>

            {/* Compact Pixel Stats Card: Daily Streak, Player Level & Total XP, Mastered Words */}
            <div className="w-full rounded-[2px] bg-slate-950 border-2 border-slate-700 p-4 space-y-3.5 shadow-[0_4px_0_#020617] text-left">
              {/* Row 1: Daily Streak + Status Badge */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b-2 border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-[2px] bg-slate-900 border-2 border-amber-500/80 flex items-center justify-center shrink-0">
                    <PixelFlameSprite active={effectiveStreak > 0} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                      Daily Streak
                    </span>
                    <div className="font-pixel-header text-sm text-white mt-0.5">
                      {effectiveStreak} {effectiveStreak === 1 ? 'Day' : 'Days'}
                    </div>
                  </div>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-[2px] border-2 text-[10px] font-black uppercase tracking-wide shrink-0 ${
                    studiedToday
                      ? 'bg-emerald-950/80 border-emerald-400 text-emerald-300'
                      : streakAtRisk
                      ? 'bg-amber-950/80 border-amber-400 text-amber-300'
                      : 'bg-slate-900 border-slate-600 text-slate-300'
                  }`}
                >
                  {studiedToday
                    ? 'Studied Today ✓'
                    : streakAtRisk
                    ? 'Study Today to Keep Streak'
                    : '0 Days — Start Today'}
                </span>
              </div>

              {/* Row 2: Player Level & Total XP + Mastered Words (Lv. 8-10) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[2px] bg-slate-900 border-2 border-slate-800 p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-bold uppercase text-amber-300">
                      Level & Total XP
                    </span>
                    <PixelCoinSprite className="w-3.5 h-3.5" />
                  </div>
                  <div className="font-pixel-header text-xs text-white">
                    Lv.{currentLevel} • {progress.xp} XP
                  </div>
                  <div className="font-clarity text-[11px] font-semibold text-slate-400 truncate">
                    {getPlayerTitle(currentLevel)}
                  </div>
                </div>

                <div className="rounded-[2px] bg-slate-900 border-2 border-slate-800 p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-bold uppercase text-emerald-300">
                      Mastered (Lv.8–10)
                    </span>
                    <PixelCrownSprite className="w-3.5 h-3.5" />
                  </div>
                  <div className="font-pixel-header text-xs text-white">
                    {globalStats.masteredWordsCount} / {globalStats.totalTrackedWords}
                  </div>
                  <div className="font-clarity text-[11px] font-semibold text-slate-400 truncate">
                    {globalStats.learningWordsCount} Learning (Lv. 1–7)
                  </div>
                </div>
              </div>

              {/* XP Progress Bar to Next Level */}
              <div className="space-y-1 pt-0.5">
                <div className="flex items-center justify-between text-[10px] font-bold">
                  <span className="text-slate-400">Next Level Progress</span>
                  <span className="font-pixel-header text-[9px] text-amber-300">
                    {xpIntoLevel}/{xpForNextLevel} XP
                  </span>
                </div>
                <PixelBlockGauge
                  value={xpIntoLevel}
                  max={xpForNextLevel}
                  blocks={12}
                  filledClass="bg-amber-400"
                  emptyClass="bg-slate-900"
                  heightClass="h-2"
                />
              </div>
            </div>
          </div>

          {/* Bottom Action CTA: Start Studying (Enter Dojo) */}
          <div className="space-y-2.5 relative z-10">
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                setActiveTab('map');
                setShowTitleScreen(false);
              }}
              className="game-btn-3d w-full py-4 px-5 rounded-[2px] bg-gradient-to-r from-red-600 via-rose-600 to-amber-500 hover:from-red-500 hover:to-amber-400 border-2 border-amber-200 text-white shadow-[0_5px_0_#020617] flex items-center justify-between"
            >
              <div className="flex items-center gap-2.5">
                <Swords className="w-5 h-5 text-amber-200 shrink-0" />
                <span className="font-pixel-header text-xs uppercase tracking-wider text-white">
                  Start Studying
                </span>
              </div>
              <div className="flex items-center gap-1 px-2 py-1 rounded-[2px] bg-slate-950/70 border border-amber-300/60 text-[10px] font-black text-amber-300">
                <span>Enter Dojo</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </button>

            <p className="font-clarity text-center text-xs text-slate-400">
              100% Offline-Ready PWA • Progress auto-saved on device
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <InspectorPrefsContext.Provider value={inspectorPrefsValue}>
      <div className="min-h-dvh bg-slate-900 text-slate-100 flex justify-center font-sans select-none">
      <div className="w-full max-w-md min-h-dvh bg-slate-900 border-x border-slate-800/80 flex flex-col justify-between pb-28 relative">
        <OfflineIndicator />
        <PWAUpdateBanner />

        {/* STICKY GAMIFIED 16-BIT PIXEL RPG TOP BAR (SINGLE COMPACT ROW) */}
        <header className="sticky top-0 z-30 bg-slate-900 border-b-2 border-slate-700 px-3.5 pt-[max(16px,env(safe-area-inset-top))] pb-2.5 shadow-[0_4px_0_#020617]">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                setShowTitleScreen(true);
              }}
              title="Open HanziApp Title Screen"
              className="flex items-center gap-2 min-w-0 text-left group cursor-pointer"
            >
              <div className="w-8 h-8 rounded-[2px] bg-[#dc2626] border-2 border-amber-400 group-hover:border-amber-200 flex items-center justify-center font-hanzi font-black text-base text-white shadow-[0_2px_0_#020617] shrink-0 relative">
                <span>汉</span>
                <span className="absolute -bottom-1 -right-1.5 px-1 rounded-[1px] bg-amber-400 text-slate-950 font-pixel-header text-[6.5px] leading-tight border border-slate-950 whitespace-nowrap">
                  Lv.{currentLevel}
                </span>
              </div>
              <div className="min-w-0 pl-0.5">
                <div className="font-pixel-header text-[9px] text-white group-hover:text-amber-300 truncate transition-colors">
                  HanziApp
                </div>
                <div className="w-20 mt-1">
                  <PixelBlockGauge
                    value={xpIntoLevel}
                    max={xpForNextLevel}
                    blocks={8}
                    filledClass="bg-amber-400"
                    emptyClass="bg-slate-950"
                    heightClass="h-1.5"
                  />
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <PWAInstallButton />

              {/* Daily Streak Pill */}
              <div
                title={
                  studiedToday
                    ? 'Daily Streak (Studied Today)'
                    : streakAtRisk
                    ? 'Daily Streak (Study Today to Keep Streak)'
                    : 'Daily Streak'
                }
                className="px-2 py-1 rounded-[2px] bg-slate-950 border-2 border-amber-500 text-amber-300 text-xs font-black flex items-center gap-1"
              >
                <PixelFlameSprite active={effectiveStreak > 0} className="w-3.5 h-3.5" />
                <span className="font-pixel-header text-[10px]">{effectiveStreak}</span>
              </div>

              {/* Speed Toggle Button (1.0x vs 0.65x) */}
              <button
                type="button"
                onClick={() => handleToggleSpeed(activeWords[0]?.hanzi || '你好')}
                title="Toggle Mandarin Speech Speed (1.0x Normal / 0.65x Slow)"
                className={`game-btn-3d px-2 py-1 rounded-[2px] border-2 text-[10px] font-black flex items-center gap-1 transition-all ${
                  progress.isSlowMode
                    ? 'bg-sky-500/25 border-sky-400 text-sky-300'
                    : 'bg-slate-800 border-slate-600 text-slate-200'
                }`}
              >
                <Turtle className="w-3 h-3" />
                <span>{progress.isSlowMode ? '0.65x' : '1.0x'}</span>
              </button>

              {/* Compact Modes Guide Compass Button */}
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setIsModesGuideOpen(true);
                }}
                title={
                  srsDueCount > 0
                    ? `Modes Guide (${srsDueCount} SRS Due)`
                    : 'Modes Guide'
                }
                aria-label="Open Modes Guide"
                className="game-btn-3d relative p-1.5 rounded-[2px] bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 hover:border-amber-400 text-amber-300 transition-colors"
              >
                <Compass className="w-3.5 h-3.5" />
                {srsDueCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400 border border-slate-950"
                  />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* TOAST NOTIFICATION BANNER (16-BIT RPG DIALOGUE BOX) */}
        {toastBanner && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-sm rounded-[2px] bg-slate-950 border-2 border-amber-400 px-4 py-3 shadow-[0_4px_0_#020617] flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="font-pixel-header text-[10px] text-amber-300 truncate">{toastBanner.title}</p>
              {toastBanner.subtitle && (
                <p className="text-[11px] text-slate-200 truncate font-hanzi mt-0.5">{toastBanner.subtitle}</p>
              )}
            </div>
          </div>
        )}

        {/* MAIN TAB CONTENT */}
        <main className="flex-1 overflow-y-auto">
          {activeTab === 'map' && (
            <ProgressionMapView
              progress={progress}
              courses={courses}
              activeCourse={activeCourse}
              activeLesson={activeLesson}
              activeWords={activeWords}
              onSelectCourseAndLesson={(courseId: string, lessonId: string | null) => {
                setActiveCourseId(courseId);
                const foundCourse = sortCourseLessonsNumerically(
                  courses.find((c: any) => c.id === courseId)
                );
                const targetLessonId =
                  lessonId || foundCourse?.lessons?.[0]?.id || activeLessonId;
                setActiveLessonId(targetLessonId);
              }}
              speakMandarin={speakMandarin}
              onSelectStageNode={handleSelectStageNode}
              onOpenLibraryImporter={() => setActiveTab('library')}
              onOpenLessonDialogue={() => {
                soundFX.playPop();
                setActiveModal({ type: 'lesson_dialogue' });
              }}
              dualSrsBreakdown={dualSrsBreakdown}
              onLaunchTodayPlanReview={handleLaunchTodayPlanReview}
            />
          )}

          {activeTab === 'practice' && (
            <SmartReviewArenaView
              progress={progress}
              courses={courses}
              activeCourse={activeCourse}
              activeLesson={activeLesson}
              activeWords={activeWords}
              customDecks={customDecks}
              allUniqueWordsArray={allUniqueWordsArray}
              unlockedWords={discoveredWords}
              unlockedWordsCount={discoveredWordsCount}
              enrichedUnlockedWords={enrichedDiscoveredWords}
              generativeReadiness={generativeReadiness}
              corpusStats={corpusStats}
              linguisticDataStatus={linguisticDataStatus}
              dualSrsBreakdown={dualSrsBreakdown}
              weakestStudyDiagnosis={weakestStudyDiagnosis}
              onLaunchWeakestTarget={handleLaunchWeakestTarget}
              speakMandarin={speakMandarin}
              speakingState={speakingState}
              onOpenShadowing={() => {
                soundFX.playPop();
                setIsShadowingOpen(true);
              }}
              onLaunchGenerativeDrill={handleLaunchGenerativeDrill}
              onSetReviewSessionSize={handleSetReviewSessionSize}
              onLaunchSmartReviewSession={(queue: any, filterLabel: string) => {
                const sessionCap = normalizeReviewSessionSize(progress?.reviewSessionSize);
                const safeQueue = Array.isArray(queue)
                  ? queue
                      .filter((step: any) => step?.word && isWordDiscovered(step.word, progress))
                      .slice(0, sessionCap)
                  : [];
                if (safeQueue.length < 1) {
                  soundFX.playMistake();
                  triggerToast(
                    'Weakest Word Review Locked',
                    'Complete a lesson on the Map to unlock Weakest Word Review'
                  );
                  return;
                }
                soundFX.playPop();
                setActiveModal({
                  type: 'mixed_session',
                  stageId: null,
                  sessionConfig: {
                    title: 'Smart Review Arena',
                    badgeText: filterLabel,
                    xpReward: 25,
                    queue: safeQueue
                  }
                });
              }}
              onLaunchLeechRemediation={handleLaunchLeechRemediationSession}
              onLaunchSentenceBuilderDrill={() => {
                const eligibleWords = filterWordsWithRealSentenceBuilder(discoveredWords);
                if (eligibleWords.length < MIN_REAL_SENTENCES_FOR_CONTEXT_MODES) {
                  soundFX.playMistake();
                  triggerToast(
                    'Sentence Builder Locked',
                    `Need at least ${MIN_REAL_SENTENCES_FOR_CONTEXT_MODES} studied words with real sentences (${eligibleWords.length}/${MIN_REAL_SENTENCES_FOR_CONTEXT_MODES} ready). Complete more Map lessons first.`
                  );
                  return;
                }
                soundFX.playPop();
                const shuffledStudied = fisherYatesShuffle(eligibleWords).slice(0, 8);
                const queue = shuffledStudied.map((w: any, idx: number) => ({
                  stepId: `sb_${w.id}_${idx}`,
                  word: w,
                  modality: 'sentence_builder',
                  reason: 'Sentence Builder • Word Order Puzzle'
                }));
                setActiveModal({
                  type: 'mixed_session',
                  stageId: null,
                  sessionConfig: {
                    title: 'Sentence Builder Puzzle',
                    badgeText: 'Word Order',
                    xpReward: 25,
                    queue
                  }
                });
              }}
              onLaunchClassifierDrill={(items: any) => {
                const safeItems = Array.isArray(items) ? items : [];
                if (safeItems.length === 0 || discoveredWords.length === 0) {
                  soundFX.playMistake();
                  triggerToast(
                    'Measure Words Locked',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                const activeSet = new Set<string>(
                  (Array.isArray(activeWords) ? activeWords : [])
                    .map((w: any) => w?.hanzi)
                    .filter(Boolean)
                );
                const activeItems = fisherYatesShuffle(
                  safeItems.filter((item: any) => {
                    const src = item?.sourceWord?.hanzi || item?.nounHanzi || item?.classifier;
                    return src && activeSet.has(src);
                  })
                );
                const otherItems = fisherYatesShuffle(
                  safeItems.filter((item: any) => {
                    const src = item?.sourceWord?.hanzi || item?.nounHanzi || item?.classifier;
                    return !src || !activeSet.has(src);
                  })
                );
                const activeQuota = Math.min(activeItems.length, 6);
                const selected = [
                  ...activeItems.slice(0, activeQuota),
                  ...otherItems.slice(0, Math.max(0, 8 - activeQuota))
                ];
                if (selected.length < 8 && activeItems.length > activeQuota) {
                  selected.push(...activeItems.slice(activeQuota, activeQuota + (8 - selected.length)));
                }
                const shuffled = fisherYatesShuffle(selected.slice(0, 8));
                const queue = shuffled.map((item: any, idx: number) => ({
                  stepId: `clf_${item.id}_${idx}`,
                  word: item.sourceWord || discoveredWords[idx % discoveredWords.length],
                  modality: 'classifier_drill',
                  classifierItem: item,
                  reason: 'Measure Words • 量词 Trainer'
                }));
                setActiveModal({
                  type: 'mixed_session',
                  stageId: null,
                  sessionConfig: {
                    title: 'Measure Words Trainer (量词)',
                    badgeText: 'HSK 1 Classifiers',
                    xpReward: 25,
                    queue
                  }
                });
              }}
              onLaunchDialogueQaDrill={(pairs: any) => {
                const safePairs = Array.isArray(pairs) ? pairs : [];
                if (safePairs.length === 0 || discoveredWords.length === 0) {
                  soundFX.playMistake();
                  triggerToast(
                    'Conversational Q&A Locked',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                const activeSet = new Set<string>(
                  (Array.isArray(activeWords) ? activeWords : [])
                    .map((w: any) => w?.hanzi)
                    .filter(Boolean)
                );
                const activePairs = fisherYatesShuffle(
                  safePairs.filter((pair: any) => {
                    const src = pair?.sourceWord?.hanzi;
                    return (
                      (src && activeSet.has(src)) ||
                      (typeof pair?.questionHanzi === 'string' &&
                        Array.from(activeSet).some((h) => pair.questionHanzi.includes(h)))
                    );
                  })
                );
                const activePairIdSet = new Set(activePairs.map((p: any) => p?.id));
                const otherPairs = fisherYatesShuffle(
                  safePairs.filter((pair: any) => !activePairIdSet.has(pair?.id))
                );
                const activeQuota = Math.min(activePairs.length, 6);
                const selected = [
                  ...activePairs.slice(0, activeQuota),
                  ...otherPairs.slice(0, Math.max(0, 8 - activeQuota))
                ];
                if (selected.length < 8 && activePairs.length > activeQuota) {
                  selected.push(...activePairs.slice(activeQuota, activeQuota + (8 - selected.length)));
                }
                const shuffled = fisherYatesShuffle(selected.slice(0, 8));
                const queue = shuffled.map((pair: any, idx: number) => ({
                  stepId: `qa_${pair.id}_${idx}`,
                  word: pair.sourceWord || discoveredWords[idx % discoveredWords.length],
                  modality: 'dialogue_qa',
                  dialoguePair: pair,
                  reason: `Conversational Q&A • ${pair.grammarTag || '问答'}`
                }));
                setActiveModal({
                  type: 'mixed_session',
                  stageId: null,
                  sessionConfig: {
                    title: 'Conversational Q&A (问答)',
                    badgeText: 'Mini-Dialogues',
                    xpReward: 25,
                    queue
                  }
                });
              }}
              onLaunchNumbersTimeLab={(pool: any) => {
                const studiedPool = (Array.isArray(pool) && pool.length > 0 ? pool : discoveredWords).filter(
                  (w: any) => isWordDiscovered(w, progress)
                );
                if (studiedPool.length === 0) {
                  soundFX.playMistake();
                  triggerToast(
                    'Numbers & Time Lab Locked',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                setActiveModal({
                  type: 'numbers_time_lab',
                  words: studiedPool
                });
              }}
              onLaunchClozeDrill={(pool: any) => {
                const studiedPool = (Array.isArray(pool) && pool.length > 0 ? pool : discoveredWords).filter(
                  (w: any) =>
                    isWordEligibleForReview(w, progress, completedMapHanziSet, customDeckHanziSet)
                );
                const eligibleClozeWords = filterWordsWithRealCloze(studiedPool, {
                  discoveredWords
                });
                if (eligibleClozeWords.length < MIN_REAL_SENTENCES_FOR_CONTEXT_MODES) {
                  soundFX.playMistake();
                  triggerToast(
                    'Fill-in-the-Blank Locked',
                    `Need at least ${MIN_REAL_SENTENCES_FOR_CONTEXT_MODES} studied words with real sentences (${eligibleClozeWords.length}/${MIN_REAL_SENTENCES_FOR_CONTEXT_MODES} ready). Complete more Map lessons first.`
                  );
                  return;
                }
                soundFX.playPop();
                const shuffled = fisherYatesShuffle(eligibleClozeWords).slice(0, 8);
                const queue = shuffled.map((w: any, idx: number) => ({
                  stepId: `cloze_${w.id}_${idx}`,
                  word: w,
                  modality: 'cloze',
                  reason: 'Fill-in-the-Blank • 选词填空'
                }));
                setActiveModal({
                  type: 'mixed_session',
                  stageId: null,
                  sessionConfig: {
                    title: 'Fill-in-the-Blank (选词填空)',
                    badgeText: 'Cloze Context Drill',
                    xpReward: 25,
                    queue
                  }
                });
              }}
              onLaunchToneSandhiDrill={(pool: any) => {
                const studiedPool = (Array.isArray(pool) && pool.length > 0 ? pool : discoveredWords).filter(
                  (w: any) => isWordDiscovered(w, progress)
                );
                if (studiedPool.length === 0) {
                  soundFX.playMistake();
                  triggerToast(
                    'Tone & Sandhi Drill Locked',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                setActiveModal({
                  type: 'tone_sandhi_drill',
                  words: studiedPool
                });
              }}
              onLaunchTonePairDrill={(pool: any) => {
                const studiedPool = (Array.isArray(pool) && pool.length > 0 ? pool : discoveredWords).filter(
                  (w: any) => isWordDiscovered(w, progress)
                );
                if (studiedPool.length === 0) {
                  soundFX.playMistake();
                  triggerToast(
                    'Tone Pair Drill Locked',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                setActiveModal({
                  type: 'tone_pair_drill',
                  words: studiedPool
                });
              }}
              onLaunchHskMockExam={(pool: any) => {
                const studiedPool = (Array.isArray(pool) && pool.length > 0 ? pool : discoveredWords).filter(
                  (w: any) => isWordDiscovered(w, progress)
                );
                if (studiedPool.length === 0) {
                  soundFX.playMistake();
                  triggerToast(
                    'HSK Mock Test Locked',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                setActiveModal({
                  type: 'hsk_mock_exam',
                  words: studiedPool
                });
              }}
              onLaunchBlitzMatch={(pool: any) => {
                const studiedPool = (Array.isArray(pool) && pool.length > 0 ? pool : discoveredWords).filter(
                  (w: any) => isWordDiscovered(w, progress)
                );
                if (studiedPool.length < 4) {
                  soundFX.playMistake();
                  triggerToast(
                    '60s Blitz Locked',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                setActiveModal({
                  type: 'blitz_match',
                  words: studiedPool
                });
              }}
              onLaunchActivity={(activityType: string) => {
                const studiedInActive = activeWords.filter((w: any) =>
                  isWordEligibleForReview(w, progress, completedMapHanziSet, customDeckHanziSet)
                );
                const rawDrillWords =
                  studiedInActive.length > 0
                    ? studiedInActive
                    : fisherYatesShuffle(discoveredWords).slice(0, 10);
                const drillWords = fisherYatesShuffle(rawDrillWords);
                if (drillWords.length === 0) {
                  soundFX.playMistake();
                  triggerToast(
                    'No Studied Words Yet',
                    'Complete a lesson node on the Map first.'
                  );
                  return;
                }
                soundFX.playPop();
                if (activityType === 'writing') {
                  setActiveModal({
                    type: 'writing',
                    stageId: null,
                    words: drillWords
                  });
                } else if (activityType === 'dictation_only') {
                  setActiveModal({
                    type: 'audio_speech',
                    stageId: null,
                    words: drillWords,
                    focusMode: 'dictation'
                  });
                } else if (activityType === 'tone_choice') {
                  const sessionCap = normalizeReviewSessionSize(progress?.reviewSessionSize);
                  const activeSet = new Set(
                    activeWords.map((w: any) => String(w?.hanzi || '').trim()).filter(Boolean)
                  );
                  const eligibleDiscovered = discoveredWords.filter((w: any) =>
                    isWordEligibleForReview(w, progress, completedMapHanziSet, customDeckHanziSet)
                  );
                  const toneEligiblePool =
                    eligibleDiscovered.length > 0 ? eligibleDiscovered : discoveredWords;
                  const activeBucket = fisherYatesShuffle(
                    toneEligiblePool.filter((w: any) => activeSet.has(String(w?.hanzi || '').trim()))
                  );
                  const pastBucket = fisherYatesShuffle(
                    toneEligiblePool.filter((w: any) => !activeSet.has(String(w?.hanzi || '').trim()))
                  );
                  const activeQuota = Math.min(activeBucket.length, Math.ceil(sessionCap * 0.75));
                  const chosen = [
                    ...activeBucket.slice(0, activeQuota),
                    ...pastBucket.slice(0, Math.max(0, sessionCap - activeQuota))
                  ];
                  if (chosen.length < sessionCap && activeBucket.length > activeQuota) {
                    chosen.push(
                      ...activeBucket.slice(activeQuota, activeQuota + (sessionCap - chosen.length))
                    );
                  }
                  const toneWords = fisherYatesShuffle(chosen.slice(0, sessionCap));
                  const queue = buildDynamicModalityQueue(
                    toneWords,
                    ['tone_choice'],
                    'Spoken Tones & Sandhi',
                    activeLessonIndex,
                    [],
                    0,
                    enrichedDiscoveredWords,
                    generativeReadiness,
                    { maxSteps: sessionCap }
                  );
                  setActiveModal({
                    type: 'mixed_session',
                    stageId: null,
                    sessionConfig: {
                      title: 'Spoken Tones & Sandhi',
                      badgeText: `${queue.length} Word${queue.length === 1 ? '' : 's'}`,
                      xpReward: 25,
                      queue
                    }
                  });
                } else if (activityType === 'speaking_only') {
                  setActiveModal({
                    type: 'audio_speech',
                    stageId: null,
                    words: drillWords,
                    focusMode: 'speaking'
                  });
                } else {
                  setActiveModal({
                    type: 'flashcards',
                    stageId: null,
                    words: drillWords
                  });
                }
              }}
              triggerToast={triggerToast}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              progress={progress}
              courses={courses}
              activeCourse={activeCourse}
              customDecks={customDecks}
              unlockedWords={discoveredWords}
              allUniqueWordsArray={allUniqueWordsArray}
              initialLibraryTarget={libraryNavTarget}
              onConsumeLibraryTarget={() => setLibraryNavTarget(null)}
              linguisticDataStatus={linguisticDataStatus}
              isSyncingData={isSyncingData}
              onSyncLinguisticData={handleSyncLinguisticData}
              onSaveWordLinguisticOverride={handleSaveWordLinguisticOverride}
              onCycleWordPriority={handleCycleWordPriority}
              showTraditional={Boolean(progress.showTraditional)}
              isSlowMode={progress.isSlowMode}
              onSetSlowMode={handleSetSlowMode}
              speakMandarin={speakMandarin}
              speakingState={speakingState}
              onOpenShadowing={() => {
                soundFX.playPop();
                setIsShadowingOpen(true);
              }}
              onAddWordsToDeck={(deckName: string, newRawWords: any[]) => {
                setCustomDecks((prev: any[]) => {
                  const baseTs = Date.now();
                  const normalizedNew = newRawWords.map((w, idx) => {
                    const ts = baseTs + idx;
                    const hanziKey = String(w?.hanzi || w?.simplified || 'custom').trim();
                    const stampedId = `word_${hanziKey}_${ts}`;
                    const normalized = normalizeWordEntry({ ...w, id: stampedId }, ts);
                    return {
                      ...normalized,
                      id: stampedId
                    };
                  });
                  const existingIdx = prev.findIndex(
                    (d) => d.name.toLowerCase() === deckName.toLowerCase()
                  );
                  if (existingIdx >= 0) {
                    const updated = [...prev];
                    updated[existingIdx] = {
                      ...updated[existingIdx],
                      words: [...(updated[existingIdx].words || []), ...normalizedNew]
                    };
                    return updated;
                  }
                  return [
                    ...prev,
                    {
                      id: `deck_${Date.now()}`,
                      name: deckName,
                      description: 'Custom user vocabulary deck',
                      words: normalizedNew
                    }
                  ];
                });
              }}
              onAddImportedCourse={(newCourse: any, switchToMap = false) => {
                const sortedCourse = sortCourseLessonsNumerically(newCourse);
                setCourses((prev: any[]) => sortCoursesCanonically([...prev, sortedCourse]));
                setActiveCourseId(sortedCourse.id);
                if (sortedCourse.lessons?.[0]?.id) {
                  setActiveLessonId(sortedCourse.lessons[0].id);
                }
                if (switchToMap) {
                  setActiveTab('map');
                }
              }}
              onDeleteCourse={(courseIdToDelete: string, courseNameLabel = 'Course') => {
                setCourses((prev: any[]) => {
                  const remaining = prev.filter((c: any) => c.id !== courseIdToDelete);
                  const nextCourses = remaining.length > 0 ? remaining : DEFAULT_COURSES;
                  if (activeCourseId === courseIdToDelete) {
                    const fallbackCourse = nextCourses[0];
                    setActiveCourseId(fallbackCourse.id);
                    if (fallbackCourse.lessons?.[0]?.id) {
                      setActiveLessonId(fallbackCourse.lessons[0].id);
                    }
                  }
                  return nextCourses;
                });
                triggerToast(
                  'Course Deleted',
                  `Removed "${courseNameLabel}" from your Library.`
                );
              }}
              onSelectCourseOnMap={(courseId: string, lessonId: string) => {
                setActiveCourseId(courseId);
                if (lessonId) setActiveLessonId(lessonId);
                setActiveTab('map');
              }}
              onPracticeDeck={(deckWords: any[], mode: string) => {
                if (!Array.isArray(deckWords) || deckWords.length === 0) return;
                const targetPool = deckWords.map((w, i) => normalizeWordEntry(w, i));
                setActiveModal({
                  type: mode === 'writing' ? 'writing' : 'flashcards',
                  stageId: null,
                  words: targetPool
                });
              }}
              onToggleMarkWordKnown={handleToggleMarkWordKnown}
              onExportAllData={handleExportAllData}
              onImportBackupData={handleImportBackupData}
              onCompleteStrokeRuleDojo={(completedRule: any) => {
                const today = getLocalIsoDate();
                setProgress((prev: any) => {
                  const prevRules = Array.isArray(prev.completedStrokeRules)
                    ? prev.completedStrokeRules
                    : [];
                  const nextRules = prevRules.includes(completedRule.id)
                    ? prevRules
                    : [...prevRules, completedRule.id];
                  const nextMastery = { ...(prev.mastery || {}) };
                  (completedRule.unseenChars || []).forEach((u: any) => {
                    const cur = Number(nextMastery[u.char] || 0);
                    nextMastery[u.char] = Math.max(0, Math.min(10, cur + 1));
                  });
                  const prevTodayXp =
                    prev.dailyXpDate === today
                      ? Number(prev.dailyXpEarned ?? prev.dailyXp ?? 0)
                      : 0;
                  const nextXp = (prev.xp || 0) + 25;
                  return {
                    ...prev,
                    xp: nextXp,
                    playerLevel: computePlayerLevelProgress(nextXp).level,
                    dailyXpDate: today,
                    dailyXp: prevTodayXp + 25,
                    dailyXpEarned: prevTodayXp + 25,
                    completedStrokeRules: nextRules,
                    mastery: nextMastery
                  };
                });
                triggerToast(
                  `Rule ${completedRule.number} Mastered! +25 XP`,
                  `Completed Unseen Intuition Challenge (${completedRule.unseenChars
                    .map((u: any) => u.char)
                    .join(', ')})`
                );
              }}
              onRecordStudySeconds={handleRecordStudySeconds}
              triggerToast={triggerToast}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              progress={progress}
              globalStats={globalStats}
              allUniqueWordsMap={allUniqueWordsMap}
              courses={courses}
              customDecks={customDecks}
              currentLevel={currentLevel}
              effectiveStreak={effectiveStreak}
              studyModesHubProps={studyModesHubProps}
              linguisticDataStatus={linguisticDataStatus}
              isSyncingData={isSyncingData}
              onSyncLinguisticData={handleSyncLinguisticData}
              defaultDataBaseUrl={DEFAULT_REMOTE_DATA_BASE_URL}
              getDataBaseUrl={getDataBaseUrl}
              onToggleSpeed={handleToggleSpeed}
              soundMuted={Boolean(progress.soundMuted)}
              onToggleMuteSfx={handleToggleMuteSfx}
              showTraditional={Boolean(progress.showTraditional)}
              onToggleShowTraditional={handleToggleShowTraditional}
              speakMandarin={speakMandarin}
              discoveredWords={discoveredWords}
              discoveredWordsCount={discoveredWordsCount}
              onExportAllData={handleExportAllData}
              onImportBackupData={handleImportBackupData}
              triggerToast={triggerToast}
              confirmResetOpen={confirmResetOpen}
              setConfirmResetOpen={setConfirmResetOpen}
              onConfirmReset={() => {
                const todayDate = getLocalIsoDate();
                const freshZeroState = {
                  ...INITIAL_PROGRESS_STATE,
                  schemaVersion: CURRENT_SCHEMA_VERSION,
                  reviewSessionSize: 10,
                  lastBackupAt: null,
                  totalStudySeconds: 0,
                  dailyStudySeconds: {
                    date: todayDate,
                    seconds: 0
                  },
                  wordNotes: {},
                  wordLinguisticOverrides: {},
                  wordPriorityOverrides: {},
                  knownWords: {},
                  completedStrokeRules: [],
                  lessonProgress: {},
                  mastery: {},
                  srsData: {},
                  skillTelemetry: {},
                  tonePairStats: {},
                  stats: {
                    writingStagesCompleted: 0,
                    perfectBossWins: 0,
                    highestCombo: 0
                  }
                };
                try {
                  localStorage.setItem(STORAGE_KEY_PROGRESS, JSON.stringify(freshZeroState));
                } catch (e) {
                  // Ignore storage errors
                }
                setProgress(freshZeroState);
                setConfirmResetOpen(false);
                triggerToast(
                  'Study Progress Reset to 0',
                  'XP, streak, study time, mastery & nodes reset. Courses and custom decks kept intact.'
                );
              }}
              onLaunchWeakWordsReview={(weakPool: any[]) => {
                const rawCandidates = Array.isArray(weakPool) ? weakPool : [];
                const enrichedCandidates = rawCandidates.map((w: any) =>
                  enrichWordEntry(
                    w,
                    progress.wordLinguisticOverrides,
                    progress.wordPriorityOverrides
                  )
                );
                const discoveredWeakWords = rankWeakestDiscoveredWords(
                  enrichedCandidates,
                  progress
                );
                if (discoveredWeakWords.length < 1) {
                  soundFX.playMistake();
                  triggerToast(
                    'Weakest Word Review Locked',
                    'Complete a lesson on the Map to unlock Weakest Word Review'
                  );
                  return;
                }
                const sessionCap = normalizeReviewSessionSize(progress?.reviewSessionSize);
                const prioritizedWeakWords = selectActivePriorityWeakWords(
                  discoveredWeakWords,
                  sessionCap
                );
                const weakModalities =
                  discoveredWordsCount >= 12
                    ? ['recognition', 'writing', 'listening', 'sentence_builder']
                    : ['recognition', 'writing', 'listening'];
                const queue = buildDynamicModalityQueue(
                  prioritizedWeakWords,
                  weakModalities,
                  'Weakest Words Booster',
                  activeLessonIndex,
                  [],
                  0,
                  enrichedDiscoveredWords,
                  generativeReadiness,
                  { maxSteps: sessionCap }
                );
                setActiveModal({
                  type: 'mixed_session',
                  stageId: null,
                  sessionConfig: {
                    title: 'Weakest Words Booster',
                    badgeText: `Discovered Weakest (${Math.min(sessionCap, discoveredWeakWords.length)})`,
                    xpReward: 25,
                    queue
                  }
                });
              }}
            />
          )}
        </main>

        {/* BOTTOM NAVIGATION BAR (4 TABS: MAP, SMART REVIEW, LIBRARY, PROFILE) WITH ANDROID SAFE-AREA PADDING */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-30 bg-slate-900 border-t-2 border-slate-700 px-3 pt-2.5 pb-[max(18px,env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-4 gap-1.5 pb-1.5">
            {[
              { id: 'map', label: 'Map', icon: MapIcon },
              { id: 'practice', label: 'Review', icon: Dumbbell },
              { id: 'library', label: 'Library', icon: BookOpen },
              { id: 'profile', label: 'Profile', icon: User }
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setActiveTab(tab.id);
                  }}
                  className={`game-btn-3d py-2 px-1 rounded-[2px] border-2 flex flex-col items-center justify-center gap-1 transition-all ${
                    isActive
                      ? 'bg-rose-600/30 border-rose-400 text-amber-300 font-black'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 font-bold'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[10px] uppercase tracking-tight">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* ACTIVE STUDY / STAGE MODALS */}
        <Suspense fallback={null}>
        {activeModal?.type === 'flashcards' && (
          <FlashcardStageModal
            words={activeModal.words || activeWords}
            courseWords={allUniqueWordsArray}
            nodeLevel={activeModal.nodeLevel || 0}
            progress={progress}
            showTraditional={Boolean(progress.showTraditional)}
            wordNotes={progress.wordNotes}
            onSaveWordNote={handleSaveWordNote}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(bonusXp = 0, maxCombo = 1) =>
              handleCompleteStageSession({
                stageId: activeModal.stageId,
                wordsPracticed: activeModal.words || activeWords,
                xpEarned: 15 + bonusXp,
                maxCombo,
                completedModeKeys: ['flashcards'],
                sessionStartedAt: modalOpenedAtRef.current
              })
            }
          />
        )}

        {activeModal?.type === 'writing' && (
          <WritingStageModal
            words={activeModal.words || activeWords}
            nodeLevel={activeModal.nodeLevel || 0}
            progress={progress}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(bonusXp = 0, maxCombo = 1, failedWordKeys: string[] = []) =>
              handleCompleteStageSession({
                stageId: activeModal.stageId,
                wordsPracticed: activeModal.words || activeWords,
                xpEarned: 25 + bonusXp,
                maxCombo,
                completedModeKeys: ['writing'],
                failedWordKeys,
                sessionStartedAt: modalOpenedAtRef.current
              })
            }
          />
        )}

        {activeModal?.type === 'audio_speech' && (
          <AudioSpeechStageModal
            words={activeModal.words || activeWords}
            courseWords={allUniqueWordsArray}
            nodeLevel={activeModal.nodeLevel || 0}
            progress={progress}
            initialFocusMode={activeModal.focusMode || 'combined'}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(bonusXp = 0, maxCombo = 1, failedWordKeys: string[] = []) => {
              const focusMode = activeModal.focusMode || 'combined';
              const audioModeKeys = [
                focusMode === 'dictation' || focusMode === 'combined' ? 'dictation' : null,
                focusMode === 'speaking' || focusMode === 'combined' ? 'speaking' : null
              ].filter(Boolean);
              handleCompleteStageSession({
                stageId: activeModal.stageId,
                wordsPracticed: activeModal.words || activeWords,
                xpEarned: 25 + bonusXp,
                maxCombo,
                completedModeKeys: audioModeKeys,
                failedWordKeys,
                sessionStartedAt: modalOpenedAtRef.current
              });
            }}
          />
        )}

        {activeModal?.type === 'boss' && (
          <BossChallengeModal
            words={activeModal.words || activeWords}
            courseWords={allUniqueWordsArray}
            distractorContext={distractorContext}
            progress={progress}
            pastLessonWords={activeModal.pastLessonWords || stableEmptyArray}
            nodeLevel={activeModal.nodeLevel || 0}
            isPracticeMode={Boolean(activeModal.isPractice)}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(correctWordIds: any, heartsRemaining: number, bonusXp = 0, maxCombo = 1) => {
              const correctIdSet = new Set(Array.isArray(correctWordIds) ? correctWordIds : []);
              const bossCandidateWords = [
                ...(activeModal.words || activeWords),
                ...(activeModal.pastLessonWords || [])
              ];
              const correctlyAnsweredWords = bossCandidateWords.filter(
                (w: any) => correctIdSet.has(w.id) || correctIdSet.has(w.hanzi)
              );
              handleCompleteStageSession({
                stageId: activeModal.stageId,
                wordsPracticed: correctlyAnsweredWords,
                xpEarned: 45 + bonusXp,
                maxCombo,
                isBossWin: true,
                heartsRemaining,
                completedModeKeys: ['boss'],
                sessionStartedAt: modalOpenedAtRef.current
              });
            }}
          />
        )}

        {activeModal?.type === 'mixed_session' && (
          <AdaptiveMixedSessionModal
            stageId={activeModal.stageId}
            sessionConfig={activeModal.sessionConfig}
            courseWords={allUniqueWordsArray}
            distractorContext={mixedSessionDistractorContext}
            enrichedUnlockedWords={activeModal.scopedUnlockedWords || enrichedDiscoveredWords}
            progress={progress}
            wordNotes={progress.wordNotes}
            onSaveWordNote={handleSaveWordNote}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(
              wordsPracticed: any[],
              bonusXp = 0,
              maxCombo = 1,
              failedWordKeys: string[] = []
            ) => {
              const modalitiesInQueue = Array.from(
                new Set((activeModal.sessionConfig?.queue || []).map((q: any) => q.modality))
              );
              handleCompleteStageSession({
                stageId: activeModal.stageId,
                wordsPracticed: Array.isArray(wordsPracticed) ? wordsPracticed : [],
                xpEarned: (activeModal.sessionConfig?.xpReward || 25) + bonusXp,
                maxCombo,
                completedModeKeys: modalitiesInQueue.filter(Boolean),
                failedWordKeys,
                sessionStartedAt: modalOpenedAtRef.current
              });
            }}
          />
        )}

        {activeModal?.type === 'blitz_match' && (
          <BlitzMatchModal
            words={activeModal.words || discoveredWords}
            activeLessonWords={activeWords}
            speakMandarin={speakMandarin}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(
              matchedWords: any[],
              scoreXp = 25,
              maxCombo = 1,
              failedWordKeys: string[] = []
            ) =>
              handleCompleteStageSession({
                stageId: null,
                wordsPracticed: Array.isArray(matchedWords) ? matchedWords : [],
                xpEarned: scoreXp,
                maxCombo,
                completedModeKeys: ['blitz_match'],
                failedWordKeys,
                sessionStartedAt: modalOpenedAtRef.current
              })
            }
          />
        )}

        {activeModal?.type === 'tone_sandhi_drill' && (
          <ToneSandhiDrillModal
            words={activeModal.words || discoveredWords}
            activeLessonWords={activeWords}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(
              practicedWords: any[],
              totalXp = 25,
              maxCombo = 1,
              failedWordKeys: string[] = []
            ) =>
              handleCompleteStageSession({
                stageId: null,
                wordsPracticed: Array.isArray(practicedWords) ? practicedWords : [],
                xpEarned: totalXp,
                maxCombo,
                completedModeKeys: ['tone_sandhi_drill'],
                failedWordKeys,
                sessionStartedAt: modalOpenedAtRef.current
              })
            }
          />
        )}

        {activeModal?.type === 'tone_pair_drill' && (
          <TonePairDrillModal
            words={activeModal.words || discoveredWords}
            activeLessonWords={activeWords}
            courseWords={allUniqueWordsArray}
            tonePairStats={progress.tonePairStats || stableEmptyRecord}
            initialPairFilter={activeModal.initialPairFilter || null}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordTonePairResult={handleRecordTonePairResult}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(
              practicedWords: any[],
              totalXp = 25,
              maxCombo = 1,
              failedWordKeys: string[] = []
            ) =>
              handleCompleteStageSession({
                stageId: null,
                wordsPracticed: Array.isArray(practicedWords) ? practicedWords : [],
                xpEarned: totalXp,
                maxCombo,
                completedModeKeys: ['tone_pair_drill'],
                failedWordKeys,
                sessionStartedAt: modalOpenedAtRef.current
              })
            }
          />
        )}

        {activeModal?.type === 'lesson_dialogue' && (
          <LessonDialogueReaderModal
            courseName={activeCourse?.courseName || ''}
            lesson={activeLesson}
            lessonWords={activeWords}
            studiedWords={discoveredWords}
            corpusSentences={allCorpusSentences}
            masteryMap={progress.mastery || {}}
            courseWords={allUniqueWordsArray}
            showTraditional={Boolean(progress.showTraditional)}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
          />
        )}

        {activeModal?.type === 'hsk_mock_exam' && (
          <HskMockExamModal
            words={activeModal.words || discoveredWords}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordSkillEvent={handleRecordSkillEvent}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(
              practicedWords: any[],
              totalXp = 40,
              totalCorrect = 12,
              failedWordKeys: string[] = []
            ) =>
              handleCompleteStageSession({
                stageId: null,
                wordsPracticed: Array.isArray(practicedWords) ? practicedWords : [],
                xpEarned: totalXp,
                maxCombo: totalCorrect,
                completedModeKeys: ['hsk_mock_exam'],
                failedWordKeys,
                sessionStartedAt: modalOpenedAtRef.current
              })
            }
          />
        )}

        {activeModal?.type === 'numbers_time_lab' && (
          <NumbersTimeLabModal
            words={activeModal.words || discoveredWords}
            courseWords={allUniqueWordsArray}
            progress={progress}
            isSlowMode={progress.isSlowMode}
            onSetSlowMode={handleSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onRecordStudySeconds={handleRecordStudySeconds}
            onClose={() => setActiveModal(null)}
            onComplete={(practicedWords: any[], totalXp = 25, maxCombo = 1) =>
              handleCompleteStageSession({
                stageId: null,
                wordsPracticed: Array.isArray(practicedWords) ? practicedWords : [],
                xpEarned: totalXp,
                maxCombo,
                completedModeKeys: ['numbers_time_lab'],
                sessionStartedAt: modalOpenedAtRef.current
              })
            }
          />
        )}

        {isModesGuideOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-end sm:items-center justify-center p-3"
            onClick={() => setIsModesGuideOpen(false)}
          >
            <div
              className="w-full max-w-md max-h-[86vh] overflow-y-auto rounded-3xl bg-slate-900 border-2 border-amber-500/70 p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <StudyModesHub
                {...studyModesHubProps}
                isModal={true}
                onClose={() => setIsModesGuideOpen(false)}
              />
            </div>
          </div>
        )}

        {isShadowingOpen && (
          <ShadowingAudioModal
            isOpen={isShadowingOpen}
            onClose={() => setIsShadowingOpen(false)}
            enrichedUnlockedWords={enrichedDiscoveredWords}
            activeLessonWords={activeWords}
            srsSchedule={progress.srsData || (progress as any).srsSchedule || {}}
            progress={progress}
            speechRate={NORMAL_SPEECH_RATE}
            selectedVoiceURI={getGlobalPreferredVoiceURI()}
            onRecordStudySeconds={handleRecordStudySeconds}
          />
        )}
        </Suspense>
      </div>
    </div>
    </InspectorPrefsContext.Provider>
  );
}
