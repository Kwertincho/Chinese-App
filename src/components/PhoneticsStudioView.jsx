import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  Volume2,
  X,
  Info,
  BookOpen,
  ArrowLeft,
  Headphones,
  Layers,
  Sliders,
  Sparkles,
  CheckCircle2,
  XCircle,
  ChevronRight
} from 'lucide-react';
import {
  MANDARIN_INITIAL_GROUPS,
  MANDARIN_ALLOPHONE_SPOTLIGHTS,
  MANDARIN_FINAL_GROUPS,
  PHONOLOGY_RULE_CATEGORIES,
  MANDARIN_PHONOLOGY_RULES,
  INITIAL_MINIMAL_PAIR_SETS,
  FINAL_AND_ALLOPHONE_DRILL_SETS,
  PHONOLOGY_RULES_QUIZ_ITEMS,
  SANDBOX_INITIALS,
  SANDBOX_FINALS,
  UNIQUE_MANDARIN_SYLLABLE_COUNT,
  QUIZ_ATTESTED_4_TONE_SYLLABLES,
  isValidMandarinSyllable,
  registerCourseWordsForPhonetics,
  resolveSyllableToneHanzi,
  getSampleHanziForTone,
  combineInitialAndFinal
} from '../data/phoneticsData.js';
import { UNIT_1_WORDS } from '../data/curriculumData.js';
import {
  NORMAL_SPEECH_RATE,
  SLOW_SPEECH_RATE,
  soundFX
} from '../audio/soundEngine.js';
import {
  MandarinAudioControls
} from './SharedHudAndAudio.jsx';

export { getSampleHanziForTone, resolveSyllableToneHanzi, isValidMandarinSyllable };

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function MiniChaoCurveSvg({ tone = 1, disabled = false }) {
  const meta =
    tone === 1
      ? { d: 'M 6 6 L 44 6', color: disabled ? '#475569' : '#38bdf8' }
      : tone === 2
      ? { d: 'M 6 21 Q 24 14 44 5', color: disabled ? '#475569' : '#34d399' }
      : tone === 3
      ? { d: 'M 6 14 L 21 23 L 44 7', color: disabled ? '#475569' : '#fbbf24' }
      : { d: 'M 6 5 L 44 23', color: disabled ? '#475569' : '#f43f5e' };

  return (
    <svg width="50" height="26" viewBox="0 0 50 28" className="overflow-visible shrink-0">
      <line x1="4" y1="6" x2="46" y2="6" stroke="#1e293b" strokeWidth="1" />
      <line x1="4" y1="15" x2="46" y2="15" stroke="#1e293b" strokeWidth="1" />
      <line x1="4" y1="23" x2="46" y2="23" stroke="#1e293b" strokeWidth="1" />
      <path
        d={meta.d}
        fill="none"
        stroke={meta.color}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Resolve a representative Initial or Final card's syllable at the active tone (1..4).
 * If the requested tone is a lexical gap for that representative syllable, falls back
 * gracefully to the nearest attested tone of THAT SAME syllable (never silent/ba).
 */
function resolveRepresentativeSyllableTone(initialId, finalId, preferredTone, courseWords) {
  const primary = resolveSyllableToneHanzi(initialId, finalId, preferredTone, courseWords);
  if (primary.isPhonotacticallyValid && !primary.isToneGap && primary.hanzi) {
    return { ...primary, toneUsed: preferredTone };
  }
  if (primary.isPhonotacticallyValid) {
    for (let t = 1; t <= 4; t++) {
      const candidate = resolveSyllableToneHanzi(initialId, finalId, t, courseWords);
      if (candidate.isPhonotacticallyValid && !candidate.isToneGap && candidate.hanzi) {
        return { ...candidate, toneUsed: t };
      }
    }
  }
  return { ...primary, toneUsed: preferredTone };
}

function drawFromShuffleBag(bagRef, fullPool, getKey, lastKey = '') {
  const safePool = Array.isArray(fullPool) ? fullPool : [];
  if (safePool.length === 0) return null;
  if (!Array.isArray(bagRef.current) || bagRef.current.length === 0) {
    const fresh = shuffleArray(safePool);
    // Avoid immediate back-to-back repeat across bag refill boundary
    if (fresh.length > 1 && lastKey && getKey(fresh[0]) === lastKey) {
      const swapIdx = fresh.length - 1;
      const tmp = fresh[0];
      fresh[0] = fresh[swapIdx];
      fresh[swapIdx] = tmp;
    }
    bagRef.current = fresh;
  }
  return bagRef.current.shift() || safePool[0];
}

function buildInitialDrillQuestionFromSet(chosenSet) {
  const safeSet = chosenSet || INITIAL_MINIMAL_PAIR_SETS[0];
  const targetChoice =
    safeSet.choices[Math.floor(Math.random() * safeSet.choices.length)] || safeSet.choices[0];
  return {
    setId: safeSet.id,
    contrastLabel: safeSet.contrastLabel,
    tip: safeSet.tip,
    target: targetChoice,
    choices: shuffleArray(safeSet.choices)
  };
}

function buildFinalDrillQuestionFromItem(chosen) {
  const safeItem = chosen || FINAL_AND_ALLOPHONE_DRILL_SETS[0];
  return {
    ...safeItem,
    choices: shuffleArray(safeItem.choices)
  };
}

function buildRuleQuizQuestionFromItem(chosen) {
  const safeItem = chosen || PHONOLOGY_RULES_QUIZ_ITEMS[0];
  return {
    ...safeItem,
    options: shuffleArray(safeItem.options)
  };
}

const PHONETICS_HUB_MODULES = [
  {
    id: 'initials',
    title: '21 Initials',
    hanzi: '声母',
    subtitle: 'Shēngmǔ • Consonants',
    description: 'Consonants, IPA, aspiration + Minimal-Pair Ear Drill.',
    learnBadge: '21 Consonants',
    practiceBadge: `${INITIAL_MINIMAL_PAIR_SETS.length} Ear Contrasts`,
    icon: Headphones,
    accentBorder: 'border-sky-500/60 hover:border-sky-400',
    accentBg: 'from-slate-900 via-sky-950/35 to-slate-950',
    badgeClass: 'bg-sky-500/20 border-sky-400/50 text-sky-200',
    iconClass: 'bg-sky-500/20 border-sky-400/50 text-sky-300'
  },
  {
    id: 'finals',
    title: '36 Finals & Allophones',
    hanzi: '韵母',
    subtitle: 'Yùnmǔ • Vowels & Codas',
    description: 'Vowel shifts, finals table + -n/-ng & Allophone Drill.',
    learnBadge: '36 Finals + IPA',
    practiceBadge: `${FINAL_AND_ALLOPHONE_DRILL_SETS.length} Vowel Drills`,
    icon: Layers,
    accentBorder: 'border-rose-500/60 hover:border-rose-400',
    accentBg: 'from-slate-900 via-rose-950/35 to-slate-950',
    badgeClass: 'bg-rose-500/20 border-rose-400/50 text-rose-200',
    iconClass: 'bg-rose-500/20 border-rose-400/50 text-rose-300'
  },
  {
    id: 'sandbox',
    title: 'Combo Lab & Tones',
    hanzi: '拼音与声调',
    subtitle: 'Pīnyīn • Syllable Builder',
    description: 'Initial × Final Sandbox + 4-Tone Ear Drill.',
    learnBadge: `${UNIQUE_MANDARIN_SYLLABLE_COUNT} Syllables`,
    practiceBadge: '4-Tone Ear Drill',
    icon: Sliders,
    accentBorder: 'border-emerald-500/60 hover:border-emerald-400',
    accentBg: 'from-slate-900 via-emerald-950/35 to-slate-950',
    badgeClass: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
    iconClass: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
  },
  {
    id: 'rules',
    title: 'Sandhi & Rules',
    hanzi: '变调与规则',
    subtitle: 'Biàndiào • Spoken Phonology',
    description: 'Tone sandhi, neutral tone, erhua, spelling + Rules Quiz.',
    learnBadge: `${MANDARIN_PHONOLOGY_RULES.length} Core Rules`,
    practiceBadge: `${PHONOLOGY_RULES_QUIZ_ITEMS.length} Rule Checks`,
    icon: BookOpen,
    accentBorder: 'border-amber-500/60 hover:border-amber-400',
    accentBg: 'from-slate-900 via-amber-950/35 to-slate-950',
    badgeClass: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
    iconClass: 'bg-amber-500/20 border-amber-400/50 text-amber-300'
  }
];

export function PhoneticsStudioView({
  courses = [],
  activeCourse = null,
  customDecks = {},
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState
}) {
  // Hub-and-Spoke navigation state (default null = clean 4-module Hub)
  const [activeModule, setActiveModule] = useState(null); // null | 'initials' | 'finals' | 'sandbox' | 'rules'
  const [moduleTab, setModuleTab] = useState('learn'); // 'learn' | 'practice'

  // Learn-mode interactive states
  const [selectedInitial, setSelectedInitial] = useState('b');
  const [selectedFinal, setSelectedFinal] = useState('a');
  const [selectedTone, setSelectedTone] = useState(1); // 1..4 active tone across Initials, Finals & Sandbox
  const [activeAllophoneId, setActiveAllophoneId] = useState('allophone_e');
  const [activeRuleCategory, setActiveRuleCategory] = useState('all');

  // Collect all loaded course words & custom deck words for secondary safety-net lookup
  const loadedCourseWords = useMemo(() => {
    const list = [...(UNIT_1_WORDS || [])];
    if (Array.isArray(courses)) {
      courses.forEach((c) => {
        if (Array.isArray(c?.words)) list.push(...c.words);
        if (Array.isArray(c?.lessons)) {
          c.lessons.forEach((l) => {
            if (Array.isArray(l?.words)) list.push(...l.words);
          });
        }
      });
    }
    if (activeCourse?.words && Array.isArray(activeCourse.words)) {
      list.push(...activeCourse.words);
    }
    if (Array.isArray(customDecks)) {
      customDecks.forEach((deck) => {
        if (Array.isArray(deck?.words)) {
          list.push(...deck.words);
        }
      });
    } else if (customDecks && typeof customDecks === 'object') {
      Object.values(customDecks).forEach((entry) => {
        if (Array.isArray(entry)) {
          list.push(...entry);
        } else if (Array.isArray(entry?.words)) {
          list.push(...entry.words);
        }
      });
    }
    return list;
  }, [courses, activeCourse, customDecks]);

  useEffect(() => {
    registerCourseWordsForPhonetics(loadedCourseWords);
  }, [loadedCourseWords]);

  const playRate = isSlowMode ? SLOW_SPEECH_RATE : NORMAL_SPEECH_RATE;

  // ==========================================================================
  // PRACTICE 1: INITIALS MINIMAL-PAIR EAR DRILL STATE (BAG WITHOUT REPLACEMENT)
  // ==========================================================================
  const initialBagRef = useRef([]);
  const drawNextInitialQuestion = useCallback((lastSetId = '') => {
    const chosenSet = drawFromShuffleBag(
      initialBagRef,
      INITIAL_MINIMAL_PAIR_SETS,
      (s) => s.id,
      lastSetId
    );
    return buildInitialDrillQuestionFromSet(chosenSet);
  }, []);
  const [initialQuestion, setInitialQuestion] = useState(() => drawNextInitialQuestion(''));
  const [selectedInitialAnswer, setSelectedInitialAnswer] = useState(null);
  const [initialDrillStats, setInitialDrillStats] = useState({ correct: 0, total: 0, streak: 0 });

  // ==========================================================================
  // PRACTICE 2: FINALS & ALLOPHONES DRILL STATE (BAG WITHOUT REPLACEMENT)
  // ==========================================================================
  const [finalDrillFilter, setFinalDrillFilter] = useState('all'); // 'all' | 'ear' | 'allophone'
  const finalBagRef = useRef([]);
  const finalBagFilterRef = useRef('all');
  const drawNextFinalQuestion = useCallback((filterKind = 'all', lastId = '') => {
    if (finalBagFilterRef.current !== filterKind) {
      finalBagFilterRef.current = filterKind;
      finalBagRef.current = [];
    }
    const basePool =
      filterKind === 'all'
        ? FINAL_AND_ALLOPHONE_DRILL_SETS
        : FINAL_AND_ALLOPHONE_DRILL_SETS.filter((item) => item.kind === filterKind);
    const safeBase = basePool.length > 0 ? basePool : FINAL_AND_ALLOPHONE_DRILL_SETS;
    const chosen = drawFromShuffleBag(finalBagRef, safeBase, (item) => item.id, lastId);
    return buildFinalDrillQuestionFromItem(chosen);
  }, []);
  const [finalQuestion, setFinalQuestion] = useState(() => drawNextFinalQuestion('all', ''));
  const [selectedFinalAnswer, setSelectedFinalAnswer] = useState(null);
  const [finalDrillStats, setFinalDrillStats] = useState({ correct: 0, total: 0, streak: 0 });

  // ==========================================================================
  // PRACTICE 3: 4-TONE EAR DRILL STATE (BAG WITHOUT REPLACEMENT)
  // ==========================================================================
  const toneSyllableBagRef = useRef([]);
  const toneNumBagRef = useRef([]);
  const createNextToneQuestion = useCallback(
    (excludeSyllableKey = '', excludeToneNum = 0) => {
      const chosenKey =
        drawFromShuffleBag(
          toneSyllableBagRef,
          QUIZ_ATTESTED_4_TONE_SYLLABLES,
          (k) => k,
          excludeSyllableKey
        ) || QUIZ_ATTESTED_4_TONE_SYLLABLES[0];
      const randomTone =
        drawFromShuffleBag(toneNumBagRef, [1, 2, 3, 4], (t) => String(t), String(excludeToneNum || '')) ||
        1;

      const targetResolved = resolveSyllableToneHanzi('∅', chosenKey, randomTone, loadedCourseWords);
      const allFourTones = [1, 2, 3, 4].map((tNum) => {
        const res = resolveSyllableToneHanzi('∅', chosenKey, tNum, loadedCourseWords);
        return {
          tone: tNum,
          pinyin: res.syllableDisplay,
          hanzi: res.hanzi,
          chaoNumber: ['55', '35', '214', '51'][tNum - 1]
        };
      });

      return {
        syllableBase: targetResolved.orthographicBase,
        syllableKey: chosenKey,
        targetTone: randomTone,
        targetPinyin: targetResolved.syllableDisplay,
        targetHanzi: targetResolved.hanzi,
        allFourTones
      };
    },
    [loadedCourseWords]
  );

  const [toneQuestion, setToneQuestion] = useState(() => createNextToneQuestion('', 0));
  const [selectedToneAnswer, setSelectedToneAnswer] = useState(null);
  const [toneQuizStats, setToneQuizStats] = useState({ correct: 0, total: 0, streak: 0 });

  // ==========================================================================
  // PRACTICE 4: PHONOLOGY & SANDHI RULES QUIZ STATE (BAG WITHOUT REPLACEMENT)
  // ==========================================================================
  const [ruleQuizCategory, setRuleQuizCategory] = useState('all');
  const ruleBagRef = useRef([]);
  const ruleBagCategoryRef = useRef('all');
  const drawNextRuleQuestion = useCallback((categoryFilter = 'all', lastId = '') => {
    if (ruleBagCategoryRef.current !== categoryFilter) {
      ruleBagCategoryRef.current = categoryFilter;
      ruleBagRef.current = [];
    }
    const basePool =
      categoryFilter === 'all'
        ? PHONOLOGY_RULES_QUIZ_ITEMS
        : PHONOLOGY_RULES_QUIZ_ITEMS.filter((item) => item.category === categoryFilter);
    const safeBase = basePool.length > 0 ? basePool : PHONOLOGY_RULES_QUIZ_ITEMS;
    const chosen = drawFromShuffleBag(ruleBagRef, safeBase, (item) => item.id, lastId);
    return buildRuleQuizQuestionFromItem(chosen);
  }, []);
  const [ruleQuestion, setRuleQuestion] = useState(() => drawNextRuleQuestion('all', ''));
  const [selectedRuleAnswer, setSelectedRuleAnswer] = useState(null);
  const [ruleQuizStats, setRuleQuizStats] = useState({ correct: 0, total: 0, streak: 0 });

  // Auto-play audio on entering an audio-based Practice tab (strictly skips allophone & rules quizzes!)
  const autoPlayKeyRef = useRef('');
  useEffect(() => {
    if (moduleTab !== 'practice') {
      autoPlayKeyRef.current = '';
      return;
    }

    let targetText = '';
    let key = '';

    if (activeModule === 'initials' && selectedInitialAnswer === null && initialQuestion?.target?.hanzi) {
      targetText = initialQuestion.target.hanzi;
      key = `init_${initialQuestion.setId}_${initialQuestion.target.hanzi}`;
    } else if (
      activeModule === 'finals' &&
      finalQuestion?.kind === 'ear' &&
      selectedFinalAnswer === null &&
      finalQuestion?.targetHanzi
    ) {
      targetText = finalQuestion.targetHanzi;
      key = `fin_${finalQuestion.id}`;
    } else if (activeModule === 'sandbox' && selectedToneAnswer === null && toneQuestion?.targetHanzi) {
      targetText = toneQuestion.targetHanzi;
      key = `tone_${toneQuestion.syllableKey}_${toneQuestion.targetTone}`;
    }

    if (!targetText || autoPlayKeyRef.current === key) return;
    autoPlayKeyRef.current = key;

    const timer = setTimeout(() => {
      speakMandarin(targetText, playRate);
    }, 140);

    return () => clearTimeout(timer);
  }, [
    activeModule,
    moduleTab,
    initialQuestion,
    selectedInitialAnswer,
    finalQuestion,
    selectedFinalAnswer,
    toneQuestion,
    selectedToneAnswer,
    speakMandarin,
    playRate
  ]);

  // ==========================================================================
  // LEARN-MODE HANDLERS
  // ==========================================================================
  const combinedResult = useMemo(
    () => combineInitialAndFinal(selectedInitial, selectedFinal, loadedCourseWords),
    [selectedInitial, selectedFinal, loadedCourseWords]
  );

  const activeSandboxResolved = useMemo(
    () => resolveSyllableToneHanzi(selectedInitial, selectedFinal, selectedTone, loadedCourseWords),
    [selectedInitial, selectedFinal, selectedTone, loadedCourseWords]
  );

  const activeAllophoneObj =
    MANDARIN_ALLOPHONE_SPOTLIGHTS.find((a) => a.id === activeAllophoneId) ||
    MANDARIN_ALLOPHONE_SPOTLIGHTS[0];

  const handleOpenModule = (modId) => {
    soundFX.playPop();
    setActiveModule(modId);
    setModuleTab('learn');
  };

  const handleBackToHub = () => {
    soundFX.playPop();
    setActiveModule(null);
    setModuleTab('learn');
  };

  const handleSwitchModuleTab = (nextTab) => {
    if (nextTab === moduleTab) return;
    soundFX.playPop();
    autoPlayKeyRef.current = '';
    setModuleTab(nextTab);
  };

  const handleToggleGlobalSpeed = () => {
    soundFX.playPop();
    onSetSlowMode?.(!isSlowMode, '');
  };

  const handleSelectGlobalTone = (nextTone) => {
    soundFX.playPop();
    setSelectedTone(nextTone);
    const res = resolveSyllableToneHanzi(selectedInitial, selectedFinal, nextTone, loadedCourseWords);
    if (res.isPhonotacticallyValid && !res.isToneGap && res.hanzi) {
      speakMandarin(res.hanzi, playRate);
    }
  };

  const handleTapInitialCard = (item) => {
    soundFX.playPop();
    setSelectedInitial(item.pinyin);
    const playable = resolveRepresentativeSyllableTone(
      item.repInitial || item.pinyin,
      item.repFinal || 'a',
      selectedTone,
      loadedCourseWords
    );
    if (playable.isPhonotacticallyValid && !playable.isToneGap && playable.hanzi) {
      speakMandarin(playable.hanzi, playRate);
    }
  };

  const handleTapFinalCard = (fin) => {
    soundFX.playPop();
    const cleaned = fin.pinyin.replace(/\s*\(.*\)/, '').trim();
    if (SANDBOX_FINALS.includes(cleaned)) {
      setSelectedFinal(cleaned);
    }
    const playable = resolveRepresentativeSyllableTone(
      fin.repInitial || '∅',
      fin.repFinal || cleaned,
      selectedTone,
      loadedCourseWords
    );
    if (playable.isPhonotacticallyValid && !playable.isToneGap && playable.hanzi) {
      speakMandarin(playable.hanzi, playRate);
    }
  };

  const handleSelectSandboxInitial = (initId) => {
    soundFX.playPop();
    setSelectedInitial(initId);
    if (!isValidMandarinSyllable(initId, selectedFinal)) return;
    const directRes = resolveSyllableToneHanzi(initId, selectedFinal, selectedTone, loadedCourseWords);
    if (directRes.isPhonotacticallyValid && !directRes.isToneGap && directRes.hanzi) {
      speakMandarin(directRes.hanzi, playRate);
      return;
    }
    const altRes = resolveRepresentativeSyllableTone(initId, selectedFinal, selectedTone, loadedCourseWords);
    if (altRes.isPhonotacticallyValid && !altRes.isToneGap && altRes.hanzi) {
      setSelectedTone(altRes.toneUsed);
      speakMandarin(altRes.hanzi, playRate);
    }
  };

  const handleSelectSandboxFinal = (finKey) => {
    soundFX.playPop();
    setSelectedFinal(finKey);
    if (!isValidMandarinSyllable(selectedInitial, finKey)) return;
    const directRes = resolveSyllableToneHanzi(selectedInitial, finKey, selectedTone, loadedCourseWords);
    if (directRes.isPhonotacticallyValid && !directRes.isToneGap && directRes.hanzi) {
      speakMandarin(directRes.hanzi, playRate);
      return;
    }
    const altRes = resolveRepresentativeSyllableTone(selectedInitial, finKey, selectedTone, loadedCourseWords);
    if (altRes.isPhonotacticallyValid && !altRes.isToneGap && altRes.hanzi) {
      setSelectedTone(altRes.toneUsed);
      speakMandarin(altRes.hanzi, playRate);
    }
  };

  // ==========================================================================
  // PRACTICE DRILL HANDLERS
  // ==========================================================================
  const handleSubmitInitialAnswer = (choice) => {
    if (selectedInitialAnswer !== null) return;
    setSelectedInitialAnswer(choice.pinyin);
    const isRight = choice.pinyin === initialQuestion.target.pinyin;
    if (isRight) {
      soundFX.playCorrect(initialDrillStats.streak + 1);
      setInitialDrillStats((prev) => ({
        correct: prev.correct + 1,
        total: prev.total + 1,
        streak: prev.streak + 1
      }));
    } else {
      soundFX.playMistake();
      setInitialDrillStats((prev) => ({
        correct: prev.correct,
        total: prev.total + 1,
        streak: 0
      }));
    }
    if (initialQuestion.target.hanzi) {
      speakMandarin(initialQuestion.target.hanzi, playRate);
    }
  };

  const handleNextInitialQuestion = () => {
    soundFX.playPop();
    autoPlayKeyRef.current = '';
    setSelectedInitialAnswer(null);
    setInitialQuestion((prev) => drawNextInitialQuestion(prev.setId));
  };

  const handleChangeFinalDrillFilter = (nextKind) => {
    soundFX.playPop();
    autoPlayKeyRef.current = '';
    setFinalDrillFilter(nextKind);
    setSelectedFinalAnswer(null);
    setFinalQuestion(drawNextFinalQuestion(nextKind, ''));
  };

  const handleSubmitFinalAnswer = (choice) => {
    if (selectedFinalAnswer !== null) return;
    setSelectedFinalAnswer(choice.id);
    if (choice.isCorrect) {
      soundFX.playCorrect(finalDrillStats.streak + 1);
      setFinalDrillStats((prev) => ({
        correct: prev.correct + 1,
        total: prev.total + 1,
        streak: prev.streak + 1
      }));
    } else {
      soundFX.playMistake();
      setFinalDrillStats((prev) => ({
        correct: prev.correct,
        total: prev.total + 1,
        streak: 0
      }));
    }
    if (finalQuestion.kind === 'ear' && finalQuestion.targetHanzi) {
      speakMandarin(finalQuestion.targetHanzi, playRate);
    }
  };

  const handleNextFinalQuestion = () => {
    soundFX.playPop();
    autoPlayKeyRef.current = '';
    setSelectedFinalAnswer(null);
    setFinalQuestion((prev) => drawNextFinalQuestion(finalDrillFilter, prev.id));
  };

  const handlePlayToneQuizPrompt = useCallback(
    (q = toneQuestion) => {
      if (!q || !q.targetHanzi) return;
      speakMandarin(q.targetHanzi, playRate);
    },
    [toneQuestion, speakMandarin, playRate]
  );

  const handleSubmitToneAnswer = (chosenToneNum) => {
    if (selectedToneAnswer !== null) return;
    setSelectedToneAnswer(chosenToneNum);

    const isRight = chosenToneNum === toneQuestion.targetTone;
    if (isRight) {
      soundFX.playCorrect(toneQuizStats.streak + 1);
      setToneQuizStats((prev) => ({
        correct: prev.correct + 1,
        total: prev.total + 1,
        streak: prev.streak + 1
      }));
    } else {
      soundFX.playMistake();
      setToneQuizStats((prev) => ({
        correct: prev.correct,
        total: prev.total + 1,
        streak: 0
      }));
    }
    if (toneQuestion.targetHanzi) {
      speakMandarin(toneQuestion.targetHanzi, playRate);
    }
  };

  const handleNextToneQuestion = () => {
    soundFX.playPop();
    autoPlayKeyRef.current = '';
    setSelectedToneAnswer(null);
    setToneQuestion((prev) => createNextToneQuestion(prev.syllableKey, prev.targetTone));
  };

  const handleChangeRuleQuizCategory = (nextCat) => {
    soundFX.playPop();
    setRuleQuizCategory(nextCat);
    setSelectedRuleAnswer(null);
    setRuleQuestion(drawNextRuleQuestion(nextCat, ''));
  };

  const handleSubmitRuleAnswer = (opt) => {
    if (selectedRuleAnswer !== null) return;
    setSelectedRuleAnswer(opt.id);
    if (opt.isCorrect) {
      soundFX.playCorrect(ruleQuizStats.streak + 1);
      setRuleQuizStats((prev) => ({
        correct: prev.correct + 1,
        total: prev.total + 1,
        streak: prev.streak + 1
      }));
    } else {
      soundFX.playMistake();
      setRuleQuizStats((prev) => ({
        correct: prev.correct,
        total: prev.total + 1,
        streak: 0
      }));
    }
  };

  const handleNextRuleQuestion = () => {
    soundFX.playPop();
    setSelectedRuleAnswer(null);
    setRuleQuestion((prev) => drawNextRuleQuestion(ruleQuizCategory, prev.id));
  };

  // ==========================================================================
  // HUB LANDING VIEW (activeModule === null) — ONLY 4 MODULE SELECTOR CARDS
  // ==========================================================================
  if (activeModule === null) {
    return (
      <div className="space-y-4">
        {/* Compact Phonetics Hub Header */}
        <div className="rounded-[2px] bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 border-2 border-sky-500/60 p-4 space-y-2.5 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-[2px] bg-sky-500/20 text-sky-300 border border-sky-400/50">
              Mandarin Phonetics &amp; IPA Lab • {UNIQUE_MANDARIN_SYLLABLE_COUNT} Syllables
            </span>
            <button
              type="button"
              onClick={handleToggleGlobalSpeed}
              className={`game-btn-3d px-2.5 py-1 rounded-[2px] border text-[10px] font-black uppercase tracking-wider transition-all ${
                isSlowMode
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-sky-300 hover:border-sky-400'
              }`}
            >
              Speed: {isSlowMode ? '0.65× Slow' : '1.0× Normal'}
            </button>
          </div>

          <div>
            <h2 className="text-base font-black text-white">
              Select a Phonetics Training Module
            </h2>
            <p className="font-clarity text-xs text-slate-300 mt-0.5 leading-relaxed">
              Every module pairs interactive Mandarin reference charts with embedded ear and rule drills.
            </p>
          </div>
        </div>

        {/* 2x2 Tactile 16-Bit Module Hub Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {PHONETICS_HUB_MODULES.map((mod) => {
            const IconComponent = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => handleOpenModule(mod.id)}
                className={`game-btn-3d text-left rounded-[2px] bg-gradient-to-br ${mod.accentBg} border-2 ${mod.accentBorder} p-4 transition-all shadow-lg flex flex-col justify-between gap-3.5 group`}
              >
                <div className="space-y-2.5 w-full">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`p-2 rounded-[2px] border shrink-0 ${mod.iconClass}`}
                      >
                        <IconComponent className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-black text-white leading-tight">
                            {mod.title}
                          </h3>
                          <span
                            className={`font-hanzi text-xs font-bold px-1.5 py-0.5 rounded-[2px] border ${mod.badgeClass}`}
                          >
                            {mod.hanzi}
                          </span>
                        </div>
                        <span className="font-clarity text-[11px] font-semibold text-slate-400 block mt-0.5">
                          {mod.subtitle}
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                  </div>

                  <p className="font-clarity text-xs text-slate-300 leading-relaxed">
                    {mod.description}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/90 w-full flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-[2px] bg-slate-950 border border-slate-700 text-slate-200">
                      Learn: {mod.learnBadge}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-[2px] border ${mod.badgeClass}`}>
                      Drill: {mod.practiceBadge}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // ==========================================================================
  // SELECTED MODULE VIEW (activeModule !== null)
  // ==========================================================================
  const currentModMeta =
    PHONETICS_HUB_MODULES.find((m) => m.id === activeModule) || PHONETICS_HUB_MODULES[0];

  const showGlobalToneSelector =
    moduleTab === 'learn' &&
    (activeModule === 'initials' || activeModule === 'finals' || activeModule === 'sandbox');

  const learnTabLabel = activeModule === 'sandbox' ? 'Combo Sandbox' : 'Learn (Theory)';
  const practiceTabLabel = activeModule === 'sandbox' ? '4-Tone Ear Drill' : 'Practice (Drill)';

  return (
    <div className="space-y-4">
      {/* Compact Selected-Module Top Bar + Segmented Learn/Practice Switcher */}
      <div className="rounded-[2px] bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 border-2 border-slate-700 p-3.5 space-y-3 shadow-xl">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleBackToHub}
            className="game-btn-3d inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[2px] bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-black text-slate-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Phonetics</span>
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-sm font-black text-white truncate">
              {currentModMeta.title}
            </h2>
            <span
              className={`font-hanzi text-xs font-bold px-1.5 py-0.5 rounded-[2px] border shrink-0 ${currentModMeta.badgeClass}`}
            >
              {currentModMeta.hanzi}
            </span>
          </div>

          <button
            type="button"
            onClick={handleToggleGlobalSpeed}
            className={`game-btn-3d px-2.5 py-1.5 rounded-[2px] border text-[10px] font-black uppercase tracking-wider transition-all ${
              isSlowMode
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-sky-300 hover:border-sky-400'
            }`}
          >
            {isSlowMode ? '0.65× Slow' : '1.0× Normal'}
          </button>
        </div>

        {/* 2-Button Segmented Switcher */}
        <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-[2px] border border-slate-800">
          <button
            type="button"
            onClick={() => handleSwitchModuleTab('learn')}
            className={`py-2 px-2 rounded-[2px] text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
              moduleTab === 'learn'
                ? 'bg-sky-600 text-white border border-sky-300 shadow'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{learnTabLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchModuleTab('practice')}
            className={`py-2 px-2 rounded-[2px] text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
              moduleTab === 'practice'
                ? 'bg-amber-600 text-white border border-amber-300 shadow'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{practiceTabLabel}</span>
          </button>
        </div>

        {/* Global Active Tone Selector — ONLY shown in Initials/Finals/Sandbox Learn mode */}
        {showGlobalToneSelector && (
          <div className="rounded-[2px] bg-slate-950/90 border border-slate-800 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider gap-2 flex-wrap">
              <span className="text-amber-300">Active Pronunciation Tone</span>
              <span className="text-sky-300">
                Tone {selectedTone} ({['55 High Flat', '35 Rising', '214 Dipping', '51 Falling'][selectedTone - 1]})
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { tone: 1, label: '1st (55)' },
                { tone: 2, label: '2nd (35)' },
                { tone: 3, label: '3rd (214)' },
                { tone: 4, label: '4th (51)' }
              ].map((tItem) => {
                const isSelected = selectedTone === tItem.tone;
                const previewRes = resolveSyllableToneHanzi(
                  selectedInitial,
                  selectedFinal,
                  tItem.tone,
                  loadedCourseWords
                );

                return (
                  <button
                    key={tItem.tone}
                    type="button"
                    onClick={() => handleSelectGlobalTone(tItem.tone)}
                    className={`game-btn-3d py-1.5 px-1.5 rounded-[2px] border text-center transition-all flex flex-col items-center justify-center ${
                      isSelected
                        ? 'bg-amber-500/25 border-amber-400 text-white shadow'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="text-[10px] font-black text-amber-300">{tItem.label}</span>
                    <div className="flex items-center gap-1 mt-0.5">
                      {!previewRes.isPhonotacticallyValid ? (
                        <span className="font-clarity text-[10px] font-bold text-rose-400">
                          Invalid
                        </span>
                      ) : previewRes.isToneGap ? (
                        <span className="text-[10px] font-black text-slate-500 uppercase">
                          Gap
                        </span>
                      ) : (
                        <>
                          <span className="font-clarity text-xs font-extrabold text-white">
                            {previewRes.syllableDisplay}
                          </span>
                          <span className="font-hanzi text-xs font-black text-emerald-300">
                            {previewRes.hanzi}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ====================================================================
          MODULE 1: 21 INITIALS (声母) — LEARN
      ==================================================================== */}
      {activeModule === 'initials' && moduleTab === 'learn' && (
        <div className="rounded-[2px] bg-slate-800/90 border-2 border-slate-700 p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-700/80 pb-2.5">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                Interactive Initials Table (<span className="font-hanzi">声母</span> Shēngmǔ)
              </span>
              <h3 className="text-sm font-black text-white mt-0.5">
                All 21 Mandarin Consonants • Speaking Tone {selectedTone} ({['55', '35', '214', '51'][selectedTone - 1]})
              </h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-1 rounded-[2px] bg-slate-950 border border-slate-700 text-sky-300">
              Tap Card to Hear Tone {selectedTone} Hanzi
            </span>
          </div>

          <div className="space-y-3.5">
            {MANDARIN_INITIAL_GROUPS.map((group) => (
              <div
                key={group.id}
                className="rounded-[2px] bg-slate-900/90 border border-slate-700/90 p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <h4 className="text-xs font-black text-amber-300 font-clarity">
                      {group.groupTitle}
                    </h4>
                    <p className="font-clarity text-[11px] text-slate-400">
                      {group.placeDescription}
                    </p>
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-[2px] bg-slate-950 border border-slate-800 text-slate-400">
                    {group.initials.length} Initial{group.initials.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {group.initials.map((item) => {
                    const isSelectedInSandbox = selectedInitial === item.pinyin;
                    const toneResolved = resolveRepresentativeSyllableTone(
                      item.repInitial || item.pinyin,
                      item.repFinal || 'a',
                      selectedTone,
                      loadedCourseWords
                    );
                    const isSpeaking =
                      speakingState?.active && speakingState?.text === toneResolved.hanzi;

                    return (
                      <div
                        key={item.pinyin}
                        onClick={() => handleTapInitialCard(item)}
                        className={`game-btn-3d cursor-pointer rounded-[2px] p-2.5 border-2 transition-all flex flex-col justify-between gap-1.5 ${
                          isSelectedInSandbox
                            ? 'bg-sky-950/70 border-sky-400 shadow-md'
                            : 'bg-slate-950/90 hover:bg-slate-950 border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-clarity text-lg font-black text-white">
                              {item.pinyin}
                            </span>
                            <span className="font-clarity text-xs font-extrabold px-1.5 py-0.5 rounded-[2px] bg-sky-500/20 border border-sky-400/40 text-sky-300">
                              {item.ipa}
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            <span className="font-hanzi text-base font-black text-amber-300">
                              {toneResolved.hanzi}
                            </span>
                            <span className="font-clarity text-xs font-bold text-rose-300">
                              ({toneResolved.syllableDisplay})
                            </span>
                            <Volume2
                              className={`w-3.5 h-3.5 ${
                                isSpeaking ? 'text-rose-400 animate-pulse' : 'text-slate-400'
                              }`}
                            />
                          </div>
                        </div>

                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span
                              className={`font-extrabold px-1.5 py-0.2 rounded-[2px] ${
                                item.aspiration.includes('Strongly')
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                  : item.aspiration.includes('Unaspirated')
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {item.aspiration}
                            </span>
                            <span className="font-clarity text-[10px] text-slate-400">
                              Tone {toneResolved.toneUsed}: {toneResolved.hanzi}
                            </span>
                          </div>
                          <p className="font-clarity text-[11px] text-slate-300 leading-snug pt-0.5">
                            {item.callOut}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODULE 1: 21 INITIALS — PRACTICE (MINIMAL-PAIR EAR DRILL)
      ==================================================================== */}
      {activeModule === 'initials' && moduleTab === 'practice' && (
        <div className="rounded-[2px] bg-gradient-to-br from-slate-900 via-sky-950/40 to-slate-950 border-2 border-sky-400/70 p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-2.5">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-sky-300">
                Minimal-Pair Consonant Ear Drill ({INITIAL_MINIMAL_PAIR_SETS.length} Contrast Sets)
              </span>
              <h3 className="text-sm font-black text-white mt-0.5">
                Listen &amp; Identify the Spoken Initial Consonant
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs font-black">
              <span className="px-2.5 py-1 rounded-[2px] bg-slate-950 border border-slate-700 text-emerald-300">
                Score: {initialDrillStats.correct}/{initialDrillStats.total}
              </span>
              <span className="px-2.5 py-1 rounded-[2px] bg-amber-500/20 border border-amber-400/50 text-amber-300">
                Streak: {initialDrillStats.streak}🔥
              </span>
            </div>
          </div>

          <div className="rounded-[2px] bg-slate-950/90 border border-slate-800 p-4 flex flex-col items-center text-center space-y-3.5">
            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-[2px] bg-sky-500/15 border border-sky-400/40 text-sky-200">
              {initialQuestion.contrastLabel}
            </span>

            <p className="font-clarity text-xs text-slate-300">
              Tap play and choose the exact Pinyin + IPA syllable you hear:
            </p>

            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                if (initialQuestion?.target?.hanzi) {
                  speakMandarin(initialQuestion.target.hanzi, playRate);
                }
              }}
              className="game-btn-3d px-5 py-3 rounded-[2px] bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white font-black text-xs border-2 border-sky-200 flex items-center gap-2 shadow-lg"
            >
              <Volume2
                className={`w-4 h-4 ${
                  speakingState?.active && speakingState?.text === initialQuestion?.target?.hanzi
                    ? 'animate-pulse'
                    : ''
                }`}
              />
              <span>Play Mystery Sound ({isSlowMode ? '0.65×' : '1.0×'})</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full pt-1">
              {initialQuestion.choices.map((choice) => {
                const isRevealed = selectedInitialAnswer !== null;
                const isTarget = choice.pinyin === initialQuestion.target.pinyin;
                const isChosen = choice.pinyin === selectedInitialAnswer;

                const btnStyle = !isRevealed
                  ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                  : isTarget
                  ? 'bg-emerald-950/80 border-emerald-400 text-emerald-200'
                  : isChosen
                  ? 'bg-rose-950/80 border-rose-500 text-rose-200'
                  : 'bg-slate-950 border-slate-800 text-slate-500 opacity-65';

                return (
                  <button
                    key={choice.pinyin}
                    type="button"
                    disabled={isRevealed}
                    onClick={() => handleSubmitInitialAnswer(choice)}
                    className={`game-btn-3d p-3.5 rounded-[2px] border-2 flex flex-col items-center justify-center gap-1 transition-all ${btnStyle}`}
                  >
                    <span className="font-clarity text-xl font-black">
                      {choice.pinyin}
                    </span>
                    <span className="font-clarity text-xs font-bold text-sky-300">
                      {choice.ipa}
                    </span>
                    {isRevealed && (
                      <span className="font-hanzi text-lg font-black text-amber-300 mt-0.5">
                        {choice.hanzi}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedInitialAnswer !== null && (
              <div className="w-full pt-3 border-t border-slate-800 space-y-3 text-left">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1 flex-1 min-w-[200px]">
                    <div
                      className={`flex items-center gap-1.5 text-xs font-black ${
                        selectedInitialAnswer === initialQuestion.target.pinyin
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {selectedInitialAnswer === initialQuestion.target.pinyin ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {selectedInitialAnswer === initialQuestion.target.pinyin
                          ? 'Correct Consonant Identified!'
                          : `That was ${initialQuestion.target.pinyin} (${initialQuestion.target.hanzi}) ${initialQuestion.target.ipa}`}
                      </span>
                    </div>
                    <p className="font-clarity text-xs text-slate-200">
                      Spoken:{' '}
                      <span className="font-hanzi text-sm font-black text-amber-300">
                        {initialQuestion.target.hanzi}
                      </span>{' '}
                      <strong className="text-white">{initialQuestion.target.pinyin}</strong>{' '}
                      <span className="text-sky-300">{initialQuestion.target.ipa}</span>
                    </p>
                    <p className="font-clarity text-[11px] text-slate-300 leading-relaxed">
                      {initialQuestion.tip}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextInitialQuestion}
                    className="game-btn-3d px-4 py-2.5 rounded-[2px] bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs border-2 border-amber-100 shrink-0"
                  >
                    Next Question →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODULE 2: 36 FINALS & ALLOPHONES (韵母) — LEARN
      ==================================================================== */}
      {activeModule === 'finals' && moduleTab === 'learn' && (
        <div className="space-y-4">
          {/* 2A: Contextual Vowel Allophones Spotlight (e, a, i, u/ü) */}
          <div className="rounded-[2px] bg-slate-800/95 border-2 border-amber-500/50 p-4 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                  Key Vowel Allophones &amp; Contextual Shifts
                </span>
                <h3 className="text-sm font-black text-white mt-0.5">
                  Why One Pinyin Vowel Letter Has Multiple IPA Sounds
                </h3>
              </div>
              <span className="text-[10px] font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-[2px] border border-amber-400/40">
                Tap Examples for Audio
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {MANDARIN_ALLOPHONE_SPOTLIGHTS.map((spot) => {
                const isSelected = activeAllophoneObj.id === spot.id;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setActiveAllophoneId(spot.id);
                      const firstExampleHanzi =
                        spot.variants?.[0]?.examples?.[0]?.hanzi || '';
                      if (firstExampleHanzi) {
                        speakMandarin(firstExampleHanzi, playRate);
                      }
                    }}
                    className={`game-btn-3d py-2 px-2 rounded-[2px] border-2 text-center transition-all ${
                      isSelected
                        ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="font-clarity text-sm font-black text-white">
                      "{spot.letter}"
                    </div>
                    <div className="text-[9px] font-bold uppercase tracking-wider truncate">
                      {spot.letter === 'e'
                        ? '[ɤ] [ə] [ɛ]'
                        : spot.letter === 'a'
                        ? '[ä] [a] [ɛ] [ɑ]'
                        : spot.letter === 'i'
                        ? '[i] [z̩] [ʐ̩]'
                        : '[u] vs. [y]'}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-[2px] bg-slate-950 border border-slate-800 p-3.5 space-y-3">
              <div>
                <h4 className="font-clarity text-sm font-black text-amber-300">
                  {activeAllophoneObj.title}
                </h4>
                <p className="font-clarity text-xs text-slate-300 mt-0.5">
                  {activeAllophoneObj.summary}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeAllophoneObj.variants.map((v, idx) => (
                  <div
                    key={idx}
                    className="rounded-[2px] bg-slate-900 border border-slate-800 p-2.5 space-y-2 flex flex-col justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-clarity text-xs font-extrabold text-white">
                          {v.context}
                        </span>
                        <span className="font-clarity text-xs font-black px-2 py-0.5 rounded-[2px] bg-amber-500/20 border border-amber-400/50 text-amber-300 shrink-0">
                          {v.ipa}
                        </span>
                      </div>
                      <p className="font-clarity text-[11px] text-slate-300 leading-snug">
                        {v.desc}
                      </p>
                    </div>

                    <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-slate-800/80">
                      {v.examples.map((ex) => {
                        const sampleHanzi =
                          ex.hanzi || getSampleHanziForTone(ex.pinyin, selectedTone);
                        return (
                          <button
                            key={`${sampleHanzi}_${ex.pinyin}`}
                            type="button"
                            disabled={!sampleHanzi}
                            onClick={() => {
                              if (!sampleHanzi) return;
                              soundFX.playPop();
                              speakMandarin(sampleHanzi, playRate);
                            }}
                            className="game-btn-3d px-2 py-1 rounded-[2px] bg-slate-950 hover:bg-slate-800 border border-slate-700 hover:border-amber-400 text-xs flex items-center gap-1.5"
                          >
                            <span className="font-hanzi font-black text-white">
                              {sampleHanzi}
                            </span>
                            <span className="font-clarity font-bold text-rose-300">
                              {ex.pinyin}
                            </span>
                            <span className="font-clarity text-[10px] text-sky-300">
                              {ex.ipa}
                            </span>
                            <Volume2 className="w-3 h-3 text-slate-400" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 2B: Complete Finals Reference Table (韵母 Yùnmǔ) */}
          <div className="rounded-[2px] bg-slate-800/90 border-2 border-slate-700 p-4 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-700/80 pb-2.5">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-rose-400">
                  Interactive Finals Table (<span className="font-hanzi">韵母</span> Yùnmǔ)
                </span>
                <h3 className="text-sm font-black text-white mt-0.5">
                  All Mandarin Finals • Speaking Tone {selectedTone} ({['55', '35', '214', '51'][selectedTone - 1]})
                </h3>
              </div>
              <span className="text-[10px] font-bold px-2 py-1 rounded-[2px] bg-slate-950 border border-slate-700 text-rose-300">
                Tap Any Final for Tone {selectedTone} Hanzi
              </span>
            </div>

            <div className="space-y-3.5">
              {MANDARIN_FINAL_GROUPS.map((group) => (
                <div
                  key={group.id}
                  className="rounded-[2px] bg-slate-900/90 border border-slate-700/90 p-3 space-y-2.5"
                >
                  <div>
                    <h4 className="font-clarity text-xs font-black text-rose-300">
                      {group.groupTitle}
                    </h4>
                    <p className="font-clarity text-[11px] text-slate-400">
                      {group.description}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.finals.map((fin) => {
                      const cleanKey = fin.pinyin.replace(/\s*\(.*\)/, '').trim();
                      const isSelected = selectedFinal === cleanKey;
                      const toneResolved = resolveRepresentativeSyllableTone(
                        fin.repInitial || '∅',
                        fin.repFinal || cleanKey,
                        selectedTone,
                        loadedCourseWords
                      );

                      return (
                        <div
                          key={fin.pinyin}
                          onClick={() => handleTapFinalCard(fin)}
                          className={`game-btn-3d cursor-pointer rounded-[2px] p-2.5 border-2 transition-all flex flex-col justify-between gap-1.5 ${
                            isSelected
                              ? 'bg-rose-950/60 border-rose-400 shadow-md'
                              : 'bg-slate-950/90 hover:bg-slate-950 border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-clarity text-base font-black text-white">
                                -{fin.pinyin}
                              </span>
                              <span className="font-clarity text-xs font-extrabold px-1.5 py-0.5 rounded-[2px] bg-rose-500/20 border border-rose-400/40 text-rose-200">
                                {fin.ipa}
                              </span>
                            </div>

                            <div className="flex items-center gap-1">
                              <span className="font-hanzi text-base font-black text-amber-300">
                                {toneResolved.hanzi}
                              </span>
                              <span className="font-clarity text-xs font-bold text-sky-300">
                                ({toneResolved.syllableDisplay})
                              </span>
                              <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                            </div>
                          </div>

                          <p className="font-clarity text-[11px] text-slate-300 leading-snug">
                            {fin.note}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODULE 2: 36 FINALS & ALLOPHONES — PRACTICE (EAR & IPA DRILL)
      ==================================================================== */}
      {activeModule === 'finals' && moduleTab === 'practice' && (
        <div className="rounded-[2px] bg-gradient-to-br from-slate-900 via-rose-950/35 to-slate-950 border-2 border-rose-400/70 p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-2.5">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-rose-300">
                Finals &amp; Vowel Allophones Drill ({FINAL_AND_ALLOPHONE_DRILL_SETS.length} Items)
              </span>
              <h3 className="text-sm font-black text-white mt-0.5">
                Train -n/-ng, u/ü Ear Contrasts &amp; Contextual IPA Shifts
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs font-black">
              <span className="px-2.5 py-1 rounded-[2px] bg-slate-950 border border-slate-700 text-emerald-300">
                Score: {finalDrillStats.correct}/{finalDrillStats.total}
              </span>
              <span className="px-2.5 py-1 rounded-[2px] bg-amber-500/20 border border-amber-400/50 text-amber-300">
                Streak: {finalDrillStats.streak}🔥
              </span>
            </div>
          </div>

          {/* Drill Mode Filter */}
          <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-[2px] border border-slate-800">
            {[
              { id: 'all', label: 'All Mixed' },
              { id: 'ear', label: 'Ear (-n/-ng, u/ü)' },
              { id: 'allophone', label: 'IPA Shifts' }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => handleChangeFinalDrillFilter(f.id)}
                className={`py-1.5 px-1.5 rounded-[2px] text-[10px] font-black transition-all truncate ${
                  finalDrillFilter === f.id
                    ? 'bg-rose-600 text-white border border-rose-300 shadow'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="rounded-[2px] bg-slate-950/90 border border-slate-800 p-4 flex flex-col items-center text-center space-y-3.5">
            <div className="flex items-center gap-2 flex-wrap justify-center">
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-[2px] bg-rose-500/15 border border-rose-400/40 text-rose-200">
                {finalQuestion.contrastLabel}
              </span>
              <span className="text-[10px] font-bold uppercase px-2 py-1 rounded-[2px] bg-slate-900 border border-slate-700 text-slate-300">
                {finalQuestion.kind === 'ear' ? 'Listening Contrast' : 'IPA Knowledge Check'}
              </span>
            </div>

            <p className="font-clarity text-sm font-bold text-white leading-snug max-w-md">
              {finalQuestion.prompt}
            </p>

            {finalQuestion.kind === 'ear' ? (
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  if (finalQuestion.targetHanzi) {
                    speakMandarin(finalQuestion.targetHanzi, playRate);
                  }
                }}
                className="game-btn-3d px-5 py-3 rounded-[2px] bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white font-black text-xs border-2 border-amber-200 flex items-center gap-2 shadow-lg"
              >
                <Volume2
                  className={`w-4 h-4 ${
                    speakingState?.active && speakingState?.text === finalQuestion.targetHanzi
                      ? 'animate-pulse'
                      : ''
                  }`}
                />
                <span>Play Mystery Syllable ({isSlowMode ? '0.65×' : '1.0×'})</span>
              </button>
            ) : (
              <div className="px-4 py-2.5 rounded-[2px] bg-slate-900 border-2 border-slate-700 flex items-baseline gap-3">
                <span className="font-hanzi text-3xl font-black text-amber-300">
                  {finalQuestion.targetHanzi}
                </span>
                <span className="font-clarity text-xl font-extrabold text-white">
                  {finalQuestion.targetPinyin}
                </span>
              </div>
            )}

            <div
              className={`grid gap-2.5 w-full pt-1 ${
                finalQuestion.choices.length === 2
                  ? 'grid-cols-2'
                  : finalQuestion.choices.length === 3
                  ? 'grid-cols-1 sm:grid-cols-3'
                  : 'grid-cols-2'
              }`}
            >
              {finalQuestion.choices.map((choice) => {
                const isRevealed = selectedFinalAnswer !== null;
                const isChosen = selectedFinalAnswer === choice.id;

                const btnStyle = !isRevealed
                  ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                  : choice.isCorrect
                  ? 'bg-emerald-950/80 border-emerald-400 text-emerald-200'
                  : isChosen
                  ? 'bg-rose-950/80 border-rose-500 text-rose-200'
                  : 'bg-slate-950 border-slate-800 text-slate-500 opacity-65';

                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={isRevealed}
                    onClick={() => handleSubmitFinalAnswer(choice)}
                    className={`game-btn-3d p-3 rounded-[2px] border-2 flex flex-col items-center justify-center gap-1 transition-all ${btnStyle}`}
                  >
                    <span className="font-clarity text-lg font-black">
                      {choice.label}
                    </span>
                    {choice.subLabel && (
                      <span className="font-clarity text-[11px] font-semibold text-sky-300">
                        {choice.subLabel}
                      </span>
                    )}
                    {isRevealed && choice.hanzi && (
                      <span className="font-hanzi text-base font-black text-amber-300">
                        {choice.hanzi}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedFinalAnswer !== null && (() => {
              const correctChoice = finalQuestion.choices.find((c) => c.isCorrect);
              const isRight = correctChoice && selectedFinalAnswer === correctChoice.id;

              return (
                <div className="w-full pt-3 border-t border-slate-800 space-y-3 text-left">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1.5 flex-1 min-w-[200px]">
                      <div
                        className={`flex items-center gap-1.5 text-xs font-black ${
                          isRight ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isRight ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {isRight
                            ? 'Spot On!'
                            : `Correct Answer: ${correctChoice?.label || ''} (${finalQuestion.targetHanzi} ${finalQuestion.targetPinyin})`}
                        </span>
                      </div>
                      <p className="font-clarity text-xs text-slate-200">
                        Target:{' '}
                        <span className="font-hanzi text-sm font-black text-amber-300">
                          {finalQuestion.targetHanzi}
                        </span>{' '}
                        <strong className="text-white">{finalQuestion.targetPinyin}</strong>{' '}
                        {correctChoice?.subLabel && (
                          <span className="text-sky-300">{correctChoice.subLabel}</span>
                        )}
                      </p>
                      <p className="font-clarity text-[11px] text-slate-300 leading-relaxed">
                        {finalQuestion.tip}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <MandarinAudioControls
                        text={finalQuestion.targetHanzi}
                        isSlowMode={isSlowMode}
                        onSetSlowMode={onSetSlowMode}
                        speakMandarin={speakMandarin}
                        speakingState={speakingState}
                        size="sm"
                      />
                      <button
                        type="button"
                        onClick={handleNextFinalQuestion}
                        className="game-btn-3d px-4 py-2 rounded-[2px] bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs border-2 border-amber-100"
                      >
                        Next Question →
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODULE 3: COMBO LAB & TONES — LEARN (INITIAL × FINAL SANDBOX)
      ==================================================================== */}
      {activeModule === 'sandbox' && moduleTab === 'learn' && (
        <div className="rounded-[2px] bg-slate-800/95 border-2 border-emerald-500/60 p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-700/80 pb-2.5">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                Interactive Initial + Final Combination Sandbox
              </span>
              <h3 className="text-sm font-black text-white mt-0.5">
                Build Any Mandarin Syllable &amp; Hear All 4 Tones (1st 55, 2nd 35, 3rd 214, 4th 51)
              </h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-1 rounded-[2px] bg-emerald-500/15 border border-emerald-400/40 text-emerald-300">
              Strict Mandarin Phonotactics Active
            </span>
          </div>

          {/* Step 1: Pick an Initial */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300">
                Step 1: Select Initial Consonant (<span className="font-hanzi">声母</span>)
              </span>
              <span className="font-clarity text-xs font-bold text-slate-400">
                Selected: <strong className="text-white">{selectedInitial}</strong>
              </span>
            </div>
            <div className="flex items-center flex-wrap gap-1.5">
              {SANDBOX_INITIALS.map((initObj) => {
                const active = selectedInitial === initObj.id;
                const pairValid = isValidMandarinSyllable(initObj.id, selectedFinal);
                return (
                  <button
                    key={initObj.id}
                    type="button"
                    onClick={() => handleSelectSandboxInitial(initObj.id)}
                    className={`game-btn-3d px-2.5 py-1.5 rounded-[2px] border text-xs font-clarity font-black transition-all ${
                      active
                        ? 'bg-sky-500 text-slate-950 border-sky-200 shadow'
                        : pairValid
                        ? 'bg-slate-950 text-slate-200 border-slate-800 hover:border-sky-500/60'
                        : 'bg-slate-950/50 text-slate-600 border-slate-900'
                    }`}
                  >
                    <span>{initObj.label}</span>
                    {initObj.ipa && (
                      <span className="ml-1 text-[10px] opacity-80">[{initObj.ipa}]</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Pick a Final */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-300">
                Step 2: Select Final (<span className="font-hanzi">韵母</span>)
              </span>
              <span className="font-clarity text-xs font-bold text-slate-400">
                Selected: <strong className="text-white">-{selectedFinal}</strong>
              </span>
            </div>
            <div className="flex items-center flex-wrap gap-1.5">
              {SANDBOX_FINALS.map((finKey) => {
                const active = selectedFinal === finKey;
                const pairValid = isValidMandarinSyllable(selectedInitial, finKey);
                return (
                  <button
                    key={finKey}
                    type="button"
                    onClick={() => handleSelectSandboxFinal(finKey)}
                    className={`game-btn-3d px-2.5 py-1.5 rounded-[2px] border text-xs font-clarity font-black transition-all ${
                      active
                        ? 'bg-rose-500 text-white border-rose-200 shadow'
                        : pairValid
                        ? 'bg-slate-950 text-emerald-300 border-slate-800 hover:border-emerald-500/60'
                        : 'bg-slate-950/50 text-slate-600 border-slate-900'
                    }`}
                  >
                    -{finKey}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Combination Result & 4-Tone Player */}
          <div
            className={`rounded-[2px] bg-slate-950 border-2 p-4 space-y-3.5 ${
              combinedResult.isValid ? 'border-emerald-500/60' : 'border-rose-500/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                {combinedResult.isValid ? (
                  <>
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-[2px] bg-emerald-500/15 border border-emerald-400/40 text-emerald-300">
                      Valid Mandarin Syllable Combination
                    </span>
                    <div className="flex items-baseline gap-2.5 mt-1">
                      <span className="font-clarity text-2xl font-black text-white">
                        {activeSandboxResolved.syllableDisplay || combinedResult.orthographicBase}
                      </span>
                      <span className="font-hanzi text-2xl font-black text-amber-300">
                        {activeSandboxResolved.isToneGap ? 'Gap' : activeSandboxResolved.hanzi}
                      </span>
                      <span className="font-clarity text-base font-extrabold text-sky-300 px-2 py-0.5 rounded-[2px] bg-sky-500/15 border border-sky-400/40">
                        IPA {combinedResult.ipaBase}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase px-2.5 py-1 rounded-[2px] bg-rose-500/20 border border-rose-400/60 text-rose-300">
                      <X className="w-3.5 h-3.5 shrink-0" />
                      <span>Invalid Mandarin Combination</span>
                    </span>
                    <div className="flex items-baseline gap-2.5 mt-1">
                      <span className="font-clarity text-xl font-black text-rose-300">
                        {combinedResult.orthographicBase}
                      </span>
                      <span className="font-clarity text-xs font-bold text-slate-400">
                        Not attested in Standard Mandarin phonotactics
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Quick presets for tricky syllables */}
              <div className="flex items-center flex-wrap gap-1">
                {[
                  { label: 'sh + ua → shuā 刷', i: 'sh', f: 'ua', tone: 1 },
                  { label: 's + ui → suī 虽', i: 's', f: 'ui', tone: 1 },
                  { label: 'x + üe → xué 学', i: 'x', f: 'üe', tone: 2 },
                  { label: 'q + ü → qù 去', i: 'q', f: 'ü', tone: 4 },
                  { label: 'n + ü → nǚ 女', i: 'n', f: 'ü', tone: 3 },
                  { label: 'g + uo → guó 国', i: 'g', f: 'uo', tone: 2 }
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setSelectedInitial(preset.i);
                      setSelectedFinal(preset.f);
                      setSelectedTone(preset.tone);
                      const res = resolveSyllableToneHanzi(
                        preset.i,
                        preset.f,
                        preset.tone,
                        loadedCourseWords
                      );
                      if (res.isPhonotacticallyValid && !res.isToneGap && res.hanzi) {
                        speakMandarin(res.hanzi, playRate);
                      }
                    }}
                    className="px-2 py-1 rounded-[2px] bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-clarity font-bold text-amber-300"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`rounded-[2px] px-3 py-2 text-xs font-clarity flex items-start gap-2 border ${
                combinedResult.isValid
                  ? 'bg-slate-900/90 border-slate-800 text-slate-300'
                  : 'bg-rose-950/40 border-rose-500/50 text-rose-100'
              }`}
            >
              {combinedResult.isValid ? (
                <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <X className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{combinedResult.phonotacticRule}</span>
            </div>

            {/* 4-Tone Interactive Pitch Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {combinedResult.tones.map((tObj) => {
                const resolved = resolveSyllableToneHanzi(
                  selectedInitial,
                  selectedFinal,
                  tObj.tone,
                  loadedCourseWords
                );
                const isInvalidPair = !combinedResult.isValid || !resolved.isPhonotacticallyValid;
                const isGap = isInvalidPair || resolved.isToneGap || !resolved.hanzi;
                const isActiveTone = selectedTone === tObj.tone && !isGap;
                const ordinalLabel =
                  tObj.tone === 1
                    ? '1st 55'
                    : tObj.tone === 2
                    ? '2nd 35'
                    : tObj.tone === 3
                    ? '3rd 214'
                    : '4th 51';

                return (
                  <button
                    key={tObj.tone}
                    type="button"
                    disabled={isGap}
                    onClick={() => {
                      if (isGap) return;
                      soundFX.playPop();
                      setSelectedTone(tObj.tone);
                      speakMandarin(resolved.hanzi, playRate);
                    }}
                    className={`game-btn-3d rounded-[2px] border-2 p-3 flex flex-col items-center justify-between gap-2 text-center transition-all ${
                      isGap
                        ? 'bg-slate-950/60 border-slate-800/80 text-slate-600 opacity-60 cursor-not-allowed'
                        : isActiveTone
                        ? 'bg-slate-800/95 border-amber-400 shadow-md'
                        : 'bg-slate-900 hover:bg-slate-800/90 border-slate-700 hover:border-amber-400'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between text-[10px] font-black text-slate-400">
                      <span>{ordinalLabel}</span>
                      <span className={isGap ? 'text-slate-600' : 'text-amber-300'}>
                        {isInvalidPair ? 'Invalid' : isGap ? 'Gap' : `[${tObj.chaoNumber}]`}
                      </span>
                    </div>

                    <MiniChaoCurveSvg tone={tObj.tone} disabled={isGap} />

                    <div>
                      <div className="flex items-center justify-center gap-1.5">
                        <span className="font-clarity text-lg font-black text-white">
                          {resolved.syllableDisplay}
                        </span>
                        {isInvalidPair ? (
                          <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-[2px] bg-rose-950/80 border border-rose-700/60 text-rose-400">
                            Invalid
                          </span>
                        ) : isGap ? (
                          <span className="text-xs font-black uppercase px-1.5 py-0.5 rounded-[2px] bg-slate-900 border border-slate-700 text-slate-500">
                            Gap
                          </span>
                        ) : (
                          <span className="font-hanzi text-xl font-black text-amber-300">
                            {resolved.hanzi}
                          </span>
                        )}
                      </div>
                      <div className="font-clarity text-xs font-bold text-sky-300 mt-0.5">
                        {tObj.ipa}
                      </div>
                    </div>

                    <div className="w-full pt-1.5 border-t border-slate-800 flex items-center justify-between gap-1">
                      {isInvalidPair ? (
                        <span className="font-clarity text-[11px] font-bold text-rose-400/80 w-full text-center">
                          Invalid Combination
                        </span>
                      ) : isGap ? (
                        <span className="font-clarity text-[11px] font-bold text-slate-500 w-full text-center">
                          Tone Gap in Mandarin
                        </span>
                      ) : (
                        <>
                          <span className="font-hanzi text-sm font-black text-amber-300">
                            {resolved.hanzi}
                          </span>
                          <span className="font-clarity text-[11px] text-slate-300 truncate">
                            Tap to Hear {ordinalLabel}
                          </span>
                          <Volume2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODULE 3: COMBO LAB & TONES — PRACTICE (4-TONE EAR DRILL)
      ==================================================================== */}
      {activeModule === 'sandbox' && moduleTab === 'practice' && (
        <div className="rounded-[2px] bg-gradient-to-br from-slate-900 via-indigo-950/60 to-slate-950 border-2 border-amber-400/70 p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-2.5">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                4-Tone Ear Training Dojo ({QUIZ_ATTESTED_4_TONE_SYLLABLES.length} Full 4-Tone Syllables)
              </span>
              <h3 className="text-sm font-black text-white mt-0.5">
                Practice Syllable Tones (Identify 1st, 2nd, 3rd, or 4th Tone)
              </h3>
            </div>

            <div className="flex items-center gap-2 text-xs font-black">
              <span className="px-2.5 py-1 rounded-[2px] bg-slate-950 border border-slate-700 text-emerald-300">
                Score: {toneQuizStats.correct}/{toneQuizStats.total}
              </span>
              <span className="px-2.5 py-1 rounded-[2px] bg-amber-500/20 border border-amber-400/50 text-amber-300">
                Streak: {toneQuizStats.streak}🔥
              </span>
            </div>
          </div>

          <div className="rounded-[2px] bg-slate-950/90 border border-slate-800 p-4 flex flex-col items-center text-center space-y-3">
            <p className="font-clarity text-xs text-slate-300">
              Listen to the spoken syllable for base{' '}
              <strong className="text-amber-300">"{toneQuestion.syllableBase}"</strong> and select
              which of the 4 Mandarin tones was spoken:
            </p>

            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                handlePlayToneQuizPrompt();
              }}
              className="game-btn-3d px-5 py-3 rounded-[2px] bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white font-black text-xs border-2 border-amber-200 flex items-center gap-2 shadow-lg"
            >
              <Volume2
                className={`w-4 h-4 ${
                  speakingState?.active && speakingState?.text === toneQuestion.targetHanzi
                    ? 'animate-pulse'
                    : ''
                }`}
              />
              <span>Play Mystery Tone ({isSlowMode ? '0.65×' : '1.0×'})</span>
            </button>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full pt-1">
              {toneQuestion.allFourTones.map((option) => {
                const isRevealed = selectedToneAnswer !== null;
                const isTarget = option.tone === toneQuestion.targetTone;
                const isChosen = option.tone === selectedToneAnswer;

                const btnStyle = !isRevealed
                  ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                  : isTarget
                  ? 'bg-emerald-950/80 border-emerald-400 text-emerald-200'
                  : isChosen
                  ? 'bg-rose-950/80 border-rose-500 text-rose-200'
                  : 'bg-slate-950 border-slate-800 text-slate-500 opacity-65';

                const contourLabels = ['55 High Flat', '35 Rising', '214 Dipping', '51 Falling'];
                const ordinalLabels = ['1st', '2nd', '3rd', '4th'];

                return (
                  <button
                    key={option.tone}
                    type="button"
                    disabled={isRevealed}
                    onClick={() => handleSubmitToneAnswer(option.tone)}
                    className={`game-btn-3d p-3 rounded-[2px] border-2 flex flex-col items-center gap-1.5 transition-all ${btnStyle}`}
                  >
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                      {ordinalLabels[option.tone - 1]} ({contourLabels[option.tone - 1]})
                    </span>
                    <MiniChaoCurveSvg tone={option.tone} />
                    <div className="flex items-center justify-center gap-1.5">
                      <span className="font-clarity text-base font-black">
                        {option.pinyin}
                      </span>
                      {isRevealed && (
                        <span className="font-hanzi text-lg font-black text-amber-300">
                          {option.hanzi}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedToneAnswer !== null && (
              <div className="w-full pt-3 flex items-center justify-between gap-3 flex-wrap border-t border-slate-800">
                <div className="text-left">
                  <span
                    className={`text-xs font-black ${
                      selectedToneAnswer === toneQuestion.targetTone
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {selectedToneAnswer === toneQuestion.targetTone
                      ? '✓ Correct Tone Identified!'
                      : `✗ That was Tone ${toneQuestion.targetTone}: ${toneQuestion.targetPinyin} (${toneQuestion.targetHanzi})`}
                  </span>
                  <p className="font-clarity text-xs text-slate-300">
                    Spoken character:{' '}
                    <span className="font-hanzi font-black text-white">
                      {toneQuestion.targetHanzi}
                    </span>{' '}
                    ({toneQuestion.targetPinyin})
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleNextToneQuestion}
                  className="game-btn-3d px-4 py-2 rounded-[2px] bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs border-2 border-amber-100"
                >
                  Next Tone Question →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODULE 4: SANDHI & RULES (变调与规则) — LEARN
      ==================================================================== */}
      {activeModule === 'rules' && moduleTab === 'learn' && (() => {
        const filteredRules =
          activeRuleCategory === 'all'
            ? MANDARIN_PHONOLOGY_RULES
            : MANDARIN_PHONOLOGY_RULES.filter((r) => r.category === activeRuleCategory);

        const categoryBadgeStyle = (category) => {
          switch (category) {
            case 'sandhi':
              return 'bg-amber-500/20 border-amber-400/50 text-amber-200';
            case 'neutral_tone':
              return 'bg-sky-500/20 border-sky-400/50 text-sky-200';
            case 'erhua':
              return 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200';
            case 'orthography':
              return 'bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-200';
            default:
              return 'bg-slate-700/60 border-slate-500/50 text-slate-200';
          }
        };

        return (
          <div className="rounded-[2px] bg-slate-800/95 border-2 border-amber-500/60 p-4 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-2 flex-wrap border-b border-slate-700/80 pb-2.5">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  Phonology, Sandhi &amp; Pinyin Rules (<span className="font-hanzi">变调与语音规则</span>)
                </span>
                <h3 className="text-sm font-black text-white mt-0.5">
                  Mandatory Tone Changes, Neutral Tone, Erhua &amp; Spelling Guide
                </h3>
                <p className="font-clarity text-[11px] text-slate-300 mt-0.5">
                  Tap any Chinese example chip to hear natural spoken pronunciation at{' '}
                  <span className="text-amber-300 font-bold">{isSlowMode ? '0.65×' : '1.0×'}</span> speed.
                </p>
              </div>
              <span className="text-[10px] font-bold px-2 py-1 rounded-[2px] bg-amber-500/15 border border-amber-400/40 text-amber-200">
                {filteredRules.length} / {MANDARIN_PHONOLOGY_RULES.length} Rules
              </span>
            </div>

            {/* Category filter bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-slate-950 p-1 rounded-[2px] border border-slate-800">
              {PHONOLOGY_RULE_CATEGORIES.map((cat) => {
                const active = activeRuleCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setActiveRuleCategory(cat.id);
                    }}
                    className={`shrink-0 whitespace-nowrap py-1.5 px-2.5 rounded-[2px] text-[10px] font-black transition-all ${
                      active
                        ? 'bg-amber-600 text-white border border-amber-300 shadow'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {/* Rule cards */}
            <div className="space-y-3">
              {filteredRules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-[2px] bg-slate-900/95 border-2 border-slate-700 p-3.5 space-y-2.5"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`font-hanzi text-[10px] font-bold px-1.5 py-0.5 rounded-[2px] border ${categoryBadgeStyle(
                          rule.category
                        )}`}
                      >
                        {rule.chineseTag}
                      </span>
                      <h4 className="font-clarity text-sm font-extrabold text-white leading-snug">
                        {rule.title}
                      </h4>
                    </div>
                    <p className="font-clarity text-xs text-slate-300 mt-1 leading-relaxed">
                      {rule.summary}
                    </p>
                  </div>

                  {/* Highlighted Formula Strip */}
                  <div className="px-2.5 py-1.5 rounded-[2px] bg-slate-950 border border-amber-500/40 font-clarity text-[11px] font-bold text-amber-200 tracking-wide overflow-x-auto">
                    {rule.formula}
                  </div>

                  {/* Rule Details */}
                  {Array.isArray(rule.details) && rule.details.length > 0 && (
                    <ul className="space-y-1.5 pl-4 list-disc marker:text-amber-400">
                      {rule.details.map((bullet, idx) => (
                        <li
                          key={`${rule.id}_d_${idx}`}
                          className="font-clarity text-[11px] text-slate-300 leading-relaxed"
                        >
                          {bullet}
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Interactive Tap-to-Hear Example Chips */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {rule.examples.map((ex, idx) => {
                      const isSpeakingThis =
                        speakingState?.active && speakingState?.text === ex.hanzi;
                      const hasSpokenShift =
                        ex.spokenPinyin && ex.spokenPinyin !== ex.citationPinyin;

                      return (
                        <button
                          key={`${rule.id}_ex_${idx}_${ex.hanzi}`}
                          type="button"
                          onClick={() => {
                            soundFX.playPop();
                            speakMandarin(ex.hanzi, playRate);
                          }}
                          className={`text-left p-2.5 rounded-[2px] border-2 transition-all active:scale-[0.98] flex items-start justify-between gap-2 ${
                            isSpeakingThis
                              ? 'bg-amber-950/60 border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.28)]'
                              : 'bg-slate-800/80 border-slate-700 hover:border-amber-400/60 hover:bg-slate-800'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="font-hanzi text-lg font-bold text-white leading-none">
                                {ex.hanzi}
                              </span>
                              {hasSpokenShift ? (
                                <span className="font-clarity text-xs font-semibold text-slate-400 flex items-center gap-1 flex-wrap">
                                  <span>{ex.citationPinyin}</span>
                                  <span className="text-slate-500">→</span>
                                  <span className="text-amber-300 font-extrabold">
                                    {ex.spokenPinyin}
                                  </span>
                                </span>
                              ) : (
                                <span className="font-clarity text-xs font-bold text-sky-300">
                                  {ex.citationPinyin}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {ex.ipa && (
                                <span className="font-clarity text-[10px] font-semibold px-1.5 py-0.5 rounded-[2px] bg-slate-950 border border-slate-700 text-cyan-300">
                                  {ex.ipa}
                                </span>
                              )}
                              <span className="font-clarity text-[11px] font-medium text-slate-200">
                                {ex.meaning}
                              </span>
                            </div>

                            {ex.note && (
                              <p className="font-clarity text-[10px] text-amber-300/90 leading-snug">
                                {ex.note}
                              </p>
                            )}
                          </div>

                          <span
                            className={`shrink-0 mt-0.5 p-1.5 rounded-[2px] border ${
                              isSpeakingThis
                                ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                                : 'bg-slate-900 border-slate-700 text-slate-300'
                            }`}
                          >
                            <Volume2
                              className={`w-3.5 h-3.5 ${isSpeakingThis ? 'animate-pulse' : ''}`}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* ====================================================================
          MODULE 4: SANDHI & RULES — PRACTICE (ANTI-SPOILER RULES QUIZ)
      ==================================================================== */}
      {activeModule === 'rules' && moduleTab === 'practice' && (() => {
        const categoryMeta =
          PHONOLOGY_RULE_CATEGORIES.find((c) => c.id === ruleQuestion.category) ||
          PHONOLOGY_RULE_CATEGORIES[1];
        const correctOpt = ruleQuestion.options.find((o) => o.isCorrect);
        const isAnswered = selectedRuleAnswer !== null;
        const isRight = isAnswered && correctOpt && selectedRuleAnswer === correctOpt.id;

        return (
          <div className="rounded-[2px] bg-gradient-to-br from-slate-900 via-amber-950/30 to-slate-950 border-2 border-amber-400/70 p-4 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-2.5">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                  Sandhi, Neutral Tone, Erhua &amp; Spelling Quiz ({PHONOLOGY_RULES_QUIZ_ITEMS.length} Questions)
                </span>
                <h3 className="text-sm font-black text-white mt-0.5">
                  Predict Spoken Tone Changes &amp; Pinyin Rules
                </h3>
              </div>
              <div className="flex items-center gap-2 text-xs font-black">
                <span className="px-2.5 py-1 rounded-[2px] bg-slate-950 border border-slate-700 text-emerald-300">
                  Score: {ruleQuizStats.correct}/{ruleQuizStats.total}
                </span>
                <span className="px-2.5 py-1 rounded-[2px] bg-amber-500/20 border border-amber-400/50 text-amber-300">
                  Streak: {ruleQuizStats.streak}🔥
                </span>
              </div>
            </div>

            {/* Category Filter Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-slate-950 p-1 rounded-[2px] border border-slate-800">
              {PHONOLOGY_RULE_CATEGORIES.map((cat) => {
                const active = ruleQuizCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleChangeRuleQuizCategory(cat.id)}
                    className={`shrink-0 whitespace-nowrap py-1.5 px-2.5 rounded-[2px] text-[10px] font-black transition-all ${
                      active
                        ? 'bg-amber-600 text-white border border-amber-300 shadow'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="rounded-[2px] bg-slate-950/90 border border-slate-800 p-4 space-y-4">
              <div className="flex flex-col items-center text-center space-y-2.5">
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-[2px] bg-amber-500/15 border border-amber-400/40 text-amber-200">
                  {categoryMeta.label} (<span className="font-hanzi">{categoryMeta.chineseTag}</span>)
                </span>

                <div className="px-4 py-2.5 rounded-[2px] bg-slate-900 border-2 border-slate-700 flex items-baseline gap-3 flex-wrap justify-center">
                  <span className="font-hanzi text-3xl font-black text-white">
                    {ruleQuestion.hanzi}
                  </span>
                  {ruleQuestion.citationPinyin && (
                    <span className="font-clarity text-base font-bold text-slate-300">
                      Citation: <strong className="text-sky-300">{ruleQuestion.citationPinyin}</strong>
                    </span>
                  )}
                </div>

                <p className="font-clarity text-sm font-bold text-white leading-snug max-w-lg">
                  {ruleQuestion.prompt}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {ruleQuestion.options.map((opt) => {
                  const isChosen = selectedRuleAnswer === opt.id;
                  const btnStyle = !isAnswered
                    ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
                    : opt.isCorrect
                    ? 'bg-emerald-950/80 border-emerald-400 text-emerald-200'
                    : isChosen
                    ? 'bg-rose-950/80 border-rose-500 text-rose-200'
                    : 'bg-slate-950 border-slate-800 text-slate-500 opacity-65';

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => handleSubmitRuleAnswer(opt)}
                      className={`game-btn-3d text-left px-3.5 py-3 rounded-[2px] border-2 font-clarity text-xs font-bold transition-all ${btnStyle}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Post-Answer Feedback + Audio Realization (Anti-Spoiler: hidden until answered!) */}
              {isAnswered && (
                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1.5 flex-1 min-w-[200px]">
                      <div
                        className={`flex items-center gap-1.5 text-xs font-black ${
                          isRight ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isRight ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {isRight ? 'Rule Mastered!' : `Correct: ${correctOpt?.label || ''}`}
                        </span>
                      </div>
                      <p className="font-clarity text-xs text-slate-300 leading-relaxed">
                        {ruleQuestion.explanation}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <MandarinAudioControls
                        text={ruleQuestion.audioText || ruleQuestion.hanzi}
                        isSlowMode={isSlowMode}
                        onSetSlowMode={onSetSlowMode}
                        speakMandarin={speakMandarin}
                        speakingState={speakingState}
                        size="sm"
                      />
                      <button
                        type="button"
                        onClick={handleNextRuleQuestion}
                        className="game-btn-3d px-4 py-2 rounded-[2px] bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs border-2 border-amber-100"
                      >
                        Next Question →
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
