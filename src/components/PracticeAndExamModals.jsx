import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Volume2,
  CheckCircle2,
  Check,
  X,
  RotateCcw,
  Trophy,
  Eye,
  Play,
  ArrowLeft,
  ChevronRight,
  Flame,
  Clock,
  Headphones,
  Mic,
  SkipForward,
  Sparkles,
  Lock,
  MessageSquare,
  BookOpen,
  Square,
  Grid
} from 'lucide-react';
import { soundFX, speakMandarinGlobal } from '../audio/soundEngine.js';
import { isMediaRecorderSupported } from '../audio/voiceRecorder.js';
import {
  UNIT_1_WORDS,
  KNOWN_CHARACTER_INFO,
  WRITING_MASTERY_STAGES,
  MODALITY_META
} from '../data/curriculumData.js';
import {
  normalizeWordEntry,
  validateDictationInput,
  computeSpeechSimilarity,
  buildSentenceBuilderPuzzle,
  buildClozeExerciseData,
  selectPedagogicalDistractors,
  extractPrimaryMeaning,
  buildClassifierExerciseData,
  buildDialogueQaExerciseData,
  getUnlockedClassifierItems,
  getUnlockedDialoguePairs,
  buildNumbersTimeChallenge,
  validateNumbersTimeTypedInput,
  deriveWordTonePattern,
  buildToneChoiceOptions,
  buildToneSandhiOptions,
  extractDisyllabicTonePairWords,
  buildHskMockExamQuestions,
  getWordMasteryLevel,
  getWordWritingCompletions,
  getMasteryTierMeta,
  getAdaptiveWritingConfig,
  useSessionTimer,
  canExposeAudioBeforeAnswer,
  highlightRadicalOutlineStrokes,
  getWritingStageMeta,
  loadHanziWriterScript,
  buildConfusableDrillItems,
  CJK_SINGLE_CHAR_REGEX,
  extractWritableCjkChars,
  isWordDiscovered,
  isSpeechRecognitionSupported,
  fisherYatesShuffle,
  computePostAnswerAutoAdvanceMs
} from '../utils/mandarinHelpers.js';
import {
  ChaoToneVisualizer,
  MandarinAudioControls,
  SessionGameTopHud,
  SessionTimerBadge,
  InteractiveExampleText,
  VoiceCompareBar
} from './SharedHudAndAudio.jsx';
import {
  TranslationExerciseCard,
  OpenClozeCard,
  SyntaxTransformCard,
  ErrorSpotterCard
} from './GenerativeExerciseCards.jsx';
import {
  ContextualWritingCard,
  GrammarLabCard,
  MicroReadingCard,
  ParagraphClozeCard,
  adaptContextualWritingItem,
  normalizeGrammarLabItem,
  buildParticleContrastLabItem
} from './Phase4GenerativeCards.jsx';
import {
  generateSentenceForWord,
  generateSyntaxTransformItem,
  generateErrorSpotterItem,
  generateSeparableVerbLabItem,
  generateMicroReadingPassage,
  generateParagraphClozeItem
} from '../engine/grammarEngine.js';
import { mineCorpusSentences } from '../engine/corpusMiner.js';
import { getLessonDialogues } from '../engine/linguisticDataLoader.js';

export function ClozeExerciseCard({
  word,
  masteryLv = 0,
  masteryMap = {},
  courseWords,
  distractorContext,
  lessonPool = UNIT_1_WORDS,
  seed = 0,
  nodeLevel = 0,
  precomputedData = null,
  selectedOptionId,
  isCompleted,
  cardAnim = 'idle',
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onSelectOption,
  onInspectOpenChange = null
}) {
  const latestLessonPoolRef = useRef(lessonPool);
  latestLessonPoolRef.current = lessonPool;
  const latestDistractorContextRef = useRef(distractorContext);
  latestDistractorContextRef.current = distractorContext;
  const latestWordRef = useRef(word);
  latestWordRef.current = word;
  const clozeMemoKey = `${word?.id || word?.hanzi || ''}::${seed}::${nodeLevel}`;

  const fallbackClozeData = useMemo(
    () =>
      precomputedData
        ? null
        : buildClozeExerciseData(
            latestWordRef.current,
            latestLessonPoolRef.current,
            seed,
            nodeLevel,
            latestDistractorContextRef.current
          ),
    [precomputedData, clozeMemoKey]
  );
  const clozeData = precomputedData || fallbackClozeData;
  if (!clozeData) return null;

  // Anti-Spoiler Rule: Cloze tests contextual reading deduction.
  // Never expose audio or Pinyin hints before the learner selects an option.
  const canShowClozeAudioBeforeAnswer = canExposeAudioBeforeAnswer('cloze', true);
  const shouldShowPinyin = isCompleted;

  return (
    <div
      className={`my-auto rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl transition-all ${
        cardAnim === 'wrong'
          ? 'border-rose-500 animate-game-shake'
          : cardAnim === 'correct'
          ? 'border-emerald-400 animate-game-green-pulse'
          : 'border-cyan-500/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
          Fill-in-the-Blank • <span className="font-hanzi">选词填空</span>
        </span>
        {canShowClozeAudioBeforeAnswer && (
          <MandarinAudioControls
            text={clozeData.mandarinSentence}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            size="sm"
          />
        )}
      </div>

      {/* Sentence Prompt Card with [ ___ ] Blank */}
      <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 space-y-2 text-center">
        <span className="font-clarity text-sm font-bold text-amber-400 block">
          Select the missing Mandarin word for [ ___ ]:
        </span>
        <div className="font-hanzi text-xl font-black text-white tracking-wide leading-relaxed">
          {isCompleted ? clozeData.mandarinSentence : clozeData.blankSentence}
        </div>
        {shouldShowPinyin && (
          <div className="font-pinyin text-rose-300">{clozeData.pinyinSentence}</div>
        )}
        <div className="font-clarity text-[15px] text-slate-200 italic pt-1 border-t border-slate-800/80">
          "{clozeData.englishSentence}"
        </div>
      </div>

      {/* 4 Multiple-Choice Hanzi Options from the Same Lesson */}
      <div className="grid grid-cols-2 gap-2.5">
        {clozeData.options.map((opt) => {
          const isSelected = selectedOptionId === opt.id;
          let btnClass =
            'bg-slate-900/90 hover:bg-slate-850 border-slate-700 text-white';

          if (isCompleted && opt.isCorrect) {
            btnClass =
              'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-lg shadow-emerald-950/50';
          } else if (isSelected && !opt.isCorrect) {
            btnClass = 'bg-rose-500/25 border-rose-500 text-rose-200';
          }

          return (
            <button
              key={opt.id}
              type="button"
              disabled={isCompleted}
              onClick={() => onSelectOption(opt, clozeData)}
              className={`game-btn-3d font-clarity p-3.5 rounded-2xl border-2 flex flex-col items-center justify-center text-center transition-all ${btnClass}`}
            >
              <span className="font-hanzi text-xl font-black">{opt.hanzi}</span>
              {shouldShowPinyin && (
                <span className="font-clarity text-[16px] font-extrabold text-rose-300 mt-0.5">
                  {opt.pinyin}
                </span>
              )}
              {isCompleted && (
                <span className="font-clarity text-xs text-slate-200 mt-0.5 truncate max-w-full">
                  {opt.meaning}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {isCompleted && (
        <div
          className={`rounded-xl p-3 text-xs space-y-2 border ${
            clozeData.options.find((o) => o.id === selectedOptionId)?.isCorrect
              ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-black">
                {clozeData.options.find((o) => o.id === selectedOptionId)?.isCorrect
                  ? `✓ Correct! ${clozeData.targetWord.hanzi} (${clozeData.targetWord.pinyin})`
                  : `✗ Incorrect — Correct answer: ${clozeData.targetWord.hanzi} (${clozeData.targetWord.pinyin})`}
              </p>
              <p className="font-clarity text-[11px] opacity-85 italic mt-0.5">
                "{clozeData.englishSentence}"
              </p>
            </div>
            <MandarinAudioControls
              text={clozeData.mandarinSentence}
              isSlowMode={isSlowMode}
              onSetSlowMode={onSetSlowMode}
              speakMandarin={speakMandarin}
              speakingState={speakingState}
              size="sm"
            />
          </div>
          <div className="pt-1.5 border-t border-white/10">
            <InteractiveExampleText
              sentence={clozeData.mandarinSentence}
              speakMandarin={speakMandarin}
              masteryMap={masteryMap}
              courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonPool}
              charClassName="text-sm font-bold text-white"
              onInspectOpenChange={onInspectOpenChange}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MEASURE WORDS / CLASSIFIERS EXERCISE CARD (量词 — classifier_drill)
// Strict Anti-Spoiler: NO auto-play audio and NO Pinyin before answering.
// ============================================================================
export function ClassifierExerciseCard({
  item,
  masteryMap = {},
  courseWords,
  lessonPool = UNIT_1_WORDS,
  unlockedClassifiers = [],
  seed = 0,
  precomputedData = null,
  selectedOptionId,
  isCompleted,
  cardAnim = 'idle',
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onSelectOption,
  onInspectOpenChange = null
}) {
  const latestItemRef = useRef(item);
  latestItemRef.current = item;
  const latestUnlockedClassifiersRef = useRef(unlockedClassifiers);
  latestUnlockedClassifiersRef.current = unlockedClassifiers;
  const classifierMemoKey = `${item?.id || item?.noun || item?.classifier || ''}::${seed}`;

  const fallbackClassifierData = useMemo(
    () =>
      precomputedData
        ? null
        : buildClassifierExerciseData(
            latestItemRef.current,
            seed,
            latestUnlockedClassifiersRef.current
          ),
    [precomputedData, classifierMemoKey]
  );
  const classifierData = precomputedData || fallbackClassifierData;

  // Strict Anti-Spoiler Rule: Measure Words tests grammar/classifier recall.
  // Never expose audio or Pinyin hints before the learner selects a classifier.
  const canShowAudioBeforeAnswer = canExposeAudioBeforeAnswer('classifier_drill', true);
  const selectedOpt = classifierData.options.find((o) => o.id === selectedOptionId);
  const isSelectedCorrect = Boolean(selectedOpt?.isCorrect);

  return (
    <div
      className={`my-auto rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl transition-all ${
        cardAnim === 'wrong'
          ? 'border-rose-500 animate-game-shake'
          : cardAnim === 'correct'
          ? 'border-emerald-400 animate-game-green-pulse'
          : 'border-teal-500/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-teal-500/20 text-teal-300 border border-teal-400/40">
          Measure Words • <span className="font-hanzi">量词</span>
        </span>
        {canShowAudioBeforeAnswer && (
          <MandarinAudioControls
            text={classifierData.fullPhraseHanzi}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            size="sm"
          />
        )}
      </div>

      {/* Phrase Prompt Box: Number + [ ___ ] + Noun + English meaning (NO Pinyin pre-answer) */}
      <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 space-y-2 text-center">
        <span className="font-clarity text-xs font-bold uppercase tracking-wider text-amber-400 block">
          Choose the correct Mandarin measure word:
        </span>
        <div className="font-hanzi text-3xl font-black text-white tracking-wider leading-relaxed">
          {isCompleted ? classifierData.fullPhraseHanzi : classifierData.blankPhraseHanzi}
        </div>
        {isCompleted && (
          <div className="font-pinyin text-rose-300 text-base">
            {classifierData.fullPhrasePinyin}
          </div>
        )}
        <div className="font-clarity text-[15px] font-semibold text-slate-200 italic pt-1 border-t border-slate-800/80">
          "{classifierData.englishMeaning}"
        </div>
      </div>

      {/* 4 Square Classifier Options (Hanzi-only before answer; Pinyin revealed post-answer) */}
      <div className="grid grid-cols-2 gap-2.5">
        {classifierData.options.map((opt) => {
          const isSelected = selectedOptionId === opt.id;
          let btnClass =
            'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-white';

          if (isCompleted && opt.isCorrect) {
            btnClass =
              'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-lg shadow-emerald-950/50';
          } else if (isCompleted && isSelected && !opt.isCorrect) {
            btnClass = 'bg-rose-500/25 border-rose-500 text-rose-200';
          } else if (isCompleted) {
            btnClass = 'bg-slate-900/60 border-slate-800 text-slate-500 opacity-60';
          }

          return (
            <button
              key={opt.id}
              type="button"
              disabled={isCompleted}
              onClick={() => onSelectOption(opt, classifierData)}
              className={`game-btn-3d font-clarity p-3.5 rounded-2xl border-2 flex flex-col items-center justify-center text-center transition-all ${btnClass}`}
            >
              <span className="font-hanzi text-3xl font-black leading-none">
                {opt.classifier}
              </span>
              {isCompleted && (
                <>
                  <span className="font-clarity text-sm font-extrabold text-rose-300 mt-1">
                    {opt.pinyin}
                  </span>
                  <span className="font-clarity text-[10px] text-slate-300 mt-0.5 line-clamp-1">
                    {opt.usage}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {isCompleted && (
        <div
          className={`rounded-xl p-3 text-xs space-y-2 border ${
            isSelectedCorrect
              ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-black">
                {isSelectedCorrect
                  ? `✓ Correct! ${classifierData.fullPhraseHanzi} (${classifierData.fullPhrasePinyin})`
                  : `✗ Incorrect — Correct classifier: ${classifierData.classifier} → ${classifierData.fullPhraseHanzi} (${classifierData.fullPhrasePinyin})`}
              </p>
              {classifierData.grammarNote && (
                <p className="font-clarity text-[11px] opacity-90 mt-0.5">
                  {classifierData.grammarNote}
                </p>
              )}
            </div>
            <MandarinAudioControls
              text={classifierData.fullPhraseHanzi}
              isSlowMode={isSlowMode}
              onSetSlowMode={onSetSlowMode}
              speakMandarin={speakMandarin}
              speakingState={speakingState}
              size="sm"
            />
          </div>
          <div className="pt-1.5 border-t border-white/10">
            <InteractiveExampleText
              sentence={classifierData.fullPhraseHanzi}
              speakMandarin={speakMandarin}
              masteryMap={masteryMap}
              courseWords={
                Array.isArray(courseWords) && courseWords.length > 0
                  ? courseWords
                  : lessonPool
              }
              charClassName="text-sm font-bold text-white"
              onInspectOpenChange={onInspectOpenChange}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// CONVERSATIONAL Q&A MINI-DIALOGUE CARD (问答 — dialogue_qa)
// Strict Anti-Spoiler: NO auto-play audio before answer; NO Pinyin on Lv.4+ words.
// ============================================================================
export function DialogueQaExerciseCard({
  pair,
  unlockedPairs = [],
  masteryLv = 0,
  masteryMap = {},
  courseWords,
  lessonPool = UNIT_1_WORDS,
  nodeLevel = 0,
  seed = 0,
  precomputedData = null,
  selectedOptionId,
  isCompleted,
  cardAnim = 'idle',
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onSelectOption,
  onInspectOpenChange = null
}) {
  const latestPairRef = useRef(pair);
  latestPairRef.current = pair;
  const latestUnlockedPairsRef = useRef(unlockedPairs);
  latestUnlockedPairsRef.current = unlockedPairs;
  const dialogueMemoKey = `${pair?.id || pair?.questionHanzi || ''}::${seed}`;

  const fallbackDialogueData = useMemo(
    () =>
      precomputedData
        ? null
        : buildDialogueQaExerciseData(
            latestPairRef.current,
            seed,
            latestUnlockedPairsRef.current
          ),
    [precomputedData, dialogueMemoKey]
  );
  const dialogueData = precomputedData || fallbackDialogueData;

  // Anti-Spoiler Rule: Never auto-play audio or expose audio controls before answering.
  // Hide Pinyin hints before answering when word mastery is Lv. 4+ or on Run 2+/Trial 3.
  const canShowAudioBeforeAnswer = canExposeAudioBeforeAnswer('dialogue_qa', true);
  const hidePinyinBeforeAnswer = !isCompleted && (masteryLv >= 4 || nodeLevel >= 1);
  const selectedOpt = dialogueData.options.find((o) => o.id === selectedOptionId);
  const isSelectedCorrect = Boolean(selectedOpt?.isCorrect);

  return (
    <div
      className={`my-auto rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl transition-all ${
        cardAnim === 'wrong'
          ? 'border-rose-500 animate-game-shake'
          : cardAnim === 'correct'
          ? 'border-emerald-400 animate-game-green-pulse'
          : 'border-fuchsia-500/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/40 inline-flex items-center gap-1">
            <MessageSquare className="w-3 h-3" />
            <span>
              Conversational Q&A • <span className="font-hanzi">问答</span>
            </span>
          </span>
          {dialogueData.grammarTag && (
            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-950 text-amber-300 border border-amber-400/40 font-hanzi">
              {dialogueData.grammarTag}
            </span>
          )}
        </div>
        {canShowAudioBeforeAnswer && (
          <MandarinAudioControls
            text={dialogueData.questionHanzi}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            size="sm"
          />
        )}
      </div>

      {/* Speaker A Question Bubble */}
      <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
            Speaker A asks:
          </span>
          {hidePinyinBeforeAnswer && (
            <span className="text-[10px] font-bold text-slate-400">
              Lv.{masteryLv} • Pinyin Hidden
            </span>
          )}
        </div>
        <div className="font-hanzi text-2xl font-black text-white tracking-wide leading-snug">
          {dialogueData.questionHanzi}
        </div>
        {!hidePinyinBeforeAnswer && (
          <div className="font-clarity text-sm font-semibold text-rose-300">
            {dialogueData.questionPinyin}
          </div>
        )}
        {isCompleted && (
          <div className="font-clarity text-xs text-slate-300 italic pt-1 border-t border-slate-800/80">
            "{dialogueData.questionEnglish}"
          </div>
        )}
      </div>

      {/* 3 Mandarin Reply Options */}
      <div className="space-y-2">
        <span className="font-clarity text-xs font-bold uppercase tracking-wider text-slate-300 block">
          Choose the natural Mandarin reply (3 options):
        </span>
        {dialogueData.options.map((opt, idx) => {
          const isSelected = selectedOptionId === opt.id;
          const letter = ['A', 'B', 'C'][idx] || '•';
          let btnClass =
            'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-100';

          if (isCompleted && opt.isCorrect) {
            btnClass =
              'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-md';
          } else if (isCompleted && isSelected && !opt.isCorrect) {
            btnClass = 'bg-rose-500/20 border-rose-500 text-rose-200';
          } else if (isCompleted) {
            btnClass = 'bg-slate-900/60 border-slate-800 text-slate-500 opacity-60';
          }

          return (
            <button
              key={opt.id}
              type="button"
              disabled={isCompleted}
              onClick={() => onSelectOption(opt, dialogueData)}
              className={`game-btn-3d font-clarity w-full p-3 rounded-2xl border-2 text-left flex items-center justify-between gap-2.5 transition-all ${btnClass}`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <span
                  className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5 ${
                    isCompleted && opt.isCorrect
                      ? 'bg-emerald-400 text-slate-950'
                      : isCompleted && isSelected && !opt.isCorrect
                      ? 'bg-rose-500 text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {letter}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-hanzi text-lg font-black leading-snug">
                    {opt.hanzi}
                  </div>
                  {!hidePinyinBeforeAnswer && (
                    <div className="font-clarity text-xs font-semibold text-rose-300">
                      {opt.pinyin}
                    </div>
                  )}
                  {isCompleted && (
                    <div className="font-clarity text-[11px] text-slate-300 italic">
                      "{opt.english}"
                    </div>
                  )}
                </div>
              </div>
              {isCompleted && opt.isCorrect && (
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              {isCompleted && isSelected && !opt.isCorrect && (
                <X className="w-4 h-4 text-rose-400 shrink-0" />
              )}
            </button>
          );
        })}
      </div>

      {isCompleted && (
        <div
          className={`rounded-xl p-3 text-xs space-y-2 border ${
            isSelectedCorrect
              ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-black">
                {isSelectedCorrect
                  ? `✓ Natural Reply! ${dialogueData.correctReply.hanzi}`
                  : `✗ Mismatched Reply — Best answer: ${dialogueData.correctReply.hanzi}`}
              </p>
              <p className="font-clarity text-[11px] text-rose-200/90 mt-0.5">
                {dialogueData.correctReply.pinyin}
              </p>
              <p className="font-clarity text-[11px] opacity-85 italic">
                "{dialogueData.correctReply.english}"
              </p>
            </div>
            <MandarinAudioControls
              text={`${dialogueData.questionHanzi} ${dialogueData.correctReply.hanzi}`}
              isSlowMode={isSlowMode}
              onSetSlowMode={onSetSlowMode}
              speakMandarin={speakMandarin}
              speakingState={speakingState}
              size="sm"
            />
          </div>
          <div className="pt-1.5 border-t border-white/10">
            <InteractiveExampleText
              sentence={dialogueData.correctReply.hanzi}
              speakMandarin={speakMandarin}
              masteryMap={masteryMap}
              courseWords={
                Array.isArray(courseWords) && courseWords.length > 0
                  ? courseWords
                  : lessonPool
              }
              charClassName="text-sm font-bold text-white"
              onInspectOpenChange={onInspectOpenChange}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// CONFUSABLE CHARACTERS EXERCISE CARD (形近字 Visual Twins & 同音字 Homophones)
// Strict Anti-Spoiler: NO Pinyin & NO Audio before answering.
// Post-Answer: Full side-by-side comparison cards + MandarinAudioControls +
// InteractiveExampleText character inspector.
// ============================================================================
function ConfusableCharsExerciseCard({
  item,
  masteryMap = {},
  courseWords = [],
  lessonPool = [],
  selectedHanzi,
  isCompleted,
  cardAnim = 'idle',
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onSelectOption,
  onContinue = null,
  onInspectOpenChange = null
}) {
  if (!item || !Array.isArray(item.options) || item.options.length === 0) {
    return null;
  }

  const isHomophone = item.contrastType === 'homophone';
  const selectedOpt = item.options.find((o) => o.hanzi === selectedHanzi) || null;
  const correctOpt = item.options.find((o) => o.isCorrect) || item.options[0];
  const isSelectedCorrect = Boolean(selectedOpt?.isCorrect);
  const targetWord = item.targetWord || {};

  const inspectSentence =
    (typeof targetWord.exampleHanzi === 'string' && targetWord.exampleHanzi.trim()) ||
    item.options.map((o) => o.hanzi).join(' · ');

  const audioText =
    (typeof targetWord.exampleHanzi === 'string' && targetWord.exampleHanzi.trim()) ||
    correctOpt?.hanzi ||
    targetWord.hanzi ||
    '';

  const clozeParts =
    typeof item.contextCloze === 'string' && item.contextCloze.includes('[ ___ ]')
      ? item.contextCloze.split('[ ___ ]')
      : null;

  return (
    <div
      className={`my-auto rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl transition-all ${
        cardAnim === 'wrong'
          ? 'border-rose-500 animate-game-shake'
          : cardAnim === 'correct'
          ? 'border-emerald-400 animate-game-green-pulse'
          : 'border-teal-500/40'
      }`}
    >
      {/* Anti-Spoiler Header: NO audio controls before answering */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-teal-500/20 text-teal-300 border border-teal-400/40 inline-flex items-center gap-1">
            <Eye className="w-3 h-3" />
            <span>
              {isHomophone ? (
                <>
                  Homophones • <span className="font-hanzi">同音字</span>
                </>
              ) : (
                <>
                  Visual Twins • <span className="font-hanzi">形近字</span>
                </>
              )}
            </span>
          </span>
        </div>
        {!isCompleted && (
          <span className="font-clarity text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            No Pinyin • Visual Discrimination
          </span>
        )}
      </div>

      {/* Prompt Box: Target English Meaning + Optional [ ___ ] Context Cloze */}
      <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 space-y-2 text-center">
        <span className="font-clarity text-[10px] font-extrabold uppercase tracking-wider text-teal-300 block">
          Select the exact character for:
        </span>
        <div className="font-clarity text-xl font-black text-white leading-snug">
          {item.promptMeaning}
        </div>
        {item.contextCloze && (
          <div className="pt-2 border-t border-slate-800/80">
            <div className="font-hanzi text-lg font-bold text-slate-100 leading-relaxed">
              {clozeParts
                ? clozeParts.map((part, pIdx) => (
                    <React.Fragment key={pIdx}>
                      <span>{part}</span>
                      {pIdx < clozeParts.length - 1 && (
                        <span className="inline-block mx-1 px-2 py-0.5 rounded-md bg-teal-500/20 border border-teal-400/50 text-teal-200 font-clarity text-sm font-black align-middle">
                          {isCompleted ? correctOpt?.hanzi : '___'}
                        </span>
                      )}
                    </React.Fragment>
                  ))
                : item.contextCloze}
            </div>
          </div>
        )}
      </div>

      {/* 3–4 Large Hanzi-Only Buttons (ZERO Pinyin, ZERO English before answering) */}
      <div className="grid grid-cols-2 gap-3">
        {item.options.map((opt) => {
          const isSelected = selectedHanzi === opt.hanzi;
          let btnClass =
            'bg-slate-900/95 hover:bg-slate-800 border-slate-700 hover:border-teal-400/70 text-white';

          if (isCompleted && opt.isCorrect) {
            btnClass =
              'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-lg shadow-emerald-950/40';
          } else if (isCompleted && isSelected && !opt.isCorrect) {
            btnClass = 'bg-rose-500/20 border-rose-500 text-rose-200';
          } else if (isCompleted) {
            btnClass = 'bg-slate-900/60 border-slate-800 text-slate-400 opacity-65';
          }

          return (
            <button
              key={opt.hanzi}
              type="button"
              disabled={isCompleted}
              onClick={() => onSelectOption(opt, item)}
              className={`game-btn-3d relative min-h-[76px] px-3 py-3 rounded-2xl border-2 flex items-center justify-center transition-all ${btnClass}`}
            >
              <span className="font-hanzi text-3xl font-black tracking-wide leading-none">
                {opt.hanzi}
              </span>
              {isCompleted && opt.isCorrect && (
                <Check className="w-4 h-4 text-emerald-400 absolute top-2 right-2" />
              )}
              {isCompleted && isSelected && !opt.isCorrect && (
                <X className="w-4 h-4 text-rose-400 absolute top-2 right-2" />
              )}
            </button>
          );
        })}
      </div>

      {/* Post-Answer Side-by-Side Contrast Cards + Audio + Interactive Character Inspector */}
      {isCompleted && (
        <div
          className={`rounded-2xl p-3.5 text-xs space-y-3 border ${
            isSelectedCorrect
              ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-100'
              : 'bg-rose-500/15 border-rose-400/50 text-rose-100'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-black text-sm">
                {isSelectedCorrect
                  ? `✓ Sharp Eyes! ${correctOpt.hanzi} (${correctOpt.pinyin})`
                  : `✗ Confusable Twin — Correct: ${correctOpt.hanzi} (${correctOpt.pinyin})`}
              </p>
              {item.contrastNote && (
                <p className="font-clarity text-[11px] text-slate-200 leading-relaxed">
                  {item.contrastNote}
                </p>
              )}
            </div>
            {audioText && (
              <MandarinAudioControls
                text={audioText}
                isSlowMode={isSlowMode}
                onSetSlowMode={onSetSlowMode}
                speakMandarin={speakMandarin}
                speakingState={speakingState}
                size="sm"
              />
            )}
          </div>

          {/* Side-by-Side Comparison Cards for All Options in the Set */}
          <div className="grid grid-cols-2 gap-2">
            {item.options.map((opt) => (
              <div
                key={`cmp_${opt.hanzi}`}
                className={`rounded-xl p-2.5 border space-y-1 ${
                  opt.isCorrect
                    ? 'bg-emerald-950/60 border-emerald-400/60'
                    : selectedHanzi === opt.hanzi
                    ? 'bg-rose-950/50 border-rose-400/50'
                    : 'bg-slate-950/80 border-slate-700/70'
                }`}
              >
                <div className="flex items-baseline justify-between gap-1.5">
                  <span className="font-hanzi text-2xl font-black text-white leading-none">
                    {opt.hanzi}
                  </span>
                  <span className="font-pinyin text-xs font-bold text-rose-300 truncate">
                    {opt.pinyin || '—'}
                  </span>
                </div>
                <div className="font-clarity text-[11px] font-bold text-slate-100 leading-snug">
                  {opt.meaning}
                </div>
                <div className="font-clarity text-[10px] text-teal-300/90 leading-snug">
                  Radical: <span className="font-hanzi">{opt.radical || 'Component'}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Interactive Example Text (Tap any Hanzi to inspect strokes/radicals) */}
          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0 flex-1">
              <span className="font-clarity text-[10px] uppercase tracking-wider font-bold text-slate-300 block mb-1">
                Tap any character to inspect strokes &amp; radical:
              </span>
              <InteractiveExampleText
                sentence={inspectSentence}
                speakMandarin={speakMandarin}
                masteryMap={masteryMap}
                courseWords={
                  Array.isArray(courseWords) && courseWords.length > 0
                    ? courseWords
                    : lessonPool
                }
                charClassName="text-base font-bold text-white"
                onInspectOpenChange={onInspectOpenChange}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// TONE & SANDHI EAR DRILL MODAL (声调辨析)
// ============================================================================
export function ToneSandhiDrillModal({
  words = UNIT_1_WORDS,
  activeLessonWords = [],
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onRecordSkillEvent,
  onRecordStudySeconds,
  onClose,
  onComplete
}) {
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(true, onRecordStudySeconds);
  const [drillQueue] = useState(() => {
    const rawList = Array.isArray(words) && words.length > 0 ? words : UNIT_1_WORDS;
    const activeLessonSet = new Set(
      (Array.isArray(activeLessonWords) ? activeLessonWords : [])
        .map((w) => w?.hanzi)
        .filter(Boolean)
    );
    const seenHanzi = new Set();
    const uniqueWords = [];
    for (let i = 0; i < rawList.length; i++) {
      const norm = normalizeWordEntry(rawList[i], i);
      if (norm.hanzi && !seenHanzi.has(norm.hanzi)) {
        seenHanzi.add(norm.hanzi);
        uniqueWords.push(norm);
      }
    }
    const activePriority = [];
    const pastPriority = [];
    const activeStandard = [];
    const pastStandard = [];
    for (let i = 0; i < uniqueWords.length; i++) {
      const w = uniqueWords[i];
      const pattern = deriveWordTonePattern(w);
      if (!Array.isArray(pattern.tones) || pattern.tones.length < 1) {
        continue;
      }
      const isCurrentLesson = activeLessonSet.has(w.hanzi);
      if (pattern.isSandhi || pattern.tones.length >= 3) {
        if (isCurrentLesson) activePriority.push(w);
        else pastPriority.push(w);
      } else {
        if (isCurrentLesson) activeStandard.push(w);
        else pastStandard.push(w);
      }
    }
    const orderedPriority = [
      ...fisherYatesShuffle(activePriority),
      ...fisherYatesShuffle(pastPriority)
    ];
    const orderedStandard = [
      ...fisherYatesShuffle(activeStandard),
      ...fisherYatesShuffle(pastStandard)
    ];
    const TARGET_LEN = 10;
    const priorityCap = Math.min(6, orderedPriority.length);
    const selectedPriority = orderedPriority.slice(0, priorityCap);
    const remainingSlots = Math.max(0, TARGET_LEN - selectedPriority.length);
    const selectedStandard = orderedStandard.slice(0, remainingSlots);
    const backfillCount = Math.max(0, TARGET_LEN - selectedPriority.length - selectedStandard.length);
    const backfillPriority =
      backfillCount > 0 ? orderedPriority.slice(priorityCap, priorityCap + backfillCount) : [];
    const combined = fisherYatesShuffle([
      ...selectedPriority,
      ...selectedStandard,
      ...backfillPriority
    ]);
    const safeOrdered =
      combined.length > 0 ? combined : UNIT_1_WORDS.map((w, idx) => normalizeWordEntry(w, idx));
    const cap = Math.min(TARGET_LEN, safeOrdered.length);
    return safeOrdered.slice(0, cap);
  });

  const [stepIdx, setStepIdx] = useState(0);
  const [selectedChoiceId, setSelectedChoiceId] = useState(null);
  const [isAnswered, setIsAnswered] = useState(false);
  const [wasCorrect, setWasCorrect] = useState(false);
  const [cardAnim, setCardAnim] = useState('idle');
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [bonusXp, setBonusXp] = useState(0);
  const [xpPopupKey, setXpPopupKey] = useState(0);
  const [xpPopupAmount, setXpPopupAmount] = useState(5);

  const feedbackTimerRef = useRef(null);
  const passedWordsRef = useRef(new window.Map());
  const failedWordKeysRef = useRef(new Set());
  const currentWord = drillQueue[stepIdx] || drillQueue[0];
  const drillData = useMemo(
    () => buildToneSandhiOptions(drillQueue[stepIdx] || drillQueue[0], stepIdx),
    [drillQueue, stepIdx]
  );

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearFeedbackTimer();
    setSelectedChoiceId(null);
    setIsAnswered(false);
    setWasCorrect(false);
    setCardAnim('idle');
    speakMandarin(currentWord.hanzi);
    return () => clearFeedbackTimer();
  }, [stepIdx, currentWord.hanzi, speakMandarin, clearFeedbackTimer]);

  const handleCloseModal = () => {
    clearFeedbackTimer();
    flushSessionTime();
    onClose();
  };

  const handleSelectToneChoice = (choice) => {
    if (isAnswered) return;
    clearFeedbackTimer();
    setSelectedChoiceId(choice.id);
    setIsAnswered(true);

    let nextBonusXp = bonusXp;
    let nextMaxCombo = maxCombo;

    if (choice.isCorrect) {
      setWasCorrect(true);
      setCardAnim('correct');
      setTimeout(() => setCardAnim('idle'), 500);
      onRecordSkillEvent?.(currentWord, 'listening', { mistakesDelta: 0, completionsDelta: 1 });
      if (currentWord?.hanzi && !failedWordKeysRef.current.has(currentWord.hanzi)) {
        passedWordsRef.current.set(currentWord.hanzi, currentWord);
      }

      const nextCombo = combo + 1;
      nextMaxCombo = Math.max(maxCombo, nextCombo);
      setCombo(nextCombo);
      setMaxCombo(nextMaxCombo);
      soundFX.playCorrect(nextCombo);
      const comboBonus = nextCombo >= 2 ? Math.min(3, nextCombo - 1) : 0;
      const earned = 5 + comboBonus;
      nextBonusXp = bonusXp + earned;
      setBonusXp(nextBonusXp);
      setXpPopupAmount(earned);
      setXpPopupKey((k) => k + 1);
      speakMandarin(currentWord.hanzi);
    } else {
      setWasCorrect(false);
      soundFX.playMistake();
      setCombo(0);
      setCardAnim('wrong');
      setTimeout(() => setCardAnim('idle'), 450);
      onRecordSkillEvent?.(currentWord, 'listening', { mistakesDelta: 1, completionsDelta: 0 });
      if (currentWord?.hanzi) {
        failedWordKeysRef.current.add(currentWord.hanzi);
        passedWordsRef.current.delete(currentWord.hanzi);
      }
      if (currentWord?.id) {
        failedWordKeysRef.current.add(currentWord.id);
      }
      speakMandarin(currentWord.hanzi);
    }

    const delayMs = computePostAnswerAutoAdvanceMs({
      isCorrect: Boolean(choice.isCorrect),
      hasSandhiNote: Boolean(drillData?.correctPattern?.isSandhi),
      hasSubstantiveExplanation: Boolean(drillData?.correctPattern?.detailNote),
      explanationText: drillData?.correctPattern?.detailNote || ''
    });
    feedbackTimerRef.current = setTimeout(() => {
      if (stepIdx < drillQueue.length - 1) {
        setStepIdx((prev) => prev + 1);
      } else {
        flushSessionTime();
        onComplete(
          Array.from(passedWordsRef.current.values()),
          25 + nextBonusXp,
          nextMaxCombo,
          Array.from(failedWordKeysRef.current)
        );
      }
    }, delayMs);
  };

  const handleAdvanceToneSandhiNow = () => {
    clearFeedbackTimer();
    soundFX.playPop();
    if (stepIdx < drillQueue.length - 1) {
      setStepIdx((prev) => prev + 1);
    } else {
      flushSessionTime();
      onComplete(
        Array.from(passedWordsRef.current.values()),
        25 + bonusXp,
        maxCombo,
        Array.from(failedWordKeysRef.current)
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden">
        <div className="shrink-0 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-2">
          <SessionGameTopHud
            title="Tone & Sandhi Ear Drill • 声调辨析"
            subtitle={`Item ${stepIdx + 1} of ${drillQueue.length} • Listen & Identify Tones`}
            totalSegments={drillQueue.length}
            completedSegments={stepIdx + (isAnswered ? 1 : 0)}
            combo={combo}
            sessionSeconds={elapsedSeconds}
            xpPopupKey={xpPopupKey}
            xpPopupAmount={xpPopupAmount}
            onClose={handleCloseModal}
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 flex flex-col">
          <div className="my-auto space-y-4 py-2">
            <div
              className={`rounded-3xl bg-slate-800/90 border p-5 text-center space-y-3 shadow-xl transition-all ${
                cardAnim === 'wrong'
                  ? 'border-rose-500 animate-game-shake'
                  : cardAnim === 'correct'
                  ? 'border-emerald-400 animate-game-green-pulse'
                  : 'border-amber-500/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 flex items-center gap-1">
                  <Headphones className="w-3 h-3" />
                  <span>Pinyin Hidden • Ear Check</span>
                </span>
                <MandarinAudioControls
                  text={currentWord.hanzi}
                  isSlowMode={isSlowMode}
                  onSetSlowMode={onSetSlowMode}
                  speakMandarin={speakMandarin}
                  speakingState={speakingState}
                />
              </div>

              <div className="py-2 space-y-1.5">
                <div className="font-hanzi text-5xl font-black text-white tracking-wider">
                  {currentWord.hanzi}
                </div>
                <div className="font-clarity text-[15px] font-bold text-slate-300">
                  Meaning: <span className="text-emerald-300">{currentWord.meaning || currentWord.english}</span>
                </div>

                {isAnswered ? (
                  <div className="pt-2 space-y-1.5">
                    <div className="font-pinyin text-rose-400">
                      {currentWord.pinyin}{' '}
                      <span className="text-sm text-slate-400">({currentWord.pinyinNum})</span>
                    </div>
                    <ChaoToneVisualizer
                      pinyin={currentWord.pinyin}
                      hanzi={currentWord.hanzi}
                      compact
                    />
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950 border border-slate-800 font-clarity text-sm font-bold text-amber-300 mt-1">
                    <span>🔊 Listen carefully and choose the spoken tone pattern</span>
                  </div>
                )}
              </div>
            </div>

            {/* 4 Tone Pattern Choices derived from pinyinNum & Sandhi Rules */}
            <div className="space-y-2">
              <span className="font-clarity text-sm font-bold text-slate-300 block">
                Select the correct Tone & Sandhi pattern:
              </span>
              {drillData.choices.map((choice) => {
                const isSelected = selectedChoiceId === choice.id;
                let btnStyle =
                  'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-slate-100';
                if (isAnswered && choice.isCorrect) {
                  btnStyle =
                    'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-black';
                } else if (isAnswered && isSelected && !choice.isCorrect) {
                  btnStyle = 'bg-rose-500/20 border-rose-500 text-rose-200 font-bold';
                } else if (isAnswered) {
                  btnStyle = 'bg-slate-900 border-slate-800 text-slate-500 opacity-60';
                }

                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleSelectToneChoice(choice)}
                    className={`game-btn-3d font-clarity w-full p-3.5 rounded-2xl border text-left text-[15px] font-bold flex items-center justify-between transition-all ${btnStyle}`}
                  >
                    <span className="font-clarity">{choice.label}</span>
                    {isAnswered && choice.isCorrect && (
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    {isAnswered && isSelected && !choice.isCorrect && (
                      <X className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {isAnswered && (
              <div
                className={`rounded-2xl p-3 text-xs space-y-1 border ${
                  wasCorrect
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-black break-words">
                    {wasCorrect
                      ? `✓ Correct! ${drillData.correctPattern.label}`
                      : `✗ Incorrect — Correct answer: ${drillData.correctPattern.label}`}
                  </span>
                  {drillData.correctPattern.isSandhi && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 shrink-0">
                      ⚡ Sandhi Active
                    </span>
                  )}
                </div>
                <p className="text-[11px] opacity-90 break-words">{drillData.correctPattern.detailNote}</p>
              </div>
            )}
          </div>
        </div>

        {isAnswered && (
          <div className="shrink-0 border-t border-slate-800 bg-slate-950/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
            <p
              className={`font-clarity text-xs font-extrabold break-words ${
                wasCorrect ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {wasCorrect
                ? `✓ ${drillData.correctPattern.label}`
                : `✗ Answer: ${drillData.correctPattern.label}`}
            </p>
            <button
              type="button"
              onClick={handleAdvanceToneSandhiNow}
              className="game-btn-3d w-full py-2.5 rounded-[2px] bg-emerald-600 hover:bg-emerald-500 border-2 border-emerald-300 text-white font-pixel-header text-[9px] uppercase tracking-wider"
            >
              {stepIdx < drillQueue.length - 1 ? 'Continue →' : 'Finish →'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// HSK MOCK EXAM MODAL (模拟测试 • 20 QUESTIONS • 15-MIN TIMER)
// ============================================================================
export function HskMockExamModal({
  words = UNIT_1_WORDS,
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onRecordSkillEvent,
  onRecordStudySeconds,
  onClose,
  onComplete
}) {
  const [submitted, setSubmitted] = useState(false);
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(
    !submitted,
    onRecordStudySeconds
  );
  const [questions] = useState(() => buildHskMockExamQuestions(words));
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answersMap, setAnswersMap] = useState({});
  const [timeLeftSec, setTimeLeftSec] = useState(15 * 60);
  const [confirmEarlySubmit, setConfirmEarlySubmit] = useState(false);
  const [isAutoAdvancing, setIsAutoAdvancing] = useState(false);

  const feedbackTimerRef = useRef(null);
  const currentQ = questions[currentIdx] || questions[0];
  const answeredCount = Object.keys(answersMap).length;

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setIsAutoAdvancing(false);
    return () => clearFeedbackTimer();
  }, [currentIdx, clearFeedbackTimer]);

  // Auto-play audio ONLY for Part I Listening questions (never Part II Reading)
  useEffect(() => {
    const examModality =
      currentQ?.section === 'Listening' ? 'hsk_mock_listening' : 'hsk_mock_reading';
    if (
      !submitted &&
      canExposeAudioBeforeAnswer(examModality, true) &&
      currentQ?.audioText
    ) {
      speakMandarin(currentQ.audioText);
    }
  }, [currentIdx, submitted, currentQ, speakMandarin]);

  // 15-Minute Countdown Timer
  useEffect(() => {
    if (submitted) return;
    if (timeLeftSec <= 0) {
      handleFinalizeExam();
      return;
    }
    const timerId = setTimeout(() => {
      setTimeLeftSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timerId);
  }, [timeLeftSec, submitted]);

  const formatTimer = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleSelectAnswer = (optionId) => {
    if (submitted || isAutoAdvancing) return;
    clearFeedbackTimer();
    soundFX.playPop();
    setIsAutoAdvancing(true);
    setAnswersMap((prev) => ({
      ...prev,
      [currentQ.qNumber]: optionId
    }));

    feedbackTimerRef.current = setTimeout(() => {
      setIsAutoAdvancing(false);
      if (currentIdx < questions.length - 1) {
        setCurrentIdx((idx) => Math.min(questions.length - 1, idx + 1));
      }
    }, 500);
  };

  const handleFinalizeExam = () => {
    if (submitted) return;
    clearFeedbackTimer();
    setSubmitted(true);
    setConfirmEarlySubmit(false);
    soundFX.playVictory();

    questions.forEach((q) => {
      const picked = answersMap[q.qNumber];
      const isRight = picked === q.correctOptionId;
      const skillKey = q.section === 'Listening' ? 'listening' : 'recognition';
      onRecordSkillEvent?.(q.word, skillKey, {
        mistakesDelta: isRight ? 0 : 1,
        completionsDelta: isRight ? 1 : 0
      });
    });
  };

  const examReport = useMemo(() => {
    let listeningCorrect = 0;
    let readingCorrect = 0;
    let listeningTotal = 0;
    let readingTotal = 0;
    const missedItems = [];
    const failedKeys = new Set();
    const correctWordsByHanzi = new window.Map();

    questions.forEach((q) => {
      if (q.section === 'Listening') listeningTotal += 1;
      else readingTotal += 1;
      const chosenId = answersMap[q.qNumber];
      const chosenOption = q.options.find((o) => o.id === chosenId);
      const isCorrect = chosenId === q.correctOptionId;

      if (isCorrect) {
        if (q.section === 'Listening') listeningCorrect += 1;
        else readingCorrect += 1;
        if (q.word?.hanzi) {
          correctWordsByHanzi.set(q.word.hanzi, q.word);
        }
      } else {
        if (q.word?.hanzi) failedKeys.add(q.word.hanzi);
        if (q.word?.id) failedKeys.add(q.word.id);
        missedItems.push({
          ...q,
          userAnswerLabel: chosenOption ? chosenOption.label : 'No Answer Selected'
        });
      }
    });

    const totalQuestions = Math.max(1, questions.length);
    const totalCorrect = listeningCorrect + readingCorrect;
    const percentage = Math.round((totalCorrect / totalQuestions) * 100);
    const passThreshold = Math.ceil(totalQuestions * 0.6);
    const passed = totalCorrect >= passThreshold;
    const xpReward = 40 + (passed ? 25 : 0);
    const passedWords = Array.from(correctWordsByHanzi.values()).filter(
      (w) => !failedKeys.has(w.hanzi) && (!w.id || !failedKeys.has(w.id))
    );

    return {
      totalQuestions,
      listeningTotal,
      readingTotal,
      passThreshold,
      listeningCorrect,
      readingCorrect,
      totalCorrect,
      percentage,
      passed,
      missedItems,
      passedWords,
      failedWordKeys: Array.from(failedKeys),
      xpReward
    };
  }, [questions, answersMap]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden">
        {/* Top Exam Header */}
        <div className="shrink-0 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-2.5 space-y-2 border-b border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                clearFeedbackTimer();
                flushSessionTime();
                onClose();
              }}
              className="game-btn-3d px-2.5 py-1.5 rounded-[2px] bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 text-slate-200 flex items-center gap-1 text-xs font-bold shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Exit</span>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <SessionTimerBadge seconds={elapsedSeconds} />
              <div
                title="Exam Countdown Timer"
                className={`px-2 py-1 rounded-[2px] border-2 text-[10px] font-black font-pixel-ui flex items-center gap-1 shrink-0 ${
                  !submitted && timeLeftSec <= 120
                    ? 'bg-rose-600/30 border-rose-400 text-rose-200 animate-pulse'
                    : 'bg-slate-950 border-amber-500/70 text-amber-300'
                }`}
              >
                <Clock className="w-3 h-3 shrink-0" />
                <span>{formatTimer(timeLeftSec)}</span>
              </div>
            </div>
          </div>

          <div className="w-full min-w-0">
            <span className="font-pixel-header text-[9px] uppercase text-amber-400 block truncate">
              HSK Mock Exam • <span className="font-hanzi">模拟测试</span>
            </span>
            <span className="font-clarity text-xs font-semibold text-slate-300 block truncate mt-0.5">
              {submitted
                ? 'Official Score Report'
                : `Answered ${answeredCount} / ${examReport.totalQuestions} • No Instant Feedback`}
            </span>
          </div>

          {/* 20-Question Navigator Strip */}
          {!submitted && (
            <div className="grid grid-cols-10 gap-1 pt-0.5">
              {questions.map((q, idx) => {
                const isAnswered = Boolean(answersMap[q.qNumber]);
                const isCurrent = idx === currentIdx;
                return (
                  <button
                    key={q.qNumber}
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setCurrentIdx(idx);
                    }}
                    className={`h-6 rounded-lg text-[10px] font-black border transition-all ${
                      isCurrent
                        ? 'bg-amber-500 text-slate-950 border-amber-200 scale-105 shadow'
                        : isAnswered
                        ? 'bg-sky-500/25 border-sky-400/60 text-sky-200'
                        : 'bg-slate-950 border-slate-800 text-slate-500'
                    }`}
                  >
                    {q.qNumber}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* EXAM SCROLLABLE BODY */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 flex flex-col">
        {!submitted ? (
          <div className="my-auto space-y-4 py-2">
            <div className="rounded-3xl bg-slate-800/90 border border-slate-700 p-4 space-y-3.5 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                    currentQ.section === 'Listening'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                  }`}
                >
                  Part{' '}
                  {currentQ.section === 'Listening'
                    ? `I • Listening (1–${examReport.listeningTotal})`
                    : `II • Reading (${examReport.listeningTotal + 1}–${examReport.totalQuestions})`}
                </span>
                <span className="text-xs font-black text-slate-300">
                  Question {currentQ.qNumber} / {examReport.totalQuestions}
                </span>
              </div>

              <p className="font-clarity text-[15px] font-bold text-slate-200">{currentQ.prompt}</p>

              {/* Question Prompt Box */}
              <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 text-center space-y-2.5">
                {canExposeAudioBeforeAnswer(
                  currentQ.section === 'Listening' ? 'hsk_mock_listening' : 'hsk_mock_reading',
                  true
                ) ? (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                      <Headphones className="w-6 h-6" />
                    </div>
                    <p className="font-clarity text-[15px] font-bold text-slate-200">
                      {currentQ.displayPromptSub}
                    </p>
                    <MandarinAudioControls
                      text={currentQ.audioText}
                      isSlowMode={isSlowMode}
                      onSetSlowMode={onSetSlowMode}
                      speakMandarin={speakMandarin}
                      speakingState={speakingState}
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5 py-1">
                    <div className="font-hanzi text-2xl font-black text-white tracking-wide">
                      {currentQ.displayPromptHanzi}
                    </div>
                    <div className="font-clarity text-[16px] font-semibold text-rose-300">
                      {currentQ.displayPromptSub}
                    </div>
                  </div>
                )}
              </div>

              {/* 4 Multiple-Choice Options */}
              <div className="space-y-2">
                {currentQ.options.map((opt, oIdx) => {
                  const isPicked = answersMap[currentQ.qNumber] === opt.id;
                  const letter = ['A', 'B', 'C', 'D'][oIdx] || '•';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectAnswer(opt.id)}
                      className={`game-btn-3d font-clarity w-full p-3.5 rounded-2xl border text-left text-[15px] font-bold flex items-center justify-between gap-2 transition-all ${
                        isPicked
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-extrabold shadow-md'
                          : 'bg-slate-900/90 hover:bg-slate-850 border-slate-700 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 ${
                            isPicked
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {letter}
                        </span>
                        <span className="truncate font-clarity font-hanzi">{opt.label}</span>
                      </div>
                      {isPicked && (
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 shrink-0">
                          Selected
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {confirmEarlySubmit && (
              <div className="rounded-2xl bg-amber-500/15 border border-amber-400/50 p-3.5 space-y-2.5 text-xs">
                <p className="font-bold text-amber-200">
                  You have answered {answeredCount} of {examReport.totalQuestions} questions. Submit your HSK Mock Exam now?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmEarlySubmit(false)}
                    className="flex-1 py-2 rounded-xl bg-slate-900 text-slate-300 font-bold"
                  >
                    Keep Working
                  </button>
                  <button
                    type="button"
                    onClick={handleFinalizeExam}
                    className="flex-1 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black"
                  >
                    Submit & Grade Exam
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* FINAL HSK SCORE REPORT VIEW */
          <div className="my-auto space-y-4 py-3">
            <div
              className={`rounded-3xl border p-5 text-center space-y-3 shadow-2xl ${
                examReport.passed
                  ? 'bg-gradient-to-b from-emerald-950/70 to-slate-900 border-emerald-400/50'
                  : 'bg-gradient-to-b from-rose-950/60 to-slate-900 border-rose-500/50'
              }`}
            >
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase border bg-slate-950/80 border-slate-700">
                {examReport.passed ? (
                  <span className="text-emerald-400">★ HSK Mock Exam Passed (<span className="font-hanzi">合格</span>)</span>
                ) : (
                  <span className="text-rose-400">
                    Needs Review • Pass Mark: {examReport.passThreshold}/{examReport.totalQuestions} (60%)
                  </span>
                )}
              </div>

              <div className="text-4xl font-black text-white">
                {examReport.totalCorrect} / {examReport.totalQuestions}{' '}
                <span className="text-lg text-amber-300">({examReport.percentage}%)</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-2.5">
                  <div className="text-[10px] font-extrabold uppercase text-emerald-400">
                    Listening (<span className="font-hanzi">听力</span>)
                  </div>
                  <div className="text-base font-black text-white mt-0.5">
                    {examReport.listeningCorrect} / {examReport.listeningTotal}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-2.5">
                  <div className="text-[10px] font-extrabold uppercase text-sky-400">
                    Reading (<span className="font-hanzi">阅读</span>)
                  </div>
                  <div className="text-base font-black text-white mt-0.5">
                    {examReport.readingCorrect} / {examReport.readingTotal}
                  </div>
                </div>
              </div>
            </div>

            {/* Missed Questions Review List */}
            <div className="rounded-2xl bg-slate-800/85 border border-slate-700 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                  Missed Items Review ({examReport.missedItems.length})
                </h3>
                <span className="text-[10px] font-bold text-amber-300">
                  Tap Speaker to Listen
                </span>
              </div>

              {examReport.missedItems.length === 0 ? (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3 text-center text-xs font-bold text-emerald-200">
                  Perfect {examReport.totalQuestions}/{examReport.totalQuestions} Score! Zero missed questions!
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {examReport.missedItems.map((item) => (
                    <div
                      key={item.qNumber}
                      className="rounded-xl bg-slate-950/90 border border-rose-500/30 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-rose-300">
                          Q{item.qNumber} ({item.section} • {item.subType})
                        </span>
                        <button
                          type="button"
                          onClick={() => speakMandarin(item.audioText || item.word.hanzi)}
                          className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-[10px] font-bold flex items-center gap-1"
                        >
                          <Volume2 className="w-3 h-3" />
                          <span className="font-hanzi">{item.word.hanzi}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Your Answer:{' '}
                        <span className="text-rose-300 font-semibold font-hanzi">
                          {item.userAnswerLabel}
                        </span>
                      </p>
                      <p className="text-[11px] text-emerald-300 font-bold font-hanzi">
                        ✓ Correct: {item.correctAnswerText}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        </div>

        {/* Sticky Bottom Navigation / Submit Controls */}
        <div className="shrink-0 border-t border-slate-800 bg-slate-950/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {!submitted ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => {
                  clearFeedbackTimer();
                  soundFX.playPop();
                  setCurrentIdx((i) => Math.max(0, i - 1));
                }}
                className="game-btn-3d px-3.5 py-3 rounded-xl bg-slate-800 disabled:opacity-40 text-xs font-bold text-slate-200 border-b-4 border-slate-950 shrink-0"
              >
                Prev
              </button>

              <button
                type="button"
                onClick={() => {
                  clearFeedbackTimer();
                  if (answeredCount < examReport.totalQuestions && !confirmEarlySubmit) {
                    setConfirmEarlySubmit(true);
                  } else {
                    handleFinalizeExam();
                  }
                }}
                className="game-btn-3d flex-1 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-500 text-slate-950 font-black text-xs shadow-lg border-b-4 border-emerald-700"
              >
                Submit Exam ({answeredCount}/{examReport.totalQuestions} Answered)
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                flushSessionTime();
                onComplete(
                  examReport.passedWords,
                  examReport.xpReward,
                  examReport.totalCorrect,
                  examReport.failedWordKeys
                );
              }}
              className="game-btn-3d w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-emerald-500 text-slate-950 font-black text-xs shadow-lg border-b-4 border-emerald-700 flex items-center justify-center gap-2"
            >
              <Trophy className="w-4 h-4" />
              <span>Claim HSK Exam Reward (+{examReport.xpReward} XP)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// DYNAMIC MULTI-MODALITY SESSION MODAL
// ============================================================================
export function AdaptiveMixedSessionModal({
  stageId = null,
  sessionConfig,
  courseWords,
  distractorContext,
  enrichedUnlockedWords,
  progress,
  wordNotes = {},
  onSaveWordNote,
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onRecordSkillEvent,
  onRecordStudySeconds,
  onClose,
  onComplete
}) {
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(true, onRecordStudySeconds);
  const queue = sessionConfig?.queue || [];
  const [stepIdx, setStepIdx] = useState(0);

  // Gamified Combo & Floating XP states
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [bonusXp, setBonusXp] = useState(0);
  const [xpPopupKey, setXpPopupKey] = useState(0);
  const [xpPopupAmount, setXpPopupAmount] = useState(5);
  const [stepCompleted, setStepCompleted] = useState(false);
  const [stepResultStatus, setStepResultStatus] = useState(null); // null | 'correct' | 'wrong' | 'skipped'
  const [cardAnim, setCardAnim] = useState('idle');

  // Sub-state for 'recognition' modality
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [recogAnswered, setRecogAnswered] = useState(false);
  const [recogSelectedOption, setRecogSelectedOption] = useState(null);

  const initialWritingCompletionsRef = useRef(null);
  if (initialWritingCompletionsRef.current === null) {
    const snapshot = new window.Map();
    queue.forEach((qItem) => {
      const w = qItem?.word;
      const key = w?.hanzi || w?.id;
      if (key && !snapshot.has(key)) {
        snapshot.set(key, getWordWritingCompletions(progress, w));
      }
    });
    initialWritingCompletionsRef.current = snapshot;
  }

  const getSnapshottedWritingCompletions = useCallback(
    (wordObj) => {
      const key = wordObj?.hanzi || wordObj?.id;
      if (key && initialWritingCompletionsRef.current?.has(key)) {
        return initialWritingCompletionsRef.current.get(key);
      }
      return getWordWritingCompletions(progress, wordObj);
    },
    [progress]
  );

  // Sub-state for 'writing' modality
  const [charIndex, setCharIndex] = useState(0);
  const [charStage, setCharStage] = useState(() => {
    const firstWord = queue[0]?.word || UNIT_1_WORDS[0];
    return getAdaptiveWritingConfig(
      getWordMasteryLevel(progress?.mastery, firstWord),
      Number(sessionConfig?.nodeLevel || 0),
      getSnapshottedWritingCompletions(firstWord)
    ).initialStage;
  });
  const [scriptStatus, setScriptStatus] = useState('loading');
  const [charLoadError, setCharLoadError] = useState(false);
  const [writerModeStatus, setWriterModeStatus] = useState('quiz');
  const [strokeStats, setStrokeStats] = useState({
    completedStrokes: 0,
    totalStrokes: 0,
    mistakesOnCurrent: 0,
    totalMistakes: 0,
    hintTriggered: false
  });
  const [mixedCharStrokeMeta, setMixedCharStrokeMeta] = useState({
    strokeCount: null,
    radStrokes: []
  });
  const [completedCharsInWord, setCompletedCharsInWord] = useState([]);
  const [wordWritingXpAwarded, setWordWritingXpAwarded] = useState(false);
  const [charMissCount, setCharMissCount] = useState(0);
  const [touchNudgeMessage, setTouchNudgeMessage] = useState('');
  const writerTargetRef = useRef(null);
  const writerInstanceRef = useRef(null);
  const writerStageTransitionTimerRef = useRef(null);
  const feedbackTimerRef = useRef(null);
  const charMissCountRef = useRef(0);
  const writingFailedOnWordRef = useRef(false);
  const passedWordsRef = useRef(new window.Map());
  const failedWordKeysRef = useRef(new Set());

  // Sub-state for 'listening' / 'dictation' and 'tone_choice' modalities
  const [dictationSubMode, setDictationSubMode] = useState('pinyin');
  const [dictationInput, setDictationInput] = useState('');
  const [dictationResult, setDictationResult] = useState(null);
  const [toneChoiceSelectedId, setToneChoiceSelectedId] = useState(null);

  // Sub-state for 'speaking' modality
  const [isRecording, setIsRecording] = useState(false);
  const [recognizedText, setRecognizedText] = useState('');
  const [similarityData, setSimilarityData] = useState(null);
  const [speakingSkipped, setSpeakingSkipped] = useState(false);
  const [micErrorMsg, setMicErrorMsg] = useState('');
  const [micFallbackTriggered, setMicFallbackTriggered] = useState(false);
  const [selfCheckPracticeMarked, setSelfCheckPracticeMarked] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const recognitionRef = useRef(null);
  const selfCheckMistakeLoggedRef = useRef(false);
  const useSelfCheckSpeaking =
    !isSpeechRecognitionSupported() || !isOnline || micFallbackTriggered;

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Sub-state for 'sentence_builder' modality
  const [selectedSentenceTiles, setSelectedSentenceTiles] = useState([]);
  const [sentenceCheckStatus, setSentenceCheckStatus] = useState(null);

  // Sub-state for 'cloze', 'classifier_drill', 'dialogue_qa', and 'confusable_chars' modalities
  const [clozeSelectedId, setClozeSelectedId] = useState(null);
  const [classifierSelectedId, setClassifierSelectedId] = useState(null);
  const [dialogueSelectedId, setDialogueSelectedId] = useState(null);
  const [confusableSelectedHanzi, setConfusableSelectedHanzi] = useState(null);
  const [showPinyinHint, setShowPinyinHint] = useState(false);
  const [isInspectingExample, setIsInspectingExample] = useState(false);
  const [pauseAutoAdvance, setPauseAutoAdvance] = useState(false);

  const currentItem = queue[stepIdx] || queue[0];
  const currentWord = currentItem?.word || UNIT_1_WORDS[0];
  const currentModality = currentItem?.modality || 'recognition';
  const nodeLevel = Number(sessionConfig?.nodeLevel || 0);
  const isRun2OrHigher = nodeLevel >= 1;
  const isMasteryTrial = nodeLevel >= 2;
  const currentWordChars = useMemo(() => extractWritableCjkChars(currentWord), [currentWord]);
  const currentChar = currentWordChars[charIndex] || currentWordChars[0] || '';
  const masteryLv = getWordMasteryLevel(progress?.mastery, currentWord);
  const masteryTierMeta = getMasteryTierMeta(masteryLv);
  const currentWritingCompletions = getSnapshottedWritingCompletions(currentWord);
  const writingConfig = getAdaptiveWritingConfig(
    masteryLv,
    nodeLevel,
    currentWritingCompletions
  );

  const autoAdvanceDelayRef = useRef(1600);
  const wasInspectingExampleRef = useRef(false);

  const recordStepOutcome = useCallback((wordObj, passed) => {
    if (!wordObj || !wordObj.hanzi) return;
    if (passed) {
      if (
        !failedWordKeysRef.current.has(wordObj.hanzi) &&
        (!wordObj.id || !failedWordKeysRef.current.has(wordObj.id))
      ) {
        passedWordsRef.current.set(wordObj.hanzi, wordObj);
      }
    } else {
      failedWordKeysRef.current.add(wordObj.hanzi);
      if (wordObj.id) failedWordKeysRef.current.add(wordObj.id);
      passedWordsRef.current.delete(wordObj.hanzi);
    }
  }, []);

  const clearWriterTransitionTimer = useCallback(() => {
    if (writerStageTransitionTimerRef.current) {
      clearTimeout(writerStageTransitionTimerRef.current);
      writerStageTransitionTimerRef.current = null;
    }
  }, []);

  const clearAllSessionTimers = useCallback(() => {
    if (writerStageTransitionTimerRef.current) {
      clearTimeout(writerStageTransitionTimerRef.current);
      writerStageTransitionTimerRef.current = null;
    }
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  const lessonWordPool = useMemo(() => {
    const map = new window.Map();
    queue.forEach((q) => {
      if (q.word?.hanzi) map.set(q.word.hanzi, q.word);
    });
    if (map.size === 0) {
      UNIT_1_WORDS.forEach((w) => {
        if (!map.has(w.hanzi)) map.set(w.hanzi, w);
      });
    }
    return Array.from(map.values());
  }, [queue]);

  // Store volatile parent props in refs updated on render so answering a step (which updates
  // progress/discoveredWords/distractorContext) NEVER reshuffles options or regenerates prompts mid-step.
  const stageIdRef = useRef(stageId);
  stageIdRef.current = stageId;
  const distractorContextRef = useRef(distractorContext);
  distractorContextRef.current = distractorContext;
  const courseWordsRef = useRef(courseWords);
  courseWordsRef.current = courseWords;
  const enrichedUnlockedWordsRef = useRef(enrichedUnlockedWords);
  enrichedUnlockedWordsRef.current = enrichedUnlockedWords;
  const activeWordsRef = useRef(lessonWordPool);
  activeWordsRef.current = lessonWordPool;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const currentItemRef = useRef(currentItem);
  currentItemRef.current = currentItem;
  const currentWordRef = useRef(currentWord);
  currentWordRef.current = currentWord;
  const recentDistractorsRef = useRef([]);

  const baseStepMemoKey = `${stepIdx}::${currentItem?.stepId || ''}::${currentWord?.id || currentWord?.hanzi || ''}::${currentModality}::${nodeLevel}`;

  const sentencePuzzle = useMemo(() => {
    const item = currentItemRef.current;
    const word = currentWordRef.current;
    const modality = item?.modality || 'recognition';
    if (modality !== 'sentence_builder') return null;

    const rawPool =
      Array.isArray(enrichedUnlockedWordsRef.current) &&
      enrichedUnlockedWordsRef.current.length > 0
        ? enrichedUnlockedWordsRef.current
        : activeWordsRef.current;

    const isMapStage =
      (stageIdRef.current !== null && stageIdRef.current !== undefined) ||
      (sessionConfig?.stageId !== null && sessionConfig?.stageId !== undefined);
    const isSmartReview = !isMapStage;
    let sentenceBuilderPool = rawPool;
    if (isSmartReview) {
      const discoveredPool = rawPool.filter((w) =>
        isWordDiscovered(w, progressRef.current)
      );
      if (discoveredPool.length >= 4) {
        sentenceBuilderPool = discoveredPool;
      }
    }

    let genSentence = null;
    try {
      genSentence = generateSentenceForWord(word, sentenceBuilderPool);
    } catch (err) {
      console.warn('[AdaptiveMixedSessionModal] Sentence Builder generative fallback:', err);
    }

    try {
      return buildSentenceBuilderPuzzle(word, sentenceBuilderPool, genSentence);
    } catch (err) {
      console.warn('[AdaptiveMixedSessionModal] buildSentenceBuilderPuzzle failed:', err);
      return null;
    }
  }, [baseStepMemoKey]);

  const isGenerativeModality =
    currentModality === 'translation_prod' ||
    currentModality === 'open_cloze' ||
    currentModality === 'syntax_transform' ||
    currentModality === 'error_spotter' ||
    currentModality === 'contextual_writing' ||
    currentModality === 'grammar_lab' ||
    currentModality === 'micro_reading' ||
    currentModality === 'paragraph_cloze';

  const activeGenerativeItem = useMemo(() => {
    const item = currentItemRef.current;
    const word = currentWordRef.current;
    const modality = item?.modality || 'recognition';
    const isGen =
      modality === 'translation_prod' ||
      modality === 'open_cloze' ||
      modality === 'syntax_transform' ||
      modality === 'error_spotter' ||
      modality === 'contextual_writing' ||
      modality === 'grammar_lab' ||
      modality === 'micro_reading' ||
      modality === 'paragraph_cloze';
    if (!isGen) return null;
    if (item?.generativeItem) {
      if (modality === 'contextual_writing') {
        return adaptContextualWritingItem(item.generativeItem);
      }
      if (modality === 'grammar_lab') {
        return normalizeGrammarLabItem(item.generativeItem);
      }
      return item.generativeItem;
    }
    const pool =
      Array.isArray(enrichedUnlockedWordsRef.current) &&
      enrichedUnlockedWordsRef.current.length > 0
        ? enrichedUnlockedWordsRef.current
        : activeWordsRef.current;
    try {
      if (modality === 'translation_prod' || modality === 'open_cloze') {
        return (
          generateSentenceForWord(word, pool) ||
          generateSentenceForWord(null, pool)
        );
      }
      if (modality === 'syntax_transform') {
        return (
          generateSyntaxTransformItem(pool, word) ||
          generateSyntaxTransformItem(pool, null)
        );
      }
      if (modality === 'error_spotter') {
        return (
          generateErrorSpotterItem(pool, word) ||
          generateErrorSpotterItem(pool, null)
        );
      }
      if (modality === 'contextual_writing') {
        const directSentence = generateSentenceForWord(word, pool);
        const adaptedDirect = adaptContextualWritingItem(directSentence);
        if (adaptedDirect) return adaptedDirect;
        const fallbackSentence = generateSentenceForWord(null, pool);
        return adaptContextualWritingItem(fallbackSentence);
      }
      if (modality === 'grammar_lab') {
        const sepItem = generateSeparableVerbLabItem(pool);
        const normalizedSep = normalizeGrammarLabItem(sepItem);
        if (normalizedSep) return normalizedSep;
        for (let attempt = 0; attempt < 6; attempt++) {
          const sent = generateSentenceForWord(attempt === 0 ? word : null, pool);
          const particleItem = buildParticleContrastLabItem(sent, pool);
          if (particleItem) return particleItem;
        }
        return null;
      }
      if (modality === 'micro_reading') {
        return generateMicroReadingPassage(pool);
      }
      if (modality === 'paragraph_cloze') {
        return generateParagraphClozeItem(pool);
      }
      return null;
    } catch (err) {
      console.warn('[AdaptiveMixedSessionModal] Generative item fallback triggered:', modality, err);
      return null;
    }
  }, [baseStepMemoKey]);

  const { activeClassifierItem, unlockedClassifierSymbols } = useMemo(() => {
    const item = currentItemRef.current;
    const modality = item?.modality || 'recognition';
    if (modality !== 'classifier_drill') {
      return { activeClassifierItem: null, unlockedClassifierSymbols: [] };
    }
    const sourcePool =
      Array.isArray(enrichedUnlockedWordsRef.current) &&
      enrichedUnlockedWordsRef.current.length > 0
        ? enrichedUnlockedWordsRef.current
        : activeWordsRef.current;
    const fallbackItems = getUnlockedClassifierItems(sourcePool);
    const symbols = Array.from(new Set(fallbackItems.map((it) => it.classifier)));
    const resolvedItem =
      item?.classifierItem ||
      fallbackItems[stepIdx % Math.max(1, fallbackItems.length)] ||
      null;
    return { activeClassifierItem: resolvedItem, unlockedClassifierSymbols: symbols };
  }, [baseStepMemoKey]);

  const { activeDialoguePair, fallbackDialoguePairs } = useMemo(() => {
    const item = currentItemRef.current;
    const modality = item?.modality || 'recognition';
    if (modality !== 'dialogue_qa') {
      return { activeDialoguePair: null, fallbackDialoguePairs: [] };
    }
    const sourcePool =
      Array.isArray(enrichedUnlockedWordsRef.current) &&
      enrichedUnlockedWordsRef.current.length > 0
        ? enrichedUnlockedWordsRef.current
        : activeWordsRef.current;
    const pairs = getUnlockedDialoguePairs(sourcePool);
    const resolvedPair =
      item?.dialoguePair ||
      pairs[stepIdx % Math.max(1, pairs.length)] ||
      null;
    return { activeDialoguePair: resolvedPair, fallbackDialoguePairs: pairs };
  }, [baseStepMemoKey]);

  const activeConfusableItem = useMemo(() => {
    const item = currentItemRef.current;
    const modality = item?.modality || 'recognition';
    if (modality !== 'confusable_chars') return null;
    return (
      item?.confusableItem ||
      buildConfusableDrillItems(activeWordsRef.current, {}, 1)[0] ||
      null
    );
  }, [baseStepMemoKey]);

  const normalizedCurrentModality = currentModality;

  const clozeData = useMemo(() => {
    const wantsCloze =
      normalizedCurrentModality === 'cloze' ||
      (normalizedCurrentModality === 'paragraph_cloze' && !activeGenerativeItem);
    if (!wantsCloze) return null;
    const isMapStage =
      (stageIdRef.current !== null && stageIdRef.current !== undefined) ||
      (sessionConfig?.stageId !== null && sessionConfig?.stageId !== undefined);
    const clozePool =
      !isMapStage &&
      Array.isArray(enrichedUnlockedWordsRef.current) &&
      enrichedUnlockedWordsRef.current.length > 0
        ? enrichedUnlockedWordsRef.current
        : activeWordsRef.current;
    const dCtx = distractorContextRef.current || {};
    const built = buildClozeExerciseData(
      currentWordRef.current,
      clozePool,
      stepIdx,
      nodeLevel,
      {
        ...dCtx,
        excludeRecentlyUsedHanzi: recentDistractorsRef.current
      }
    );
    if (built && Array.isArray(built.options)) {
      recentDistractorsRef.current = built.options
        .filter((o) => o && !o.isCorrect && o.hanzi)
        .map((o) => o.hanzi);
    }
    return built;
  }, [baseStepMemoKey, activeGenerativeItem]);

  const toneChoiceData = useMemo(() => {
    if (normalizedCurrentModality !== 'tone_choice') return null;
    return buildToneChoiceOptions(currentWordRef.current);
  }, [baseStepMemoKey]);

  const fallbackContextModality = nodeLevel >= 1 ? 'reverse_meaning_mc' : 'meaning_mc';

  const effectiveModality =
    normalizedCurrentModality === 'paragraph_cloze' && !activeGenerativeItem
      ? clozeData
        ? 'cloze'
        : fallbackContextModality
      : (normalizedCurrentModality === 'cloze' && !clozeData) ||
        (normalizedCurrentModality === 'sentence_builder' && !sentencePuzzle)
      ? fallbackContextModality
      : (isGenerativeModality && !activeGenerativeItem) ||
        (normalizedCurrentModality === 'writing' && currentWordChars.length === 0) ||
        (normalizedCurrentModality === 'tone_choice' && !toneChoiceData) ||
        (normalizedCurrentModality === 'classifier_drill' && !activeClassifierItem) ||
        (normalizedCurrentModality === 'dialogue_qa' && !activeDialoguePair) ||
        (normalizedCurrentModality === 'confusable_chars' && !activeConfusableItem)
      ? 'meaning_mc'
      : normalizedCurrentModality;

  const stepMemoKey = `${stepIdx}::${currentItem?.stepId || ''}::${currentWord?.id || currentWord?.hanzi || ''}::${effectiveModality}::${nodeLevel}`;

  const isPinyinMeaningComboStep =
    effectiveModality === 'meaning_mc' && stepIdx % 2 === 1;
  const isReverseMeaningStep = effectiveModality === 'reverse_meaning_mc';

  const liveSessionRef = useRef({
    queue,
    onComplete,
    onRecordSkillEvent,
    flushSessionTime,
    speakMandarin,
    bonusXp,
    maxCombo,
    combo,
    wordWritingXpAwarded,
    currentWord,
    currentWordChars,
    effectiveModality,
    isPinyinMeaningComboStep,
    charIndex,
    writingConfig,
    sentencePuzzle
  });
  liveSessionRef.current = {
    queue,
    onComplete,
    onRecordSkillEvent,
    flushSessionTime,
    speakMandarin,
    bonusXp,
    maxCombo,
    combo,
    wordWritingXpAwarded,
    currentWord,
    currentWordChars,
    effectiveModality,
    isPinyinMeaningComboStep,
    charIndex,
    writingConfig,
    sentencePuzzle
  };

  const finishMixedSession = useCallback(
    (finalBonusXp = liveSessionRef.current.bonusXp, finalMaxCombo = liveSessionRef.current.maxCombo) => {
      const {
        flushSessionTime: flushTime,
        onComplete: completeCb
      } = liveSessionRef.current;
      flushTime();
      completeCb(
        Array.from(passedWordsRef.current.values()),
        finalBonusXp,
        finalMaxCombo,
        Array.from(failedWordKeysRef.current)
      );
    },
    []
  );

  const scheduleNextQueueItem = useCallback(
    (delayMs = 1600, nextBonusXp = liveSessionRef.current.bonusXp, nextMaxCombo = liveSessionRef.current.maxCombo) => {
      autoAdvanceDelayRef.current = delayMs;
      wasInspectingExampleRef.current = false;
      liveSessionRef.current.bonusXp = nextBonusXp;
      liveSessionRef.current.maxCombo = nextMaxCombo;
      setStepCompleted(true);
    },
    []
  );

  const advanceMixedStepNow = useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    wasInspectingExampleRef.current = false;
    setIsInspectingExample(false);
    setPauseAutoAdvance(false);
    const {
      queue: liveQueue,
      bonusXp: liveBonus,
      maxCombo: liveMax
    } = liveSessionRef.current;
    if (stepIdx < liveQueue.length - 1) {
      const nextStepIdx = stepIdx + 1;
      const nextItem = liveQueue[nextStepIdx];
      const nextWordLv = nextItem?.word
        ? getWordMasteryLevel(progress?.mastery, nextItem.word)
        : 0;
      setCharIndex(0);
      setCharStage(
        getAdaptiveWritingConfig(
          nextWordLv,
          nodeLevel,
          getSnapshottedWritingCompletions(nextItem?.word)
        ).initialStage
      );
      setStepIdx(nextStepIdx);
    } else {
      finishMixedSession(liveBonus, liveMax);
    }
  }, [stepIdx, finishMixedSession, progress?.mastery, nodeLevel, getSnapshottedWritingCompletions]);

  // Dedicated auto-advance effect strictly tied to [stepCompleted, stepIdx, isInspectingExample, pauseAutoAdvance]
  // Pauses cleanly if the learner inspects a character or needs time to read a diagnostic / passage translation.
  useEffect(() => {
    if (isInspectingExample) {
      wasInspectingExampleRef.current = true;
    }
    if (!stepCompleted || isInspectingExample || pauseAutoAdvance) {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      return;
    }
    const pendingDelayMs = autoAdvanceDelayRef.current;
    const delayMs = wasInspectingExampleRef.current
      ? Math.min(2600, pendingDelayMs || 2200)
      : pendingDelayMs || 1600;
    wasInspectingExampleRef.current = false;
    feedbackTimerRef.current = setTimeout(() => {
      advanceMixedStepNow();
    }, delayMs);

    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, [stepCompleted, stepIdx, isInspectingExample, pauseAutoAdvance, advanceMixedStepNow]);

  const awardComboXp = useCallback((base = 5) => {
    const next = (liveSessionRef.current.combo || 0) + 1;
    const nextMax = Math.max(liveSessionRef.current.maxCombo || 0, next);
    const comboBonus = next >= 2 ? Math.min(3, next - 1) : 0;
    const gain = base + comboBonus;
    const nextBonus = (liveSessionRef.current.bonusXp || 0) + gain;
    liveSessionRef.current.combo = next;
    liveSessionRef.current.maxCombo = nextMax;
    liveSessionRef.current.bonusXp = nextBonus;
    setCombo(next);
    setMaxCombo(nextMax);
    soundFX.playCorrect(next);
    setBonusXp(nextBonus);
    setXpPopupAmount(gain);
    setXpPopupKey((k) => k + 1);
    return { nextBonus, nextMax };
  }, []);

  const registerMistakeFeedback = useCallback(() => {
    soundFX.playMistake();
    liveSessionRef.current.combo = 0;
    setCombo(0);
    setCardAnim('wrong');
    setTimeout(() => setCardAnim('idle'), 460);
  }, []);

  const recognitionOptions = useMemo(() => {
    const word = currentWordRef.current;
    const dCtx = distractorContextRef.current;
    const unlocked = enrichedUnlockedWordsRef.current;
    const activePool = activeWordsRef.current;
    const isPinyinCombo = effectiveModality === 'meaning_mc' && stepIdx % 2 === 1;
    const isReverse = effectiveModality === 'reverse_meaning_mc';

    const uniqueDistractors = selectPedagogicalDistractors(word, 3, {
      currentLessonWords: Array.isArray(dCtx?.currentLessonWords) ? dCtx.currentLessonWords : [],
      pastLessonWords: Array.isArray(dCtx?.pastLessonWords) ? dCtx.pastLessonWords : [],
      discoveredWords: dCtx?.discoveredWords || [],
      lessonWords:
        Array.isArray(dCtx?.currentLessonWords) && dCtx.currentLessonWords.length > 0
          ? dCtx.currentLessonWords
          : [
              ...activePool,
              ...(Array.isArray(dCtx?.lessonWords) ? dCtx.lessonWords : [])
            ],
      sameCourseWords: dCtx?.sameCourseWords || [],
      sameHskBandWords: dCtx?.sameHskBandWords || [],
      unlockedWords: dCtx?.unlockedWords || unlocked || [],
      excludeRecentlyUsedHanzi: recentDistractorsRef.current,
      seed: stepIdx,
      randomize: true
    });
    recentDistractorsRef.current = uniqueDistractors
      .map((d) => d?.hanzi)
      .filter(Boolean);
    const safeUnit1Distractors = UNIT_1_WORDS.filter((w) => w.hanzi !== word.hanzi);
    while (uniqueDistractors.length < 3 && safeUnit1Distractors.length > 0) {
      uniqueDistractors.push(
        safeUnit1Distractors[uniqueDistractors.length % safeUnit1Distractors.length]
      );
    }
    const formatOptionLabel = (w) => {
      if (isReverse) {
        return w.hanzi;
      }
      const meaningStr = w.meaning || w.english;
      if (isPinyinCombo) {
        return `${w.pinyin} • ${meaningStr}`;
      }
      return meaningStr;
    };
    const rawOpts = [
      {
        id: 'correct',
        text: formatOptionLabel(word),
        hanzi: word.hanzi,
        pinyin: word.pinyin,
        meaning: word.meaning || word.english,
        isCorrect: true
      },
      {
        id: 'd1',
        text: formatOptionLabel(uniqueDistractors[0]),
        hanzi: uniqueDistractors[0].hanzi,
        pinyin: uniqueDistractors[0].pinyin,
        meaning: uniqueDistractors[0].meaning || uniqueDistractors[0].english,
        isCorrect: false
      },
      {
        id: 'd2',
        text: formatOptionLabel(uniqueDistractors[1]),
        hanzi: uniqueDistractors[1].hanzi,
        pinyin: uniqueDistractors[1].pinyin,
        meaning: uniqueDistractors[1].meaning || uniqueDistractors[1].english,
        isCorrect: false
      },
      {
        id: 'd3',
        text: formatOptionLabel(uniqueDistractors[2]),
        hanzi: uniqueDistractors[2].hanzi,
        pinyin: uniqueDistractors[2].pinyin,
        meaning: uniqueDistractors[2].meaning || uniqueDistractors[2].english,
        isCorrect: false
      }
    ];
    return fisherYatesShuffle(rawOpts);
  }, [stepMemoKey]);


  const classifierData = useMemo(() => {
    if (effectiveModality !== 'classifier_drill' || !activeClassifierItem) return null;
    return buildClassifierExerciseData(activeClassifierItem, stepIdx, unlockedClassifierSymbols);
  }, [stepMemoKey]);

  const dialogueData = useMemo(() => {
    if (effectiveModality !== 'dialogue_qa' || !activeDialoguePair) return null;
    return buildDialogueQaExerciseData(activeDialoguePair, stepIdx, fallbackDialoguePairs);
  }, [stepMemoKey]);

  // Reset step state ONLY when advancing to a new stepIdx
  useEffect(() => {
    clearAllSessionTimers();
    const {
      writingConfig: liveWritingCfg,
      effectiveModality: liveModality,
      isPinyinMeaningComboStep: liveOptionsHavePinyin,
      currentWord: liveWord,
      speakMandarin: speakFn
    } = liveSessionRef.current;

    setStepCompleted(false);
    setStepResultStatus(null);
    setIsInspectingExample(false);
    setPauseAutoAdvance(false);
    setCharLoadError(false);
    setCardAnim('idle');
    setIsCardFlipped(false);
    setRecogAnswered(false);
    setRecogSelectedOption(null);
    setShowPinyinHint(false);

    setCharIndex(0);
    setCharStage(liveWritingCfg.initialStage);
    setCompletedCharsInWord([]);
    setWordWritingXpAwarded(false);
    liveSessionRef.current.wordWritingXpAwarded = false;
    charMissCountRef.current = 0;
    writingFailedOnWordRef.current = false;
    setCharMissCount(0);
    setTouchNudgeMessage('');
    setStrokeStats({
      completedStrokes: 0,
      totalStrokes: 0,
      mistakesOnCurrent: 0,
      totalMistakes: 0,
      hintTriggered: false
    });

    setDictationInput('');
    setDictationResult(null);
    setToneChoiceSelectedId(null);

    setIsRecording(false);
    setRecognizedText('');
    setSimilarityData(null);
    setSpeakingSkipped(false);
    setMicErrorMsg('');
    setSelfCheckPracticeMarked(false);
    selfCheckMistakeLoggedRef.current = false;

    setSelectedSentenceTiles([]);
    setSentenceCheckStatus(null);
    setClozeSelectedId(null);
    setClassifierSelectedId(null);
    setDialogueSelectedId(null);
    setConfusableSelectedHanzi(null);

    // FUTURE-PROOF ANTI-SPOILER GUARDRAIL:
    // Always check canExposeAudioBeforeAnswer(...) on effectiveModality before auto-playing audio on mount.
    // Writing and dictation also play word audio on mount (essential for Blind Recall & Pinyin Dictation).
    // Reading, meaning_mc, recognition, cloze, and sentence_builder MUST remain silent until answered.
    if (
      liveModality === 'writing' ||
      liveModality === 'dictation' ||
      canExposeAudioBeforeAnswer(
        liveModality,
        liveModality === 'tone_choice' ? true : liveOptionsHavePinyin
      )
    ) {
      speakFn(liveWord.hanzi);
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch (e) {
          // Ignore
        }
      }
    };
  }, [stepIdx, clearAllSessionTimers]);

  useEffect(() => {
    let mounted = true;
    loadHanziWriterScript()
      .then(() => {
        if (mounted) setScriptStatus('ready');
      })
      .catch(() => {
        if (mounted) setScriptStatus('error');
      });
    return () => {
      mounted = false;
      clearAllSessionTimers();
    };
  }, [clearAllSessionTimers]);

  const startWriterQuiz = useCallback(
    (writer, targetStage) => {
      const activeWriter = writer || writerInstanceRef.current;
      if (!activeWriter) return;

      clearWriterTransitionTimer();

      const activeStageMeta = getWritingStageMeta(targetStage);
      setWriterModeStatus('quiz');
      charMissCountRef.current = 0;
      setCharMissCount(0);
      setTouchNudgeMessage('');
      setStrokeStats((prev) => ({
        ...prev,
        completedStrokes: 0,
        mistakesOnCurrent: 0,
        totalMistakes: 0,
        hintTriggered: false
      }));

      activeWriter.hideCharacter();
      if (activeStageMeta.showOutline) {
        activeWriter.showOutline();
      } else {
        activeWriter.hideOutline();
      }

      activeWriter.quiz({
        showHintAfterMisses: activeStageMeta.showHintAfterMisses,
        highlightOnComplete: true,
        onMistake: (strokeData) => {
          const nextCharMiss = charMissCountRef.current + 1;
          charMissCountRef.current = nextCharMiss;
          setCharMissCount(nextCharMiss);

          // 3-strike touchscreen mistake buffer per character:
          // 1st & 2nd off-path touches trigger only a subtle amber nudge (no mistake SFX, no combo reset, no red shake, no telemetry mistake)
          if (nextCharMiss < 3) {
            setTouchNudgeMessage(`Touch off-path (${nextCharMiss}/3) — try stroke again`);
            setStrokeStats((prev) => ({
              ...prev,
              mistakesOnCurrent: strokeData.mistakesOnStroke,
              totalMistakes: strokeData.totalMistakes,
              hintTriggered: false
            }));
            return;
          }

          // 3rd miss on this character registers telemetry/mastery penalty ONCE per character;
          // subsequent misses still flash the stroke hint without repeatedly decrementing mastery.
          setTouchNudgeMessage('');
          registerMistakeFeedback();
          if (nextCharMiss === 3) {
            writingFailedOnWordRef.current = true;
            const { currentWord: liveWord, onRecordSkillEvent: recordEvt } = liveSessionRef.current;
            recordEvt?.(liveWord, 'writing', { mistakesDelta: 1, completionsDelta: 0 });
            recordStepOutcome(liveWord, false);
          }
          setStrokeStats((prev) => ({
            ...prev,
            mistakesOnCurrent: strokeData.mistakesOnStroke,
            totalMistakes: strokeData.totalMistakes,
            hintTriggered: true
          }));

          if (writerInstanceRef.current === activeWriter && typeof strokeData?.strokeNum === 'number') {
            try {
              activeWriter.highlightStroke(strokeData.strokeNum);
            } catch (e) {
              // Ignore
            }
          }
        },
        onCorrectStroke: (strokeData) => {
          setTouchNudgeMessage('');
          const doneCount = strokeData.strokeNum + 1;
          const total = doneCount + strokeData.strokesRemaining;
          const nextCombo = (liveSessionRef.current.combo || 0) + 1;
          const nextMaxCombo = Math.max(liveSessionRef.current.maxCombo || 0, nextCombo);
          liveSessionRef.current.combo = nextCombo;
          liveSessionRef.current.maxCombo = nextMaxCombo;
          setCombo(nextCombo);
          setMaxCombo(nextMaxCombo);
          soundFX.playCorrect(nextCombo);

          setStrokeStats({
            completedStrokes: doneCount,
            totalStrokes: total,
            mistakesOnCurrent: 0,
            totalMistakes: strokeData.totalMistakes,
            hintTriggered: false
          });

          if (activeStageMeta.autoHighlightNextStroke && strokeData.strokesRemaining > 0) {
            const nextStrokeIdx = strokeData.strokeNum + 1;
            setTimeout(() => {
              if (writerInstanceRef.current === activeWriter) {
                try {
                  activeWriter.highlightStroke(nextStrokeIdx);
                } catch (e) {
                  // Ignore
                }
              }
            }, 180);
          }
        },
        onComplete: (summaryData) => {
          setTouchNudgeMessage('');
          setCardAnim('correct');
          setTimeout(() => setCardAnim('idle'), 500);
          setStrokeStats((prev) => ({
            ...prev,
            completedStrokes: prev.totalStrokes || prev.completedStrokes,
            mistakesOnCurrent: 0,
            totalMistakes: summaryData.totalMistakes,
            hintTriggered: false
          }));

          const {
            combo: liveCombo,
            bonusXp: liveBonus,
            maxCombo: liveMax,
            charIndex: liveCharIdx,
            currentWord: liveWord,
            currentWordChars: liveWordChars,
            writingConfig: liveWritingCfg,
            onRecordSkillEvent: recordEvt
          } = liveSessionRef.current;

          if (targetStage < 3) {
            soundFX.playCorrect(liveCombo + 1);
            setWriterModeStatus('stage_transition');
            writerStageTransitionTimerRef.current = setTimeout(() => {
              setCharStage(targetStage + 1);
            }, 600);
          } else {
            setWriterModeStatus('completed');
            const isFinalChar = liveCharIdx >= Math.max(1, liveWordChars?.length || 1) - 1;

            setCompletedCharsInWord((prev) => {
              const next = prev.includes(liveCharIdx) ? prev : [...prev, liveCharIdx];
              return next;
            });

            if (!isFinalChar) {
              soundFX.playCorrect(liveCombo + 1);
              writerStageTransitionTimerRef.current = setTimeout(() => {
                setCharStage(liveWritingCfg.initialStage);
                setCharIndex((c) => c + 1);
              }, 850);
            } else {
              let updatedBonus = liveBonus;
              let updatedMax = liveMax;
              if (!liveSessionRef.current.wordWritingXpAwarded) {
                liveSessionRef.current.wordWritingXpAwarded = true;
                setWordWritingXpAwarded(true);
                if (writingFailedOnWordRef.current) {
                  recordStepOutcome(liveWord, false);
                  setStepResultStatus('wrong');
                } else {
                  recordEvt?.(liveWord, 'writing', {
                    mistakesDelta: 0,
                    completionsDelta: 1
                  });
                  recordStepOutcome(liveWord, true);
                  setStepResultStatus('correct');
                  const res = awardComboXp(5);
                  updatedBonus = res.nextBonus;
                  updatedMax = res.nextMax;
                }
              }
              scheduleNextQueueItem(1200, updatedBonus, updatedMax);
            }
          }
        }
      });

      if (activeStageMeta.autoHighlightNextStroke) {
        setTimeout(() => {
          if (writerInstanceRef.current === activeWriter) {
            try {
              activeWriter.highlightStroke(0);
            } catch (e) {
              // Ignore
            }
          }
        }, 60);
      }
    },
    [awardComboXp, clearWriterTransitionTimer, recordStepOutcome, registerMistakeFeedback, scheduleNextQueueItem]
  );

  useEffect(() => {
    if (
      effectiveModality !== 'writing' ||
      scriptStatus !== 'ready' ||
      !writerTargetRef.current ||
      !window.HanziWriter ||
      !currentChar ||
      !CJK_SINGLE_CHAR_REGEX.test(currentChar)
    ) {
      return;
    }

    const containerEl = writerTargetRef.current;
    if (writerInstanceRef.current?.cancelQuiz) {
      try {
        writerInstanceRef.current.cancelQuiz();
      } catch (e) {
        // Ignore
      }
    }
    containerEl.innerHTML = '';
    writerInstanceRef.current = null;
    setCharLoadError(false);
    setMixedCharStrokeMeta({ strokeCount: null, radStrokes: [] });

    const currentStageConfig = getWritingStageMeta(charStage);

    const writer = window.HanziWriter.create(containerEl, currentChar, {
      width: 240,
      height: 240,
      padding: 18,
      showOutline: currentStageConfig.showOutline,
      showCharacter: false,
      strokeAnimationSpeed: 1.1,
      delayBetweenStrokes: 150,
      strokeColor: '#f8fafc',
      radicalColor: '#dc2626',
      outlineColor: '#334155',
      drawingColor: '#f43f5e',
      drawingWidth: 26,
      leniency: 1.85,
      highlightColor: '#38bdf8',
      showHintAfterMisses: currentStageConfig.showHintAfterMisses,
      highlightOnComplete: true,
      onLoadCharDataError: () => {
        if (!writerInstanceRef.current || writerInstanceRef.current === writer) {
          setCharLoadError(true);
        }
      },
      onLoadCharDataSuccess: (charData) => {
        setCharLoadError(false);
        const radStrokes = Array.isArray(charData.radStrokes) ? charData.radStrokes : [];
        setMixedCharStrokeMeta({
          strokeCount: charData.strokes.length,
          radStrokes
        });
        setStrokeStats({
          completedStrokes: 0,
          totalStrokes: charData.strokes.length,
          mistakesOnCurrent: 0,
          totalMistakes: 0,
          hintTriggered: false
        });
        if (writerInstanceRef.current === writer) {
          startWriterQuiz(writer, charStage);
          if (charStage === 1 || charStage === 2) {
            setTimeout(() => {
              highlightRadicalOutlineStrokes(containerEl, radStrokes, true);
            }, 40);
          }
        }
      }
    });

    writerInstanceRef.current = writer;

    return () => {
      if (writerStageTransitionTimerRef.current) {
        clearTimeout(writerStageTransitionTimerRef.current);
      }
      if (writerInstanceRef.current?.cancelQuiz) {
        try {
          writerInstanceRef.current.cancelQuiz();
        } catch (e) {
          // Ignore
        }
      }
      if (containerEl) containerEl.innerHTML = '';
      if (writerTargetRef.current) writerTargetRef.current.innerHTML = '';
      writerInstanceRef.current = null;
    };
  }, [effectiveModality, scriptStatus, stepIdx, charIndex, charStage, currentChar, startWriterQuiz]);

  const handleWatchWriterAnimation = () => {
    const writer = writerInstanceRef.current;
    if (!writer) return;
    soundFX.playPop();
    if (writerStageTransitionTimerRef.current) {
      clearTimeout(writerStageTransitionTimerRef.current);
      writerStageTransitionTimerRef.current = null;
    }
    setWriterModeStatus('animating');
    writer.cancelQuiz();
    writer.showOutline();
    writer.showCharacter();
    writer.animateCharacter({
      onComplete: () => {
        setTimeout(() => {
          if (writerInstanceRef.current === writer) {
            writer.hideCharacter();
            startWriterQuiz(writer, charStage);
          }
        }, 400);
      }
    });
  };

  const handleSelectRecognitionOption = (opt) => {
    if (recogAnswered || stepCompleted) return;
    setRecogSelectedOption(opt.id);
    setRecogAnswered(true);
    setStepCompleted(true);

    const recogSkillKey =
      effectiveModality === 'meaning_mc' || effectiveModality === 'reverse_meaning_mc'
        ? effectiveModality
        : 'recognition';
    const delayMs = computePostAnswerAutoAdvanceMs({
      isCorrect: Boolean(opt?.isCorrect)
    });

    if (opt.isCorrect) {
      setStepResultStatus('correct');
      setCardAnim('correct');
      setTimeout(() => setCardAnim('idle'), 500);
      onRecordSkillEvent?.(currentWord, recogSkillKey, { mistakesDelta: 0, completionsDelta: 1 });
      recordStepOutcome(currentWord, true);
      const { nextBonus, nextMax } = awardComboXp(5);
      speakMandarin(currentWord.hanzi);
      scheduleNextQueueItem(delayMs, nextBonus, nextMax);
    } else {
      setStepResultStatus('wrong');
      registerMistakeFeedback();
      onRecordSkillEvent?.(currentWord, recogSkillKey, { mistakesDelta: 1, completionsDelta: 0 });
      recordStepOutcome(currentWord, false);
      scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
    }
  };

  const handleCheckListeningDictation = (e) => {
    if (e) e.preventDefault();
    if (stepCompleted || !dictationInput.trim()) return;
    const res = validateDictationInput(
      dictationInput,
      currentWord,
      dictationSubMode,
      masteryLv,
      { requireTones: false }
    );
    setDictationResult(res);
    setStepCompleted(true);
    const dictationSkillKey = effectiveModality === 'dictation' ? 'dictation' : 'listening';
    const wordPattern = deriveWordTonePattern(currentWord);
    const delayMs = computePostAnswerAutoAdvanceMs({
      isCorrect: Boolean(res.isValid),
      hasSandhiNote: Boolean(wordPattern?.isSandhi),
      explanationText: !res.isValid
        ? res.feedback || ''
        : wordPattern?.isSandhi
        ? wordPattern.detailNote || ''
        : ''
    });

    if (res.isValid) {
      setStepResultStatus('correct');
      setCardAnim('correct');
      setTimeout(() => setCardAnim('idle'), 500);
      onRecordSkillEvent?.(currentWord, dictationSkillKey, { mistakesDelta: 0, completionsDelta: 1 });
      recordStepOutcome(currentWord, true);
      const { nextBonus, nextMax } = awardComboXp(5);
      speakMandarin(currentWord.hanzi);
      scheduleNextQueueItem(delayMs, nextBonus, nextMax);
    } else {
      setStepResultStatus('wrong');
      registerMistakeFeedback();
      onRecordSkillEvent?.(currentWord, dictationSkillKey, { mistakesDelta: 1, completionsDelta: 0 });
      recordStepOutcome(currentWord, false);
      scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
    }
  };

  const handleSelectToneChoiceOption = (opt) => {
    if (stepCompleted || !toneChoiceData || !opt) return;
    setToneChoiceSelectedId(opt.id);
    setStepCompleted(true);
    speakMandarin(currentWord.hanzi);

    const delayMs = computePostAnswerAutoAdvanceMs({
      isCorrect: Boolean(opt?.isCorrect),
      hasSandhiNote: Boolean(
        toneChoiceData?.isSandhi || opt?.isCitationDistractor || opt?.isOverappliedSandhi
      ),
      explanationText:
        toneChoiceData?.isSandhi || !opt?.isCorrect
          ? opt?.exceptionHint || toneChoiceData?.pattern?.detailNote || ''
          : ''
    });

    if (opt.isCorrect) {
      setStepResultStatus('correct');
      setCardAnim('correct');
      setTimeout(() => setCardAnim('idle'), 500);
      onRecordSkillEvent?.(currentWord, 'tone_choice', { mistakesDelta: 0, completionsDelta: 1 });
      recordStepOutcome(currentWord, true);
      const { nextBonus, nextMax } = awardComboXp(5);
      scheduleNextQueueItem(delayMs, nextBonus, nextMax);
    } else {
      setStepResultStatus('wrong');
      registerMistakeFeedback();
      onRecordSkillEvent?.(currentWord, 'tone_choice', { mistakesDelta: 1, completionsDelta: 0 });
      recordStepOutcome(currentWord, false);
      scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
    }
  };

  const validateSentenceOrder = useCallback(
    (candidateTiles) => {
      if (stepCompleted || !sentencePuzzle) return;
      const builtString = candidateTiles.map((t) => t.text).join('');
      const isRight = builtString === sentencePuzzle.cleanSentence;
      const delayMs = computePostAnswerAutoAdvanceMs({ isCorrect: isRight });
      setStepCompleted(true);

      if (isRight) {
        setStepResultStatus('correct');
        setSentenceCheckStatus('correct');
        setCardAnim('correct');
        setTimeout(() => setCardAnim('idle'), 550);
        onRecordSkillEvent?.(currentWord, 'sentence_builder', {
          mistakesDelta: 0,
          completionsDelta: 1
        });
        recordStepOutcome(currentWord, true);
        const { nextBonus, nextMax } = awardComboXp(5);
        speakMandarin(sentencePuzzle.cleanSentence);
        scheduleNextQueueItem(delayMs, nextBonus, nextMax);
      } else {
        setStepResultStatus('wrong');
        setSentenceCheckStatus('wrong');
        registerMistakeFeedback();
        onRecordSkillEvent?.(currentWord, 'sentence_builder', {
          mistakesDelta: 1,
          completionsDelta: 0
        });
        recordStepOutcome(currentWord, false);
        scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
      }
    },
    [
      awardComboXp,
      bonusXp,
      currentWord,
      maxCombo,
      onRecordSkillEvent,
      recordStepOutcome,
      registerMistakeFeedback,
      scheduleNextQueueItem,
      sentencePuzzle,
      speakMandarin,
      stepCompleted
    ]
  );

  const handleTapAvailableTile = (tile) => {
    if (stepCompleted || !sentencePuzzle) return;
    // Strict Anti-Spoiler Rule: Keep sentence_builder word tiles silent on tap
    soundFX.playPop();
    const nextSelected = [...selectedSentenceTiles, tile];
    setSelectedSentenceTiles(nextSelected);
    setSentenceCheckStatus(null);

    if (nextSelected.length === sentencePuzzle.shuffledTiles.length) {
      validateSentenceOrder(nextSelected);
    }
  };

  const handleRemovePlacedTile = (tileToRemove) => {
    if (stepCompleted) return;
    soundFX.playPop();
    setSelectedSentenceTiles((prev) =>
      prev.filter((t) => t.tileId !== tileToRemove.tileId)
    );
    setSentenceCheckStatus(null);
  };

  const handleStartSpeakingCheck = () => {
    if (stepCompleted) return;
    setMicErrorMsg('');
    const SpeechRec =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRec || !isOnline) {
      setMicFallbackTriggered(true);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognitionRef.current = recognition;
      recognition.lang = 'zh-CN';
      recognition.continuous = false;
      recognition.interimResults = false;

      setIsRecording(true);
      recognition.onresult = (event) => {
        setIsRecording(false);
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        setRecognizedText(transcript);
        const computed = computeSpeechSimilarity(transcript, currentWord);
        setSimilarityData(computed);
        setStepCompleted(true);

        const isPass = computed.score >= 50;
        const delayMs = computePostAnswerAutoAdvanceMs({
          isCorrect: isPass,
          explanationText: !isPass ? computed.feedback || '' : ''
        });

        if (isPass) {
          setStepResultStatus('correct');
          setCardAnim('correct');
          setTimeout(() => setCardAnim('idle'), 500);
          onRecordSkillEvent?.(currentWord, 'speaking', { mistakesDelta: 0, completionsDelta: 1 });
          recordStepOutcome(currentWord, true);
          const { nextBonus, nextMax } = awardComboXp(5);
          scheduleNextQueueItem(delayMs, nextBonus, nextMax);
        } else {
          setStepResultStatus('wrong');
          registerMistakeFeedback();
          onRecordSkillEvent?.(currentWord, 'speaking', { mistakesDelta: 1, completionsDelta: 0 });
          recordStepOutcome(currentWord, false);
          scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
        }
      };
      recognition.onerror = (event) => {
        setIsRecording(false);
        const errCode = event?.error || 'blocked';
        if (
          errCode === 'not-allowed' ||
          errCode === 'service-not-allowed' ||
          errCode === 'network' ||
          errCode === 'audio-capture'
        ) {
          setMicFallbackTriggered(true);
          setMicErrorMsg(
            `Switched to Offline Self-Check (${errCode}). Listen, speak aloud, and self-assess below.`
          );
          return;
        }
        setMicErrorMsg(
          `Microphone error (${errCode}). Try again or switch to Self-Check below.`
        );
      };
      recognition.onend = () => setIsRecording(false);
      recognition.start();
    } catch (e) {
      setIsRecording(false);
      setMicFallbackTriggered(true);
      setMicErrorMsg('Microphone unavailable. Switched to Offline Self-Check below.');
    }
  };

  const handleMixedSelfCheckPass = () => {
    if (stepCompleted) return;
    setRecognizedText(currentWord.hanzi);
    setSimilarityData({
      score: 100,
      matchedText: currentWord.hanzi,
      feedback: 'Self-check passed! Great oral recall.'
    });
    setStepResultStatus('correct');
    setStepCompleted(true);
    setCardAnim('correct');
    setTimeout(() => setCardAnim('idle'), 500);
    onRecordSkillEvent?.(currentWord, 'speaking', { mistakesDelta: 0, completionsDelta: 1 });
    recordStepOutcome(currentWord, true);
    const { nextBonus, nextMax } = awardComboXp(5);
    scheduleNextQueueItem(computePostAnswerAutoAdvanceMs({ isCorrect: true }), nextBonus, nextMax);
  };

  const handleMixedSelfCheckNeedPractice = () => {
    soundFX.playPop();
    speakMandarin(currentWord.hanzi);
    setSelfCheckPracticeMarked(true);
    setCombo(0);
    if (!selfCheckMistakeLoggedRef.current) {
      selfCheckMistakeLoggedRef.current = true;
      onRecordSkillEvent?.(currentWord, 'speaking', { mistakesDelta: 1, completionsDelta: 0 });
      recordStepOutcome(currentWord, false);
    }
  };

  const handleGenerativeCardResult = useCallback(
    ({ isCorrect, item, gradeResult, skippedOffline = false }) => {
      if (stepCompleted) return;
      setStepCompleted(true);
      const telemetryWord = item?.targetWord || currentWord;
      const spokenHanzi =
        item?.expectedSentence?.hanzi ||
        item?.correctedHanzi ||
        item?.completedHanzi ||
        item?.targetHanzi ||
        item?.fullHanzi ||
        (Array.isArray(item?.sentences)
          ? item.sentences.map((s) => s?.hanzi || '').join('')
          : '') ||
        item?.hanzi ||
        currentWord?.hanzi ||
        '';
      const isPassageModality =
        effectiveModality === 'micro_reading' || effectiveModality === 'paragraph_cloze';
      const explanationText =
        gradeResult?.diagnostic ||
        gradeResult?.feedback ||
        item?.explanation ||
        item?.ruleExplanation ||
        item?.grammarPoint?.ruleSummary ||
        item?.targetGrammarPoint?.ruleSummary ||
        '';
      const dynamicDelayMs = computePostAnswerAutoAdvanceMs({
        isCorrect: Boolean(isCorrect) && !skippedOffline,
        hasSubstantiveExplanation: Boolean(explanationText),
        explanationText
      });
      const shouldPauseForReading =
        isPassageModality ||
        (!isCorrect &&
          (effectiveModality === 'translation_prod' ||
            effectiveModality === 'open_cloze' ||
            effectiveModality === 'syntax_transform' ||
            effectiveModality === 'error_spotter' ||
            effectiveModality === 'grammar_lab'));

      if (skippedOffline) {
        setStepResultStatus('skipped');
        setPauseAutoAdvance(true);
        scheduleNextQueueItem(dynamicDelayMs, bonusXp, maxCombo);
        return;
      }

      if (shouldPauseForReading) {
        setPauseAutoAdvance(true);
      }

      if (isCorrect) {
        setStepResultStatus('correct');
        setCardAnim('correct');
        setTimeout(() => setCardAnim('idle'), 500);
        onRecordSkillEvent?.(telemetryWord, effectiveModality, {
          mistakesDelta: 0,
          completionsDelta: 1
        });
        recordStepOutcome(telemetryWord, true);
        const { nextBonus, nextMax } = awardComboXp(6);
        if (spokenHanzi) {
          speakMandarin(spokenHanzi);
        }
        scheduleNextQueueItem(dynamicDelayMs, nextBonus, nextMax);
      } else {
        setStepResultStatus('wrong');
        registerMistakeFeedback();
        onRecordSkillEvent?.(telemetryWord, effectiveModality, {
          mistakesDelta: 1,
          completionsDelta: 0
        });
        recordStepOutcome(telemetryWord, false);
        if (spokenHanzi && effectiveModality === 'grammar_lab') {
          speakMandarin(spokenHanzi);
        }
        scheduleNextQueueItem(dynamicDelayMs, bonusXp, maxCombo);
      }
    },
    [
      stepCompleted,
      currentWord,
      effectiveModality,
      onRecordSkillEvent,
      recordStepOutcome,
      awardComboXp,
      speakMandarin,
      scheduleNextQueueItem,
      registerMistakeFeedback,
      bonusXp,
      maxCombo
    ]
  );

  const modalityInfo =
    MODALITY_META[effectiveModality] ||
    (effectiveModality === 'dictation' ? MODALITY_META.listening : MODALITY_META.recognition);
  const currentWritingStageMeta = getWritingStageMeta(charStage);
  const isCurrentWritingCharDone =
    (charStage === 3 && writerModeStatus === 'completed') ||
    completedCharsInWord.includes(charIndex);
  const hideRecogPinyin =
    !recogAnswered &&
    !isCardFlipped &&
    (isMasteryTrial ||
      isPinyinMeaningComboStep ||
      ((masteryLv >= 4 || isRun2OrHigher) && !showPinyinHint));
  const isFirstTimeWriting = currentWritingCompletions < 1;
  const hideWritingPinyin =
    !isCurrentWritingCharDone &&
    !isFirstTimeWriting &&
    (isMasteryTrial || ((writingConfig.hidePinyin || isRun2OrHigher) && !showPinyinHint));
  const hideWritingHanzi =
    !isFirstTimeWriting && writingConfig.hideHanzi && !isCurrentWritingCharDone && !showPinyinHint;
  const hideSpeakingPinyin =
    !stepCompleted &&
    (isMasteryTrial || ((masteryLv >= 4 || isRun2OrHigher) && !showPinyinHint));
  const hideSpeakingHanzi = masteryLv >= 7 && !stepCompleted && !showPinyinHint;
  const showSentenceBuilderPinyin =
    stepCompleted || (!isMasteryTrial && ((masteryLv <= 3 && !isRun2OrHigher) || showPinyinHint));

  const showMixedStickyFooter =
    stepCompleted || (effectiveModality === 'speaking' && selfCheckPracticeMarked);

  const mixedStickyFeedbackTone =
    effectiveModality === 'speaking' && selfCheckPracticeMarked && !stepCompleted
      ? 'amber'
      : stepResultStatus === 'correct'
      ? 'emerald'
      : stepResultStatus === 'skipped'
      ? 'amber'
      : stepResultStatus === 'wrong'
      ? 'rose'
      : 'emerald';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden">
        <div className="shrink-0 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-2">
          <SessionGameTopHud
            title={
              isMasteryTrial
                ? `${sessionConfig.title} • Trial 3/3`
                : isRun2OrHigher
                ? `${sessionConfig.title} • Run 2/3`
                : sessionConfig.title
            }
            subtitle={`Step ${stepIdx + 1}/${queue.length} • ${modalityInfo.label} Mode`}
            totalSegments={queue.length}
            completedSegments={stepIdx + (stepCompleted ? 1 : 0)}
            combo={combo}
            sessionSeconds={elapsedSeconds}
            xpPopupKey={xpPopupKey}
            xpPopupAmount={xpPopupAmount}
            onClose={() => {
              clearAllSessionTimers();
              flushSessionTime();
              onClose();
            }}
          />

          {/* Subtle Inline Meta Row (Non-Redundant Badges Only) */}
          <div className="mt-2 flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              {isRun2OrHigher && (
                <span
                  className={`font-pixel-header text-[8px] uppercase px-2 py-0.5 rounded-[2px] border shrink-0 ${
                    isMasteryTrial
                      ? 'bg-amber-400 text-slate-950 border-amber-200'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60'
                  }`}
                >
                  {isMasteryTrial ? 'Trial 3/3' : 'Run 2/3'}
                </span>
              )}
              {currentItem?.isPastLessonReview && (
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-[2px] bg-amber-500/20 text-amber-300 border border-amber-400/40 shrink-0">
                  Past Lesson Review
                </span>
              )}
            </div>
            <span
              className={`ml-auto text-[10px] font-black px-2 py-0.5 shrink-0 rounded-[2px] border ${masteryTierMeta.badgeClass}`}
            >
              Lv.{masteryLv}/10
            </span>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 flex flex-col">

        {/* MODALITY 1: RECOGNITION, MEANING MC & REVERSE MEANING MC (4 OPTIONS) */}
        {(effectiveModality === 'recognition' ||
          effectiveModality === 'meaning_mc' ||
          effectiveModality === 'reverse_meaning_mc') && (
          <div className="my-auto space-y-3.5 py-3">
            <div
              onClick={() => {
                // Anti-Spoiler Rule: Do not flip card or speak audio before the learner answers
                if (!recogAnswered) return;
                soundFX.playPop();
                setIsCardFlipped((f) => !f);
                speakMandarin(
                  !isCardFlipped
                    ? currentWord.exampleHanzi || currentWord.hanzi
                    : currentWord.hanzi
                );
              }}
              className={`${recogAnswered ? 'cursor-pointer' : ''} rounded-3xl bg-gradient-to-b from-slate-800 to-slate-900 border-2 p-5 text-center space-y-2.5 shadow-xl transition-all ${
                cardAnim === 'wrong'
                  ? 'border-rose-500 animate-game-shake'
                  : cardAnim === 'correct'
                  ? 'border-emerald-400 animate-game-green-pulse'
                  : isCardFlipped
                  ? 'border-emerald-500/50'
                  : 'border-slate-700 hover:border-rose-400/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30">
                  {isCardFlipped
                    ? 'Context & Example'
                    : recogAnswered
                    ? 'Tap Card for Context'
                    : isReverseMeaningStep
                    ? 'Reverse Recall • Meaning → Hanzi'
                    : masteryLv >= 4 || isPinyinMeaningComboStep
                    ? `Lv.${masteryLv} Reading Recall`
                    : 'Read & Deduce'}
                </span>
                {canExposeAudioBeforeAnswer(
                  effectiveModality,
                  isPinyinMeaningComboStep || isReverseMeaningStep
                ) && (
                  <MandarinAudioControls
                    text={currentWord.hanzi}
                    isSlowMode={isSlowMode}
                    onSetSlowMode={onSetSlowMode}
                    speakMandarin={speakMandarin}
                    speakingState={speakingState}
                    size="sm"
                  />
                )}
              </div>

              {isReverseMeaningStep ? (
                <>
                  <div className="font-clarity text-2xl font-black text-amber-300 tracking-tight pt-1.5">
                    "{currentWord.meaning || currentWord.english}"
                  </div>
                  {recogAnswered ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="font-hanzi text-4xl font-black text-white tracking-wider">
                        {currentWord.hanzi}
                      </div>
                      <div className="font-pinyin text-rose-400">{currentWord.pinyin}</div>
                      <ChaoToneVisualizer
                        pinyin={currentWord.pinyin}
                        hanzi={currentWord.hanzi}
                        compact
                      />
                    </div>
                  ) : (
                    <div className="py-1.5">
                      <p className="text-[11px] font-bold text-slate-400">
                        Select the matching Hanzi characters below • Audio & Pinyin locked until answered
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="font-hanzi text-5xl font-black text-white tracking-wider pt-1">
                    {currentWord.hanzi}
                  </div>

                  {hideRecogPinyin ? (
                    <div className="py-1.5 space-y-1.5">
                      <p className="text-[11px] font-bold text-slate-400">
                        {isPinyinMeaningComboStep
                          ? 'Identify the matching Pinyin & meaning below'
                          : isMasteryTrial
                          ? 'Mastery Trial 3/3 • Pinyin hidden until answered'
                          : isRun2OrHigher
                          ? 'Run 2/3 • Pinyin hidden by default'
                          : `Lv.${masteryLv} Recall • Pinyin hidden until answered`}
                      </p>
                      {!isPinyinMeaningComboStep && !isMasteryTrial && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            soundFX.playPop();
                            setShowPinyinHint(true);
                          }}
                          className="px-3 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-amber-300 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Show Pinyin Hint</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="font-pinyin text-rose-400">{currentWord.pinyin}</div>

                      <ChaoToneVisualizer
                        pinyin={currentWord.pinyin}
                        hanzi={currentWord.hanzi}
                        compact
                      />
                    </>
                  )}
                </>
              )}

              {isCardFlipped && recogAnswered && (
                <div
                  className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 text-left space-y-2 mt-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <InteractiveExampleText
                    sentence={currentWord.exampleHanzi}
                    speakMandarin={speakMandarin}
                    masteryMap={progress?.mastery}
                    courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
                    charClassName="text-base font-bold text-white"
                    onInspectOpenChange={setIsInspectingExample}
                  />
                  <p className="font-clarity text-[15px] font-semibold text-rose-300">{currentWord.examplePinyin}</p>
                  <p className="font-clarity text-sm text-slate-300 italic">
                    "{currentWord.exampleEnglish}"
                  </p>
                  {onSaveWordNote && (
                    <div className="pt-2 border-t border-slate-800 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-sky-300">
                          Personal Note / Mnemonic
                        </span>
                        <span className="text-[9px] font-bold text-slate-500">Auto-saved</span>
                      </div>
                      <input
                        type="text"
                        value={wordNotes[currentWord.hanzi] ?? wordNotes[currentWord.id] ?? ''}
                        onFocus={() => setIsInspectingExample(true)}
                        onChange={(e) => onSaveWordNote(currentWord, e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        placeholder="Add a personal memory hook..."
                        className="w-full bg-slate-900 border border-slate-700 focus:border-sky-400 rounded-lg px-2.5 py-1.5 text-xs font-clarity font-medium text-white placeholder:text-slate-500 outline-none"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <span className="font-clarity text-sm font-bold text-slate-300 block">
                {isReverseMeaningStep
                  ? 'Select the matching Mandarin characters (Hanzi) (4 options):'
                  : isPinyinMeaningComboStep
                  ? 'Select the matching Pinyin & English meaning (4 options):'
                  : 'Select the matching English meaning (4 options):'}
              </span>
              {recognitionOptions.map((opt) => {
                const isSelected = recogSelectedOption === opt.id;
                let styleClass =
                  'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-slate-100';
                if (recogAnswered && opt.isCorrect) {
                  styleClass =
                    'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-extrabold';
                } else if (recogAnswered && isSelected && !opt.isCorrect) {
                  styleClass = 'bg-rose-500/20 border-rose-500 text-rose-200 font-bold';
                } else if (recogAnswered) {
                  styleClass = 'bg-slate-900 border-slate-800 text-slate-500 opacity-60';
                }
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={recogAnswered}
                    onClick={() => handleSelectRecognitionOption(opt)}
                    className={`game-btn-3d font-clarity w-full p-3.5 rounded-2xl border text-left text-[15px] font-bold flex items-center justify-between transition-all ${styleClass}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={
                          isReverseMeaningStep
                            ? 'font-hanzi text-2xl font-black tracking-wider'
                            : 'font-clarity'
                        }
                      >
                        {opt.text}
                      </span>
                      {isReverseMeaningStep && recogAnswered && opt.pinyin && (
                        <span className="font-clarity text-xs font-bold opacity-85 truncate">
                          ({opt.pinyin} — {opt.meaning})
                        </span>
                      )}
                    </div>
                    {recogAnswered && opt.isCorrect && (
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    {recogAnswered && isSelected && !opt.isCorrect && (
                      <X className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                  </button>
                );
              })}

              {recogAnswered && (
                <div
                  className={`font-clarity rounded-xl p-3 text-sm font-bold border space-y-2 ${
                    recognitionOptions.find((o) => o.id === recogSelectedOption)?.isCorrect
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1">
                      {recognitionOptions.find((o) => o.id === recogSelectedOption)?.isCorrect
                        ? `✓ Correct! ${currentWord.hanzi} (${currentWord.pinyin}) — ${
                            currentWord.meaning || currentWord.english
                          }`
                        : `✗ Incorrect — Correct answer: ${currentWord.hanzi} (${currentWord.pinyin}) • ${
                            currentWord.meaning || currentWord.english
                          }`}
                    </span>
                    <MandarinAudioControls
                      text={currentWord.hanzi}
                      isSlowMode={isSlowMode}
                      onSetSlowMode={onSetSlowMode}
                      speakMandarin={speakMandarin}
                      speakingState={speakingState}
                      size="sm"
                    />
                  </div>
                  {currentWord.exampleHanzi && (
                    <div className="pt-1.5 border-t border-white/10">
                      <InteractiveExampleText
                        sentence={currentWord.exampleHanzi}
                        speakMandarin={speakMandarin}
                        masteryMap={progress?.mastery}
                        courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
                        charClassName="text-sm font-bold text-white"
                        onInspectOpenChange={setIsInspectingExample}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODALITY 2: WRITING */}
        {effectiveModality === 'writing' && (
          <div className="my-auto flex flex-col items-center space-y-2.5 py-2">
            <div className="w-full rounded-2xl bg-slate-800/80 border border-slate-700 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="font-clarity text-[15px] font-bold text-amber-400 block truncate">
                  {currentWord.meaning || currentWord.english}
                </span>
                <div className="flex items-center flex-wrap gap-2 mt-0.5">
                  <span className="font-hanzi text-xl font-black text-white">
                    {hideWritingHanzi ? '？'.repeat(currentWordChars.length || 1) : currentWord.hanzi}
                  </span>
                  {hideWritingPinyin ? (
                    isMasteryTrial ? (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold text-amber-300">
                        Trial 3/3 • No Pinyin
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          soundFX.playPop();
                          setShowPinyinHint(true);
                        }}
                        className="px-2 py-0.5 rounded-lg bg-slate-900 border border-amber-500/40 text-xs font-bold text-amber-300 flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Show Pinyin Hint</span>
                      </button>
                    )
                  ) : (
                    <span className="font-pinyin text-rose-400">{currentWord.pinyin}</span>
                  )}
                  {writingConfig.badgeLabel && (
                    <span
                      className={`font-clarity text-[10px] font-extrabold whitespace-nowrap px-2 py-0.5 rounded-[2px] border inline-flex items-center gap-1 ${
                        writingConfig.isBlindRecall
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60'
                          : 'bg-sky-500/20 text-sky-300 border-sky-400/60'
                      }`}
                    >
                      <Sparkles className="w-2.5 h-2.5 shrink-0" />
                      <span>
                        {isFirstTimeWriting
                          ? 'First-Time'
                          : writingConfig.isBlindRecall
                          ? 'Blind Recall'
                          : '2-Stage'}
                      </span>
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {currentWordChars.map((ch, idx) => {
                  const isDone = completedCharsInWord.includes(idx);
                  const isActive = idx === charIndex;
                  const isLocked =
                    idx > 0 && !completedCharsInWord.includes(idx - 1) && !isDone && !isActive;
                  const maskChar =
                    writingConfig.hideHanzi &&
                    !isDone &&
                    !showPinyinHint &&
                    !(isActive && isCurrentWritingCharDone);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        if (isLocked) {
                          soundFX.playMistake();
                          return;
                        }
                        soundFX.playPop();
                        setCharStage(isDone ? 3 : writingConfig.initialStage);
                        setCharIndex(idx);
                      }}
                      className={`font-hanzi w-9 h-9 rounded-xl font-black text-sm border flex items-center justify-center relative ${
                        isActive
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : isDone
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                          : isLocked
                          ? 'bg-slate-950 border-slate-800 text-slate-600 opacity-60'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      <span>{maskChar ? '?' : ch}</span>
                      {isDone && (
                        <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400 absolute -top-1 -right-1 bg-slate-900 rounded-full" />
                      )}
                      {isLocked && (
                        <Lock className="w-2 h-2 text-slate-500 absolute -top-1 -right-1 bg-slate-900 rounded-full" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3-Step Progressive Mastery Indicator Pill */}
            <div className="w-full max-w-[340px]">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-950 border border-slate-800">
                {WRITING_MASTERY_STAGES.map((st) => {
                  const isSkippedStage = st.stage < writingConfig.minStage;
                  const isCompletedStage =
                    isCurrentWritingCharDone || charStage > st.stage || isSkippedStage;
                  const isCurrentStage = charStage === st.stage && !isCurrentWritingCharDone;
                  const canSelectStage =
                    st.stage >= writingConfig.minStage && st.stage <= charStage;
                  return (
                    <button
                      key={st.stage}
                      type="button"
                      disabled={!canSelectStage}
                      onClick={() => {
                        if (canSelectStage) {
                          soundFX.playPop();
                          setCharStage(st.stage);
                        }
                      }}
                      className={`font-clarity py-1.5 px-2 rounded-xl text-[11px] font-black flex items-center justify-center gap-1 whitespace-nowrap transition-all border ${
                        isCurrentStage
                          ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 border-amber-300 shadow'
                          : isCompletedStage
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-900/70 border-transparent text-slate-500'
                      } ${!canSelectStage ? 'cursor-not-allowed' : ''}`}
                    >
                      {isCompletedStage && <Check className="w-2.5 h-2.5 stroke-[3px] shrink-0" />}
                      <span className="truncate">{st.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="w-full max-w-[340px] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleWatchWriterAnimation}
                disabled={scriptStatus !== 'ready'}
                className="font-clarity game-btn-3d px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span>Replay</span>
              </button>
              <MandarinAudioControls
                text={currentWord.hanzi}
                isSlowMode={isSlowMode}
                onSetSlowMode={onSetSlowMode}
                speakMandarin={speakMandarin}
                speakingState={speakingState}
                size="sm"
              />
            </div>

            {/* Stroke Count & Radical Info Strip */}
            <div className="w-full max-w-[340px] px-3 py-1.5 rounded-xl bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-clarity font-extrabold text-slate-200 whitespace-nowrap shrink-0">
                "<span className="font-hanzi">{hideWritingHanzi ? '?' : currentChar}</span>" •{' '}
                {mixedCharStrokeMeta.strokeCount || strokeStats.totalStrokes || '?'}{' '}
                strokes
              </span>
              <span className="font-clarity inline-flex items-center gap-1 text-[10px] font-bold text-red-300 min-w-0 truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: '#dc2626' }}
                />
                <span className="truncate">
                  {KNOWN_CHARACTER_INFO[currentChar]?.radical ? (
                    <>
                      Radical: <span className="font-hanzi">{KNOWN_CHARACTER_INFO[currentChar].radical}</span>
                    </>
                  ) : mixedCharStrokeMeta.radStrokes?.length > 0 ? (
                    `Radical (${mixedCharStrokeMeta.radStrokes.length} strokes)`
                  ) : (
                    'Radical in Red'
                  )}
                </span>
              </span>
            </div>

            <div
              style={{ touchAction: 'none' }}
              className={`relative w-[244px] h-[244px] rounded-2xl bg-slate-950 border-2 shadow-2xl overflow-hidden select-none touch-none flex items-center justify-center ${
                cardAnim === 'wrong'
                  ? 'border-rose-500 animate-game-shake'
                  : cardAnim === 'correct'
                  ? 'border-emerald-400 animate-game-green-pulse'
                  : touchNudgeMessage
                  ? 'border-amber-400/80'
                  : charStage === 3
                  ? 'border-emerald-500/50'
                  : charStage === 2
                  ? 'border-amber-500/50'
                  : 'border-sky-500/50'
              }`}
            >
              <svg
                viewBox="0 0 240 240"
                className="absolute inset-0 w-full h-full pointer-events-none opacity-30"
              >
                <rect x="6" y="6" width="228" height="228" fill="none" stroke="#f59e0b" strokeWidth="1.5" />
                <line x1="6" y1="120" x2="234" y2="120" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 5" />
                <line x1="120" y1="6" x2="120" y2="234" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 5" />
                <line x1="6" y1="6" x2="234" y2="234" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 6" />
                <line x1="6" y1="234" x2="234" y2="6" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 6" />
              </svg>

              {(scriptStatus === 'error' || charLoadError) && (
                <div className="z-20 absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-4 text-center space-y-2">
                  <p className="text-xs font-bold text-rose-300">
                    Stroke data unavailable offline for "{currentChar}".
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      if (charStage < 3) {
                        setCharStage((s) => s + 1);
                      } else {
                        const next = [...completedCharsInWord, charIndex];
                        setCompletedCharsInWord(next);
                        if (next.length >= Math.max(1, currentWordChars.length)) {
                          setStepCompleted(true);
                          scheduleNextQueueItem(1200, bonusXp, maxCombo);
                        } else {
                          setCharStage(writingConfig.initialStage);
                          setCharIndex((c) => c + 1);
                        }
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs"
                  >
                    Mark "{currentChar}" Stage {charStage} Complete
                  </button>
                </div>
              )}

              {stepCompleted && (
                <div className="absolute inset-0 z-20 bg-slate-950/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 animate-game-green-pulse pointer-events-none">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/25 border-2 border-emerald-400 flex items-center justify-center shadow-lg">
                    <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                  </div>
                  <span className="text-sm font-black text-emerald-300">Completed! ✓</span>
                </div>
              )}

              <div
                ref={writerTargetRef}
                style={{ touchAction: 'none' }}
                className="relative z-10 w-[240px] h-[240px] touch-none select-none cursor-crosshair"
              />
            </div>

            <div className="w-full max-w-[340px] rounded-xl bg-slate-800/80 border border-slate-700/70 px-3 py-2 text-center">
              <p className="text-[11px] font-bold text-slate-200">
                {writerModeStatus === 'stage_transition'
                  ? `✓ ${currentWritingStageMeta.shortLabel} complete! Starting Stage ${charStage + 1}...`
                  : isCurrentWritingCharDone
                  ? `✓ Completed! Auto-advancing...`
                  : `${currentWritingStageMeta.shortLabel}: Strokes ${strokeStats.completedStrokes}/${
                      strokeStats.totalStrokes || '?'
                    }`}
              </p>
              {touchNudgeMessage ? (
                <p className="text-[10px] font-bold text-amber-300 mt-0.5">
                  {touchNudgeMessage}
                </p>
              ) : strokeStats.hintTriggered || charMissCount >= 3 ? (
                <p className="text-[10px] font-bold text-rose-300 mt-0.5">
                  3+ misses on character — follow the flashing stroke hint!
                </p>
              ) : (
                <p className="text-[10px] text-slate-400 mt-0.5">
                  {currentWritingStageMeta.instruction}
                </p>
              )}
            </div>
          </div>
        )}

        {/* MODALITY 3: LISTENING / PRODUCTIVE PINYIN DICTATION */}
        {(effectiveModality === 'listening' || effectiveModality === 'dictation') && (() => {
          const dictationTonePattern = dictationResult ? deriveWordTonePattern(currentWord) : null;
          return (
            <div
              className={`my-auto rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl ${
                cardAnim === 'wrong'
                  ? 'border-rose-500 animate-game-shake'
                  : cardAnim === 'correct'
                  ? 'border-emerald-400 animate-game-green-pulse'
                  : 'border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase text-emerald-300">
                  Pinyin Dictation Challenge
                </span>
                <span className="text-xs font-bold text-slate-300">
                  Meaning: <strong className="text-white">{extractPrimaryMeaning(currentWord.meaning || currentWord.english)}</strong>
                </span>
              </div>

              <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-clarity text-[15px] font-bold text-white">Listen & Transcribe</p>
                  <p className="font-clarity text-sm text-slate-300">
                    {stepCompleted
                      ? `${currentWord.hanzi} (${currentWord.pinyin})`
                      : 'Play native 1.0x Normal or 0.65x Slow audio'}
                  </p>
                </div>
                <MandarinAudioControls
                  text={currentWord.hanzi}
                  isSlowMode={isSlowMode}
                  onSetSlowMode={onSetSlowMode}
                  speakMandarin={speakMandarin}
                  speakingState={speakingState}
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800">
                <button
                  type="button"
                  disabled={stepCompleted}
                  onClick={() => {
                    setDictationSubMode('pinyin');
                    setDictationResult(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-extrabold ${
                    dictationSubMode === 'pinyin'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  Type Pinyin
                </button>
                <button
                  type="button"
                  disabled={stepCompleted}
                  onClick={() => {
                    setDictationSubMode('hanzi');
                    setDictationResult(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-extrabold ${
                    dictationSubMode === 'hanzi'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  Type Hanzi
                </button>
              </div>

              <form onSubmit={handleCheckListeningDictation} className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    disabled={stepCompleted}
                    value={dictationInput}
                    onChange={(e) => setDictationInput(e.target.value)}
                    placeholder={
                      dictationSubMode === 'pinyin'
                        ? 'e.g. ni hao (tones optional — use v for ü)'
                        : 'Type Hanzi (e.g. 你好)'
                    }
                    className={`flex-1 bg-slate-950 border rounded-xl px-3.5 py-2.5 text-xs font-bold text-white outline-none ${
                      stepCompleted
                        ? dictationResult?.isValid
                          ? 'border-emerald-400 bg-emerald-950/30 text-emerald-200'
                          : 'border-rose-500 bg-rose-950/30 text-rose-200'
                        : 'border-slate-700 focus:border-emerald-400'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={stepCompleted || !dictationInput.trim()}
                    className="game-btn-3d px-4 py-2.5 rounded-xl bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 text-white font-extrabold text-xs"
                  >
                    Submit
                  </button>
                </div>
                {dictationSubMode === 'pinyin' && (
                  <p className="text-[11px] text-slate-400 font-semibold">
                    Type the Pinyin spelling of what you hear — tones are optional (use v for ü).
                  </p>
                )}
              </form>

              {dictationResult && (
                <div
                  className={`rounded-xl p-3 border text-xs space-y-2 ${
                    dictationResult.isValid
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                  }`}
                >
                  <div>
                    <p className="font-black">
                      {dictationResult.isValid
                        ? `✓ Correct! (${dictationResult.matchType})`
                        : `✗ Incorrect — Correct answer: ${currentWord.hanzi} (${currentWord.pinyin})`}
                    </p>
                    <p className="text-[11px] opacity-90 mt-0.5">{dictationResult.feedback}</p>
                  </div>
                  <div className="pt-1 border-t border-white/10 space-y-1.5">
                    <ChaoToneVisualizer
                      pinyin={currentWord.pinyin}
                      hanzi={currentWord.hanzi}
                      compact
                    />
                    {dictationTonePattern?.isSandhi && (
                      <p className="font-clarity text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-lg px-2.5 py-1.5">
                        <span className="font-extrabold">⚡ Spoken Sandhi:</span> {dictationTonePattern.detailNote}
                      </p>
                    )}
                  </div>
                  {currentWord.exampleHanzi && (
                    <div className="pt-1.5 border-t border-white/10">
                      <InteractiveExampleText
                        sentence={currentWord.exampleHanzi}
                        speakMandarin={speakMandarin}
                        masteryMap={progress?.mastery}
                        courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
                        charClassName="text-sm font-bold text-white"
                        onInspectOpenChange={setIsInspectingExample}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* MODALITY 3B: SPOKEN TONES & ACTIVE SANDHI SELECTION (RECEPTIVE EAR TRAINING) */}
        {effectiveModality === 'tone_choice' && toneChoiceData && (() => {
          const selectedOpt = toneChoiceData.options.find((o) => o.id === toneChoiceSelectedId) || null;
          return (
            <div
              className={`my-auto rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl ${
                cardAnim === 'wrong'
                  ? 'border-rose-500 animate-game-shake'
                  : cardAnim === 'correct'
                  ? 'border-emerald-400 animate-game-green-pulse'
                  : 'border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/40">
                  Spoken Tones • 选声调
                </span>
                <MandarinAudioControls
                  text={currentWord.hanzi}
                  isSlowMode={isSlowMode}
                  onSetSlowMode={onSetSlowMode}
                  speakMandarin={speakMandarin}
                  speakingState={speakingState}
                />
              </div>

              <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-4 text-center space-y-1.5">
                <p className="font-clarity text-xs font-bold text-amber-300/90">
                  Listen &amp; select the spoken Pinyin tones:
                </p>
                <p className="font-hanzi text-5xl font-black text-white leading-tight py-1">
                  {currentWord.hanzi}
                </p>
                <p className="font-clarity text-sm font-semibold text-slate-300">
                  {currentWord.meaning || currentWord.english}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {toneChoiceData.options.map((opt) => {
                  const isPicked = toneChoiceSelectedId === opt.id;
                  let btnStyle =
                    'bg-slate-950 hover:bg-slate-900 border-slate-700 text-white cursor-pointer';
                  if (stepCompleted) {
                    if (opt.isCorrect) {
                      btnStyle =
                        'bg-emerald-500/20 border-emerald-400 text-emerald-100 cursor-default';
                    } else if (isPicked) {
                      btnStyle =
                        'bg-rose-500/20 border-rose-400 text-rose-100 cursor-default';
                    } else {
                      btnStyle =
                        'bg-slate-950/60 border-slate-800 text-slate-500 opacity-55 cursor-default';
                    }
                  }
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={stepCompleted}
                      onClick={() => handleSelectToneChoiceOption(opt)}
                      className={`game-btn-3d rounded-2xl border-2 px-3 py-3.5 text-center transition-all ${btnStyle}`}
                    >
                      <span className="font-clarity text-lg font-extrabold tracking-wide">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {stepCompleted && selectedOpt && (
                <div
                  className={`rounded-xl p-3 border text-xs space-y-2 ${
                    selectedOpt.isCorrect
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-100'
                      : 'bg-rose-500/15 border-rose-400/50 text-rose-100'
                  }`}
                >
                  {selectedOpt.isCorrect && toneChoiceData.isSandhi ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="font-clarity font-black text-emerald-200">
                          ✓ Correct! Spoken: {toneChoiceData.spokenPinyin}
                        </p>
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-[10px] font-extrabold text-amber-200">
                          ⚡ Sandhi Active
                        </span>
                      </div>
                      <p className="font-clarity text-[11px] opacity-90">
                        Dictionary citation: {toneChoiceData.citationPinyin} → {toneChoiceData.pattern.detailNote}
                      </p>
                    </div>
                  ) : !selectedOpt.isCorrect && selectedOpt.isCitationDistractor ? (
                    <div className="space-y-1">
                      <p className="font-clarity font-black text-amber-200">
                        ⚡ Sandhi Rule! Dictionary citation is {toneChoiceData.citationPinyin}, but in real speech it is pronounced {toneChoiceData.spokenPinyin}.
                      </p>
                      <p className="font-clarity text-[11px] opacity-90">
                        {toneChoiceData.pattern.detailNote}
                      </p>
                    </div>
                  ) : !selectedOpt.isCorrect && selectedOpt.isOverappliedSandhi ? (
                    <div className="space-y-1">
                      <p className="font-clarity font-black text-rose-200">
                        ✗ No Sandhi Here — Spoken: {toneChoiceData.spokenPinyin}.
                      </p>
                      <p className="font-clarity text-[11px] opacity-90">
                        {selectedOpt.exceptionHint || toneChoiceData.pattern.detailNote}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="font-clarity font-black">
                        {selectedOpt.isCorrect
                          ? `✓ Correct! ${toneChoiceData.spokenPinyin}`
                          : `✗ Spoken answer: ${toneChoiceData.spokenPinyin}${
                              toneChoiceData.isSandhi ? ` (Citation: ${toneChoiceData.citationPinyin})` : ''
                            }`}
                      </p>
                      <p className="font-clarity text-[11px] opacity-90">
                        {toneChoiceData.pattern.detailNote}
                      </p>
                    </div>
                  )}

                  <div className="pt-1 border-t border-white/10">
                    <ChaoToneVisualizer
                      pinyin={currentWord.pinyin}
                      hanzi={currentWord.hanzi}
                      compact
                    />
                  </div>
                  {currentWord.exampleHanzi && (
                    <div className="pt-1.5 border-t border-white/10">
                      <InteractiveExampleText
                        sentence={currentWord.exampleHanzi}
                        speakMandarin={speakMandarin}
                        masteryMap={progress?.mastery}
                        courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
                        charClassName="text-sm font-bold text-white"
                        onInspectOpenChange={setIsInspectingExample}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* MODALITY 4: SPEAKING (PRONUNCIATION) */}
        {effectiveModality === 'speaking' && (
          <div className="my-auto rounded-3xl bg-slate-800/90 border border-slate-700 p-4 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase text-sky-300">
                Oral Pronunciation Check
              </span>
              <div className="flex items-center gap-1.5">
                {hideSpeakingPinyin && !isMasteryTrial && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setShowPinyinHint(true);
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-900 border border-amber-500/40 text-[10px] font-bold text-amber-300"
                  >
                    Show Pinyin Hint
                  </button>
                )}
                <MandarinAudioControls
                  text={currentWord.hanzi}
                  isSlowMode={isSlowMode}
                  onSetSlowMode={onSetSlowMode}
                  speakMandarin={speakMandarin}
                  speakingState={speakingState}
                  size="sm"
                />
              </div>
            </div>

            <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-4 text-center space-y-2">
              <div className="font-hanzi text-4xl font-black text-white">
                {hideSpeakingHanzi ? '？'.repeat(currentWord.chars?.length || 1) : currentWord.hanzi}
              </div>
              {!hideSpeakingPinyin && (
                <>
                  <div className="font-pinyin text-rose-400">{currentWord.pinyin}</div>
                  <ChaoToneVisualizer
                    pinyin={currentWord.pinyin}
                    hanzi={currentWord.hanzi}
                    compact
                  />
                </>
              )}
              <p className="font-clarity text-[15px] text-slate-300">{currentWord.meaning || currentWord.english}</p>
            </div>

            {useSelfCheckSpeaking ? (
              <div className="rounded-2xl bg-slate-950/90 border border-amber-500/40 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                    Offline Self-Check Speaking
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">
                    {!isOnline
                      ? 'Offline'
                      : !isSpeechRecognitionSupported()
                      ? 'Browser Fallback'
                      : 'Mic Fallback'}
                  </span>
                </div>
                <p className="font-clarity text-xs text-slate-200 leading-snug break-words">
                  Play the native audio above, speak{' '}
                  <strong className="font-hanzi text-white">{currentWord.hanzi}</strong> aloud, then rate your pronunciation:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={stepCompleted}
                    onClick={handleMixedSelfCheckPass}
                    className="game-btn-3d py-2.5 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 border-2 border-emerald-300 text-white font-extrabold text-xs text-center"
                  >
                    Said it accurately ✓
                  </button>
                  <button
                    type="button"
                    disabled={stepCompleted}
                    onClick={handleMixedSelfCheckNeedPractice}
                    className="game-btn-3d py-2.5 px-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 border-2 border-amber-400/70 text-amber-200 font-extrabold text-xs text-center"
                  >
                    Need practice ↻
                  </button>
                </div>
                {selfCheckPracticeMarked && !stepCompleted && (
                  <p className="font-clarity text-[11px] font-bold text-amber-300 break-words">
                    Replaying audio — marked for review. Speak again or tap Continue below.
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartSpeakingCheck}
                disabled={isRecording || stepCompleted}
                className={`game-btn-3d w-full py-3 rounded-2xl font-extrabold text-xs flex items-center justify-center gap-2 border ${
                  isRecording
                    ? 'bg-rose-600 text-white border-rose-400 animate-pulse'
                    : similarityData && similarityData.score >= 50
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : similarityData
                    ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                    : 'bg-sky-600 hover:bg-sky-500 text-white border-sky-400'
                }`}
              >
                <Mic className="w-4 h-4 shrink-0" />
                <span className="break-words">
                  {isRecording
                    ? 'Listening (zh-CN)... Speak now!'
                    : stepCompleted
                    ? similarityData?.score >= 50 || speakingSkipped
                      ? '✓ Completed!'
                      : `✗ Evaluated — Target: ${currentWord.hanzi} (${currentWord.pinyin})`
                    : hideSpeakingHanzi
                    ? 'Tap & Speak the Mandarin word'
                    : `Tap & Speak "${currentWord.hanzi}"`}
                </span>
              </button>
            )}

            <VoiceCompareBar
              itemKey={`mixed_speak_${stepIdx}_${currentWord.id || currentWord.hanzi}`}
              targetText={currentWord.hanzi}
              speakMandarin={speakMandarin}
              playRate={isSlowMode ? 0.65 : 1.0}
              onBeforeRecord={() => {
                if (recognitionRef.current) {
                  try {
                    recognitionRef.current.abort();
                  } catch {
                    // Ignore abort errors
                  }
                  recognitionRef.current = null;
                  setIsRecording(false);
                }
                if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  try {
                    window.speechSynthesis.cancel();
                  } catch {
                    // Ignore cancel errors
                  }
                }
              }}
            />

            {similarityData && (
              <div
                className={`rounded-xl p-3 text-xs space-y-1 border ${
                  similarityData.score >= 50
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 break-words">
                    Heard: <strong className="text-white font-hanzi">"{recognizedText || similarityData.matchedText}"</strong>
                  </span>
                  <span className="font-black shrink-0">{similarityData.score}% Match</span>
                </div>
                <p className="text-[11px] font-bold break-words">
                  {similarityData.score >= 50
                    ? `✓ Correct! ${similarityData.feedback}`
                    : `✗ Incorrect — Correct answer: ${currentWord.hanzi} (${currentWord.pinyin})`}
                </p>
                {currentWord.exampleHanzi && (
                  <div className="pt-1.5 border-t border-white/10">
                    <InteractiveExampleText
                      sentence={currentWord.exampleHanzi}
                      speakMandarin={speakMandarin}
                      masteryMap={progress?.mastery}
                      courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
                      charClassName="text-sm font-bold text-white"
                      onInspectOpenChange={setIsInspectingExample}
                    />
                  </div>
                )}
              </div>
            )}

            {micErrorMsg && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 p-2.5 text-[11px] text-amber-200 break-words flex items-center justify-between gap-2">
                <span>{micErrorMsg}</span>
                {!useSelfCheckSpeaking && (
                  <button
                    type="button"
                    onClick={() => setMicFallbackTriggered(true)}
                    className="px-2 py-1 rounded-lg bg-amber-500/25 border border-amber-400/60 text-amber-100 font-black text-[10px] shrink-0"
                  >
                    Self-Check
                  </button>
                )}
              </div>
            )}

            {!useSelfCheckSpeaking && !speakingSkipped && !stepCompleted && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setSpeakingSkipped(true);
                  setStepResultStatus('skipped');
                  setStepCompleted(true);
                  scheduleNextQueueItem(
                    computePostAnswerAutoAdvanceMs({ isCorrect: true }),
                    bonusXp,
                    maxCombo
                  );
                }}
                className="w-full py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-300 flex items-center justify-center gap-1.5"
              >
                <SkipForward className="w-3.5 h-3.5 text-amber-400" />
                <span>Skip / Can't speak right now</span>
              </button>
            )}
          </div>
        )}

        {/* MODALITY 5: SENTENCE BUILDER (WORD ORDER PUZZLE) */}
        {effectiveModality === 'sentence_builder' && sentencePuzzle && (
          <div
            className={`my-auto rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl transition-all ${
              cardAnim === 'wrong'
                ? 'border-rose-500 animate-game-shake'
                : cardAnim === 'correct'
                ? 'border-emerald-400 animate-game-green-pulse'
                : 'border-purple-500/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40">
                Sentence Builder • Word Order
              </span>
              {canExposeAudioBeforeAnswer('sentence_builder', false) && (
                <MandarinAudioControls
                  text={sentencePuzzle.cleanSentence}
                  isSlowMode={isSlowMode}
                  onSetSlowMode={onSetSlowMode}
                  speakMandarin={speakMandarin}
                  speakingState={speakingState}
                  size="sm"
                />
              )}
            </div>

            <div className="rounded-2xl bg-slate-950/85 border border-slate-800 p-3.5 space-y-1">
              <span className="font-clarity text-xs font-bold uppercase text-amber-400 block">
                Build this Mandarin sentence (Focus:{' '}
                <span className="font-hanzi">{currentWord.hanzi}</span>
                {showSentenceBuilderPinyin ? ` • ${currentWord.pinyin}` : ''}):
              </span>
              <p className="font-clarity text-[16px] font-black text-white">
                "{sentencePuzzle.englishTranslation}"
              </p>
              {stepCompleted && (
                <p className="font-pinyin text-rose-300 pt-0.5">
                  {sentencePuzzle.pinyinHint}
                </p>
              )}
            </div>

            <div className="min-h-[68px] rounded-2xl bg-slate-950 border-2 border-dashed border-slate-700 p-3 flex items-center flex-wrap gap-2">
              {selectedSentenceTiles.length === 0 ? (
                <span className="text-xs text-slate-500 font-semibold mx-auto">
                  Tap the shuffled Chinese word tiles below in the correct order...
                </span>
              ) : (
                selectedSentenceTiles.map((tile) => (
                  <button
                    key={tile.tileId}
                    type="button"
                    disabled={stepCompleted}
                    onClick={() => handleRemovePlacedTile(tile)}
                    className={`game-btn-3d px-3.5 py-2 rounded-xl font-black text-base border shadow transition-all flex flex-col items-center ${
                      sentenceCheckStatus === 'correct'
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                        : sentenceCheckStatus === 'wrong'
                        ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                        : 'bg-purple-600 text-white border-purple-400'
                    }`}
                  >
                    <span className="font-hanzi">{tile.text}</span>
                    {showSentenceBuilderPinyin && tile.pinyin && (
                      <span className="font-clarity text-xs font-bold text-purple-200 leading-tight">
                        {tile.pinyin}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase text-slate-400">
                  Available Word Tiles
                </span>
                {selectedSentenceTiles.length > 0 && !stepCompleted && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setSelectedSentenceTiles([]);
                      setSentenceCheckStatus(null);
                    }}
                    className="text-[11px] font-bold text-amber-300 hover:underline flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Clear Tray</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-center flex-wrap gap-2 py-1">
                {sentencePuzzle.shuffledTiles.map((tile) => {
                  const isPlaced = selectedSentenceTiles.some(
                    (t) => t.tileId === tile.tileId
                  );
                  return (
                    <button
                      key={tile.tileId}
                      type="button"
                      disabled={isPlaced || stepCompleted}
                      onClick={() => handleTapAvailableTile(tile)}
                      className={`game-btn-3d px-4 py-2.5 rounded-2xl font-black text-lg border-b-4 transition-all flex flex-col items-center ${
                        isPlaced
                          ? 'bg-slate-900 border-slate-950 text-slate-700 opacity-35 scale-95'
                          : 'bg-slate-900 hover:bg-slate-800 border-slate-950 text-white border border-slate-700 shadow-md'
                      }`}
                    >
                      <span className="font-hanzi">{tile.text}</span>
                      {showSentenceBuilderPinyin && tile.pinyin && (
                        <span className="font-clarity text-xs font-bold text-rose-300 leading-tight mt-0.5">
                          {tile.pinyin}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {sentenceCheckStatus === 'correct' && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/50 p-3 text-xs text-emerald-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-black">✓ Correct! Perfect Mandarin Word Order</p>
                  <MandarinAudioControls
                    text={sentencePuzzle.cleanSentence}
                    isSlowMode={isSlowMode}
                    onSetSlowMode={onSetSlowMode}
                    speakMandarin={speakMandarin}
                    speakingState={speakingState}
                    size="sm"
                  />
                </div>
                <div className="pt-1 border-t border-white/10">
                  <InteractiveExampleText
                    sentence={sentencePuzzle.targetHanziSentence}
                    speakMandarin={speakMandarin}
                    masteryMap={progress?.mastery}
                    courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
                    charClassName="text-sm font-bold text-emerald-100"
                    onInspectOpenChange={setIsInspectingExample}
                  />
                </div>
              </div>
            )}

            {sentenceCheckStatus === 'wrong' && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/50 p-3 text-xs text-rose-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-black">✗ Incorrect — Correct sentence:</p>
                    <p className="text-[11px] text-emerald-300 font-bold mt-0.5">
                      {sentencePuzzle.pinyinHint}
                    </p>
                  </div>
                  <MandarinAudioControls
                    text={sentencePuzzle.cleanSentence}
                    isSlowMode={isSlowMode}
                    onSetSlowMode={onSetSlowMode}
                    speakMandarin={speakMandarin}
                    speakingState={speakingState}
                    size="sm"
                  />
                </div>
                <div className="pt-1 border-t border-white/10">
                  <InteractiveExampleText
                    sentence={sentencePuzzle.targetHanziSentence}
                    speakMandarin={speakMandarin}
                    masteryMap={progress?.mastery}
                    courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
                    charClassName="text-sm font-bold text-white"
                    onInspectOpenChange={setIsInspectingExample}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* MODALITY 6: FILL-IN-THE-BLANK (选词填空 CLOZE EXERCISE) */}
        {effectiveModality === 'cloze' && clozeData && (
          <ClozeExerciseCard
            word={currentWord}
            masteryLv={masteryLv}
            masteryMap={progress?.mastery}
            courseWords={Array.isArray(courseWords) && courseWords.length > 0 ? courseWords : lessonWordPool}
            distractorContext={distractorContext}
            lessonPool={lessonWordPool}
            seed={stepIdx}
            nodeLevel={nodeLevel}
            precomputedData={clozeData}
            selectedOptionId={clozeSelectedId}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onInspectOpenChange={setIsInspectingExample}
            onSelectOption={(opt, selectedClozeData) => {
              if (stepCompleted) return;
              setClozeSelectedId(opt.id);
              setStepCompleted(true);
              const delayMs = computePostAnswerAutoAdvanceMs({
                isCorrect: Boolean(opt?.isCorrect)
              });
              if (opt.isCorrect) {
                setStepResultStatus('correct');
                setCardAnim('correct');
                setTimeout(() => setCardAnim('idle'), 500);
                onRecordSkillEvent?.(currentWord, 'cloze', {
                  mistakesDelta: 0,
                  completionsDelta: 1
                });
                recordStepOutcome(currentWord, true);
                const { nextBonus, nextMax } = awardComboXp(5);
                speakMandarin(selectedClozeData.mandarinSentence);
                scheduleNextQueueItem(delayMs, nextBonus, nextMax);
              } else {
                setStepResultStatus('wrong');
                registerMistakeFeedback();
                onRecordSkillEvent?.(currentWord, 'cloze', {
                  mistakesDelta: 1,
                  completionsDelta: 0
                });
                recordStepOutcome(currentWord, false);
                scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
              }
            }}
          />
        )}

        {/* MODALITY 7: MEASURE WORDS / CLASSIFIERS TRAINER (量词) */}
        {effectiveModality === 'classifier_drill' && activeClassifierItem && classifierData && (
          <ClassifierExerciseCard
            item={activeClassifierItem}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            lessonPool={lessonWordPool}
            unlockedClassifiers={unlockedClassifierSymbols}
            seed={stepIdx}
            precomputedData={classifierData}
            selectedOptionId={classifierSelectedId}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onInspectOpenChange={setIsInspectingExample}
            onSelectOption={(opt, selectedClassifierData) => {
              if (stepCompleted) return;
              setClassifierSelectedId(opt.id);
              setStepCompleted(true);
              const grammarNote =
                selectedClassifierData?.grammarNote || classifierData?.grammarNote || '';
              const delayMs = computePostAnswerAutoAdvanceMs({
                isCorrect: Boolean(opt?.isCorrect),
                hasSubstantiveExplanation: Boolean(grammarNote),
                explanationText: grammarNote
              });
              if (opt.isCorrect) {
                setStepResultStatus('correct');
                setCardAnim('correct');
                setTimeout(() => setCardAnim('idle'), 500);
                onRecordSkillEvent?.(currentWord, 'classifier_drill', {
                  mistakesDelta: 0,
                  completionsDelta: 1
                });
                recordStepOutcome(currentWord, true);
                const { nextBonus, nextMax } = awardComboXp(5);
                speakMandarin(selectedClassifierData.fullPhraseHanzi);
                scheduleNextQueueItem(delayMs, nextBonus, nextMax);
              } else {
                setStepResultStatus('wrong');
                registerMistakeFeedback();
                onRecordSkillEvent?.(currentWord, 'classifier_drill', {
                  mistakesDelta: 1,
                  completionsDelta: 0
                });
                recordStepOutcome(currentWord, false);
                scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
              }
            }}
          />
        )}

        {/* MODALITY 8: CONVERSATIONAL Q&A MINI-DIALOGUES (问答) */}
        {effectiveModality === 'dialogue_qa' && activeDialoguePair && dialogueData && (
          <DialogueQaExerciseCard
            pair={activeDialoguePair}
            unlockedPairs={fallbackDialoguePairs}
            masteryLv={masteryLv}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            lessonPool={lessonWordPool}
            nodeLevel={nodeLevel}
            seed={stepIdx}
            precomputedData={dialogueData}
            selectedOptionId={dialogueSelectedId}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onInspectOpenChange={setIsInspectingExample}
            onSelectOption={(opt, selectedDialogueData) => {
              if (stepCompleted) return;
              setDialogueSelectedId(opt.id);
              setStepCompleted(true);
              const dialogueTip =
                selectedDialogueData?.explanation || selectedDialogueData?.grammarTip || '';
              const delayMs = computePostAnswerAutoAdvanceMs({
                isCorrect: Boolean(opt?.isCorrect),
                hasSubstantiveExplanation: Boolean(dialogueTip),
                explanationText: dialogueTip
              });
              if (opt.isCorrect) {
                setStepResultStatus('correct');
                setCardAnim('correct');
                setTimeout(() => setCardAnim('idle'), 500);
                onRecordSkillEvent?.(currentWord, 'dialogue_qa', {
                  mistakesDelta: 0,
                  completionsDelta: 1
                });
                recordStepOutcome(currentWord, true);
                const { nextBonus, nextMax } = awardComboXp(5);
                speakMandarin(selectedDialogueData.correctReply.hanzi);
                scheduleNextQueueItem(delayMs, nextBonus, nextMax);
              } else {
                setStepResultStatus('wrong');
                registerMistakeFeedback();
                onRecordSkillEvent?.(currentWord, 'dialogue_qa', {
                  mistakesDelta: 1,
                  completionsDelta: 0
                });
                recordStepOutcome(currentWord, false);
                scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
              }
            }}
          />
        )}

        {/* MODALITY 8B: CONFUSABLE CHARACTERS (形近字 Visual Twins & 同音字 Homophones) */}
        {effectiveModality === 'confusable_chars' && activeConfusableItem && (
          <ConfusableCharsExerciseCard
            item={activeConfusableItem}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            lessonPool={lessonWordPool}
            selectedHanzi={confusableSelectedHanzi}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onInspectOpenChange={setIsInspectingExample}
            onSelectOption={(opt, confItem) => {
              if (stepCompleted) return;
              setConfusableSelectedHanzi(opt.hanzi);
              setStepCompleted(true);
              const spokenTarget =
                confItem?.targetWord?.hanzi ||
                confItem?.options?.find((o) => o.isCorrect)?.hanzi ||
                opt.hanzi;
              const contrastNote =
                confItem?.contrastNote || activeConfusableItem?.contrastNote || '';
              const delayMs = computePostAnswerAutoAdvanceMs({
                isCorrect: Boolean(opt?.isCorrect),
                hasSubstantiveExplanation: Boolean(contrastNote),
                explanationText: contrastNote
              });
              if (opt.isCorrect) {
                setStepResultStatus('correct');
                setCardAnim('correct');
                setTimeout(() => setCardAnim('idle'), 500);
                onRecordSkillEvent?.(currentWord, 'confusable_chars', {
                  mistakesDelta: 0,
                  completionsDelta: 1
                });
                recordStepOutcome(currentWord, true);
                const { nextBonus, nextMax } = awardComboXp(5);
                speakMandarin(spokenTarget);
                scheduleNextQueueItem(delayMs, nextBonus, nextMax);
              } else {
                setStepResultStatus('wrong');
                registerMistakeFeedback();
                onRecordSkillEvent?.(currentWord, 'confusable_chars', {
                  mistakesDelta: 1,
                  completionsDelta: 0
                });
                recordStepOutcome(currentWord, false);
                speakMandarin(spokenTarget);
                scheduleNextQueueItem(delayMs, bonusXp, maxCombo);
              }
            }}
          />
        )}

        {/* MODALITY 9: EN -> ZH TRANSLATION PRODUCTION */}
        {effectiveModality === 'translation_prod' && activeGenerativeItem && (
          <TranslationExerciseCard
            item={activeGenerativeItem}
            masteryLv={masteryLv}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            studiedWords={enrichedUnlockedWords}
            nodeLevel={nodeLevel}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        {/* MODALITY 10: FREE-TEXT OPEN CLOZE (自由填空) */}
        {effectiveModality === 'open_cloze' && activeGenerativeItem && (
          <OpenClozeCard
            item={activeGenerativeItem}
            masteryLv={masteryLv}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            nodeLevel={nodeLevel}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        {/* MODALITY 11: SYNTACTIC TRANSFORMATION (句型转换) */}
        {effectiveModality === 'syntax_transform' && activeGenerativeItem && (
          <SyntaxTransformCard
            item={activeGenerativeItem}
            masteryLv={masteryLv}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            studiedWords={enrichedUnlockedWords}
            nodeLevel={nodeLevel}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        {/* MODALITY 12: SENTENCE ERROR SPOTTER (病句修改) */}
        {effectiveModality === 'error_spotter' && activeGenerativeItem && (
          <ErrorSpotterCard
            item={activeGenerativeItem}
            masteryLv={masteryLv}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            nodeLevel={nodeLevel}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        {/* MODALITY 13: CONTEXTUAL WRITING (语境书写 + HanziWriter) */}
        {effectiveModality === 'contextual_writing' && activeGenerativeItem && (
          <ContextualWritingCard
            item={activeGenerativeItem}
            masteryLv={masteryLv}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            nodeLevel={nodeLevel}
            writingCompletions={getWordWritingCompletions(
              progress,
              activeGenerativeItem?.targetWord || currentWord
            )}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        {/* MODALITY 14: SEPARABLE VERBS (离合词) & ASPECT/PARTICLE LAB */}
        {effectiveModality === 'grammar_lab' && activeGenerativeItem && (
          <GrammarLabCard
            item={activeGenerativeItem}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        {/* MODALITY 15: MICRO-READING MINI-PASSAGE COMPREHENSION (短文阅读) */}
        {effectiveModality === 'micro_reading' && activeGenerativeItem && (
          <MicroReadingCard
            item={activeGenerativeItem}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        {/* MODALITY 16: PARAGRAPH CLOZE (短文填空 — SCALED i+0 DISCOURSE CLOZE) */}
        {effectiveModality === 'paragraph_cloze' && activeGenerativeItem && (
          <ParagraphClozeCard
            item={activeGenerativeItem}
            masteryMap={progress?.mastery}
            courseWords={
              Array.isArray(courseWords) && courseWords.length > 0
                ? courseWords
                : lessonWordPool
            }
            showTraditional={Boolean(progress?.showTraditional)}
            isCompleted={stepCompleted}
            cardAnim={cardAnim}
            isSlowMode={isSlowMode}
            onSetSlowMode={onSetSlowMode}
            speakMandarin={speakMandarin}
            speakingState={speakingState}
            onResult={handleGenerativeCardResult}
            onInspectOpenChange={setIsInspectingExample}
          />
        )}

        </div>

        {showMixedStickyFooter && (
          <div className="shrink-0 border-t border-slate-800 bg-slate-950/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
            <p
              className={`font-clarity text-xs font-extrabold break-words ${
                mixedStickyFeedbackTone === 'emerald'
                  ? 'text-emerald-300'
                  : mixedStickyFeedbackTone === 'amber'
                  ? 'text-amber-300'
                  : 'text-rose-300'
              }`}
            >
              {effectiveModality === 'speaking' && selfCheckPracticeMarked && !stepCompleted
                ? `Marked for review: ${currentWord.hanzi} (${currentWord.pinyin})`
                : mixedStickyFeedbackTone === 'emerald'
                ? `✓ ${currentWord.hanzi} (${currentWord.pinyin}) — ${extractPrimaryMeaning(currentWord.meaning || currentWord.english)}`
                : `${currentWord.hanzi} (${currentWord.pinyin}) — ${extractPrimaryMeaning(currentWord.meaning || currentWord.english)}`}
            </p>
            <button
              type="button"
              onClick={advanceMixedStepNow}
              className="game-btn-3d w-full py-2.5 rounded-[2px] bg-emerald-600 hover:bg-emerald-500 border-2 border-emerald-300 text-white font-pixel-header text-[9px] uppercase tracking-wider"
            >
              {stepIdx < queue.length - 1 ? 'Continue →' : 'Finish →'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 60-SECOND BLITZ MATCH MINI-GAME MODAL (4x4 PAIRS + +2s / -2s)
// ============================================================================
const SUPPLEMENTAL_BLITZ_WORDS = [
  ...UNIT_1_WORDS,
  normalizeWordEntry({
    id: 'blitz_pengyou',
    hanzi: '朋友',
    pinyin: 'péngyou',
    meaning: 'Friend / Companion'
  })
];

export function BlitzMatchModal({
  words = UNIT_1_WORDS,
  activeLessonWords = [],
  speakMandarin,
  onRecordStudySeconds,
  onClose,
  onComplete
}) {
  const [gameEnded, setGameEnded] = useState(false);
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(
    !gameEnded,
    onRecordStudySeconds
  );
  const [timeLeft, setTimeLeft] = useState(60);
  const [timeDeltaBanner, setTimeDeltaBanner] = useState(null);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [scoreXp, setScoreXp] = useState(0);
  const [totalPairsMatched, setTotalPairsMatched] = useState(0);
  const [matchedWordsHistory, setMatchedWordsHistory] = useState([]);

  const [leftCards, setLeftCards] = useState([]);
  const [rightCards, setRightCards] = useState([]);
  const [clearedPairIds, setClearedPairIds] = useState([]);
  const [selectedLeftId, setSelectedLeftId] = useState(null);
  const [selectedRightId, setSelectedRightId] = useState(null);
  const [mismatchPair, setMismatchPair] = useState(null);
  const redealTimerRef = useRef(null);
  const mismatchTimerRef = useRef(null);
  const failedWordKeysRef = useRef(new Set());
  const remainingBagRef = useRef([]);
  const firstBagDealtRef = useRef(false);

  const clearBlitzTimers = useCallback(() => {
    if (redealTimerRef.current) {
      clearTimeout(redealTimerRef.current);
      redealTimerRef.current = null;
    }
    if (mismatchTimerRef.current) {
      clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearBlitzTimers();
  }, [clearBlitzTimers]);

  useEffect(() => {
    if (gameEnded) {
      clearBlitzTimers();
    }
  }, [gameEnded, clearBlitzTimers]);

  const fullPool = useMemo(() => {
    const map = new window.Map();
    (Array.isArray(words) ? words : []).forEach((w) => {
      if (w?.hanzi) map.set(w.hanzi, w);
    });
    if (map.size < 4) {
      SUPPLEMENTAL_BLITZ_WORDS.forEach((w) => {
        if (w?.hanzi && !map.has(w.hanzi)) map.set(w.hanzi, w);
      });
    }
    return Array.from(map.values());
  }, [words]);

  const activeLessonHanziSet = useMemo(
    () =>
      new Set(
        (Array.isArray(activeLessonWords) ? activeLessonWords : [])
          .map((w) => w?.hanzi)
          .filter(Boolean)
      ),
    [activeLessonWords]
  );

  useEffect(() => {
    remainingBagRef.current = [];
    firstBagDealtRef.current = false;
  }, [fullPool]);

  const dealFourPairsBoard = useCallback(() => {
    const buildFreshBag = (prioritizeActive) => {
      if (prioritizeActive && activeLessonHanziSet.size > 0) {
        const activeBucket = [];
        const restBucket = [];
        fullPool.forEach((w) => {
          if (activeLessonHanziSet.has(w.hanzi)) activeBucket.push(w);
          else restBucket.push(w);
        });
        return [...fisherYatesShuffle(activeBucket), ...fisherYatesShuffle(restBucket)];
      }
      return fisherYatesShuffle(fullPool);
    };

    if (remainingBagRef.current.length === 0) {
      remainingBagRef.current = buildFreshBag(!firstBagDealtRef.current);
      firstBagDealtRef.current = true;
    }

    const chosenFour = [];
    const chosenHanzi = new Set();
    let safety = 0;
    while (chosenFour.length < Math.min(4, fullPool.length) && safety < 16) {
      safety += 1;
      if (remainingBagRef.current.length === 0) {
        remainingBagRef.current = buildFreshBag(false);
      }
      const nextWord = remainingBagRef.current.shift();
      if (!nextWord?.hanzi || chosenHanzi.has(nextWord.hanzi)) continue;
      chosenHanzi.add(nextWord.hanzi);
      chosenFour.push(nextWord);
    }

    const left = fisherYatesShuffle(
      chosenFour.map((w, idx) => ({
        pairId: `pair_${w.hanzi}_${idx}`,
        word: w,
        hanzi: w.hanzi
      }))
    );

    const right = fisherYatesShuffle(
      left.map((item) => ({
        pairId: item.pairId,
        word: item.word,
        pinyin: item.word.pinyin,
        meaningShort: extractPrimaryMeaning(item.word.meaning || item.word.english || '')
      }))
    );

    setLeftCards(left);
    setRightCards(right);
    setClearedPairIds([]);
    setSelectedLeftId(null);
    setSelectedRightId(null);
    setMismatchPair(null);
  }, [fullPool]);

  useEffect(() => {
    dealFourPairsBoard();
  }, [dealFourPairsBoard]);

  useEffect(() => {
    if (gameEnded) return;
    const interval = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [gameEnded]);

  useEffect(() => {
    if (!gameEnded && timeLeft <= 0) {
      clearBlitzTimers();
      setGameEnded(true);
      soundFX.playVictory();
    }
  }, [timeLeft, gameEnded, clearBlitzTimers]);

  const evaluateSelection = useCallback(
    (leftId, rightId) => {
      if (!leftId || !rightId) return;

      if (leftId === rightId) {
        const matchedItem = leftCards.find((c) => c.pairId === leftId);
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setMaxCombo((m) => Math.max(m, nextCombo));
        soundFX.playCorrect(nextCombo);

        if (matchedItem?.word) {
          speakMandarin(matchedItem.word.hanzi);
          setMatchedWordsHistory((prev) =>
            prev.some((w) => w.hanzi === matchedItem.word.hanzi)
              ? prev
              : [...prev, matchedItem.word]
          );
        }

        const comboBonus = nextCombo >= 2 ? Math.min(3, nextCombo - 1) : 0;
        const earnedXp = 5 + comboBonus;
        setScoreXp((x) => x + earnedXp);
        setTotalPairsMatched((c) => c + 1);
        setTimeLeft((t) => t + 2);
        setTimeDeltaBanner({ id: Date.now(), text: '+2s', positive: true });

        const nextCleared = [...clearedPairIds, leftId];
        setClearedPairIds(nextCleared);
        setSelectedLeftId(null);
        setSelectedRightId(null);

        if (nextCleared.length >= leftCards.length) {
          if (redealTimerRef.current) clearTimeout(redealTimerRef.current);
          redealTimerRef.current = setTimeout(() => {
            redealTimerRef.current = null;
            dealFourPairsBoard();
          }, 320);
        }
      } else {
        const leftItem = leftCards.find((c) => c.pairId === leftId);
        const rightItem = rightCards.find((c) => c.pairId === rightId);
        [leftItem?.word, rightItem?.word].forEach((w) => {
          if (w?.hanzi) failedWordKeysRef.current.add(w.hanzi);
          if (w?.id) failedWordKeysRef.current.add(w.id);
        });
        soundFX.playMistake();
        setCombo(0);
        setTimeLeft((t) => Math.max(0, t - 2));
        setTimeDeltaBanner({ id: Date.now(), text: '-2s', positive: false });
        setMismatchPair({ leftId, rightId });

        if (mismatchTimerRef.current) clearTimeout(mismatchTimerRef.current);
        mismatchTimerRef.current = setTimeout(() => {
          mismatchTimerRef.current = null;
          setMismatchPair(null);
          setSelectedLeftId(null);
          setSelectedRightId(null);
        }, 460);
      }
    },
    [clearedPairIds, combo, dealFourPairsBoard, leftCards, rightCards, speakMandarin]
  );

  const handleSelectLeft = (pairId) => {
    if (gameEnded || clearedPairIds.includes(pairId) || mismatchPair) return;
    soundFX.playPop();
    // Anti-Spoiler Rule: Keep left Hanzi cards silent on tap since right column shows Pinyin.
    // Audio plays only after confirming a correct pair match.
    setSelectedLeftId(pairId);
    if (selectedRightId) {
      evaluateSelection(pairId, selectedRightId);
    }
  };

  const handleSelectRight = (pairId) => {
    if (gameEnded || clearedPairIds.includes(pairId) || mismatchPair) return;
    soundFX.playPop();
    setSelectedRightId(pairId);
    if (selectedLeftId) {
      evaluateSelection(selectedLeftId, pairId);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 min-h-dvh flex flex-col justify-between px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(18px,env(safe-area-inset-bottom))] overflow-y-auto">
        <div className="space-y-3 border-b border-slate-800 pb-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                clearBlitzTimers();
                flushSessionTime();
                onClose();
              }}
              className="game-btn-3d p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1 text-xs font-bold shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Exit</span>
            </button>

            <div className="text-center min-w-0 flex-1 px-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-400 block truncate">
                60s Blitz Match
              </span>
              <span className="text-[10px] text-slate-400 block truncate">
                Match Pair = +2s • Miss = -2s
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <SessionTimerBadge seconds={elapsedSeconds} />
              <div className="px-2 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-black flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 fill-amber-400" />
                <span>{combo}x</span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-950 border border-slate-800 p-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div
                className={`px-3 py-1 rounded-xl font-black text-sm flex items-center gap-1.5 border ${
                  timeLeft <= 10
                    ? 'bg-rose-600/30 border-rose-400 text-rose-200 animate-pulse'
                    : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>{timeLeft}s</span>
              </div>

              {timeDeltaBanner && (
                <span
                  key={timeDeltaBanner.id}
                  className={`text-xs font-black px-2 py-0.5 rounded-full animate-bounce ${
                    timeDeltaBanner.positive
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                  }`}
                >
                  {timeDeltaBanner.text}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs font-black">
              <span className="text-slate-300">
                Pairs: <strong className="text-white">{totalPairsMatched}</strong>
              </span>
              <span className="text-amber-300">+{scoreXp} XP</span>
            </div>
          </div>
        </div>

        {!gameEnded ? (
          <div className="my-auto py-4">
            <div className="grid grid-cols-2 gap-3">
              {/* Left Column: 4 Hanzi Cards */}
              <div className="space-y-2.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-rose-400 block text-center">
                  Hanzi
                </span>
                {leftCards.map((card) => {
                  const isCleared = clearedPairIds.includes(card.pairId);
                  const isSelected = selectedLeftId === card.pairId;
                  const isWrong = mismatchPair?.leftId === card.pairId;

                  return (
                    <button
                      key={`left_${card.pairId}`}
                      type="button"
                      disabled={isCleared}
                      onClick={() => handleSelectLeft(card.pairId)}
                      className={`game-btn-3d font-hanzi w-full h-24 rounded-2xl border-2 font-black text-2xl flex items-center justify-center transition-all ${
                        isCleared
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400/30 opacity-30 scale-95'
                          : isWrong
                          ? 'bg-rose-600/30 border-rose-500 text-rose-200 animate-game-shake'
                          : isSelected
                          ? 'bg-rose-500/25 border-rose-400 text-white scale-[1.03] shadow-lg shadow-rose-950/60'
                          : 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-white'
                      }`}
                    >
                      {isCleared ? <Check className="w-6 h-6 text-emerald-400" /> : card.hanzi}
                    </button>
                  );
                })}
              </div>

              {/* Right Column: 4 Shuffled Meaning / Pinyin Cards */}
              <div className="space-y-2.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-sky-400 block text-center">
                  Meaning & Pinyin
                </span>
                {rightCards.map((card) => {
                  const isCleared = clearedPairIds.includes(card.pairId);
                  const isSelected = selectedRightId === card.pairId;
                  const isWrong = mismatchPair?.rightId === card.pairId;

                  return (
                    <button
                      key={`right_${card.pairId}`}
                      type="button"
                      disabled={isCleared}
                      onClick={() => handleSelectRight(card.pairId)}
                      className={`game-btn-3d w-full h-24 rounded-2xl border-2 p-2.5 flex flex-col items-center justify-center text-center transition-all ${
                        isCleared
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400/30 opacity-30 scale-95'
                          : isWrong
                          ? 'bg-rose-600/30 border-rose-500 text-rose-200 animate-game-shake'
                          : isSelected
                          ? 'bg-sky-500/25 border-sky-400 text-white scale-[1.03] shadow-lg shadow-sky-950/60'
                          : 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-slate-100'
                      }`}
                    >
                      {isCleared ? (
                        <Check className="w-6 h-6 text-emerald-400" />
                      ) : (
                        <>
                          <span className="font-clarity text-[16px] font-extrabold text-rose-300">
                            {card.pinyin}
                          </span>
                          <span className="font-clarity text-sm font-bold text-white line-clamp-2 mt-0.5">
                            {card.meaningShort}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="my-auto rounded-3xl bg-gradient-to-b from-amber-900/40 to-slate-800 border border-amber-400/50 p-6 text-center space-y-4 animate-game-green-pulse">
            <Trophy className="w-12 h-12 text-amber-400 mx-auto" />
            <h2 className="text-xl font-black text-white">60s Blitz Complete!</h2>
            <p className="text-xs text-slate-300">
              You matched <strong className="text-emerald-400">{totalPairsMatched} pairs</strong> with a{' '}
              <strong className="text-amber-300">{maxCombo}x max combo</strong>!
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  clearBlitzTimers();
                  failedWordKeysRef.current = new Set();
                  setTimeLeft(60);
                  setCombo(0);
                  setMaxCombo(0);
                  setScoreXp(0);
                  setTotalPairsMatched(0);
                  setMatchedWordsHistory([]);
                  setTimeDeltaBanner(null);
                  setGameEnded(false);
                  dealFourPairsBoard();
                }}
                className="game-btn-3d flex-1 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200"
              >
                Play Again
              </button>
              <button
                type="button"
                onClick={() => {
                  clearBlitzTimers();
                  flushSessionTime();
                  const claimableXp = totalPairsMatched > 0 ? scoreXp : 0;
                  onComplete(
                    matchedWordsHistory,
                    claimableXp,
                    maxCombo,
                    Array.from(failedWordKeysRef.current)
                  );
                }}
                className="game-btn-3d flex-1 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 text-white font-black text-xs border-b-4 border-rose-800"
              >
                {totalPairsMatched > 0
                  ? `Claim +${scoreXp} XP`
                  : 'Finish (0 XP)'}
              </button>
            </div>
          </div>
        )}

        {!gameEnded && (
          <button
            type="button"
            onClick={() => {
              clearBlitzTimers();
              setGameEnded(true);
            }}
            className="game-btn-3d w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-300"
          >
            Finish Blitz & Claim XP ({scoreXp} XP)
          </button>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// STROKE ORDER RULES DOJO: INLINE EXAMPLE ANIMATION PLAYER & 2-STEP UNSEEN QUIZ MODAL
// ============================================================================
export function RuleExampleMiniPlayer({ rule, speakMandarin }) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [scriptStatus, setScriptStatus] = useState('loading');
  const [charLoadError, setCharLoadError] = useState(false);
  const [strokeCount, setStrokeCount] = useState(null);
  const containerRef = useRef(null);
  const writerRef = useRef(null);

  const currentExample = rule.learnedChars[selectedIdx] || rule.learnedChars[0];
  const isOfflineUnavailable = scriptStatus === 'error' || charLoadError;

  useEffect(() => {
    let mounted = true;
    loadHanziWriterScript()
      .then(() => {
        if (mounted) setScriptStatus('ready');
      })
      .catch(() => {
        if (mounted) setScriptStatus('error');
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    setCharLoadError(false);
    setStrokeCount(null);
    if (
      scriptStatus !== 'ready' ||
      !containerRef.current ||
      !window.HanziWriter ||
      !currentExample?.char ||
      !CJK_SINGLE_CHAR_REGEX.test(currentExample.char)
    ) {
      return;
    }
    const containerEl = containerRef.current;
    containerEl.innerHTML = '';
    writerRef.current = null;

    speakMandarin(currentExample.char);

    const writer = window.HanziWriter.create(containerEl, currentExample.char, {
      width: 164,
      height: 164,
      padding: 14,
      showOutline: true,
      showCharacter: true,
      strokeAnimationSpeed: 1.05,
      delayBetweenStrokes: 200,
      strokeColor: '#f8fafc',
      radicalColor: '#dc2626',
      outlineColor: '#334155',
      onLoadCharDataError: () => {
        if (!writerRef.current || writerRef.current === writer) {
          setCharLoadError(true);
        }
      },
      onLoadCharDataSuccess: (data) => {
        setCharLoadError(false);
        setStrokeCount(Array.isArray(data.strokes) ? data.strokes.length : null);
        setTimeout(() => {
          if (writerRef.current === writer) {
            writer.animateCharacter();
          }
        }, 140);
      }
    });

    writerRef.current = writer;

    return () => {
      if (containerEl) containerEl.innerHTML = '';
      writerRef.current = null;
    };
  }, [scriptStatus, currentExample.char, speakMandarin]);

  return (
    <div className="rounded-2xl bg-slate-950/90 border border-amber-500/30 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {rule.learnedChars.map((item, idx) => (
            <button
              key={item.char}
              type="button"
              onClick={() => {
                soundFX.playPop();
                setSelectedIdx(idx);
              }}
              className={`px-2.5 py-1 rounded-xl text-xs font-black border transition-all ${
                selectedIdx === idx
                  ? 'bg-amber-500 text-slate-950 border-amber-300 shadow'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <span className="font-hanzi">{item.char}</span> ({item.pinyin})
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={scriptStatus !== 'ready' || charLoadError}
          onClick={() => {
            soundFX.playPop();
            writerRef.current?.animateCharacter();
          }}
          className="px-2.5 py-1 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 disabled:cursor-not-allowed border border-amber-400/40 text-amber-300 text-[11px] font-bold flex items-center gap-1"
        >
          <Play className="w-3 h-3 fill-current" />
          <span>Replay</span>
        </button>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative w-[168px] h-[168px] rounded-2xl bg-slate-900 border border-amber-500/40 flex items-center justify-center shrink-0 overflow-hidden">
          <svg
            viewBox="0 0 168 168"
            className="absolute inset-0 w-full h-full pointer-events-none opacity-25"
          >
            <rect x="4" y="4" width="160" height="160" fill="none" stroke="#f59e0b" strokeWidth="1.5" />
            <line x1="4" y1="84" x2="164" y2="84" stroke="#f59e0b" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="84" y1="4" x2="84" y2="164" stroke="#f59e0b" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="4" y1="4" x2="164" y2="164" stroke="#f59e0b" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="4" y1="164" x2="164" y2="4" stroke="#f59e0b" strokeWidth="1" strokeDasharray="4 4" />
          </svg>
          {isOfflineUnavailable ? (
            <div className="relative z-20 flex flex-col items-center justify-center text-center px-3 space-y-1.5">
              <span className="font-hanzi text-6xl font-black text-white leading-none">
                {currentExample.char}
              </span>
              <span className="font-clarity text-[10px] font-bold text-rose-300 leading-tight">
                Offline — stroke animation unavailable
              </span>
            </div>
          ) : (
            <div ref={containerRef} className="relative z-10 w-[164px] h-[164px]" />
          )}
        </div>

        <div className="space-y-1.5 text-xs min-w-0">
          <div className="flex items-baseline gap-1.5">
            <span className="font-hanzi text-2xl font-black text-white">{currentExample.char}</span>
            <span className="font-bold text-rose-400">{currentExample.pinyin}</span>
          </div>
          <p className="text-emerald-300 font-bold">{currentExample.meaning}</p>
          <p className="text-[11px] text-slate-400">
            {isOfflineUnavailable
              ? 'Offline mode'
              : strokeCount
              ? `${strokeCount} strokes total`
              : 'Loading strokes...'}
          </p>
          <p className="text-[10px] text-amber-300/90 leading-snug">
            Notice how <strong className="font-hanzi">{rule.chineseRule}</strong> guides the stroke sequence.
          </p>
        </div>
      </div>
    </div>
  );
}

export function StrokeRuleIntuitionModal({
  rule,
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onRecordStudySeconds,
  onClose,
  onCompleteRule
}) {
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(true, onRecordStudySeconds);
  const unseenList = rule?.unseenChars || [];
  const [charIdx, setCharIdx] = useState(0);
  const [quizStep, setQuizStep] = useState(1);
  const [scriptStatus, setScriptStatus] = useState('loading');
  const [charLoadError, setCharLoadError] = useState(false);
  const [modeStatus, setModeStatus] = useState('quiz');
  const [strokeStats, setStrokeStats] = useState({
    completedStrokes: 0,
    totalStrokes: 0,
    mistakesOnCurrent: 0,
    totalMistakes: 0,
    hintTriggered: false
  });
  const [completedCharIndices, setCompletedCharIndices] = useState([]);
  const [boardFeedback, setBoardFeedback] = useState('idle');
  const [charMissCount, setCharMissCount] = useState(0);
  const [touchNudgeMessage, setTouchNudgeMessage] = useState('');

  const writerTargetRef = useRef(null);
  const writerInstanceRef = useRef(null);
  const transitionTimerRef = useRef(null);
  const charMissCountRef = useRef(0);

  const currentChallenge = unseenList[charIdx] || unseenList[0];
  const currentChar = currentChallenge?.char || '干';
  const showOutlineForStep = quizStep === 1;

  useEffect(() => {
    let mounted = true;
    loadHanziWriterScript()
      .then(() => {
        if (mounted) setScriptStatus('ready');
      })
      .catch(() => {
        if (mounted) setScriptStatus('error');
      });
    return () => {
      mounted = false;
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, []);

  useEffect(() => {
    speakMandarin(currentChar);
  }, [charIdx, currentChar, speakMandarin]);

  const startTwoStepQuiz = useCallback(
    (writer, targetStep = quizStep) => {
      const activeWriter = writer || writerInstanceRef.current;
      if (!activeWriter) return;

      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }

      const isStep1Trace = targetStep === 1;

      setModeStatus('quiz');
      charMissCountRef.current = 0;
      setCharMissCount(0);
      setTouchNudgeMessage('');
      setStrokeStats((prev) => ({
        ...prev,
        completedStrokes: 0,
        mistakesOnCurrent: 0,
        totalMistakes: 0,
        hintTriggered: false
      }));

      activeWriter.hideCharacter();
      if (isStep1Trace) {
        activeWriter.showOutline();
      } else {
        activeWriter.hideOutline();
      }

      activeWriter.quiz({
        showHintAfterMisses: false,
        highlightOnComplete: true,
        onMistake: (strokeData) => {
          const nextCharMiss = charMissCountRef.current + 1;
          charMissCountRef.current = nextCharMiss;
          setCharMissCount(nextCharMiss);

          // 3-strike touchscreen mistake buffer per character:
          // 1st & 2nd off-path touches trigger only a subtle amber nudge (no mistake SFX, no red shake)
          if (nextCharMiss < 3) {
            setTouchNudgeMessage(`Touch off-path (${nextCharMiss}/3) — try stroke again`);
            setStrokeStats((prev) => ({
              ...prev,
              mistakesOnCurrent: strokeData.mistakesOnStroke,
              totalMistakes: strokeData.totalMistakes,
              hintTriggered: false
            }));
            return;
          }

          // 3rd+ miss registers as a real mistake and flashes the stroke hint
          setTouchNudgeMessage('');
          soundFX.playMistake();
          setBoardFeedback('wrong');
          setTimeout(() => setBoardFeedback('idle'), 450);
          setStrokeStats((prev) => ({
            ...prev,
            mistakesOnCurrent: strokeData.mistakesOnStroke,
            totalMistakes: strokeData.totalMistakes,
            hintTriggered: true
          }));

          if (writerInstanceRef.current === activeWriter && typeof strokeData?.strokeNum === 'number') {
            try {
              activeWriter.highlightStroke(strokeData.strokeNum);
            } catch (e) {
              // Ignore
            }
          }
        },
        onCorrectStroke: (strokeData) => {
          setTouchNudgeMessage('');
          const done = strokeData.strokeNum + 1;
          const total = done + strokeData.strokesRemaining;
          soundFX.playCorrect(done);
          setStrokeStats({
            completedStrokes: done,
            totalStrokes: total,
            mistakesOnCurrent: 0,
            totalMistakes: strokeData.totalMistakes,
            hintTriggered: false
          });
        },
        onComplete: (summaryData) => {
          setTouchNudgeMessage('');
          setBoardFeedback('correct');
          setTimeout(() => setBoardFeedback('idle'), 500);
          setStrokeStats((prev) => ({
            ...prev,
            completedStrokes: prev.totalStrokes || prev.completedStrokes,
            mistakesOnCurrent: 0,
            totalMistakes: summaryData.totalMistakes,
            hintTriggered: false
          }));

          if (targetStep === 1) {
            soundFX.playCorrect(3);
            setModeStatus('step_transition');
            transitionTimerRef.current = setTimeout(() => {
              setQuizStep(2);
            }, 620);
          } else {
            soundFX.playVictory();
            setModeStatus('char_done');
            setCompletedCharIndices((prev) =>
              prev.includes(charIdx) ? prev : [...prev, charIdx]
            );
          }
        }
      });
    },
    [charIdx, quizStep]
  );

  useEffect(() => {
    if (
      scriptStatus !== 'ready' ||
      !writerTargetRef.current ||
      !window.HanziWriter ||
      !currentChar ||
      !CJK_SINGLE_CHAR_REGEX.test(currentChar)
    ) {
      return;
    }
    const containerEl = writerTargetRef.current;

    if (writerInstanceRef.current?.cancelQuiz) {
      try {
        writerInstanceRef.current.cancelQuiz();
      } catch (e) {
        // Ignore
      }
    }
    containerEl.innerHTML = '';
    writerInstanceRef.current = null;
    setCharLoadError(false);

    const writer = window.HanziWriter.create(containerEl, currentChar, {
      width: 240,
      height: 240,
      padding: 18,
      showOutline: showOutlineForStep,
      showCharacter: false,
      strokeAnimationSpeed: 1.1,
      delayBetweenStrokes: 160,
      strokeColor: '#f8fafc',
      radicalColor: '#dc2626',
      outlineColor: '#334155',
      drawingColor: '#f43f5e',
      drawingWidth: 26,
      leniency: 1.85,
      highlightColor: '#38bdf8',
      showHintAfterMisses: false,
      highlightOnComplete: true,
      onLoadCharDataError: () => {
        if (!writerInstanceRef.current || writerInstanceRef.current === writer) {
          setCharLoadError(true);
        }
      },
      onLoadCharDataSuccess: (charData) => {
        setCharLoadError(false);
        const radStrokes = Array.isArray(charData.radStrokes) ? charData.radStrokes : [];
        setStrokeStats({
          completedStrokes: 0,
          totalStrokes: charData.strokes.length,
          mistakesOnCurrent: 0,
          totalMistakes: 0,
          hintTriggered: false
        });
        if (writerInstanceRef.current === writer) {
          startTwoStepQuiz(writer, quizStep);
          if (quizStep === 1 && radStrokes.length > 0) {
            setTimeout(() => {
              highlightRadicalOutlineStrokes(containerEl, radStrokes, true);
            }, 40);
          }
        }
      }
    });

    writerInstanceRef.current = writer;

    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      if (writerInstanceRef.current?.cancelQuiz) {
        try {
          writerInstanceRef.current.cancelQuiz();
        } catch (e) {
          // Ignore
        }
      }
      if (containerEl) containerEl.innerHTML = '';
      if (writerTargetRef.current) writerTargetRef.current.innerHTML = '';
      writerInstanceRef.current = null;
    };
  }, [scriptStatus, charIdx, quizStep, currentChar, showOutlineForStep, startTwoStepQuiz]);

  const handleWatchHintAnimation = () => {
    const writer = writerInstanceRef.current;
    if (!writer) return;
    soundFX.playPop();
    setModeStatus('animating');
    writer.cancelQuiz();
    writer.showOutline();
    writer.showCharacter();
    writer.animateCharacter({
      onComplete: () => {
        setTimeout(() => {
          if (writerInstanceRef.current === writer) {
            writer.hideCharacter();
            startTwoStepQuiz(writer, quizStep);
          }
        }, 420);
      }
    });
  };

  const isCurrentCharFinished =
    (quizStep === 2 && modeStatus === 'char_done') ||
    completedCharIndices.includes(charIdx);
  const allUnseenCharsCompleted =
    unseenList.length > 0 &&
    unseenList.every((_, idx) => completedCharIndices.includes(idx));
  const nextIncompleteCharIdx = unseenList.findIndex(
    (_, idx) => !completedCharIndices.includes(idx)
  );

  const handleNextOrFinish = () => {
    soundFX.playPop();
    if (!allUnseenCharsCompleted && nextIncompleteCharIdx !== -1) {
      setQuizStep(1);
      setCharIdx(nextIncompleteCharIdx);
    } else if (allUnseenCharsCompleted) {
      flushSessionTime();
      onCompleteRule(rule);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 min-h-dvh flex flex-col justify-between px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(18px,env(safe-area-inset-bottom))] overflow-y-auto">
        <div className="space-y-2.5 border-b border-slate-800 pb-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                flushSessionTime();
                onClose();
              }}
              className="game-btn-3d p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1 text-xs font-bold shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Rules</span>
            </button>

            <div className="text-center min-w-0 flex-1 px-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 block truncate">
                Rule {rule.number} • <span className="font-hanzi">{rule.chineseRule}</span>
              </span>
              <span className="text-xs font-extrabold text-white block truncate">
                {rule.title}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <SessionTimerBadge seconds={elapsedSeconds} />
              <MandarinAudioControls
                text={currentChar}
                isSlowMode={isSlowMode}
                onSetSlowMode={onSetSlowMode}
                speakMandarin={speakMandarin}
                speakingState={speakingState}
                size="sm"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-slate-800/85 border border-slate-700 p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] font-extrabold uppercase text-rose-400 block">
                Unseen Intuition Challenge ({charIdx + 1}/{unseenList.length})
              </span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="font-hanzi text-2xl font-black text-white">{currentChallenge.char}</span>
                <span className="font-pinyin text-rose-300">{currentChallenge.pinyin}</span>
                <span className="font-clarity text-sm font-semibold text-emerald-300 truncate">
                  — {currentChallenge.meaning}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {unseenList.map((item, idx) => {
                const isDone = completedCharIndices.includes(idx);
                const isActive = idx === charIdx;
                return (
                  <button
                    key={item.char}
                    type="button"
                    onClick={() => {
                      soundFX.playPop();
                      setQuizStep(isDone ? 2 : 1);
                      setCharIdx(idx);
                    }}
                    className={`font-hanzi w-10 h-10 rounded-xl font-black text-base border flex items-center justify-center relative ${
                      isActive
                        ? 'bg-amber-500/20 border-amber-400 text-white'
                        : isDone
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-slate-950 border-slate-800 text-slate-500'
                    }`}
                  >
                    <span>{item.char}</span>
                    {isDone && (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400 absolute -top-1 -right-1 bg-slate-900 rounded-full" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="my-auto flex flex-col items-center space-y-2.5 py-2">
          <div className="w-full max-w-[244px]">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setQuizStep(1);
                }}
                className={`py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border transition-all ${
                  quizStep === 1 && !isCurrentCharFinished
                    ? 'bg-amber-500 text-slate-950 border-amber-300 shadow'
                    : quizStep > 1 || isCurrentCharFinished
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'text-slate-400 border-transparent'
                }`}
              >
                {(quizStep > 1 || isCurrentCharFinished) && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                <span>1. Ghost Trace</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (quizStep === 2 || isCurrentCharFinished) {
                    soundFX.playPop();
                    setQuizStep(2);
                  }
                }}
                className={`py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border transition-all ${
                  quizStep === 2 && !isCurrentCharFinished
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow'
                    : isCurrentCharFinished
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'text-slate-500 border-transparent'
                }`}
              >
                {isCurrentCharFinished && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                <span>2. Blind Memory</span>
              </button>
            </div>
          </div>

          <div className="w-full max-w-[244px] flex items-center justify-between">
            <button
              type="button"
              onClick={handleWatchHintAnimation}
              disabled={scriptStatus !== 'ready'}
              className="game-btn-3d px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-bold flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Peek Animation</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundFX.playPop();
                startTwoStepQuiz(writerInstanceRef.current, quizStep);
              }}
              className="game-btn-3d px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          <div
            style={{ touchAction: 'none' }}
            className={`relative w-[244px] h-[244px] rounded-2xl bg-slate-950 border-2 shadow-2xl overflow-hidden select-none touch-none flex items-center justify-center transition-colors ${
              boardFeedback === 'wrong'
                ? 'border-rose-500 animate-game-shake'
                : boardFeedback === 'correct'
                ? 'border-emerald-400 animate-game-green-pulse'
                : touchNudgeMessage
                ? 'border-amber-400/80'
                : quizStep === 2
                ? 'border-emerald-500/50'
                : 'border-amber-500/50'
            }`}
          >
            <svg
              viewBox="0 0 240 240"
              className="absolute inset-0 w-full h-full pointer-events-none opacity-30"
            >
              <rect x="6" y="6" width="228" height="228" fill="none" stroke="#f59e0b" strokeWidth="1.5" />
              <line x1="6" y1="120" x2="234" y2="120" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 5" />
              <line x1="120" y1="6" x2="120" y2="234" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 5" />
              <line x1="6" y1="6" x2="234" y2="234" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 6" />
              <line x1="6" y1="234" x2="234" y2="6" stroke="#f59e0b" strokeWidth="1" strokeDasharray="6 6" />
            </svg>
            {(scriptStatus === 'error' || charLoadError) && (
              <div className="z-20 absolute inset-0 bg-slate-950/92 flex flex-col items-center justify-center p-4 text-center space-y-2">
                <p className="text-xs font-bold text-rose-300">
                  Stroke data unavailable offline for "{currentChar}".
                </p>
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setModeStatus('char_done');
                    setQuizStep(2);
                    setCompletedCharIndices((prev) =>
                      prev.includes(charIdx) ? prev : [...prev, charIdx]
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs"
                >
                  Skip "{currentChar}" (Offline)
                </button>
              </div>
            )}
            <div
              ref={writerTargetRef}
              style={{ touchAction: 'none' }}
              className="relative z-10 w-[240px] h-[240px] touch-none select-none cursor-crosshair"
            />
          </div>

          <div className="w-full max-w-[244px] rounded-2xl bg-slate-800/85 border border-slate-700 p-3 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-white">
                {quizStep === 1 ? 'Step 1: Ghost Trace' : 'Step 2: Blind Memory'}
              </span>
              <span className="font-black text-amber-400">
                {strokeStats.completedStrokes} / {strokeStats.totalStrokes || '?'} strokes
              </span>
            </div>
            <p className="text-[11px] text-slate-300">
              {modeStatus === 'step_transition' ? (
                '✓ Ghost Trace complete! Switching to Step 2: Blind Memory...'
              ) : isCurrentCharFinished ? (
                `✓ Deduce & Write mastered for unseen character "${currentChar}"!`
              ) : touchNudgeMessage ? (
                <span className="text-amber-300 font-bold">{touchNudgeMessage}</span>
              ) : strokeStats.hintTriggered || charMissCount >= 3 ? (
                <span className="text-rose-300 font-bold">
                  3+ misses on character — follow the flashing stroke hint!
                </span>
              ) : (
                `Apply "${rule.title}" (${rule.chineseRule}) to deduce the stroke order!`
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!isCurrentCharFinished}
          onClick={handleNextOrFinish}
          className="game-btn-3d w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-500 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 text-slate-950 font-black text-xs shadow-lg border-b-4 border-emerald-700 disabled:border-slate-900 flex items-center justify-center gap-2"
        >
          <span>
            {!allUnseenCharsCompleted && nextIncompleteCharIdx !== -1
              ? `Next Unseen Character: "${unseenList[nextIncompleteCharIdx].char}"`
              : `Complete Rule ${rule.number} Dojo (+25 XP)`}
          </span>
          <ChevronRight className="w-4 h-4 stroke-[2.5px]" />
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// PROCEDURAL NUMBERS, TIME & PRICES LAB MODAL (数字与时间)
// Infinite procedural generator across Numbers (0-999), Time & Dates, RMB Prices
// Alternates Listening (zh-CN audio + type/pick) & Reading (anti-spoiler Hanzi)
// ============================================================================
const NUMBERS_TIME_SUBMODES = [
  { id: 'numbers', label: 'Numbers', sub: '0–999' },
  { id: 'time_date', label: 'Time & Dates', sub: '时间与日期' },
  { id: 'prices', label: 'RMB Prices', sub: '人民币价格' }
];

export function NumbersTimeLabModal({
  words,
  courseWords,
  progress,
  isSlowMode,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onRecordStudySeconds,
  onClose,
  onComplete
}) {
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(true, onRecordStudySeconds);
  const ROUND_BATCH_SIZE = 8;

  const [subMode, setSubMode] = useState('numbers');
  const [roundIdx, setRoundIdx] = useState(0); // 0-indexed across endless rounds
  const [targetRounds, setTargetRounds] = useState(ROUND_BATCH_SIZE);
  const [challenge, setChallenge] = useState(() =>
    buildNumbersTimeChallenge('numbers', 'listening')
  );
  const [typedAnswer, setTypedAnswer] = useState('');
  const [selectedOptionId, setSelectedOptionId] = useState(null);
  const [isAnswered, setIsAnswered] = useState(false);
  const [wasCorrect, setWasCorrect] = useState(false);
  const [cardAnim, setCardAnim] = useState('idle');
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [bonusXp, setBonusXp] = useState(0);
  const [xpPopupKey, setXpPopupKey] = useState(0);
  const [xpPopupAmount, setXpPopupAmount] = useState(5);
  const [isInspectingExample, setIsInspectingExample] = useState(false);
  const [showBatchSummary, setShowBatchSummary] = useState(false);

  const feedbackTimerRef = useRef(null);
  const autoAdvanceDelayRef = useRef(1600);
  const wasInspectingExampleRef = useRef(false);

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  const loadNextChallenge = useCallback(
    (nextSubMode, nextRoundIndex) => {
      clearFeedbackTimer();
      wasInspectingExampleRef.current = false;
      const nextFormat = nextRoundIndex % 2 === 0 ? 'listening' : 'reading';
      const nextPrompt = buildNumbersTimeChallenge(nextSubMode, nextFormat);
      setChallenge(nextPrompt);
      setTypedAnswer('');
      setSelectedOptionId(null);
      setIsAnswered(false);
      setWasCorrect(false);
      setCardAnim('idle');
      setIsInspectingExample(false);
    },
    [clearFeedbackTimer]
  );

  // Strict Anti-Spoiler Audio Guardrail:
  // Auto-play zh-CN audio ONLY on Listening rounds; NEVER auto-play on Reading rounds.
  useEffect(() => {
    if (showBatchSummary || !challenge) return;
    if (
      challenge.format === 'listening' &&
      canExposeAudioBeforeAnswer('listening', false)
    ) {
      speakMandarin(challenge.hanzi);
    }
  }, [challenge, showBatchSummary, speakMandarin]);

  const advanceToNextRound = useCallback(() => {
    clearFeedbackTimer();
    wasInspectingExampleRef.current = false;
    setIsInspectingExample(false);
    const nextRound = roundIdx + 1;
    if (nextRound >= targetRounds) {
      soundFX.playVictory();
      setShowBatchSummary(true);
      return;
    }
    setRoundIdx(nextRound);
    loadNextChallenge(subMode, nextRound);
  }, [clearFeedbackTimer, roundIdx, targetRounds, subMode, loadNextChallenge]);

  // Pause auto-advance cleanly if learner inspects a character in InteractiveExampleText
  useEffect(() => {
    if (isInspectingExample) {
      wasInspectingExampleRef.current = true;
    }
    if (!isAnswered || isInspectingExample || showBatchSummary) {
      clearFeedbackTimer();
      return;
    }
    const pendingDelayMs = autoAdvanceDelayRef.current;
    const delayMs = wasInspectingExampleRef.current
      ? Math.min(2600, pendingDelayMs || 2200)
      : pendingDelayMs || 1600;
    wasInspectingExampleRef.current = false;
    feedbackTimerRef.current = setTimeout(() => {
      advanceToNextRound();
    }, delayMs);

    return () => clearFeedbackTimer();
  }, [isAnswered, isInspectingExample, showBatchSummary, advanceToNextRound, clearFeedbackTimer]);

  useEffect(() => {
    return () => clearFeedbackTimer();
  }, [clearFeedbackTimer]);

  const finalizeAnswer = (isRight, chosenOptId = null) => {
    if (isAnswered) return;
    clearFeedbackTimer();
    wasInspectingExampleRef.current = false;
    setSelectedOptionId(chosenOptId);
    setIsAnswered(true);
    setWasCorrect(isRight);
    setAnsweredCount((c) => c + 1);

    const dynamicDelayMs = computePostAnswerAutoAdvanceMs({
      isCorrect: Boolean(isRight),
      explanationText: challenge?.explanation || '',
      hasSubstantiveExplanation: Boolean(challenge?.explanation)
    });

    if (isRight) {
      setCorrectCount((c) => c + 1);
      setCardAnim('correct');
      setTimeout(() => setCardAnim('idle'), 500);
      const nextCombo = combo + 1;
      const nextMax = Math.max(maxCombo, nextCombo);
      setCombo(nextCombo);
      setMaxCombo(nextMax);
      soundFX.playCorrect(nextCombo);
      const comboBonus = nextCombo >= 2 ? Math.min(3, nextCombo - 1) : 0;
      const gain = 5 + comboBonus;
      setBonusXp((prev) => prev + gain);
      setXpPopupAmount(gain);
      setXpPopupKey((k) => k + 1);
      speakMandarin(challenge.hanzi);
      autoAdvanceDelayRef.current = dynamicDelayMs;
    } else {
      soundFX.playMistake();
      setCombo(0);
      setCardAnim('wrong');
      setTimeout(() => setCardAnim('idle'), 460);
      autoAdvanceDelayRef.current = dynamicDelayMs;
    }
  };

  const handleSubmitTypedAnswer = (e) => {
    e.preventDefault();
    if (isAnswered || !typedAnswer.trim()) return;
    const isRight = validateNumbersTimeTypedInput(typedAnswer, challenge);
    finalizeAnswer(isRight, null);
  };

  const handleSwitchSubMode = (nextMode) => {
    if (nextMode === subMode && !showBatchSummary) return;
    soundFX.playPop();
    setSubMode(nextMode);
    if (showBatchSummary) {
      const nextRound = roundIdx + 1;
      setTargetRounds((prev) => prev + ROUND_BATCH_SIZE);
      setShowBatchSummary(false);
      setRoundIdx(nextRound);
      loadNextChallenge(nextMode, nextRound);
    } else {
      loadNextChallenge(nextMode, roundIdx);
    }
  };

  const handleClaimAndFinish = () => {
    clearFeedbackTimer();
    flushSessionTime();
    const baseXp = answeredCount >= ROUND_BATCH_SIZE ? 25 : Math.max(10, correctCount * 3);
    const totalXp = baseXp + bonusXp;
    // Pass [] so procedural number/time/price drills never inflate mastery or SRS of unrelated lesson words
    onComplete([], totalXp, Math.max(1, maxCombo));
  };

  const handleContinueEndless = () => {
    soundFX.playPop();
    const nextRound = roundIdx + 1;
    setTargetRounds((prev) => prev + ROUND_BATCH_SIZE);
    setShowBatchSummary(false);
    setRoundIdx(nextRound);
    loadNextChallenge(subMode, nextRound);
  };

  const isListeningFormat = challenge?.format === 'listening';
  const batchProgressCompleted =
    (roundIdx % ROUND_BATCH_SIZE) + (isAnswered || showBatchSummary ? 1 : 0);
  const referenceCourseWords =
    Array.isArray(courseWords) && courseWords.length > 0
      ? courseWords
      : Array.isArray(words) && words.length > 0
      ? words
      : UNIT_1_WORDS;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden">
        <div className="shrink-0 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-2 space-y-2.5">
          <SessionGameTopHud
            title="Numbers, Time & Prices • 数字与时间"
            subtitle={
              showBatchSummary
                ? `Milestone Complete • ${correctCount}/${answeredCount} Correct`
                : `Round ${roundIdx + 1} of ${targetRounds} • ${
                    isListeningFormat ? 'Listening Challenge' : 'Reading Challenge'
                  }`
            }
            totalSegments={ROUND_BATCH_SIZE}
            completedSegments={Math.min(ROUND_BATCH_SIZE, batchProgressCompleted)}
            combo={combo}
            sessionSeconds={elapsedSeconds}
            xpPopupKey={xpPopupKey}
            xpPopupAmount={xpPopupAmount}
            onClose={() => {
              clearFeedbackTimer();
              flushSessionTime();
              onClose();
            }}
          />

          {/* 3 Selectable Procedural Sub-Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800">
            {NUMBERS_TIME_SUBMODES.map((tab) => {
              const isActive = subMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSwitchSubMode(tab.id)}
                  className={`game-btn-3d py-2 px-1.5 rounded-xl border text-center transition-all ${
                    isActive
                      ? 'bg-sky-500/25 border-sky-400 text-white shadow'
                      : 'bg-transparent border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="text-[11px] font-black leading-tight">{tab.label}</div>
                  <div className="font-hanzi text-[10px] font-bold text-amber-300/90 leading-tight mt-0.5">
                    {tab.sub}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* MAIN CHALLENGE BODY OR MILESTONE SUMMARY */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 flex flex-col">
        {showBatchSummary ? (
          <div className="my-auto py-4 space-y-4">
            <div className="rounded-3xl bg-gradient-to-b from-slate-800 to-slate-950 border-2 border-amber-400/60 p-5 text-center space-y-3 shadow-2xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[2px] bg-amber-500/20 border-2 border-amber-400 font-pixel-header text-[9px] text-amber-300 uppercase tracking-wider">
                <Trophy className="w-3.5 h-3.5" />
                <span>Lab Milestone Cleared!</span>
              </div>
              <div className="font-hanzi text-3xl font-black text-white">数字与时间</div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Accuracy</div>
                  <div className="text-lg font-black text-emerald-300">
                    {answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0}%
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Max Combo</div>
                  <div className="text-lg font-black text-amber-300">{maxCombo}x</div>
                </div>
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Session XP</div>
                  <div className="text-lg font-black text-sky-300">+{25 + bonusXp}</div>
                </div>
              </div>
              <p className="font-clarity text-xs text-slate-300">
                Claim your XP now or keep generating infinite procedural rounds across Numbers, Time & Dates, and RMB Prices.
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleClaimAndFinish}
                className="game-btn-3d w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-emerald-500 text-slate-950 font-black text-xs shadow-lg border-b-4 border-emerald-700 flex items-center justify-center gap-2"
              >
                <Trophy className="w-4 h-4" />
                <span>Finish & Claim +{25 + bonusXp} XP</span>
              </button>
              <button
                type="button"
                onClick={handleContinueEndless}
                className="game-btn-3d w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-sky-200 font-black text-xs flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>Continue Infinite Practice (+8 More Rounds)</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="my-auto py-3 space-y-3.5">
            <div
              className={`rounded-3xl bg-slate-800/90 border p-4 space-y-3.5 shadow-xl transition-all ${
                cardAnim === 'wrong'
                  ? 'border-rose-500 animate-game-shake'
                  : cardAnim === 'correct'
                  ? 'border-emerald-400 animate-game-green-pulse'
                  : isListeningFormat
                  ? 'border-emerald-500/40'
                  : 'border-sky-500/40'
              }`}
            >
              {/* Format Badge Header */}
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${
                    isListeningFormat
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                  }`}
                >
                  {isListeningFormat ? (
                    <>
                      <Headphones className="w-3 h-3" />
                      <span>Listening • Type or Pick Value</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3 h-3" />
                      <span>Reading • Anti-Spoiler Hanzi</span>
                    </>
                  )}
                </span>

                {/* Anti-Spoiler: Audio controls before answer ONLY in Listening Challenge */}
                {isListeningFormat && canExposeAudioBeforeAnswer('listening', false) && (
                  <MandarinAudioControls
                    text={challenge.hanzi}
                    isSlowMode={isSlowMode}
                    onSetSlowMode={onSetSlowMode}
                    speakMandarin={speakMandarin}
                    speakingState={speakingState}
                    size="sm"
                  />
                )}
              </div>

              {/* PROMPT DISPLAY BOX */}
              {isListeningFormat ? (
                <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-300 mx-auto">
                    <Headphones className="w-6 h-6" />
                  </div>
                  <p className="font-clarity text-sm font-bold text-slate-200">
                    Listen to the Mandarin{' '}
                    <span className="text-amber-300">
                      {challenge.kind === 'number'
                        ? 'number'
                        : challenge.kind === 'time'
                        ? 'clock time'
                        : challenge.kind === 'date'
                        ? 'date'
                        : 'RMB price'}
                    </span>{' '}
                    and enter or pick its value:
                  </p>
                  {isAnswered && (
                    <div className="pt-1 space-y-0.5">
                      <div className="font-hanzi text-2xl font-black text-white">
                        {challenge.hanzi}
                      </div>
                      <div className="font-pinyin text-rose-300 text-sm">
                        {challenge.pinyin}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 text-center space-y-1.5">
                  <span className="font-clarity text-xs font-bold uppercase tracking-wider text-amber-400 block">
                    Select the matching Mandarin expression:
                  </span>
                  <div className="font-pixel-header text-2xl sm:text-3xl text-white tracking-wider py-2">
                    {challenge.numericDisplay}
                  </div>
                  <span className="font-clarity text-xs text-slate-400 block">
                    {challenge.englishLabel} • No audio / Pinyin until answered
                  </span>
                </div>
              )}

              {/* INTERACTIVE ANSWER AREA */}
              {isListeningFormat ? (
                <div className="space-y-3">
                  {/* Optional Direct Numeric Typing Input */}
                  <form onSubmit={handleSubmitTypedAnswer} className="flex gap-2">
                    <input
                      type="text"
                      inputMode={challenge.kind === 'number' ? 'numeric' : 'text'}
                      value={typedAnswer}
                      disabled={isAnswered}
                      onChange={(e) => setTypedAnswer(e.target.value)}
                      placeholder={challenge.inputPlaceholder}
                      className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-sm font-bold text-white placeholder:text-slate-500"
                    />
                    <button
                      type="submit"
                      disabled={isAnswered || !typedAnswer.trim()}
                      className="game-btn-3d px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-black text-xs shrink-0"
                    >
                      Check
                    </button>
                  </form>

                  <div className="flex items-center gap-2">
                    <div className="h-px flex-1 bg-slate-700/80" />
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Or tap 1 of 4 numeric choices
                    </span>
                    <div className="h-px flex-1 bg-slate-700/80" />
                  </div>

                  {/* 4 Numeric Multiple-Choice Options */}
                  <div className="grid grid-cols-2 gap-2">
                    {challenge.options.map((opt) => {
                      const isSelected = selectedOptionId === opt.id;
                      let btnClass =
                        'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-white';
                      if (isAnswered && opt.isCorrect) {
                        btnClass =
                          'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-md';
                      } else if (isAnswered && isSelected && !opt.isCorrect) {
                        btnClass = 'bg-rose-500/25 border-rose-500 text-rose-200';
                      } else if (isAnswered) {
                        btnClass = 'bg-slate-900/60 border-slate-800 text-slate-500 opacity-60';
                      }
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isAnswered}
                          onClick={() => finalizeAnswer(opt.isCorrect, opt.id)}
                          className={`game-btn-3d font-clarity p-3 rounded-2xl border-2 text-center transition-all flex flex-col items-center justify-center ${btnClass}`}
                        >
                          <span className="text-base font-black">{opt.numericDisplay}</span>
                          {isAnswered && (
                            <span className="font-hanzi text-xs font-bold text-slate-300 mt-0.5">
                              {opt.hanzi}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                /* READING CHALLENGE: 4 Mandarin Hanzi Options (NO Pinyin pre-answer) */
                <div className="grid grid-cols-2 gap-2.5">
                  {challenge.options.map((opt) => {
                    const isSelected = selectedOptionId === opt.id;
                    let btnClass =
                      'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-white';
                    if (isAnswered && opt.isCorrect) {
                      btnClass =
                        'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-md';
                    } else if (isAnswered && isSelected && !opt.isCorrect) {
                      btnClass = 'bg-rose-500/25 border-rose-500 text-rose-200';
                    } else if (isAnswered) {
                      btnClass = 'bg-slate-900/60 border-slate-800 text-slate-500 opacity-60';
                    }
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isAnswered}
                        onClick={() => finalizeAnswer(opt.isCorrect, opt.id)}
                        className={`game-btn-3d font-clarity p-3.5 rounded-2xl border-2 text-center transition-all flex flex-col items-center justify-center ${btnClass}`}
                      >
                        <span className="font-hanzi text-xl font-black leading-snug">
                          {opt.hanzi}
                        </span>
                        {isAnswered && (
                          <>
                            <span className="font-clarity text-xs font-bold text-rose-300 mt-1">
                              {opt.pinyin}
                            </span>
                            <span className="font-clarity text-[10px] text-slate-300 mt-0.5">
                              {opt.numericDisplay}
                            </span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* POST-ANSWER FEEDBACK + CHARACTER INSPECTOR + AUDIO */}
              {isAnswered && (
                <div
                  className={`rounded-xl p-3 text-xs space-y-2 border ${
                    wasCorrect
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-black">
                        {wasCorrect
                          ? `✓ Correct! ${challenge.numericDisplay} = ${challenge.hanzi}`
                          : `✗ Answer: ${challenge.numericDisplay} = ${challenge.hanzi}`}
                      </p>
                      <p className="font-clarity text-[11px] text-rose-200/90 mt-0.5">
                        {challenge.pinyin}
                      </p>
                    </div>
                    <MandarinAudioControls
                      text={challenge.hanzi}
                      isSlowMode={isSlowMode}
                      onSetSlowMode={onSetSlowMode}
                      speakMandarin={speakMandarin}
                      speakingState={speakingState}
                      size="sm"
                    />
                  </div>
                  <div className="pt-1.5 border-t border-white/10">
                    <InteractiveExampleText
                      sentence={challenge.hanzi}
                      speakMandarin={speakMandarin}
                      masteryMap={progress?.mastery}
                      courseWords={referenceCourseWords}
                      charClassName="text-sm font-bold text-white"
                      onInspectOpenChange={setIsInspectingExample}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        </div>

        {/* STICKY BOTTOM FEEDBACK & ACTION FOOTER */}
        {!showBatchSummary && (isAnswered || answeredCount >= 3) && (
          <div className="shrink-0 border-t border-slate-800 bg-slate-950/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
            {isAnswered && (
              <p
                className={`font-clarity text-xs font-extrabold break-words ${
                  wasCorrect ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {wasCorrect
                  ? `✓ ${challenge.numericDisplay} = ${challenge.hanzi} (${challenge.pinyin})`
                  : `✗ ${challenge.numericDisplay} = ${challenge.hanzi} (${challenge.pinyin})`}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              {isAnswered ? (
                <button
                  type="button"
                  onClick={advanceToNextRound}
                  className="game-btn-3d w-full py-2.5 rounded-[2px] bg-emerald-600 hover:bg-emerald-500 border-2 border-emerald-300 text-white font-pixel-header text-[9px] uppercase tracking-wider"
                >
                  Next Round →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClaimAndFinish}
                  className="game-btn-3d px-3 py-2 rounded-[2px] bg-slate-800 hover:bg-slate-700 border-2 border-amber-400/50 text-amber-300 text-[10px] font-black shrink-0"
                >
                  Finish &amp; Claim XP
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 20-PAIR DISYLLABIC TONE PAIR DRILL + 4×5 HEATMAP MATRIX (声调组合)
// ============================================================================
const TONE_PAIR_BUTTONS_ROW1 = [
  {
    tone: 1,
    short: '1st',
    contour: '55',
    mark: 'ā',
    idleClass: 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-400/50 text-sky-200',
    activeClass: 'bg-sky-500/35 border-sky-300 text-white ring-2 ring-sky-400/60'
  },
  {
    tone: 2,
    short: '2nd',
    contour: '35',
    mark: 'á',
    idleClass: 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/50 text-emerald-200',
    activeClass: 'bg-emerald-500/35 border-emerald-300 text-white ring-2 ring-emerald-400/60'
  },
  {
    tone: 3,
    short: '3rd',
    contour: '214',
    mark: 'ǎ',
    idleClass: 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/50 text-amber-200',
    activeClass: 'bg-amber-500/35 border-amber-300 text-white ring-2 ring-amber-400/60'
  },
  {
    tone: 4,
    short: '4th',
    contour: '51',
    mark: 'à',
    idleClass: 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-400/50 text-rose-200',
    activeClass: 'bg-rose-500/35 border-rose-300 text-white ring-2 ring-rose-400/60'
  }
];

const TONE_PAIR_BUTTONS_ROW2 = [
  ...TONE_PAIR_BUTTONS_ROW1,
  {
    tone: 5,
    short: 'Neutral',
    contour: '·',
    mark: 'a',
    idleClass: 'bg-slate-700/60 hover:bg-slate-700 border-slate-500/60 text-slate-200',
    activeClass: 'bg-slate-600 border-slate-300 text-white ring-2 ring-slate-300/60'
  }
];

function formatToneSlotLabel(toneNum) {
  if (toneNum === 1) return '1st (55)';
  if (toneNum === 2) return '2nd (35)';
  if (toneNum === 3) return '3rd (214)';
  if (toneNum === 4) return '4th (51)';
  if (toneNum === 5) return 'Neutral';
  return '?';
}

function formatPairBadge(pairKey) {
  const [a, b] = String(pairKey || '').split('-').map(Number);
  const labelA = a >= 1 && a <= 4 ? `T${a}` : '?';
  const labelB = b === 5 ? 'T0' : b >= 1 && b <= 4 ? `T${b}` : '?';
  return `${labelA} + ${labelB}`;
}

/** @param {any} props */
export function TonePairDrillModal({
  words = UNIT_1_WORDS,
  activeLessonWords = [],
  courseWords = [],
  tonePairStats = {},
  initialPairFilter = null,
  isSlowMode = false,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onRecordTonePairResult,
  onRecordSkillEvent,
  onRecordStudySeconds,
  onClose,
  onComplete
}) {
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(true, onRecordStudySeconds);
  const [viewMode, setViewMode] = useState('drill'); // 'drill' | 'matrix'
  const [focusedPairKey, setFocusedPairKey] = useState(initialPairFilter || null);
  const [sessionSeed, setSessionSeed] = useState(() => Math.floor(Math.random() * 10000));

  const tonePairStatsRef = useRef(tonePairStats);
  tonePairStatsRef.current = tonePairStats;

  const activeLessonHanziSet = useMemo(
    () =>
      new Set(
        (Array.isArray(activeLessonWords) ? activeLessonWords : [])
          .map((w) => w?.hanzi)
          .filter(Boolean)
      ),
    [activeLessonWords]
  );

  const [disyllabicEntries] = useState(() => {
    const extracted = extractDisyllabicTonePairWords(words);
    if (extracted.length > 0) return extracted;
    return extractDisyllabicTonePairWords(UNIT_1_WORDS);
  });

  const entriesByPair = useMemo(() => {
    const grouped = {};
    disyllabicEntries.forEach((entry) => {
      const key = entry.citationPair;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(entry);
    });
    return grouped;
  }, [disyllabicEntries]);

  const activeFocusedPairKey =
    focusedPairKey && Array.isArray(entriesByPair[focusedPairKey]) && entriesByPair[focusedPairKey].length > 0
      ? focusedPairKey
      : null;

  useEffect(() => {
    if (focusedPairKey && !activeFocusedPairKey) {
      setFocusedPairKey(null);
    }
  }, [focusedPairKey, activeFocusedPairKey]);

  const drillQueue = useMemo(() => {
    const sourceEntries = activeFocusedPairKey
      ? entriesByPair[activeFocusedPairKey]
      : disyllabicEntries;

    if (sourceEntries.length === 0) return [];

    // Shuffle candidates within any tone pair, preferring active-lesson words first while rotating uniformly
    const shufflePairEntries = (list) => {
      if (activeLessonHanziSet.size === 0) return fisherYatesShuffle(list);
      const activeBucket = [];
      const pastBucket = [];
      list.forEach((entry) => {
        if (activeLessonHanziSet.has(entry?.word?.hanzi)) activeBucket.push(entry);
        else pastBucket.push(entry);
      });
      return [...fisherYatesShuffle(activeBucket), ...fisherYatesShuffle(pastBucket)];
    };

    const SESSION_LEN = Math.min(8, sourceEntries.length);
    if (activeFocusedPairKey) {
      return shufflePairEntries(sourceEntries).slice(0, SESSION_LEN);
    }

    // Prioritize weaker or untested tone pairs using ref snapshot (never reshuffles mid-round on stat update)
    const latestStats = tonePairStatsRef.current || {};
    const pairBuckets = Object.entries(entriesByPair).map(([pairKey, entries], idx) => {
      const st = latestStats?.[pairKey];
      const total = Number(st?.total || 0);
      const acc = total > 0 ? Number(st?.correct || 0) / total : -0.15;
      const jitter = ((idx * 17 + sessionSeed * 31) % 13) * 0.03;
      const shuffledEntries = shufflePairEntries(entries);
      const hasActive = shuffledEntries.some((e) => activeLessonHanziSet.has(e?.word?.hanzi));
      return {
        pairKey,
        entries: shuffledEntries,
        sortScore: acc + jitter - (hasActive ? 0.08 : 0)
      };
    });
    pairBuckets.sort((a, b) => a.sortScore - b.sortScore);

    // Spread distinct pairs first via round-robin across shuffled per-pair buckets
    const ordered = [];
    let round = 0;
    while (ordered.length < SESSION_LEN) {
      let addedInRound = false;
      for (let i = 0; i < pairBuckets.length && ordered.length < SESSION_LEN; i++) {
        const entry = pairBuckets[i].entries[round];
        if (entry) {
          ordered.push(entry);
          addedInRound = true;
        }
      }
      if (!addedInRound) break;
      round += 1;
    }

    return ordered;
  }, [disyllabicEntries, entriesByPair, activeFocusedPairKey, sessionSeed, activeLessonHanziSet]);

  const [stepIdx, setStepIdx] = useState(0);
  const [firstTone, setFirstTone] = useState(null);
  const [secondTone, setSecondTone] = useState(null);
  const [isAnswered, setIsAnswered] = useState(false);
  const [wasCorrect, setWasCorrect] = useState(false);
  const [cardAnim, setCardAnim] = useState('idle');
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [bonusXp, setBonusXp] = useState(0);
  const [xpPopupKey, setXpPopupKey] = useState(0);
  const [xpPopupAmount, setXpPopupAmount] = useState(5);

  const passedWordsRef = useRef(new window.Map());
  const failedWordKeysRef = useRef(new Set());
  const currentEntry = drillQueue[stepIdx] || drillQueue[0];
  const currentWord = currentEntry?.word || normalizeWordEntry(UNIT_1_WORDS[0], 0);

  // Auto-play audio on each new drill item when in active drill mode (ear-training anti-spoiler)
  useEffect(() => {
    setFirstTone(null);
    setSecondTone(null);
    setIsAnswered(false);
    setWasCorrect(false);
    setCardAnim('idle');
    if (viewMode === 'drill' && currentWord?.hanzi) {
      speakMandarin?.(currentWord.hanzi);
    }
  }, [stepIdx, focusedPairKey, sessionSeed, currentWord?.hanzi, speakMandarin]);

  const handleCloseModal = () => {
    flushSessionTime();
    onClose?.();
  };

  const evaluatePairSelection = (t1, t2) => {
    if (isAnswered || !currentEntry) return;
    const pickedPair = `${t1}-${t2}`;
    const isRight =
      pickedPair === currentEntry.citationPair || pickedPair === currentEntry.spokenPair;

    setIsAnswered(true);
    setWasCorrect(isRight);
    onRecordTonePairResult?.(currentEntry.citationPair, isRight);

    if (isRight) {
      setCardAnim('correct');
      setTimeout(() => setCardAnim('idle'), 500);
      onRecordSkillEvent?.(currentWord, 'listening', { mistakesDelta: 0, completionsDelta: 1 });
      if (currentWord?.hanzi && !failedWordKeysRef.current.has(currentWord.hanzi)) {
        passedWordsRef.current.set(currentWord.hanzi, currentWord);
      }
      const nextCombo = combo + 1;
      const nextMax = Math.max(maxCombo, nextCombo);
      setCombo(nextCombo);
      setMaxCombo(nextMax);
      soundFX.playCorrect(nextCombo);
      const earned = 5 + (nextCombo >= 2 ? Math.min(3, nextCombo - 1) : 0);
      setBonusXp((prev) => prev + earned);
      setXpPopupAmount(earned);
      setXpPopupKey((k) => k + 1);
    } else {
      setCardAnim('wrong');
      setTimeout(() => setCardAnim('idle'), 450);
      soundFX.playMistake();
      setCombo(0);
      onRecordSkillEvent?.(currentWord, 'listening', { mistakesDelta: 1, completionsDelta: 0 });
      if (currentWord?.hanzi) {
        failedWordKeysRef.current.add(currentWord.hanzi);
        passedWordsRef.current.delete(currentWord.hanzi);
      }
      if (currentWord?.id) {
        failedWordKeysRef.current.add(currentWord.id);
      }
    }

    speakMandarin?.(currentWord.hanzi);
  };

  const handlePickFirstTone = (toneVal) => {
    if (isAnswered) return;
    soundFX.playPop();
    setFirstTone(toneVal);
    if (secondTone !== null) {
      evaluatePairSelection(toneVal, secondTone);
    }
  };

  const handlePickSecondTone = (toneVal) => {
    if (isAnswered) return;
    soundFX.playPop();
    setSecondTone(toneVal);
    if (firstTone !== null) {
      evaluatePairSelection(firstTone, toneVal);
    }
  };

  const handleAdvanceNext = () => {
    soundFX.playPop();
    if (stepIdx < drillQueue.length - 1) {
      setStepIdx((prev) => prev + 1);
    } else {
      flushSessionTime();
      onComplete?.(
        Array.from(passedWordsRef.current.values()),
        25 + bonusXp,
        maxCombo,
        Array.from(failedWordKeysRef.current)
      );
    }
  };

  const handleFocusMatrixPair = (pairKey) => {
    const count = entriesByPair[pairKey]?.length || 0;
    if (count === 0) return;
    soundFX.playPop();
    setFocusedPairKey(pairKey);
    setStepIdx(0);
    setSessionSeed((s) => s + 1);
    setViewMode('drill');
  };

  const handleClearFilter = () => {
    soundFX.playPop();
    setFocusedPairKey(null);
    setStepIdx(0);
    setSessionSeed((s) => s + 1);
  };

  // Summary metrics for 4x5 Matrix view
  const matrixSummary = useMemo(() => {
    let testedPairs = 0;
    let totalAttempts = 0;
    let totalCorrect = 0;
    for (let r = 1; r <= 4; r++) {
      for (let c = 1; c <= 5; c++) {
        const st = tonePairStats?.[`${r}-${c}`];
        const t = Number(st?.total || 0);
        if (t > 0) {
          testedPairs += 1;
          totalAttempts += t;
          totalCorrect += Number(st?.correct || 0);
        }
      }
    }
    const overallPct = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : null;
    return { testedPairs, totalAttempts, overallPct };
  }, [tonePairStats]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden">
        <div className="shrink-0 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-2 space-y-2.5">
          <SessionGameTopHud
            title="Tone Pair Drill • 声调组合"
            subtitle={
              viewMode === 'matrix'
                ? '4×5 Disyllabic Accuracy Heatmap'
                : `Item ${stepIdx + 1} of ${drillQueue.length} • 2-Tap Ear Training`
            }
            totalSegments={drillQueue.length}
            completedSegments={stepIdx + (isAnswered ? 1 : 0)}
            combo={combo}
            sessionSeconds={elapsedSeconds}
            xpPopupKey={xpPopupKey}
            xpPopupAmount={xpPopupAmount}
            onClose={handleCloseModal}
          />

          {/* Compact Mode Switcher (Drill / 4×5 Matrix) + Active Filter Pill */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setViewMode('drill');
                }}
                className={`px-3 py-1 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'drill'
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>Drill</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setViewMode('matrix');
                }}
                className={`px-3 py-1 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'matrix'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                <span>4×5 Matrix</span>
              </button>
            </div>

            {activeFocusedPairKey && (
              <button
                type="button"
                onClick={handleClearFilter}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-[10px] font-extrabold text-amber-200 flex items-center gap-1"
              >
                <span>{formatPairBadge(activeFocusedPairKey)}</span>
                <X className="w-3 h-3" />
                <span>Clear Filter</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 flex flex-col">
        {/* VIEW A: ACTIVE 2-TAP EAR DRILL */}
        {viewMode === 'drill' && currentEntry && (
          <div className="my-auto space-y-4 py-2">
            <div
              className={`rounded-3xl bg-slate-800/90 border p-5 text-center space-y-3 shadow-xl transition-all ${
                cardAnim === 'wrong'
                  ? 'border-rose-500 animate-game-shake'
                  : cardAnim === 'correct'
                  ? 'border-emerald-400 animate-game-green-pulse'
                  : 'border-amber-500/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 flex items-center gap-1">
                  <Headphones className="w-3 h-3" />
                  <span>{isAnswered ? 'Tone Pair Revealed' : 'Blind Ear Check'}</span>
                </span>
                <MandarinAudioControls
                  text={currentWord.hanzi}
                  isSlowMode={isSlowMode}
                  onSetSlowMode={onSetSlowMode}
                  speakMandarin={speakMandarin}
                  speakingState={speakingState}
                />
              </div>

              {!isAnswered ? (
                <div className="py-2 space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-950 border-2 border-amber-400/40 flex items-center justify-center text-amber-300 shadow-inner">
                    <Headphones className="w-6 h-6" />
                  </div>

                  {/* Two Tone Slots: [ ? ] + [ ? ] */}
                  <div className="flex items-center justify-center gap-2.5">
                    <div
                      className={`min-w-[92px] px-3 py-2 rounded-xl border-2 font-clarity text-sm font-black transition-all ${
                        firstTone !== null
                          ? 'bg-sky-500/20 border-sky-400 text-white'
                          : 'bg-slate-950 border-slate-700 text-slate-400'
                      }`}
                    >
                      [ {firstTone !== null ? formatToneSlotLabel(firstTone) : '?'} ]
                    </div>
                    <span className="text-slate-500 font-black">+</span>
                    <div
                      className={`min-w-[92px] px-3 py-2 rounded-xl border-2 font-clarity text-sm font-black transition-all ${
                        secondTone !== null
                          ? 'bg-emerald-500/20 border-emerald-400 text-white'
                          : 'bg-slate-950 border-slate-700 text-slate-400'
                      }`}
                    >
                      [ {secondTone !== null ? formatToneSlotLabel(secondTone) : '?'} ]
                    </div>
                  </div>

                  <div className="font-clarity text-sm font-bold text-slate-300">
                    Meaning:{' '}
                    <span className="text-emerald-300">
                      {currentWord.meaning || currentWord.english}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="py-1 space-y-2.5">
                  <div className="font-hanzi text-4xl font-black text-white tracking-wider">
                    {currentWord.hanzi}
                  </div>
                  <div className="font-pinyin text-rose-400 text-lg font-bold">
                    {currentWord.pinyin}{' '}
                    <span className="text-xs text-slate-400 font-clarity">
                      ({currentWord.pinyinNum})
                    </span>
                  </div>
                  <div className="font-clarity text-xs font-bold text-emerald-300">
                    {currentWord.meaning || currentWord.english}
                  </div>
                  <ChaoToneVisualizer
                    pinyin={currentWord.pinyin}
                    hanzi={currentWord.hanzi}
                    compact
                  />

                  <div
                    className={`rounded-2xl p-2.5 text-left text-xs border space-y-1 ${
                      wasCorrect
                        ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                        : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-black">
                        {wasCorrect
                          ? `✓ Correct! (${formatPairBadge(currentEntry.citationPair)})`
                          : `✗ Expected ${formatPairBadge(currentEntry.citationPair)}${
                              currentEntry.isSandhi
                                ? ` or ${formatPairBadge(currentEntry.spokenPair)}`
                                : ''
                            }`}
                      </span>
                      {currentEntry.isSandhi && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40">
                          ⚡ Sandhi {currentEntry.citationPair} → {currentEntry.spokenPair}
                        </span>
                      )}
                    </div>
                    {currentEntry.detailNote && (
                      <p className="font-clarity text-[11px] opacity-90 leading-snug">
                        {currentEntry.detailNote}
                      </p>
                    )}
                  </div>

                  {/* Post-answer interactive example inspection */}
                  <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-2.5 text-left">
                    <InteractiveExampleText
                      sentence={currentWord.exampleHanzi || currentWord.hanzi}
                      speakMandarin={speakMandarin}
                      courseWords={
                        Array.isArray(courseWords) && courseWords.length > 0
                          ? courseWords
                          : words
                      }
                      charClassName="font-hanzi text-base font-bold text-white"
                    />
                    {currentWord.exampleEnglish && (
                      <p className="font-clarity text-[11px] text-slate-400 mt-1">
                        {currentWord.exampleEnglish}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Fast 2-Tap Tone Picker */}
            {!isAnswered && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-clarity text-xs font-extrabold uppercase tracking-wider text-slate-300">
                      1st Syllable Tone
                    </span>
                    {firstTone !== null && (
                      <span className="text-[11px] font-bold text-sky-300">
                        Selected: {formatToneSlotLabel(firstTone)}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {TONE_PAIR_BUTTONS_ROW1.map((btn) => {
                      const active = firstTone === btn.tone;
                      return (
                        <button
                          key={`r1_${btn.tone}`}
                          type="button"
                          onClick={() => handlePickFirstTone(btn.tone)}
                          className={`game-btn-3d rounded-xl border-2 py-2.5 px-1.5 flex flex-col items-center justify-center transition-all ${
                            active ? btn.activeClass : btn.idleClass
                          }`}
                        >
                          <span className="font-clarity text-xs font-black">{btn.short}</span>
                          <span className="font-clarity text-[10px] opacity-85">{btn.contour}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-clarity text-xs font-extrabold uppercase tracking-wider text-slate-300">
                      2nd Syllable Tone
                    </span>
                    {secondTone !== null && (
                      <span className="text-[11px] font-bold text-emerald-300">
                        Selected: {formatToneSlotLabel(secondTone)}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {TONE_PAIR_BUTTONS_ROW2.map((btn) => {
                      const active = secondTone === btn.tone;
                      return (
                        <button
                          key={`r2_${btn.tone}`}
                          type="button"
                          onClick={() => handlePickSecondTone(btn.tone)}
                          className={`game-btn-3d rounded-xl border-2 py-2.5 px-1 flex flex-col items-center justify-center transition-all ${
                            active ? btn.activeClass : btn.idleClass
                          }`}
                        >
                          <span className="font-clarity text-[11px] font-black leading-tight">
                            {btn.short}
                          </span>
                          <span className="font-clarity text-[10px] opacity-85">{btn.contour}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* VIEW B: 4×5 TONE PAIR HEATMAP MATRIX */}
        {viewMode === 'matrix' && (
          <div className="my-auto space-y-3 py-3">
            <div className="rounded-3xl bg-slate-800/90 border border-slate-700 p-4 space-y-3 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-clarity text-sm font-black text-white">
                    20-Pair Tone Accuracy Matrix
                  </h3>
                  <p className="font-clarity text-[11px] text-slate-400">
                    Tap any unlocked pair cell to launch a focused drill.
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-pixel-header text-[10px] text-amber-300">
                    {matrixSummary.testedPairs}/20
                  </div>
                  <div className="font-clarity text-[10px] text-slate-400">
                    {matrixSummary.overallPct !== null ? `${matrixSummary.overallPct}% acc` : 'Untested'}
                  </div>
                </div>
              </div>

              {/* Column Headers (2nd Syllable: T1..T4 + Neutral T5) */}
              <div className="grid grid-cols-[40px_repeat(5,minmax(0,1fr))] gap-1.5 items-center text-center">
                <span className="text-[9px] font-black text-slate-500 uppercase">1st\2nd</span>
                {['T1', 'T2', 'T3', 'T4', 'Neu'].map((colLabel, cIdx) => (
                  <span
                    key={`col_${cIdx}`}
                    className="font-clarity text-[10px] font-black text-slate-300"
                  >
                    {colLabel}
                  </span>
                ))}

                {[1, 2, 3, 4].map((rowTone) => (
                  <React.Fragment key={`row_${rowTone}`}>
                    <span className="font-clarity text-[11px] font-black text-slate-300">
                      T{rowTone}
                    </span>
                    {[1, 2, 3, 4, 5].map((colTone) => {
                      const pairKey = `${rowTone}-${colTone}`;
                      const st = tonePairStats?.[pairKey];
                      const total = Number(st?.total || 0);
                      const correct = Number(st?.correct || 0);
                      const acc = total > 0 ? Math.round((correct / total) * 100) : null;
                      const matchCount = entriesByPair[pairKey]?.length || 0;
                      const isFocused = focusedPairKey === pairKey;

                      let cellClass = 'bg-slate-900/90 border-slate-700/80 text-slate-400';
                      if (acc !== null) {
                        if (acc >= 85) {
                          cellClass = 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200';
                        } else if (acc >= 60) {
                          cellClass = 'bg-amber-500/20 border-amber-400/60 text-amber-200';
                        } else {
                          cellClass = 'bg-rose-500/20 border-rose-400/60 text-rose-200';
                        }
                      }

                      return (
                        <button
                          key={pairKey}
                          type="button"
                          disabled={matchCount === 0}
                          onClick={() => handleFocusMatrixPair(pairKey)}
                          title={
                            matchCount > 0
                              ? `${formatPairBadge(pairKey)} • ${matchCount} word${matchCount === 1 ? '' : 's'} unlocked`
                              : `${formatPairBadge(pairKey)} • No unlocked 2-char words yet`
                          }
                          className={`rounded-xl border py-2 px-1 flex flex-col items-center justify-center transition-all ${cellClass} ${
                            matchCount === 0
                              ? 'opacity-35 cursor-not-allowed'
                              : 'hover:scale-[1.03] active:scale-95 cursor-pointer'
                          } ${isFocused ? 'ring-2 ring-amber-300' : ''}`}
                        >
                          <span className="font-clarity text-xs font-black leading-tight">
                            {acc !== null ? `${acc}%` : '—'}
                          </span>
                          <span className="font-clarity text-[9px] opacity-80 leading-tight mt-0.5">
                            {total > 0 ? `${correct}/${total}` : `${matchCount}w`}
                          </span>
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>

              {/* Compact Color Legend */}
              <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-slate-700/70 text-[10px] font-clarity font-bold">
                <span className="flex items-center gap-1 text-slate-400">
                  <span className="w-2.5 h-2.5 rounded-sm bg-slate-800 border border-slate-600 inline-block" />
                  — Untested
                </span>
                <span className="flex items-center gap-1 text-rose-300">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/35 border border-rose-400 inline-block" />
                  &lt;60%
                </span>
                <span className="flex items-center gap-1 text-amber-300">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/35 border border-amber-400 inline-block" />
                  60–84%
                </span>
                <span className="flex items-center gap-1 text-emerald-300">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/35 border border-emerald-400 inline-block" />
                  ≥85%
                </span>
              </div>
            </div>
          </div>
        )}
        </div>

        {/* STICKY BOTTOM FOOTER FOR TONE PAIR DRILL & MATRIX */}
        {((viewMode === 'drill' && isAnswered && currentEntry) || viewMode === 'matrix') && (
          <div className="shrink-0 border-t border-slate-800 bg-slate-950/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
            {viewMode === 'drill' && isAnswered && currentEntry ? (
              <>
                <p
                  className={`font-clarity text-xs font-extrabold break-words ${
                    wasCorrect ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {wasCorrect
                    ? `✓ ${currentWord.hanzi} (${currentWord.pinyin}) • ${formatPairBadge(currentEntry.citationPair)}`
                    : `✗ ${currentWord.hanzi} (${currentWord.pinyin}) • Expected ${formatPairBadge(currentEntry.citationPair)}`}
                </p>
                <button
                  type="button"
                  onClick={handleAdvanceNext}
                  className="game-btn-3d w-full py-2.5 rounded-[2px] bg-emerald-600 hover:bg-emerald-500 border-2 border-emerald-300 text-white font-pixel-header text-[9px] uppercase tracking-wider"
                >
                  {stepIdx < drillQueue.length - 1 ? 'Next Tone Pair →' : 'Finish & Claim XP →'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  setViewMode('drill');
                }}
                className="game-btn-3d w-full py-2.5 rounded-[2px] bg-slate-800 hover:bg-slate-700 border-2 border-amber-400/60 text-amber-200 font-pixel-header text-[9px] uppercase tracking-wider"
              >
                Back to Active Drill
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// LESSON DIALOGUE & CONTEXT READER MODAL (课文 / 情景阅读)
// ============================================================================
const SPEAKER_BADGE_STYLES = [
  'bg-sky-500/20 text-sky-200 border-sky-400/50',
  'bg-emerald-500/20 text-emerald-200 border-emerald-400/50',
  'bg-amber-500/20 text-amber-200 border-amber-400/50',
  'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/50'
];

const TOPIC_TITLE_HINTS = {
  greetings: ['greet', 'hello', '你好', 'thank', 'polite', '礼貌', '问候'],
  introductions: ['intro', 'name', 'meet', '认识', '名字', '国', 'nationality'],
  family: ['family', 'home', '家', '爸', '妈', 'age', '岁'],
  time_dates: ['time', 'date', 'week', 'day', '时间', '点', '星期', '月', '号'],
  food_drinks: ['food', 'drink', 'eat', 'tea', '饭', '菜', '吃', '喝', '茶', '水果'],
  shopping: ['shop', 'buy', 'price', 'money', '买', '钱', '商店', '块'],
  weather: ['weather', 'hot', 'cold', 'rain', '天气', '冷', '热', '下雨'],
  health: ['health', 'doctor', 'hospital', 'sick', '身体', '医院', '医生', '病'],
  school_work: ['school', 'study', 'work', 'class', '学习', '学校', '工作', '老师', '学生'],
  travel: ['travel', 'go', 'car', 'train', 'plane', '去', '车', '飞机', '旅游', '交通']
};

function hashSeedString(str = '') {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/**
 * Deterministically shuffles question options strictly from `questionId` (zero Math.random),
 * returning `{ options, correctIndex }` so option order is varied yet never reshuffles on re-render.
 */
export function deterministicShuffleDialogueOptions(rawOptions = [], rawCorrectIndex = 0, questionId = '') {
  const safeOptions = Array.isArray(rawOptions) ? rawOptions.map((o) => String(o)) : [];
  if (safeOptions.length <= 1) {
    return { options: safeOptions, correctIndex: 0 };
  }
  const safeCorrectIdx =
    typeof rawCorrectIndex === 'number' &&
    rawCorrectIndex >= 0 &&
    rawCorrectIndex < safeOptions.length
      ? rawCorrectIndex
      : 0;

  const indexed = safeOptions.map((text, origIdx) => ({ text, origIdx }));
  let state = hashSeedString(questionId || safeOptions.join('|'));
  const nextRand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = indexed[i];
    indexed[i] = indexed[j];
    indexed[j] = tmp;
  }

  const newCorrectIdx = indexed.findIndex((entry) => entry.origIdx === safeCorrectIdx);
  return {
    options: indexed.map((entry) => entry.text),
    correctIndex: newCorrectIdx >= 0 ? newCorrectIdx : 0
  };
}

export function normalizeLessonDialogueQuestions(rawQuestions = [], idPrefix = 'dlg') {
  const safeRaw = Array.isArray(rawQuestions) ? rawQuestions : [];
  return safeRaw
    .map((q, qIdx) => {
      const prompt = String(q?.question || q?.prompt || '').trim();
      const rawOpts = Array.isArray(q?.options)
        ? q.options
        : Array.isArray(q?.choices)
        ? q.choices
        : [];
      const normalizedEntries = rawOpts
        .map((o) => {
          if (typeof o === 'object' && o !== null) {
            const text = String(o.text || o.label || o.hanzi || '').trim();
            return text ? { text, isCorrect: o.isCorrect === true } : null;
          }
          const text = String(o ?? '').trim();
          return text ? { text, isCorrect: false } : null;
        })
        .filter(Boolean);

      if (!prompt || normalizedEntries.length < 2) return null;

      const opts = normalizedEntries.map((entry) => entry.text);
      let baseCorrectIndex = normalizedEntries.findIndex((entry) => entry.isCorrect === true);

      if (baseCorrectIndex < 0) {
        if (
          typeof q?.correctIndex === 'number' &&
          q.correctIndex >= 0 &&
          q.correctIndex < opts.length
        ) {
          baseCorrectIndex = q.correctIndex;
        } else if (
          typeof q?.answerIndex === 'number' &&
          q.answerIndex >= 0 &&
          q.answerIndex < opts.length
        ) {
          baseCorrectIndex = q.answerIndex;
        } else {
          const answerText = String(q?.answer ?? q?.correct ?? '').trim();
          if (answerText) {
            baseCorrectIndex = opts.findIndex((o) => o === answerText);
            if (baseCorrectIndex < 0) {
              const letterIdx = ['A', 'B', 'C', 'D', 'E'].indexOf(answerText.toUpperCase());
              if (letterIdx >= 0 && letterIdx < opts.length) {
                baseCorrectIndex = letterIdx;
              }
            }
          }
        }
      }

      const questionId = String(q?.id || `${idPrefix}_q_${qIdx}`).trim();
      const shuffled = deterministicShuffleDialogueOptions(
        opts,
        baseCorrectIndex >= 0 ? baseCorrectIndex : 0,
        questionId
      );

      return {
        id: questionId,
        question: prompt,
        options: shuffled.options,
        correctIndex: shuffled.correctIndex,
        explanation: String(q?.explanation || '').trim()
      };
    })
    .filter(Boolean);
}

/** @param {any} props */
export function LessonDialogueReaderModal({
  courseName = '',
  lesson,
  lessonWords = UNIT_1_WORDS,
  studiedWords = [],
  corpusSentences = [],
  masteryMap = {},
  courseWords = [],
  showTraditional = false,
  isSlowMode = false,
  onSetSlowMode,
  speakMandarin,
  speakingState,
  onRecordStudySeconds,
  onClose
}) {
  const { elapsedSeconds, flushSessionTime } = useSessionTimer(true, onRecordStudySeconds);
  const [selectedDialogueIdx, setSelectedDialogueIdx] = useState(0);
  const [activeMode, setActiveMode] = useState('read'); // 'read' | 'quiz' | 'cloze'
  const [showPinyin, setShowPinyin] = useState(false);
  const [showEnglish, setShowEnglish] = useState(false);
  const [isPlayingAll, setIsPlayingAll] = useState(false);
  const [playingLineIdx, setPlayingLineIdx] = useState(-1);
  const [practiceLineIdx, setPracticeLineIdx] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [clozeSeed, setClozeSeed] = useState(0);
  const [prevClozeBlanks, setPrevClozeBlanks] = useState([]);
  const canRecordVoice = isMediaRecorderSupported();

  const playRunIdRef = useRef(0);
  const playTimerRef = useRef(null);

  const stopSequentialPlayback = useCallback(() => {
    playRunIdRef.current += 1;
    if (playTimerRef.current) {
      clearTimeout(playTimerRef.current);
      playTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {
        // Ignore
      }
    }
    setIsPlayingAll(false);
    setPlayingLineIdx(-1);
  }, []);

  useEffect(() => {
    return () => {
      stopSequentialPlayback();
    };
  }, [stopSequentialPlayback]);

  // Reset reader state cleanly if lesson changes while mounted
  useEffect(() => {
    stopSequentialPlayback();
    setSelectedDialogueIdx(0);
    setActiveMode('read');
    setPracticeLineIdx(null);
    setQuizAnswers({});
    setClozeSeed(0);
    setPrevClozeBlanks([]);
  }, [lesson?.id, stopSequentialPlayback]);

  // Resolve dialogues in priority order:
  // 1. Standalone `hsk_dialogues.json` via `getLessonDialogues(lesson?.id)`
  // 2. Embedded `lesson?.dialogues` (backward compatibility)
  // 3. Automatic Lesson Context Sentences from `corpus_hsk.json` + word examples
  const resolvedData = useMemo(() => {
    const standaloneDialogues = getLessonDialogues(lesson?.id);
    const rawDialogues =
      Array.isArray(standaloneDialogues) && standaloneDialogues.length > 0
        ? standaloneDialogues
        : Array.isArray(lesson?.dialogues)
        ? lesson.dialogues
        : [];
    if (rawDialogues.length > 0) {
      const normalizedDialogues = rawDialogues
        .map((dlg, dIdx) => {
          const rawLines = Array.isArray(dlg?.lines)
            ? dlg.lines
            : Array.isArray(dlg?.turns)
            ? dlg.turns
            : Array.isArray(dlg?.paragraphs)
            ? dlg.paragraphs
            : Array.isArray(dlg?.sentences)
            ? dlg.sentences
            : [];
          const textType =
            dlg?.type === 'essay' || (Array.isArray(dlg?.paragraphs) && dlg.paragraphs.length > 0)
              ? 'essay'
              : 'dialogue';
          const lines = rawLines
            .map((ln, lIdx) => {
              if (typeof ln === 'string') {
                return { id: `dlg_${dIdx}_ln_${lIdx}`, speaker: '', hanzi: ln.trim(), pinyin: '', english: '' };
              }
              const hanzi = String(ln?.hanzi || ln?.text || ln?.chinese || ln?.zh || '').trim();
              if (!hanzi) return null;
              return {
                id: `dlg_${dIdx}_ln_${lIdx}`,
                speaker: textType === 'essay' ? '' : String(ln?.speaker || ln?.role || ln?.name || '').trim(),
                hanzi,
                pinyin: String(ln?.pinyin || '').trim(),
                english: String(ln?.english || ln?.translation || ln?.en || '').trim()
              };
            })
            .filter(Boolean);

          const questions = normalizeLessonDialogueQuestions(
            dlg?.questions,
            `${lesson?.id || 'lesson'}_${dlg?.id || `dlg_${dIdx}`}`
          );

          return {
            id: String(dlg?.id || `dlg_${dIdx}`),
            type: textType,
            title: String(dlg?.title || dlg?.name || `Text ${dIdx + 1}`).trim(),
            subtitle: String(dlg?.setting || dlg?.context || dlg?.subtitle || '').trim(),
            lines,
            questions
          };
        })
        .filter((d) => d.lines.length > 0);

      if (normalizedDialogues.length > 0) {
        const hasEssay = normalizedDialogues.some((d) => d.type === 'essay');
        return {
          modeLabel: hasEssay ? 'Textbook Reading' : 'Textbook Dialogue',
          dialogues: normalizedDialogues
        };
      }
    }

    // Automatic Lesson Context Sentences builder (corpus overlap + lesson word exampleHanzi)
    const safeWords = (Array.isArray(lessonWords) && lessonWords.length > 0 ? lessonWords : UNIT_1_WORDS).map(
      (w, idx) => normalizeWordEntry(w, idx)
    );
    const lessonHanziSet = new Set(safeWords.map((w) => String(w.hanzi || '').trim()).filter(Boolean));
    const lessonCharSet = new Set();
    lessonHanziSet.forEach((h) => {
      Array.from(h).forEach((ch) => {
        if (/^[\u4e00-\u9fff]$/.test(ch)) lessonCharSet.add(ch);
      });
    });

    const titleLower = String(lesson?.title || '').toLowerCase();
    const matchedTopics = new Set();
    Object.entries(TOPIC_TITLE_HINTS).forEach(([topicKey, keywords]) => {
      if (keywords.some((kw) => titleLower.includes(kw))) {
        matchedTopics.add(topicKey);
      }
    });

    const collectedLines = [];
    const seenHanzi = new Set();

    const addLineIfValid = (entry) => {
      const clean = String(entry?.hanzi || '').trim();
      const cjkCount = Array.from(clean).filter((ch) => /^[\u4e00-\u9fff]$/.test(ch)).length;
      if (cjkCount < 4) return; // strictly skip single-word non-sentences
      if (lessonHanziSet.has(clean)) return;
      if (seenHanzi.has(clean)) return;
      seenHanzi.add(clean);
      collectedLines.push(entry);
    };

    // 1. Score built-in / synced corpus sentences by lesson word overlap & topic relevance
    const safeCorpus = Array.isArray(corpusSentences) ? corpusSentences : [];
    const scoredCorpus = [];
    for (let i = 0; i < safeCorpus.length; i++) {
      const s = safeCorpus[i];
      const hanzi = String(s?.hanzi || '').trim();
      if (!hanzi) continue;
      const tokens = Array.isArray(s?.tokens) ? s.tokens : [];
      let score = 0;
      let matchedWordCount = 0;
      const matchedWords = new Set();

      tokens.forEach((tok) => {
        if (lessonHanziSet.has(tok) && !matchedWords.has(tok)) {
          matchedWords.add(tok);
          matchedWordCount += 1;
          score += Array.from(tok).length >= 2 ? 4 : 2;
        }
      });

      if (matchedWordCount === 0) {
        lessonHanziSet.forEach((lh) => {
          if (Array.from(lh).length >= 2 && hanzi.includes(lh) && !matchedWords.has(lh)) {
            matchedWords.add(lh);
            matchedWordCount += 1;
            score += 3;
          }
        });
      }

      if (s?.topic && matchedTopics.has(s.topic)) {
        score += 3;
      }

      if (matchedWordCount > 0 || (s?.topic && matchedTopics.has(s.topic))) {
        scoredCorpus.push({ s, score, matchedWordCount });
      }
    }

    scoredCorpus.sort((a, b) => b.score - a.score || b.matchedWordCount - a.matchedWordCount);
    for (const item of scoredCorpus) {
      if (collectedLines.length >= 6) break;
      addLineIfValid({
        id: item.s.id || `ctx_corp_${collectedLines.length}`,
        speaker: '',
        hanzi: item.s.hanzi,
        pinyin: item.s.pinyin || '',
        english: item.s.english || ''
      });
    }

    // 2. Supplement with multi-word exampleHanzi from lessonWords (skipping single-word entries)
    if (collectedLines.length < 6) {
      for (let i = 0; i < safeWords.length && collectedLines.length < 6; i++) {
        const w = safeWords[i];
        const exHanzi = String(w.exampleHanzi || '').trim();
        if (!exHanzi) continue;
        addLineIfValid({
          id: `ctx_ex_${w.id || i}`,
          speaker: '',
          hanzi: exHanzi,
          pinyin: String(w.examplePinyin || '').trim(),
          english: String(w.exampleEnglish || '').trim()
        });
      }
    }

    // 3. Fallback via mineCorpusSentences or character overlap so there is never an empty state
    if (collectedLines.length === 0) {
      const mined = mineCorpusSentences(safeWords, { mode: 'i0_or_i1', limit: 6 });
      const minedPool = Array.isArray(mined) ? mined : [];
      for (const m of minedPool) {
        if (collectedLines.length >= 6) break;
        addLineIfValid({
          id: m.id || `ctx_mined_${collectedLines.length}`,
          speaker: '',
          hanzi: m.hanzi,
          pinyin: m.pinyin || '',
          english: m.english || ''
        });
      }
    }

    if (collectedLines.length === 0 && safeCorpus.length > 0) {
      const charMatched = safeCorpus
        .filter((s) => Array.from(String(s?.hanzi || '')).some((ch) => lessonCharSet.has(ch)))
        .slice(0, 6);
      const fallbackSlice = charMatched.length > 0 ? charMatched : safeCorpus.slice(0, 6);
      fallbackSlice.forEach((s, idx) => {
        addLineIfValid({
          id: s.id || `ctx_fb_${idx}`,
          speaker: '',
          hanzi: s.hanzi,
          pinyin: s.pinyin || '',
          english: s.english || ''
        });
      });
    }

    return {
      modeLabel: 'Lesson Context Sentences',
      dialogues: [
        {
          id: 'lesson_context_reading',
          type: 'dialogue',
          title: lesson?.title || 'Lesson Reading',
          subtitle: `${collectedLines.length} natural sentences featuring this unit's vocabulary`,
          lines: collectedLines,
          questions: []
        }
      ]
    };
  }, [lesson, lessonWords, corpusSentences]);

  const dialogues = resolvedData.dialogues;
  const activeDialogue = dialogues[selectedDialogueIdx] || dialogues[0];
  const activeLines = activeDialogue?.lines || [];
  const activeQuestions = Array.isArray(activeDialogue?.questions) ? activeDialogue.questions : [];
  const isEssayReading = activeDialogue?.type === 'essay';
  const canPracticeCloze = activeLines.length >= 2;
  const hasQuizQuestions = activeQuestions.length > 0;

  const effectiveMode =
    activeMode === 'quiz' && !hasQuizQuestions
      ? 'read'
      : activeMode === 'cloze' && !canPracticeCloze
      ? 'read'
      : activeMode;

  const answeredQuizCount = activeQuestions.filter((q) => typeof quizAnswers[q.id] === 'number').length;
  const correctQuizCount = activeQuestions.filter(
    (q) => quizAnswers[q.id] === q.correctIndex
  ).length;

  const dialogueClozeItem = useMemo(() => {
    if (effectiveMode !== 'cloze' || activeLines.length < 2) return null;
    const poolMap = new window.Map();
    const appendWords = (list) => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        const key = String(w?.hanzi || w?.simplified || '').trim();
        if (key && !poolMap.has(key)) {
          poolMap.set(key, w);
        }
      }
    };
    appendWords(lessonWords);
    appendWords(studiedWords);
    const vocabPool = Array.from(poolMap.values());
    return generateParagraphClozeItem(vocabPool, {
      customSentences: activeLines,
      title: activeDialogue?.title ? `${activeDialogue.title} • 短文填空` : 'Lesson Cloze • 短文填空',
      seed: clozeSeed,
      excludeBlankHanziSet: prevClozeBlanks.length > 0 ? new Set(prevClozeBlanks) : null
    });
  }, [effectiveMode, activeLines, lessonWords, studiedWords, activeDialogue?.title, clozeSeed, prevClozeBlanks]);

  // Map distinct speakers to consistent color badges
  const speakerStyleMap = useMemo(() => {
    const map = {};
    let idx = 0;
    activeLines.forEach((ln) => {
      if (ln.speaker && !map[ln.speaker]) {
        map[ln.speaker] = SPEAKER_BADGE_STYLES[idx % SPEAKER_BADGE_STYLES.length];
        idx += 1;
      }
    });
    return map;
  }, [activeLines]);

  const handleSelectText = (dIdx) => {
    soundFX.playPop();
    stopSequentialPlayback();
    setSelectedDialogueIdx(dIdx);
    setPracticeLineIdx(null);
    setActiveMode('read');
    setQuizAnswers({});
    setClozeSeed(0);
    setPrevClozeBlanks([]);
  };

  const handleSwitchMode = (nextMode) => {
    if (nextMode === effectiveMode) return;
    soundFX.playPop();
    stopSequentialPlayback();
    setPracticeLineIdx(null);
    setActiveMode(nextMode);
  };

  const handleTogglePlayAll = () => {
    if (isPlayingAll) {
      soundFX.playPop();
      stopSequentialPlayback();
      return;
    }
    if (activeLines.length === 0) return;

    soundFX.playPop();
    stopSequentialPlayback();
    const myRunId = playRunIdRef.current + 1;
    playRunIdRef.current = myRunId;
    setIsPlayingAll(true);

    const speakStep = (idx) => {
      if (playRunIdRef.current !== myRunId) return;
      if (idx >= activeLines.length) {
        setIsPlayingAll(false);
        setPlayingLineIdx(-1);
        return;
      }
      setPlayingLineIdx(idx);
      const lineText = activeLines[idx].hanzi;
      let advanced = false;

      const scheduleNext = () => {
        if (advanced || playRunIdRef.current !== myRunId) return;
        advanced = true;
        if (playTimerRef.current) {
          clearTimeout(playTimerRef.current);
          playTimerRef.current = null;
        }
        playTimerRef.current = setTimeout(() => {
          speakStep(idx + 1);
        }, 750);
      };

      // Safety fallback in case mobile speechSynthesis misses onend
      const estMs = Math.max(2400, Array.from(lineText).length * (isSlowMode ? 520 : 340) + 1200);
      playTimerRef.current = setTimeout(scheduleNext, estMs);

      speakMandarinGlobal(lineText, isSlowMode, {
        onEnd: scheduleNext,
        onError: scheduleNext,
        onUnsupported: scheduleNext
      });
    };

    speakStep(0);
  };

  const handleSpeakSingleLine = (lineText) => {
    stopSequentialPlayback();
    speakMandarin?.(lineText);
  };

  const handleCloseReader = () => {
    stopSequentialPlayback();
    flushSessionTime();
    onClose?.();
  };

  const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex justify-center">
      <div className="w-full max-w-md bg-slate-900 min-h-dvh flex flex-col px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(18px,env(safe-area-inset-bottom))] overflow-y-auto">
        {/* TOP HEADER */}
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-[2px] bg-amber-500/20 text-amber-300 border border-amber-400/50">
                {isEssayReading ? 'Essay Reading' : resolvedData.modeLabel}
              </span>
              {courseName && (
                <span className="text-[10px] font-bold text-slate-400 truncate max-w-[160px]">
                  {courseName}
                </span>
              )}
            </div>
            <h2 className="font-hanzi text-base font-black text-white leading-snug truncate">
              {lesson?.title || activeDialogue?.title || 'Lesson Reader'}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <SessionTimerBadge seconds={elapsedSeconds} />
            <button
              type="button"
              onClick={handleCloseReader}
              aria-label="Close Dialogue Reader"
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* MULTI-TEXT SELECTOR PILLS (Text 1, Text 2, Text 3, Text 4...) */}
        {dialogues.length > 1 && (
          <div className="flex items-center gap-1.5 pt-3 pb-1 overflow-x-auto no-scrollbar">
            {dialogues.map((dlg, dIdx) => {
              const active = dIdx === selectedDialogueIdx;
              return (
                <button
                  key={dlg.id || `dlg_tab_${dIdx}`}
                  type="button"
                  title={dlg.title}
                  onClick={() => handleSelectText(dIdx)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold shrink-0 transition-colors flex items-center gap-1.5 ${
                    active
                      ? 'bg-rose-600 text-white border-rose-400 shadow-sm'
                      : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span>{`Text ${dIdx + 1}`}</span>
                  {dlg.type === 'essay' && (
                    <span
                      className={`text-[9px] px-1 py-0.2 rounded-[2px] uppercase font-black ${
                        active ? 'bg-rose-800/80 text-rose-100' : 'bg-slate-900 text-amber-300'
                      }`}
                    >
                      Essay
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* READ | QUIZ | CLOZE SEGMENTED TOGGLE */}
        {(hasQuizQuestions || canPracticeCloze) && (
          <div className="pt-2.5">
            <div className="grid grid-flow-col auto-cols-fr gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
              <button
                type="button"
                onClick={() => handleSwitchMode('read')}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-extrabold transition-colors flex items-center justify-center gap-1 ${
                  effectiveMode === 'read'
                    ? 'bg-slate-800 text-white border border-slate-600 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Read</span>
              </button>

              {hasQuizQuestions && (
                <button
                  type="button"
                  onClick={() => handleSwitchMode('quiz')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-extrabold transition-colors flex items-center justify-center gap-1 ${
                    effectiveMode === 'quiz'
                      ? 'bg-emerald-600/30 text-emerald-200 border border-emerald-400/60 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Quiz ({answeredQuizCount > 0 ? `${correctQuizCount}/${activeQuestions.length}` : activeQuestions.length})
                  </span>
                </button>
              )}

              {canPracticeCloze && (
                <button
                  type="button"
                  onClick={() => handleSwitchMode('cloze')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-extrabold transition-colors flex items-center justify-center gap-1 ${
                    effectiveMode === 'cloze'
                      ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/60 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Cloze</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* MODE 1: INLINE PARAGRAPH CLOZE */}
        {effectiveMode === 'cloze' && (
          <div className="pt-3 space-y-3 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-clarity text-xs font-bold text-slate-300 truncate">
                {activeDialogue?.title || `Text ${selectedDialogueIdx + 1}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  soundFX.playPop();
                  const currentBlankHanzi = Array.isArray(dialogueClozeItem?.blanks)
                    ? dialogueClozeItem.blanks.map((b) => b?.answerHanzi).filter(Boolean)
                    : [];
                  setPrevClozeBlanks(currentBlankHanzi);
                  setClozeSeed((s) => s + 1);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/60 text-xs font-extrabold text-cyan-200 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>New Blanks</span>
              </button>
            </div>
            <ParagraphClozeCard
              key={`dlg_cloze_${selectedDialogueIdx}_${clozeSeed}`}
              item={dialogueClozeItem}
              masteryMap={masteryMap}
              courseWords={courseWords.length > 0 ? courseWords : lessonWords}
              showTraditional={showTraditional}
              isSlowMode={isSlowMode}
              onSetSlowMode={onSetSlowMode}
              speakMandarin={speakMandarin}
              speakingState={speakingState}
              onResult={({ isCorrect }) => {
                if (isCorrect) soundFX.playCorrect(1);
                else soundFX.playMistake();
              }}
            />
          </div>
        )}

        {/* MODE 2: INTERACTIVE COMPREHENSION QUIZ */}
        {effectiveMode === 'quiz' && hasQuizQuestions && (
          <div className="pt-3 space-y-3 flex-1">
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-slate-800/80 border border-slate-700/80 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="font-clarity text-xs font-extrabold text-emerald-300 truncate">
                  {activeDialogue?.title || `Text ${selectedDialogueIdx + 1}`} • Comprehension
                </p>
                <p className="font-clarity text-[11px] text-slate-400">
                  {answeredQuizCount}/{activeQuestions.length} answered • {correctQuizCount} correct
                </p>
              </div>
              <button
                type="button"
                disabled={answeredQuizCount === 0}
                onClick={() => {
                  soundFX.playPop();
                  setQuizAnswers({});
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold shrink-0 transition-colors ${
                  answeredQuizCount > 0
                    ? 'bg-slate-900 hover:bg-slate-800 border-slate-600 text-amber-300'
                    : 'bg-slate-900/50 border-slate-800 text-slate-600 cursor-not-allowed'
                }`}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Quiz</span>
              </button>
            </div>

            <div className="space-y-3">
              {activeQuestions.map((q, qIdx) => {
                const picked = quizAnswers[q.id];
                const hasPicked = typeof picked === 'number';
                const isQuestionRight = hasPicked && picked === q.correctIndex;
                return (
                  <div
                    key={q.id}
                    className={`rounded-2xl border p-3.5 space-y-2.5 transition-colors ${
                      hasPicked
                        ? isQuestionRight
                          ? 'bg-emerald-950/25 border-emerald-500/50'
                          : 'bg-rose-950/25 border-rose-500/50'
                        : 'bg-slate-800/80 border-slate-700/80'
                    }`}
                  >
                    <p className="font-clarity text-xs font-bold text-white leading-snug">
                      <span className="text-amber-300 mr-1">Q{qIdx + 1}.</span>
                      {q.question}
                    </p>
                    <div className="space-y-1.5">
                      {q.options.map((opt, oIdx) => {
                        const isCorrectOpt = oIdx === q.correctIndex;
                        const isPickedOpt = picked === oIdx;
                        let optStyle =
                          'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200 cursor-pointer';
                        if (hasPicked) {
                          if (isCorrectOpt) {
                            optStyle =
                              'bg-emerald-500/20 border-emerald-400 text-emerald-100 font-extrabold cursor-default';
                          } else if (isPickedOpt) {
                            optStyle =
                              'bg-rose-500/20 border-rose-400 text-rose-100 font-bold cursor-default';
                          } else {
                            optStyle =
                              'bg-slate-900/50 border-slate-800 text-slate-500 opacity-60 cursor-default';
                          }
                        }
                        return (
                          <button
                            key={`${q.id}_opt_${oIdx}`}
                            type="button"
                            disabled={hasPicked}
                            onClick={() => {
                              if (hasPicked) return;
                              if (isCorrectOpt) soundFX.playCorrect(1);
                              else soundFX.playMistake();
                              setQuizAnswers((prev) => ({ ...prev, [q.id]: oIdx }));
                            }}
                            className={`w-full px-3 py-2 rounded-xl border text-left font-clarity text-xs transition-colors flex items-start gap-2 ${optStyle}`}
                          >
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-950/70 border border-current/25 text-[10px] font-black shrink-0 mt-0.5">
                              {OPTION_LETTERS[oIdx] || oIdx + 1}
                            </span>
                            <span className="flex-1 leading-snug">{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                    {hasPicked && q.explanation && (
                      <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-2">
                        <p className="font-clarity text-[11px] text-slate-300 leading-snug">
                          <span className="font-extrabold text-amber-300 mr-1">Note:</span>
                          {q.explanation}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* MODE 3: INTERACTIVE READING (DIALOGUE OR FLOWING ESSAY) */}
        {effectiveMode === 'read' && (
          <>
            {/* INTERACTIVE READING CONTROLS BAR */}
            <div className="flex items-center justify-between gap-1.5 py-3 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setShowPinyin((prev) => !prev);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold transition-colors ${
                    showPinyin
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                      : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  Pinyin {showPinyin ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    setShowEnglish((prev) => !prev);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold transition-colors ${
                    showEnglish
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60'
                      : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  English {showEnglish ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playPop();
                    onSetSlowMode?.(!isSlowMode, '');
                  }}
                  className={`px-2 py-1.5 rounded-xl border text-[10px] font-black transition-colors ${
                    isSlowMode
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/60'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {isSlowMode ? '0.65x' : '1.0x'}
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlayAll}
                  className={`game-btn-3d px-3 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1.5 transition-colors ${
                    isPlayingAll
                      ? 'bg-rose-600 hover:bg-rose-500 border-rose-300 text-white'
                      : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/60 text-amber-200'
                  }`}
                >
                  {isPlayingAll ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      <span>Play All</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* ACTIVE TEXT TITLE & CONTEXT NOTE */}
            {(dialogues.length > 1 || activeDialogue?.subtitle) && (
              <div className="pb-2.5 space-y-0.5">
                {dialogues.length > 1 && activeDialogue?.title && (
                  <h3 className="font-clarity text-xs font-extrabold text-amber-300">
                    {activeDialogue.title}
                  </h3>
                )}
                {activeDialogue?.subtitle && (
                  <p className="font-clarity text-xs text-slate-400">{activeDialogue.subtitle}</p>
                )}
              </div>
            )}

            {/* FLOWING ESSAY OR MULTI-SPEAKER DIALOGUE LINES */}
            <div className="flex-1 space-y-3">
              {isEssayReading ? (
                <div className="rounded-2xl bg-slate-800/80 border border-slate-700/80 divide-y divide-slate-700/60 overflow-hidden">
                  {activeLines.map((line, idx) => {
                    const isHighlighted =
                      playingLineIdx === idx ||
                      (speakingState?.active && speakingState?.text === line.hanzi);
                    return (
                      <div
                        key={line.id}
                        className={`p-3.5 transition-colors space-y-1.5 ${
                          isHighlighted ? 'bg-amber-500/10' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <InteractiveExampleText
                              sentence={line.hanzi}
                              speakMandarin={speakMandarin}
                              masteryMap={masteryMap}
                              courseWords={courseWords}
                              showTraditional={showTraditional}
                              showHint={idx === 0}
                              charClassName="font-hanzi text-lg font-bold text-white leading-loose"
                            />
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                            {canRecordVoice && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundFX.playPop();
                                  stopSequentialPlayback();
                                  setPracticeLineIdx((prev) => (prev === idx ? null : idx));
                                }}
                                aria-label="Practice and record this sentence"
                                aria-pressed={practiceLineIdx === idx}
                                className={`p-2 rounded-xl border shrink-0 transition-colors ${
                                  practiceLineIdx === idx
                                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                    : 'bg-slate-900 hover:bg-slate-700 border-slate-700 text-slate-400 hover:text-amber-300'
                                }`}
                              >
                                <Mic className="w-4 h-4" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleSpeakSingleLine(line.hanzi)}
                              aria-label="Play sentence audio"
                              className={`p-2 rounded-xl border shrink-0 transition-colors ${
                                isHighlighted
                                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                  : 'bg-slate-900 hover:bg-slate-700 border-slate-700 text-slate-300'
                              }`}
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {showPinyin && line.pinyin && (
                          <p className="font-clarity text-xs font-bold text-sky-300 leading-snug">
                            {line.pinyin}
                          </p>
                        )}

                        {showEnglish && line.english && (
                          <p className="font-clarity text-xs text-slate-300 leading-snug">
                            {line.english}
                          </p>
                        )}

                        {canRecordVoice && practiceLineIdx === idx && (
                          <VoiceCompareBar
                            compact
                            itemKey={`dlg_${selectedDialogueIdx}_${line.id || idx}`}
                            targetText={line.hanzi}
                            speakMandarin={speakMandarin}
                            playRate={isSlowMode ? 0.65 : 1.0}
                            onBeforeRecord={stopSequentialPlayback}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeLines.map((line, idx) => {
                    const isHighlighted =
                      playingLineIdx === idx ||
                      (speakingState?.active && speakingState?.text === line.hanzi);
                    return (
                      <div
                        key={line.id}
                        className={`rounded-2xl border p-3.5 transition-all space-y-1.5 ${
                          isHighlighted
                            ? 'bg-amber-500/10 border-amber-400 shadow-lg'
                            : 'bg-slate-800/80 border-slate-700/80'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1">
                            {line.speaker && (
                              <span
                                className={`inline-block text-[10px] font-black px-2 py-0.5 rounded-md border ${
                                  speakerStyleMap[line.speaker] || SPEAKER_BADGE_STYLES[0]
                                }`}
                              >
                                {line.speaker}
                              </span>
                            )}
                            <InteractiveExampleText
                              sentence={line.hanzi}
                              speakMandarin={speakMandarin}
                              masteryMap={masteryMap}
                              courseWords={courseWords}
                              showTraditional={showTraditional}
                              showHint={idx === 0}
                              charClassName="font-hanzi text-xl font-black text-white leading-relaxed"
                            />
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {canRecordVoice && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundFX.playPop();
                                  stopSequentialPlayback();
                                  setPracticeLineIdx((prev) => (prev === idx ? null : idx));
                                }}
                                aria-label="Practice and record this line"
                                aria-pressed={practiceLineIdx === idx}
                                className={`p-2 rounded-xl border shrink-0 transition-colors ${
                                  practiceLineIdx === idx
                                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                    : 'bg-slate-900 hover:bg-slate-700 border-slate-700 text-slate-400 hover:text-amber-300'
                                }`}
                              >
                                <Mic className="w-4 h-4" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleSpeakSingleLine(line.hanzi)}
                              aria-label="Play line audio"
                              className={`p-2 rounded-xl border shrink-0 transition-colors ${
                                isHighlighted
                                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                  : 'bg-slate-900 hover:bg-slate-700 border-slate-700 text-slate-300'
                              }`}
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {showPinyin && line.pinyin && (
                          <p className="font-clarity text-xs font-bold text-sky-300 leading-snug">
                            {line.pinyin}
                          </p>
                        )}

                        {showEnglish && line.english && (
                          <p className="font-clarity text-xs text-slate-300 leading-snug">
                            {line.english}
                          </p>
                        )}

                        {canRecordVoice && practiceLineIdx === idx && (
                          <VoiceCompareBar
                            compact
                            itemKey={`dlg_${selectedDialogueIdx}_${line.id || idx}`}
                            targetText={line.hanzi}
                            speakMandarin={speakMandarin}
                            playRate={isSlowMode ? 0.65 : 1.0}
                            onBeforeRecord={stopSequentialPlayback}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick bottom CTA to jump straight into Comprehension Quiz if questions exist */}
              {hasQuizQuestions && (
                <button
                  type="button"
                  onClick={() => handleSwitchMode('quiz')}
                  className="w-full py-2.5 px-3.5 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/50 text-emerald-200 font-clarity text-xs font-extrabold flex items-center justify-between transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>
                      Comprehension Quiz ({answeredQuizCount > 0 ? `${correctQuizCount}/${activeQuestions.length}` : `${activeQuestions.length} Qs`})
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-emerald-300" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}



