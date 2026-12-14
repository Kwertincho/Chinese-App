import { describe, it, expect } from 'vitest';
import {
  extractPrimaryMeaning,
  selectPedagogicalDistractors,
  computeUnlockedWordsPool,
  segmentSentenceIntoRealWords,
  buildSentenceBuilderPuzzle,
  buildClozeExerciseData,
  MIN_REAL_SENTENCES_FOR_CONTEXT_MODES,
  filterWordsWithRealSentenceBuilder,
  filterWordsWithRealCloze,
  migrateProgressState,
  isWordDiscovered,
  getCompletedMapWordHanziSet,
  isWordEligibleForReview,
  getSrsTrackForModality,
  writeWordSrsEntry,
  computeDualSrsBreakdown,
  diagnoseWeakestStudyTarget,
  buildDynamicModalityQueue,
  getWordSkillTelemetry,
  buildBossQuestionsForWords,
  fisherYatesShuffle,
  computePostAnswerAutoAdvanceMs
} from '../utils/mandarinHelpers.js';
import {
  mineCorpusSentences,
  recordRecentlyShownSentence,
  isRecentlyShownSentence
} from '../engine/corpusMiner.js';
import { normalizeLessonDialogueQuestions } from '../components/PracticeAndExamModals.jsx';
import { CURRENT_SCHEMA_VERSION } from '../data/curriculumData.js';

describe('extractPrimaryMeaning', () => {
  it('preserves balanced parentheses when / or ; appear inside', () => {
    expect(extractPrimaryMeaning('you (polite / formal); honorable')).toBe('you (polite / formal)');
  });

  it('auto-balances dangling unclosed parenthesis', () => {
    expect(extractPrimaryMeaning('you (polite')).toBe('you (polite)');
  });
});

describe('selectPedagogicalDistractors', () => {
  const hsk1LessonWords = [
    { id: 'w1', hanzi: '好', pinyin: 'hǎo', meaning: 'good; well' },
    { id: 'w2', hanzi: '大', pinyin: 'dà', meaning: 'big; large' },
    { id: 'w3', hanzi: '小', pinyin: 'xiǎo', meaning: 'small; little' },
    { id: 'w4', hanzi: '水', pinyin: 'shuǐ', meaning: 'water' },
    { id: 'w5', hanzi: '茶', pinyin: 'chá', meaning: 'tea' }
  ];

  const hsk5Words = [
    { id: 'h5_1', hanzi: '矛盾', pinyin: 'máodùn', meaning: 'contradiction' },
    { id: 'h5_2', hanzi: '逻辑', pinyin: 'luóji', meaning: 'logic' },
    { id: 'h5_3', hanzi: '哲学', pinyin: 'zhéxué', meaning: 'philosophy' }
  ];

  it('never selects HSK 4–9 words when same-lesson / same-course / same-HSK-band candidates exist', () => {
    const picked = selectPedagogicalDistractors(hsk1LessonWords[0], 3, {
      discoveredWords: [...hsk5Words, ...hsk1LessonWords],
      lessonWords: hsk1LessonWords,
      sameCourseWords: hsk1LessonWords,
      sameHskBandWords: hsk1LessonWords,
      unlockedWords: [...hsk5Words, ...hsk1LessonWords],
      seed: 1
    });

    expect(picked).toHaveLength(3);
    const pickedHanzi = picked.map((w) => w.hanzi);
    expect(pickedHanzi).not.toContain('矛盾');
    expect(pickedHanzi).not.toContain('逻辑');
    expect(pickedHanzi).not.toContain('哲学');
  });

  it('never returns duplicate hanzi or candidates sharing the target primary English meaning', () => {
    const target = { id: 't1', hanzi: '好', pinyin: 'hǎo', meaning: 'good; fine' };
    const pool = [
      target,
      { id: 'dup_meaning', hanzi: '佳', pinyin: 'jiā', meaning: 'good; excellent' },
      { id: 'dup_hanzi_1', hanzi: '大', pinyin: 'dà', meaning: 'big' },
      { id: 'dup_hanzi_2', hanzi: '大', pinyin: 'dà', meaning: 'big' },
      { id: 'w_small', hanzi: '小', pinyin: 'xiǎo', meaning: 'small' },
      { id: 'w_water', hanzi: '水', pinyin: 'shuǐ', meaning: 'water' },
      { id: 'w_tea', hanzi: '茶', pinyin: 'chá', meaning: 'tea' }
    ];

    const picked = selectPedagogicalDistractors(target, 3, {
      lessonWords: pool,
      sameCourseWords: pool,
      sameHskBandWords: pool,
      seed: 0
    });

    expect(picked).toHaveLength(3);
    const hanziSet = new Set(picked.map((w) => w.hanzi));
    expect(hanziSet.size).toBe(3);
    expect(hanziSet.has('好')).toBe(false);
    expect(hanziSet.has('佳')).toBe(false);
  });
});

describe('computeUnlockedWordsPool', () => {
  it('does not unlock unstarted HSK 2–4 lessons via shared mastered 好 and preserves the HSK 1 entry', () => {
    const hsk1Course = {
      id: 'course_hsk_1',
      courseName: 'HSK 1',
      lessons: [
        {
          id: 'hsk1_l1',
          title: 'Lesson 1',
          words: [
            { id: 'hsk1_hao', hanzi: '好', pinyin: 'hǎo', meaning: 'good (HSK 1)' },
            { id: 'hsk1_ni', hanzi: '你', pinyin: 'nǐ', meaning: 'you' }
          ]
        }
      ]
    };

    const hsk4Course = {
      id: 'course_hsk_4',
      courseName: 'HSK 4',
      lessons: [
        {
          id: 'hsk4_l1',
          title: 'Lesson 1',
          words: [
            { id: 'hsk4_hao', hanzi: '好', pinyin: 'hào', meaning: 'to be fond of (HSK 4)' },
            { id: 'hsk4_secret', hanzi: '经济', pinyin: 'jīngjì', meaning: 'economy' }
          ]
        }
      ]
    };

    const progress = {
      mastery: { 好: 3, hsk1_hao: 3 },
      lessonProgress: {
        course_hsk_1__hsk1_l1: {
          unlockedStage: 2,
          completedStages: [1],
          nodeLevels: { '1': 1 }
        }
      }
    };

    const { unlockedWords } = computeUnlockedWordsPool(
      [hsk4Course, hsk1Course],
      hsk1Course,
      hsk1Course.lessons[0],
      progress
    );

    const hanziList = unlockedWords.map((w) => w.hanzi);
    expect(hanziList).toContain('好');
    expect(hanziList).not.toContain('经济');

    const haoEntry = unlockedWords.find((w) => w.hanzi === '好');
    expect(haoEntry?.meaning).toBe('good (HSK 1)');
    expect(haoEntry?.pinyin).toBe('hǎo');
  });
});

describe('segmentSentenceIntoRealWords & buildSentenceBuilderPuzzle', () => {
  it('keeps multi-character known words (医生, 症状, 了解, 老师, 学生) intact without splitting into halves', () => {
    const knownWords = [
      { hanzi: '医生', pinyin: 'yīshēng', meaning: 'doctor' },
      { hanzi: '了解', pinyin: 'liǎojiě', meaning: 'to understand' },
      { hanzi: '症状', pinyin: 'zhèngzhuàng', meaning: 'symptom' },
      { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
      { hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' }
    ];

    const medTokens = segmentSentenceIntoRealWords('医生了解症状', '症状', knownWords);
    expect(medTokens).toEqual(['医生', '了解', '症状']);

    const schoolTokens = segmentSentenceIntoRealWords('老师了解学生', '学生', knownWords);
    expect(schoolTokens).toEqual(['老师', '了解', '学生']);

    const puzzle = buildSentenceBuilderPuzzle(
      {
        hanzi: '症状',
        pinyin: 'zhèngzhuàng',
        meaning: 'symptom',
        exampleHanzi: '医生了解症状。',
        exampleEnglish: 'The doctor understands the symptoms.'
      },
      knownWords
    );
    const puzzleOrder = Array.isArray(puzzle.correctTokens) ? puzzle.correctTokens : [];
    expect(puzzleOrder).toContain('医生');
    expect(puzzleOrder).toContain('了解');
    expect(puzzleOrder).toContain('症状');
  });
});

describe('migrateProgressState & isWordDiscovered', () => {
  it('preserves mastery, SRS, and tonePairStats from legacy state, clamps reviewSessionSize, stamps CURRENT_SCHEMA_VERSION, and recognizes knownWords', () => {
    const legacyState = {
      xp: 420,
      streak: 5,
      reviewSessionSize: 99,
      mastery: { 你好: 6, 谢谢: 4 },
      srsData: {
        你好: {
          lastReviewedAt: 1700000000000,
          nextDueAt: 1700500000000,
          intervalDays: 5,
          easeFactor: 2.3,
          lapseCount: 0,
          isLeech: false
        }
      },
      tonePairStats: { '3-3': { correct: 8, total: 10 } },
      knownWords: { 朋友: { markedAt: 1700000000000, prevMastery: 0 } },
      lessonProgress: {
        course_default_unit1__lesson_unit_1: {
          unlockedStage: 2,
          completedStages: [1]
        }
      }
    };

    const migrated = migrateProgressState(legacyState);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.reviewSessionSize).toBe(10);
    expect(migrated.mastery).toEqual({ 你好: 6, 谢谢: 4 });
    expect(migrated.srsData['你好']?.intervalDays).toBe(5);
    expect(migrated.tonePairStats).toEqual({ '3-3': { correct: 8, total: 10 } });
    expect(migrated.lessonProgress.course_default_unit1__lesson_unit_1.nodeLevels['1']).toBe(3);

    // Valid reviewSessionSize values (5, 10, 20) are preserved
    expect(migrateProgressState({ reviewSessionSize: 5 }).reviewSessionSize).toBe(5);
    expect(migrateProgressState({ reviewSessionSize: 20 }).reviewSessionSize).toBe(20);
    expect(migrateProgressState({ reviewSessionSize: 'invalid' }).reviewSessionSize).toBe(10);

    // isWordDiscovered returns true for manually marked knownWords even with mastery 0 and no SRS
    const knownOnlyProgress = {
      mastery: {},
      srsData: {},
      skillTelemetry: {},
      knownWords: { 朋友: { markedAt: Date.now(), prevMastery: 0 } }
    };
    expect(isWordDiscovered({ id: 'w_py', hanzi: '朋友' }, knownOnlyProgress)).toBe(true);
    expect(isWordDiscovered({ id: 'w_unseen', hanzi: '水' }, knownOnlyProgress)).toBe(false);
  });

  it('migrates v2 flat SRS entries into v3 dual-track with receptive populated, productive null, and zero fake overdue productive reviews', () => {
    const now = 1700000000000;
    const v2State = {
      schemaVersion: 2,
      mastery: { 谢谢: 4, 再见: 5 },
      srsData: {
        谢谢: {
          lastReviewedAt: now - 5 * 86400000,
          nextDueAt: now - 86400000, // overdue receptive
          intervalDays: 4,
          easeFactor: 2.3,
          lapseCount: 0,
          isLeech: false
        },
        再见: {
          lastReviewedAt: now - 86400000,
          nextDueAt: now + 5 * 86400000, // not due
          intervalDays: 6,
          easeFactor: 2.5,
          lapseCount: 0,
          isLeech: false
        }
      }
    };

    const migrated = migrateProgressState(v2State);
    expect(migrated.schemaVersion).toBe(3);
    expect(CURRENT_SCHEMA_VERSION).toBe(3);

    const xieEntry = migrated.srsData['谢谢'];
    expect(xieEntry.receptive).toBeTruthy();
    expect(xieEntry.receptive.intervalDays).toBe(4);
    expect(xieEntry.receptive.nextDueAt).toBe(now - 86400000);
    expect(xieEntry.productive).toBeNull();
    expect(xieEntry.nextDueAt).toBe(now - 86400000);

    const breakdown = computeDualSrsBreakdown(
      [
        { id: 'w_xie', hanzi: '谢谢' },
        { id: 'w_zai', hanzi: '再见' }
      ],
      migrated.srsData,
      now
    );
    expect(breakdown.dueReceptive).toBe(1);
    expect(breakdown.dueProductive).toBe(0);
    expect(breakdown.dueTotal).toBe(1);
  });
});

describe('Dual-Track SRS (writeWordSrsEntry & getSrsTrackForModality)', () => {
  it('classifies productive vs receptive modalities accurately', () => {
    expect(getSrsTrackForModality('writing')).toBe('productive');
    expect(getSrsTrackForModality('dictation')).toBe('productive');
    expect(getSrsTrackForModality('reverse_meaning_mc')).toBe('productive');
    expect(getSrsTrackForModality('sentence_builder')).toBe('productive');
    expect(getSrsTrackForModality('translation_prod')).toBe('productive');
    expect(getSrsTrackForModality('recognition')).toBe('receptive');
    expect(getSrsTrackForModality('listening')).toBe('receptive');
    expect(getSrsTrackForModality('cloze')).toBe('receptive');
  });

  it('keeps receptive and productive tracks isolated and syncs top-level nextDueAt to earliest track', () => {
    const now = 1700000000000;
    const word = { id: 'w_xue', hanzi: '学习', pinyin: 'xuéxí', meaning: 'to study' };
    const srsMap = {};

    // Initialize both tracks via passes
    writeWordSrsEntry(srsMap, word, 5, now, 1.0, 'pass', 'recognition');
    expect(srsMap['学习'].receptive).toBeTruthy();
    expect(srsMap['学习'].productive).toBeNull();
    const recSnapshot = { ...srsMap['学习'].receptive };

    writeWordSrsEntry(srsMap, word, 5, now + 1000, 1.0, 'pass', 'writing');
    expect(srsMap['学习'].productive).toBeTruthy();
    // Updating productive must NOT mutate receptive
    expect(srsMap['学习'].receptive).toEqual(recSnapshot);

    const prodSnapshot = { ...srsMap['学习'].productive };
    // Updating receptive must NOT mutate productive
    writeWordSrsEntry(srsMap, word, 6, now + 2000, 1.0, 'pass', 'listening');
    expect(srsMap['学习'].productive).toEqual(prodSnapshot);
    const strongRec = { ...srsMap['学习'].receptive };
    expect(strongRec.intervalDays).toBeGreaterThan(recSnapshot.intervalDays);

    // Failing productive must NOT reset receptive stability/ease/interval
    writeWordSrsEntry(srsMap, word, 6, now + 3000, 1.0, 'fail', 'writing');
    expect(srsMap['学习'].receptive).toEqual(strongRec);
    expect(srsMap['学习'].productive.lapseCount).toBe(1);
    expect(srsMap['学习'].productive.nextDueAt).toBeLessThan(strongRec.nextDueAt);

    // Top-level summary stays synced to the earlier due track
    expect(srsMap['学习'].nextDueAt).toBe(
      Math.min(srsMap['学习'].receptive.nextDueAt, srsMap['学习'].productive.nextDueAt)
    );
    expect(srsMap['学习'].lapseCount).toBe(1);
  });
});

describe('diagnoseWeakestStudyTarget', () => {
  const now = 1700000000000;
  const studied6 = [
    { id: 'w1', hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' }, // 3-1
    { id: 'w2', hanzi: '每天', pinyin: 'měitiān', meaning: 'every day' }, // 3-1
    { id: 'w3', hanzi: '你好', pinyin: 'nǐhǎo', meaning: 'hello' }, // 3-3
    { id: 'w4', hanzi: '谢谢', pinyin: 'xièxie', meaning: 'thanks' }, // 4-5
    { id: 'w5', hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' }, // 2-5
    { id: 'w6', hanzi: '医生', pinyin: 'yīshēng', meaning: 'doctor' } // 1-1
  ];

  const unstudiedWord = { id: 'w_unseen', hanzi: '哲学', pinyin: 'zhéxué', meaning: 'philosophy' };

  it('prioritizes stubborn leeches (>= 2) strictly within discoveredWords and ignores unstudied leeches', () => {
    const srsMap = {
      老师: { isLeech: true, lapseCount: 4, easeFactor: 1.4, nextDueAt: now - 1000 },
      每天: { isLeech: true, lapseCount: 3, easeFactor: 1.5, nextDueAt: now - 1000 },
      哲学: { isLeech: true, lapseCount: 9, easeFactor: 1.3, nextDueAt: now - 1000 }
    };

    const diag = diagnoseWeakestStudyTarget({
      discoveredWords: studied6,
      srsMap,
      tonePairStats: { '3-1': { correct: 1, total: 5 } },
      nowMs: now
    });

    expect(diag.targetType).toBe('leeches');
    expect(diag.actionKey).toBe('leech_remediation');
    expect(diag.words.map((w) => w.hanzi)).toEqual(['老师', '每天']);
    expect(diag.words.map((w) => w.hanzi)).not.toContain(unstudiedWord.hanzi);
  });

  it('prioritizes weak tone pair (< 72% across >= 3 tries with >= 2 studied disyllabic words) when < 2 leeches exist', () => {
    const diag = diagnoseWeakestStudyTarget({
      discoveredWords: studied6,
      srsMap: {},
      tonePairStats: {
        '3-1': { correct: 2, total: 5 }, // 40% acc, 2 studied disyllabic words (老师, 每天)
        '1-1': { correct: 0, total: 5 } // 0% acc, but only 1 studied word (医生) -> must be skipped
      },
      nowMs: now
    });

    expect(diag.targetType).toBe('tone_pair');
    expect(diag.pairKey).toBe('3-1');
    expect(diag.actionKey).toBe('tone_pair_drill');
    expect(diag.words.map((w) => w.hanzi)).toEqual(['老师', '每天']);
  });

  it('prioritizes productive backlog (>= 3 and >= dueReceptive) and never recommends locked higher-HSK modalities when studiedWords < 12', () => {
    const srsMap = {};
    [studied6[0], studied6[1], studied6[2]].forEach((w) => {
      srsMap[w.hanzi] = {
        receptive: {
          lastReviewedAt: now - 86400000,
          nextDueAt: now + 5 * 86400000,
          intervalDays: 5,
          easeFactor: 2.5,
          lapseCount: 0,
          isLeech: false
        },
        productive: {
          lastReviewedAt: now - 3 * 86400000,
          nextDueAt: now - 3600000,
          intervalDays: 1,
          easeFactor: 2.0,
          lapseCount: 0,
          isLeech: false
        },
        nextDueAt: now - 3600000,
        easeFactor: 2.0,
        lapseCount: 0,
        isLeech: false
      };
    });

    const diag = diagnoseWeakestStudyTarget({
      discoveredWords: studied6,
      srsMap,
      generativeReadiness: {
        open_cloze: { unlocked: true },
        contextual_writing: { unlocked: true },
        translation_prod: { unlocked: true }
      },
      nowMs: now
    });

    expect(diag.targetType).toBe('productive_srs');
    expect(diag.actionKey).toBe('productive_review');
    expect(diag.words).toHaveLength(3);
    expect(diag.modalities).not.toContain('sentence_builder');
    expect(diag.modalities).not.toContain('open_cloze');
    expect(diag.modalities).not.toContain('contextual_writing');
  });

  it('never recommends locked higher-HSK telemetry modalities when discoveredWords.length < 12', () => {
    const diag = diagnoseWeakestStudyTarget({
      discoveredWords: studied6, // length 6 < 12
      srsMap: {},
      skillTelemetry: {
        老师: {
          sentence_builder: { mistakes: 8, completions: 1 },
          translation_prod: { mistakes: 9, completions: 0 },
          open_cloze: { mistakes: 7, completions: 0 },
          writing: { mistakes: 3, completions: 3 } // 50% across 6 tries, unlocked
        }
      },
      generativeReadiness: {
        translation_prod: { unlocked: true },
        open_cloze: { unlocked: true }
      },
      nowMs: now
    });

    expect(diag.targetType).toBe('weak_modality');
    expect(diag.modalityKey).toBe('writing');
    expect(['sentence_builder', 'translation_prod', 'open_cloze', 'contextual_writing']).not.toContain(
      diag.modalityKey
    );
  });
});

describe('normalizeLessonDialogueQuestions isCorrect preservation & deterministic shuffle', () => {
  it('maps opt.isCorrect === true accurately at positions 0, 1, and 2 after deterministic shuffling', () => {
    const rawQuestions = [
      {
        id: 'q_pos_0',
        question: 'What does speaker A order?',
        options: [
          { text: 'Green tea', isCorrect: true },
          { text: 'Black coffee', isCorrect: false },
          { text: 'Cold water', isCorrect: false }
        ]
      },
      {
        id: 'q_pos_1',
        question: 'Where are they meeting?',
        options: [
          { text: 'At the hospital', isCorrect: false },
          { text: 'At the school library', isCorrect: true },
          { text: 'At the train station', isCorrect: false }
        ]
      },
      {
        id: 'q_pos_2',
        question: 'When does class start?',
        options: [
          { text: '7:00 AM', isCorrect: false },
          { text: '8:00 AM', isCorrect: false },
          { text: '9:30 AM', isCorrect: true }
        ]
      }
    ];

    const normalizedA = normalizeLessonDialogueQuestions(rawQuestions, 'test_dlg');
    const normalizedB = normalizeLessonDialogueQuestions(rawQuestions, 'test_dlg');

    expect(normalizedA).toHaveLength(3);
    expect(normalizedA[0].options[normalizedA[0].correctIndex]).toBe('Green tea');
    expect(normalizedA[1].options[normalizedA[1].correctIndex]).toBe('At the school library');
    expect(normalizedA[2].options[normalizedA[2].correctIndex]).toBe('9:30 AM');

    // Deterministic order across repeated calls
    expect(normalizedA.map((q) => q.options)).toEqual(normalizedB.map((q) => q.options));
    expect(normalizedA.map((q) => q.correctIndex)).toEqual(normalizedB.map((q) => q.correctIndex));
  });
});

describe('buildDynamicModalityQueue session cap & getWordSkillTelemetry completeness', () => {
  const sample12Words = [
    { id: 'w1', hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
    { id: 'w2', hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
    { id: 'w3', hanzi: '他', pinyin: 'tā', meaning: 'he' },
    { id: 'w4', hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
    { id: 'w5', hanzi: '是', pinyin: 'shì', meaning: 'to be' },
    { id: 'w6', hanzi: '茶', pinyin: 'chá', meaning: 'tea' },
    { id: 'w7', hanzi: '水', pinyin: 'shuǐ', meaning: 'water' },
    { id: 'w8', hanzi: '书', pinyin: 'shū', meaning: 'book' },
    { id: 'w9', hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
    { id: 'w10', hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
    { id: 'w11', hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
    { id: 'w12', hanzi: '中国', pinyin: 'zhōngguó', meaning: 'China' }
  ];

  it('respects explicit maxSteps (5, 10, 20) without doubling the session length', () => {
    const q5 = buildDynamicModalityQueue(
      sample12Words.slice(0, 5),
      ['listening', 'cloze', 'sentence_builder'],
      'Review 5',
      0,
      [],
      0,
      sample12Words,
      undefined,
      { maxSteps: 5 }
    );
    expect(q5.length).toBeLessThanOrEqual(5);
    expect(q5.length).toBe(5);

    const q10 = buildDynamicModalityQueue(
      sample12Words.slice(0, 10),
      ['listening', 'cloze', 'sentence_builder'],
      'Review 10',
      0,
      [],
      0,
      sample12Words,
      undefined,
      { maxSteps: 10 }
    );
    expect(q10.length).toBeLessThanOrEqual(10);
    expect(q10.length).toBe(10);

    const q20 = buildDynamicModalityQueue(
      sample12Words,
      ['listening', 'cloze', 'sentence_builder'],
      'Review 20',
      0,
      [],
      0,
      sample12Words,
      undefined,
      { maxSteps: 20 }
    );
    expect(q20.length).toBeLessThanOrEqual(20);
  });

  it('exposes meaning_mc, reverse_meaning_mc, and dictation keys in getWordSkillTelemetry', () => {
    const telemetry = getWordSkillTelemetry(
      {
        朋友: {
          meaning_mc: { mistakes: 2, completions: 5 },
          reverse_meaning_mc: { mistakes: 1, completions: 3 },
          dictation: { mistakes: 4, completions: 2 }
        }
      },
      { id: 'w11', hanzi: '朋友' }
    );

    expect(telemetry.meaning_mc).toEqual({ mistakes: 2, completions: 5 });
    expect(telemetry.reverse_meaning_mc).toEqual({ mistakes: 1, completions: 3 });
    expect(telemetry.dictation).toEqual({ mistakes: 4, completions: 2 });

    const emptyTelemetry = getWordSkillTelemetry({}, { id: 'w1', hanzi: '我' });
    expect(emptyTelemetry.meaning_mc).toEqual({ mistakes: 0, completions: 0 });
    expect(emptyTelemetry.reverse_meaning_mc).toEqual({ mistakes: 0, completions: 0 });
    expect(emptyTelemetry.dictation).toEqual({ mistakes: 0, completions: 0 });
  });
});

describe('getCompletedMapWordHanziSet & isWordEligibleForReview', () => {
  const lesson2Words = [
    // Group 1 (Stage 1..5)
    { id: 'l2_1', hanzi: '请问', pinyin: 'qǐngwèn', meaning: 'excuse me; may I ask' },
    { id: 'l2_2', hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
    { id: 'l2_3', hanzi: '叫', pinyin: 'jiào', meaning: 'to be called' },
    // Group 2 (locked)
    { id: 'l2_4', hanzi: '很', pinyin: 'hěn', meaning: 'very' },
    { id: 'l2_5', hanzi: '没事', pinyin: 'méishì', meaning: 'it is nothing' },
    { id: 'l2_6', hanzi: '高兴', pinyin: 'gāoxìng', meaning: 'happy; glad' },
    // Group 3 (locked)
    { id: 'l2_7', hanzi: '不', pinyin: 'bù', meaning: 'not; no' },
    { id: 'l2_8', hanzi: '客气', pinyin: 'kèqi', meaning: 'polite' },
    { id: 'l2_9', hanzi: '对不起', pinyin: 'duìbuqǐ', meaning: 'sorry' },
    // Group 4 (locked)
    { id: 'l2_10', hanzi: '谢谢', pinyin: 'xièxie', meaning: 'thank you' },
    { id: 'l2_11', hanzi: '再见', pinyin: 'zàijiàn', meaning: 'goodbye' },
    { id: 'l2_12', hanzi: '名字', pinyin: 'míngzi', meaning: 'name' },
    // Group 5 (locked)
    { id: 'l2_13', hanzi: '认识', pinyin: 'rènshi', meaning: 'to know; recognize' },
    { id: 'l2_14', hanzi: '什么', pinyin: 'shénme', meaning: 'what' },
    { id: 'l2_15', hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' }
  ];

  const courses = [
    {
      id: 'course_hsk1',
      title: 'HSK 1',
      lessons: [{ id: 'lesson_2', title: 'Lesson 2', words: lesson2Words }]
    }
  ];

  it('collects only completed Map stage group words and excludes unreached groups even with stale SRS or telemetry', () => {
    const progress = {
      lessonProgress: {
        course_hsk1__lesson_2: {
          unlockedStage: 2,
          completedStages: [],
          nodeLevels: { '1': 1 }
        }
      },
      mastery: {
        请问: 2,
        你: 1,
        叫: 0, // dropped to 0 but has recorded mistakes below
        很: 1, // stale mastery on locked Group 2 word
        不: 2
      },
      skillTelemetry: {
        叫: { meaning_mc: { mistakes: 2, completions: 0 } },
        没事: { recognition: { mistakes: 1, completions: 1 } } // stale telemetry on locked Group 2 word
      },
      srsData: {
        高兴: { lastReviewedAt: Date.now() - 3600_000, intervalDays: 1, easeFactor: 2.5 }, // stale SRS on locked Group 2 word
        不: { lastReviewedAt: Date.now() - 3600_000, intervalDays: 2, easeFactor: 2.3 }
      },
      knownWords: {}
    };

    const completedSet = getCompletedMapWordHanziSet(courses, progress);
    expect(Array.from(completedSet).sort()).toEqual(['你', '叫', '请问'].sort());

    // Group 1 words are eligible (including '叫' at mastery 0 with recorded mistakes)
    expect(isWordEligibleForReview(lesson2Words[0], progress, completedSet)).toBe(true);
    expect(isWordEligibleForReview(lesson2Words[1], progress, completedSet)).toBe(true);
    expect(isWordEligibleForReview(lesson2Words[2], progress, completedSet)).toBe(true);

    // Unreached Groups 2–5 words are strictly excluded despite stale mastery/SRS/telemetry
    expect(isWordEligibleForReview(lesson2Words[3], progress, completedSet)).toBe(false); // 很
    expect(isWordEligibleForReview(lesson2Words[4], progress, completedSet)).toBe(false); // 没事
    expect(isWordEligibleForReview(lesson2Words[5], progress, completedSet)).toBe(false); // 高兴
    expect(isWordEligibleForReview(lesson2Words[6], progress, completedSet)).toBe(false); // 不
  });

  it('keeps explicitly marked knownWords and practiced custom deck words eligible while excluding unpracticed custom deck words', () => {
    const progress = {
      lessonProgress: {
        course_hsk1__lesson_2: {
          unlockedStage: 2,
          completedStages: [],
          nodeLevels: { '1': 1 }
        }
      },
      mastery: {
        请问: 1,
        咖啡: 1
      },
      knownWords: {
        高兴: true
      }
    };

    const completedSet = getCompletedMapWordHanziSet(courses, progress);
    const customDeckSet = new Set(['咖啡', '抹茶']);

    // Explicitly marked knownWord remains eligible even though Group 2 is locked
    expect(isWordEligibleForReview(lesson2Words[5], progress, completedSet, customDeckSet)).toBe(
      true
    );

    // Practiced custom deck word (mastery >= 1) is eligible
    expect(
      isWordEligibleForReview({ id: 'cd_1', hanzi: '咖啡' }, progress, completedSet, customDeckSet)
    ).toBe(true);

    // Unpracticed custom deck word (no study history) is NOT eligible
    expect(
      isWordEligibleForReview({ id: 'cd_2', hanzi: '抹茶' }, progress, completedSet, customDeckSet)
    ).toBe(false);
  });

  it('preserves legacy mastery fallback when no lessonProgress exists yet', () => {
    const legacyProgress = {
      lessonProgress: {},
      mastery: { 请问: 2 }
    };
    const emptyCompleted = getCompletedMapWordHanziSet(courses, legacyProgress);
    expect(emptyCompleted.size).toBe(0);
    expect(isWordEligibleForReview(lesson2Words[0], legacyProgress, emptyCompleted)).toBe(true);
    expect(isWordEligibleForReview(lesson2Words[3], legacyProgress, emptyCompleted)).toBe(false);
  });
});

describe('Real-sentence gating (no synthetic 我学习/这是 placeholders)', () => {
  const limitedGreetingPool = [
    {
      id: 'g1',
      hanzi: '你好',
      pinyin: 'nǐhǎo',
      meaning: 'hello',
      example: '早上好，你好吗？ — Good morning, how are you?'
    },
    {
      id: 'g2',
      hanzi: '老师',
      pinyin: 'lǎoshī',
      meaning: 'teacher',
      example: '王老师在教室上课。 — Teacher Wang is teaching in the classroom.'
    },
    {
      id: 'g3',
      hanzi: '学生',
      pinyin: 'xuésheng',
      meaning: 'student',
      example: '图书馆里有很多学生。 — There are many students in the library.'
    },
    {
      id: 'g4',
      hanzi: '再见',
      pinyin: 'zàijiàn',
      meaning: 'goodbye',
      example: '明天下午再见！ — See you tomorrow afternoon!'
    }
  ];

  it('buildSentenceBuilderPuzzle returns null instead of synthesizing 我学习... when no real i+0 sentence exists', () => {
    const puzzle = buildSentenceBuilderPuzzle(limitedGreetingPool[0], limitedGreetingPool);
    expect(puzzle).toBeNull();
    expect(filterWordsWithRealSentenceBuilder(limitedGreetingPool)).toHaveLength(0);
  });

  it('buildClozeExerciseData returns null when no real sentence exists and returns natural i+0 sentence when one exists', () => {
    // No real readable sentence for 你好 in limitedGreetingPool
    const missingCloze = buildClozeExerciseData(
      limitedGreetingPool[0],
      limitedGreetingPool,
      0,
      0,
      { discoveredWords: limitedGreetingPool }
    );
    expect(missingCloze).toBeNull();
    expect(
      filterWordsWithRealCloze(limitedGreetingPool, { discoveredWords: limitedGreetingPool })
    ).toHaveLength(0);

    // Real i+0 corpus sentence exists when [请问, 你, 叫, 什么, 名字] are studied
    const namePool = [
      { id: 'n1', hanzi: '请问', pinyin: 'qǐngwèn', meaning: 'excuse me; may I ask' },
      { id: 'n2', hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
      { id: 'n3', hanzi: '叫', pinyin: 'jiào', meaning: 'to be called' },
      { id: 'n4', hanzi: '什么', pinyin: 'shénme', meaning: 'what' },
      { id: 'n5', hanzi: '名字', pinyin: 'míngzi', meaning: 'name' }
    ];
    const realCloze = buildClozeExerciseData(namePool[4], namePool, 0, 0, {
      discoveredWords: namePool
    });
    expect(realCloze).not.toBeNull();
    expect(realCloze.blankSentence).toBe('请问，你叫什么[ ___ ]？');
    expect(realCloze.mandarinSentence).toBe('请问，你叫什么名字？');
    expect(realCloze.mandarinSentence).not.toContain('这是');
    expect(realCloze.mandarinSentence).not.toContain('我学习');
    expect(realCloze.englishSentence).not.toContain('This is "');
    expect(realCloze.englishSentence).not.toContain('I study "');
  });

  it('buildDynamicModalityQueue never emits sentence_builder or cloze for words without real sentences', () => {
    expect(MIN_REAL_SENTENCES_FOR_CONTEXT_MODES).toBe(4);

    const queueRun1 = buildDynamicModalityQueue(
      limitedGreetingPool,
      ['sentence_builder', 'cloze', 'listening'],
      'Context Mix',
      2,
      limitedGreetingPool.slice(0, 2),
      0,
      limitedGreetingPool
    );
    expect(queueRun1.length).toBeGreaterThan(0);
    expect(
      queueRun1.some((step) => step.modality === 'sentence_builder' || step.modality === 'cloze')
    ).toBe(false);

    const queueRun3 = buildDynamicModalityQueue(
      limitedGreetingPool,
      ['meaning_mc', 'cloze', 'sentence_builder'],
      'MAX Trial',
      2,
      limitedGreetingPool.slice(0, 2),
      2,
      limitedGreetingPool
    );
    expect(queueRun3.length).toBeGreaterThan(0);
    expect(
      queueRun3.some((step) => step.modality === 'sentence_builder' || step.modality === 'cloze')
    ).toBe(false);
  });
});

describe('anti-repetition, current-lesson priority & boss coverage', () => {
  const currentLessonWords = [
    { id: 'c1', hanzi: '水果', pinyin: 'shuǐguǒ', meaning: 'fruit' },
    { id: 'c2', hanzi: '苹果', pinyin: 'píngguǒ', meaning: 'apple' },
    { id: 'c3', hanzi: '米饭', pinyin: 'mǐfàn', meaning: 'cooked rice' },
    { id: 'c4', hanzi: '喝茶', pinyin: 'hēchá', meaning: 'drink tea' },
    { id: 'c5', hanzi: '杯子', pinyin: 'bēizi', meaning: 'cup; glass' },
    { id: 'c6', hanzi: '桌子', pinyin: 'zhuōzi', meaning: 'table; desk' },
    { id: 'c7', hanzi: '椅子', pinyin: 'yǐzi', meaning: 'chair' },
    { id: 'c8', hanzi: '菜', pinyin: 'cài', meaning: 'dish; vegetable' }
  ];

  const pastLessonWords = [
    { id: 'p1', hanzi: '你好', pinyin: 'nǐhǎo', meaning: 'hello' },
    { id: 'p2', hanzi: '谢谢', pinyin: 'xièxie', meaning: 'thank you' },
    { id: 'p3', hanzi: '再见', pinyin: 'zàijiàn', meaning: 'goodbye' },
    { id: 'p4', hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
    { id: 'p5', hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
    { id: 'p6', hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' }
  ];

  it('selectPedagogicalDistractors prioritizes currentLessonWords over pastLessonWords and rotates uniformly across the lesson', () => {
    const currentSet = new Set(currentLessonWords.map((w) => w.hanzi));
    const pastSet = new Set(pastLessonWords.map((w) => w.hanzi));
    const target = currentLessonWords[0];
    const seenCurrentDistractors = new Set();
    let recentUsed = [];

    for (let trial = 0; trial < 30; trial++) {
      const picked = selectPedagogicalDistractors(target, 3, {
        currentLessonWords,
        pastLessonWords,
        discoveredWords: [...currentLessonWords, ...pastLessonWords],
        excludeRecentlyUsedHanzi: recentUsed,
        randomize: true,
        targetHskBand: 1
      });
      expect(picked).toHaveLength(3);
      expect(picked.some((w) => w.hanzi === target.hanzi)).toBe(false);

      const fromCurrent = picked.filter((w) => currentSet.has(w.hanzi));
      const fromPast = picked.filter((w) => pastSet.has(w.hanzi));
      // At least 2 of 3 distractors must come from currentLessonWords, at most 1 sporadic past-lesson slot
      expect(fromCurrent.length).toBeGreaterThanOrEqual(2);
      expect(fromPast.length).toBeLessThanOrEqual(1);

      fromCurrent.forEach((w) => seenCurrentDistractors.add(w.hanzi));
      recentUsed = picked.map((w) => w.hanzi);
    }

    // Must rotate across > 3 distinct words from the current lesson instead of locking onto the first 3
    expect(seenCurrentDistractors.size).toBeGreaterThanOrEqual(6);
  });

  it('buildBossQuestionsForWords covers 6 distinct words in Run 1 on a 12-word lesson without repeating the same 3 words twice', () => {
    const twelveWordLesson = [
      { id: 'b1', hanzi: '我', pinyin: 'wǒ', meaning: 'I; me' },
      { id: 'b2', hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
      { id: 'b3', hanzi: '他', pinyin: 'tā', meaning: 'he; him' },
      { id: 'b4', hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
      { id: 'b5', hanzi: '大', pinyin: 'dà', meaning: 'big' },
      { id: 'b6', hanzi: '小', pinyin: 'xiǎo', meaning: 'small' },
      { id: 'b7', hanzi: '水', pinyin: 'shuǐ', meaning: 'water' },
      { id: 'b8', hanzi: '茶', pinyin: 'chá', meaning: 'tea' },
      { id: 'b9', hanzi: '书', pinyin: 'shū', meaning: 'book' },
      { id: 'b10', hanzi: '人', pinyin: 'rén', meaning: 'person' },
      { id: 'b11', hanzi: '猫', pinyin: 'māo', meaning: 'cat' },
      { id: 'b12', hanzi: '狗', pinyin: 'gǒu', meaning: 'dog' }
    ];

    const questions = buildBossQuestionsForWords(twelveWordLesson, {
      nodeLevel: 0,
      pastLessonWords: [],
      targetHskBand: 1
    });

    expect(questions).toHaveLength(6);
    const distinctWordIds = new Set(questions.map((q) => q.wordId));
    expect(distinctWordIds.size).toBe(6);

    // Every question must have 4 unique option texts with exactly one correct answer
    questions.forEach((q) => {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options.map((o) => o.text)).size).toBe(4);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
    });

    // Fisher-Yates returns same element set without mutating input
    const originalIds = twelveWordLesson.map((w) => w.id);
    const shuffled = fisherYatesShuffle(twelveWordLesson);
    expect(shuffled).toHaveLength(12);
    expect(twelveWordLesson.map((w) => w.id)).toEqual(originalIds);
  });

  it('mineCorpusSentences and buildSentenceBuilderPuzzle rotate across multiple distinct i+0 sentences using the recency ring buffer', () => {
    const richHsk1Pool = [
      { id: 'r1', hanzi: '我', pinyin: 'wǒ', meaning: 'I; me' },
      { id: 'r2', hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
      { id: 'r3', hanzi: '他', pinyin: 'tā', meaning: 'he' },
      { id: 'r4', hanzi: '她', pinyin: 'tā', meaning: 'she' },
      { id: 'r5', hanzi: '是', pinyin: 'shì', meaning: 'to be' },
      { id: 'r6', hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
      { id: 'r7', hanzi: '很', pinyin: 'hěn', meaning: 'very' },
      { id: 'r8', hanzi: '不', pinyin: 'bù', meaning: 'not' },
      { id: 'r9', hanzi: '的', pinyin: 'de', meaning: 'possessive particle' },
      { id: 'r10', hanzi: '了', pinyin: 'le', meaning: 'aspect particle' },
      { id: 'r11', hanzi: '吗', pinyin: 'ma', meaning: 'question particle' },
      { id: 'r12', hanzi: '在', pinyin: 'zài', meaning: 'at; in' },
      { id: 'r13', hanzi: '去', pinyin: 'qù', meaning: 'to go' },
      { id: 'r14', hanzi: '来', pinyin: 'lái', meaning: 'to come' },
      { id: 'r15', hanzi: '吃', pinyin: 'chī', meaning: 'to eat' },
      { id: 'r16', hanzi: '喝', pinyin: 'hē', meaning: 'to drink' },
      { id: 'r17', hanzi: '水', pinyin: 'shuǐ', meaning: 'water' },
      { id: 'r18', hanzi: '茶', pinyin: 'chá', meaning: 'tea' },
      { id: 'r19', hanzi: '中国', pinyin: 'zhōngguó', meaning: 'China' },
      { id: 'r20', hanzi: '北京', pinyin: 'běijīng', meaning: 'Beijing' },
      { id: 'r21', hanzi: '汉语', pinyin: 'hànyǔ', meaning: 'Mandarin Chinese' },
      { id: 'r22', hanzi: '学习', pinyin: 'xuéxí', meaning: 'to study' },
      { id: 'r23', hanzi: '喜欢', pinyin: 'xǐhuan', meaning: 'to like' },
      { id: 'r24', hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
      { id: 'r25', hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
      { id: 'r26', hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
      { id: 'r27', hanzi: '学校', pinyin: 'xuéxiào', meaning: 'school' },
      { id: 'r28', hanzi: '明天', pinyin: 'míngtiān', meaning: 'tomorrow' },
      { id: 'r29', hanzi: '今天', pinyin: 'jīntiān', meaning: 'today' },
      { id: 'r30', hanzi: '叫', pinyin: 'jiào', meaning: 'to be called' },
      { id: 'r31', hanzi: '什么', pinyin: 'shénme', meaning: 'what' },
      { id: 'r32', hanzi: '名字', pinyin: 'míngzi', meaning: 'name' },
      { id: 'r33', hanzi: '请问', pinyin: 'qǐngwèn', meaning: 'excuse me' },
      { id: 'r34', hanzi: '天气', pinyin: 'tiānqì', meaning: 'weather' },
      { id: 'r35', hanzi: '冷', pinyin: 'lěng', meaning: 'cold' },
      { id: 'r36', hanzi: '热', pinyin: 'rè', meaning: 'hot' },
      { id: 'r37', hanzi: '想', pinyin: 'xiǎng', meaning: 'to want' },
      { id: 'r38', hanzi: '看', pinyin: 'kàn', meaning: 'to look; read' },
      { id: 'r39', hanzi: '书', pinyin: 'shū', meaning: 'book' },
      { id: 'r40', hanzi: '人', pinyin: 'rén', meaning: 'person' }
    ];

    const targetWord = richHsk1Pool[0]; // 我
    const initialMined = mineCorpusSentences(richHsk1Pool, {
      mode: 'i0_only',
      targetWord,
      limit: 8
    });
    expect(initialMined.length).toBeGreaterThanOrEqual(2);

    // Marking the current top sentence as recently shown demotes it below unseen sentences
    const topHanzi = initialMined[0].hanzi;
    recordRecentlyShownSentence(topHanzi);
    expect(isRecentlyShownSentence(topHanzi)).toBe(true);

    const afterRecencyMined = mineCorpusSentences(richHsk1Pool, {
      mode: 'i0_only',
      targetWord,
      limit: 8
    });
    expect(afterRecencyMined[0].hanzi).not.toBe(topHanzi);

    // Calling buildSentenceBuilderPuzzle repeatedly rotates across >= 2 distinct real sentences
    const seenSentences = new Set();
    for (let i = 0; i < 6; i++) {
      const puzzle = buildSentenceBuilderPuzzle(targetWord, richHsk1Pool);
      expect(puzzle).not.toBeNull();
      seenSentences.add(puzzle.targetHanziSentence);
    }
    expect(seenSentences.size).toBeGreaterThanOrEqual(2);
  });
});

describe('computePostAnswerAutoAdvanceMs', () => {
  it('returns 1600ms for a plain correct answer without explanation', () => {
    expect(computePostAnswerAutoAdvanceMs({ isCorrect: true })).toBe(1600);
    expect(
      computePostAnswerAutoAdvanceMs({
        isCorrect: true,
        explanationText: '   ',
        hasSandhiNote: false,
        hasSubstantiveExplanation: false
      })
    ).toBe(1600);
  });

  it('scales to 3600–6000ms for a correct answer with a sandhi note or grammar explanation', () => {
    const withSandhi = computePostAnswerAutoAdvanceMs({
      isCorrect: true,
      hasSandhiNote: true,
      explanationText: 'Tone 3 + Tone 3 shifts the first syllable to Tone 2 in natural speech.'
    });
    expect(withSandhi).toBeGreaterThanOrEqual(3600);
    expect(withSandhi).toBeLessThanOrEqual(6000);

    const withGrammar = computePostAnswerAutoAdvanceMs({
      isCorrect: true,
      hasSubstantiveExplanation: true,
      explanationText: 'Measure word 本 (běn) is used for bound items such as books and magazines.'
    });
    expect(withGrammar).toBeGreaterThanOrEqual(3600);
    expect(withGrammar).toBeLessThanOrEqual(6000);
  });

  it('gives incorrect answers with long diagnostics more time than plain correct answers and caps at 6000ms', () => {
    const plainCorrect = computePostAnswerAutoAdvanceMs({ isCorrect: true });
    const plainWrong = computePostAnswerAutoAdvanceMs({ isCorrect: false });
    expect(plainWrong).toBe(2600);
    expect(plainWrong).toBeGreaterThan(plainCorrect);

    const wrongWithLongDiagnostic = computePostAnswerAutoAdvanceMs({
      isCorrect: false,
      hasSubstantiveExplanation: true,
      explanationText:
        'In Mandarin, time phrases like 明天 (tomorrow) must appear before the verb, and 不 shifts to 2nd tone only before a 4th-tone syllable—never before 1st, 2nd, or 3rd tone syllables.'
    });
    expect(wrongWithLongDiagnostic).toBeGreaterThan(plainCorrect);
    expect(wrongWithLongDiagnostic).toBe(6000);
  });
});




