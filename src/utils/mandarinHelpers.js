import { useState, useEffect, useRef, useCallback } from 'react';
import {
  UNIT_1_WORDS,
  KNOWN_CHARACTER_INFO,
  TONE_VOWEL_MAP,
  ADVANCED_MODE_UNLOCK_THRESHOLDS,
  SRS_STABILITY_CONFIG,
  MODALITY_META,
  WRITING_MASTERY_STAGES,
  HANZI_WRITER_CDN,
  CURRENT_SCHEMA_VERSION,
  INITIAL_PROGRESS_STATE
} from '../data/curriculumData.js';
import {
  getLexiconEntry,
  getMasterLexiconMap,
  getPreferredPolyphoneEntry
} from '../engine/linguisticDataLoader.js';
import {
  mineCorpusSentences,
  recordRecentlyShownSentence,
  isRecentlyShownSentence
} from '../engine/corpusMiner.js';
import { applyToneMarkToPinyin } from '../data/pinyinToneHanziMap.ts';

// ============================================================================
// PINYIN NORMALIZATION, ANDROID KEYBOARD ('v' -> 'ü'), TONE & DICTATION HELPERS
// ============================================================================
export function stripToneMarks(input = '') {
  return String(input || '')
    .toLowerCase()
    .replace(/u:/g, 'ü')
    .replace(/v/g, 'ü')
    .split('')
    .map((ch) => (TONE_VOWEL_MAP[ch] ? TONE_VOWEL_MAP[ch].base : ch))
    .join('')
    .replace(/[1-50]/g, '')
    .replace(/['’\s\p{P}]/gu, '');
}

const MANDARIN_SYLLABLE_REGEX =
  /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:(?:iang|iong|uang|ueng|ang|eng|ing|ong)(?![aoeiuü])|(?:üan|uan|ian|ün|un|an|en|in)(?![aoeiuü])|er(?![aoeiuü])|iao|uai|uei|iou|üe|ue|uo|ui|iu|ia|ie|ua|ai|ei|ao|ou|a|o|e|i|u|ü)([0-5])?/i;

const MANDARIN_FINAL_REGEX =
  /^(?:(?:iang|iong|uang|ueng|ang|eng|ing|ong)(?![aoeiuü])|(?:üan|uan|ian|ün|un|an|en|in)(?![aoeiuü])|er(?![aoeiuü])|iao|uai|uei|iou|üe|ue|uo|ui|iu|ia|ie|ua|ai|ei|ao|ou|a|o|e|i|u|ü)/i;

const MANDARIN_INITIAL_REGEX = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])/i;

function splitPinyinVariants(pinyin = '') {
  return String(pinyin || '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
}

export const CJK_SINGLE_CHAR_REGEX = /^[\u4e00-\u9fff]$/;

/**
 * Extracts strictly single CJK ideographs (/^[\u4e00-\u9fff]$/) for HanziWriter
 * writing queues and syllable alignment so alphanumeric entries like "3D打印机"
 * or "AI小语" yield ['打', '印', '机'] and ['小', '语'] without non-CJK characters.
 */
export function extractWritableCjkChars(wordOrText) {
  if (!wordOrText) return [];
  if (typeof wordOrText === 'string') {
    return Array.from(wordOrText.trim()).filter((ch) => CJK_SINGLE_CHAR_REGEX.test(ch));
  }
  if (Array.isArray(wordOrText.chars) && wordOrText.chars.length > 0) {
    const filtered = wordOrText.chars
      .map((c) => String(c || '').trim())
      .filter((c) => CJK_SINGLE_CHAR_REGEX.test(c));
    if (filtered.length > 0) return filtered;
  }
  const rawHanzi = String(wordOrText.hanzi || wordOrText.simplified || '').trim();
  return Array.from(rawHanzi).filter((ch) => CJK_SINGLE_CHAR_REGEX.test(ch));
}

function escapeRegExpLiteral(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips standalone non-CJK alphanumeric tokens from the primary Pinyin variant
 * ONLY when those ASCII tokens appear verbatim in hanziStr (e.g. "3D打印机",
 * "AI眼镜", "T恤", "AA制"), plus any standalone digit-led tokens. Capitalized
 * Pinyin proper nouns (e.g. "Běijīng", "Zhōngguó") are never touched.
 */
export function stripEmbeddedNonCjkTokens(pinyinStr = '', hanziStr = '') {
  let cleaned = String(pinyinStr || '').split('/')[0].trim();
  if (!cleaned) return '';

  const embeddedAsciiTokens = String(hanziStr || '').match(/[A-Za-z0-9]+/g) || [];
  const seenLower = new Set();

  for (const rawSeq of embeddedAsciiTokens) {
    const lowerSeq = rawSeq.toLowerCase();
    if (!lowerSeq || seenLower.has(lowerSeq)) continue;
    seenLower.add(lowerSeq);

    const escaped = escapeRegExpLiteral(rawSeq);
    const tokenRegex = new RegExp(`(?:^|[\\s'’-])${escaped}(?=$|[\\s'’-])`, 'gi');
    cleaned = cleaned.replace(tokenRegex, ' ');
  }

  // Extra safeguard: strip any standalone digit-led token (e.g. "3D", "5G", "2024")
  cleaned = cleaned.replace(/(?:^|[\s'’-])\d+[a-z]*(?=$|[\s'’-])/gi, ' ');

  return cleaned
    .replace(/^[\s'’-]+|[\s'’-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safely extracts Mandarin tone (1..5) from a single segmented Pinyin token.
 * Checks tone diacritics first (handling mixed inputs like "bùrú shuo1"),
 * then checks ONLY for a trailing tone digit (optionally followed by erhua 'r').
 */
export function extractToneFromSyllableToken(tok = '') {
  const s = String(tok || '').trim();
  if (!s) return 5;

  for (const ch of s) {
    const lower = ch.toLowerCase();
    if (TONE_VOWEL_MAP[lower] && TONE_VOWEL_MAP[lower].tone !== 5) {
      return TONE_VOWEL_MAP[lower].tone;
    }
  }

  const m = s.match(/([0-5])r?$/i);
  if (m) {
    return m[1] === '0' ? 5 : Number(m[1]);
  }

  return 5;
}

export function segmentMandarinPinyin(pinyin = '') {
  // For slash-separated variants (e.g. "shéi / shuí", "biān / bian"), segment the primary variant before '/'
  // Collapse standalone spaced erhua tokens (e.g. "yi1 dian3 r5" -> "yi1 dian3r", "yī diǎn r" -> "yī diǎnr")
  const primaryVariant = String(pinyin || '')
    .split('/')[0]
    .trim()
    .replace(/u:/gi, 'ü')
    .replace(/\s+r([0-5])?\b/gi, 'r');
  const rawChunks = primaryVariant
    .split(/[\s'’-]+/)
    .filter(Boolean);

  const syllables = [];

  for (const chunk of rawChunks) {
    // Build a 1-to-1 base character string (same length as chunk) so regex matches map cleanly back to original characters
    const baseChunk = Array.from(chunk)
      .map((ch) => {
        const lower = ch.toLowerCase();
        if (TONE_VOWEL_MAP[lower]) return TONE_VOWEL_MAP[lower].base;
        if (lower === 'v') return 'ü';
        return lower;
      })
      .join('');

    let pos = 0;
    while (pos < chunk.length) {
      const remainingBase = baseChunk.slice(pos);
      const remainingOrig = chunk.slice(pos);

      let initialLen = 0;
      const initMatch = remainingBase.match(MANDARIN_INITIAL_REGEX);
      if (initMatch) {
        const afterInit = remainingBase.slice(initMatch[0].length);
        if (MANDARIN_FINAL_REGEX.test(afterInit)) {
          initialLen = initMatch[0].length;
        }
      }

      const afterInitialBase = remainingBase.slice(initialLen);
      const finalMatch = afterInitialBase.match(MANDARIN_FINAL_REGEX);

      if (finalMatch) {
        let sylLen = initialLen + finalMatch[0].length;
        // Ensure a single syllable never spans across two distinct tone-marked vowels
        let toneMarkCount = 0;
        for (let i = 0; i < sylLen; i++) {
          const origCh = remainingOrig[i]?.toLowerCase();
          if (TONE_VOWEL_MAP[origCh] && TONE_VOWEL_MAP[origCh].tone !== 5) {
            toneMarkCount++;
            if (toneMarkCount > 1) {
              sylLen = i;
              break;
            }
          }
        }

        // Attach trailing retroflex erhua 'r' when followed by end-of-word, tone digit, or consonant (NOT a vowel)
        const canAttachErhuaR = (idx) => {
          if (idx >= remainingBase.length || remainingBase[idx] !== 'r') return false;
          const afterR = remainingBase[idx + 1];
          return afterR === undefined || !/[aoeiuü]/i.test(afterR);
        };

        if (canAttachErhuaR(sylLen)) {
          sylLen += 1;
        }

        // Consume optional trailing tone number [0-5]
        if (sylLen < remainingBase.length && /[0-5]/.test(remainingBase[sylLen])) {
          sylLen += 1;
        }

        // Also support erhua 'r' placed after tone digit (e.g. yi1dian3r, na3r, zhe4r)
        if (canAttachErhuaR(sylLen)) {
          sylLen += 1;
        }

        syllables.push(remainingOrig.slice(0, sylLen));
        pos += sylLen;
      } else {
        // Fallback if non-standard character sequence is encountered — skip tokens with no Mandarin vowel or starting with a digit
        const fallbackMatch = remainingBase.match(MANDARIN_SYLLABLE_REGEX);
        if (fallbackMatch && fallbackMatch[0].length > 0) {
          const candidate = remainingOrig.slice(0, fallbackMatch[0].length);
          if (
            !/^\d/.test(candidate) &&
            /[aoeiuüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(candidate)
          ) {
            syllables.push(candidate);
          }
          pos += fallbackMatch[0].length;
        } else {
          if (
            !/^\d/.test(remainingOrig) &&
            /[aoeiuüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(remainingOrig)
          ) {
            syllables.push(remainingOrig);
          }
          break;
        }
      }
    }
  }

  return syllables.filter(Boolean);
}

export function convertPinyinToNumeric(pinyin = '') {
  const tokens = segmentMandarinPinyin(pinyin);

  return tokens
    .map((rawTok) => {
      const tok = rawTok.toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
      const toneNum = extractToneFromSyllableToken(tok);
      const basePart = tok
        .replace(/([0-5])(r?)$/i, '$2')
        .split('')
        .map((ch) => (TONE_VOWEL_MAP[ch] ? TONE_VOWEL_MAP[ch].base : ch))
        .join('');
      return `${basePart}${toneNum}`;
    })
    .join(' ');
}

export function parsePinyinSyllablesWithTones(pinyin = '', hanzi = '') {
  const cleanedPinyin = stripEmbeddedNonCjkTokens(pinyin, hanzi);
  const tokens = segmentMandarinPinyin(cleanedPinyin);
  const cjkChars = extractWritableCjkChars(hanzi);

  return tokens.map((syl, idx) => ({
    syllable: syl,
    tone: extractToneFromSyllableToken(syl),
    char: cjkChars[idx] || ''
  }));
}

export const COURSE_HSK_FILTER_PILLS = [
  { id: 'all', label: 'All' },
  { id: 'hsk_1', label: 'HSK 1' },
  { id: 'hsk_2', label: 'HSK 2' },
  { id: 'hsk_3', label: 'HSK 3' },
  { id: 'hsk_4', label: 'HSK 4' },
  { id: 'hsk_5_plus', label: 'HSK 5+' },
  { id: 'custom', label: 'Custom' }
];

export function getCourseHskBandNumber(course) {
  if (!course || typeof course !== 'object') return null;
  if (
    course.hskBand !== undefined &&
    course.hskBand !== null &&
    String(course.hskBand).trim() !== ''
  ) {
    const match = String(course.hskBand).trim().match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  if (typeof course.hskLevelTag === 'string' && course.hskLevelTag.trim()) {
    const match = course.hskLevelTag.match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  const idMatch = String(course.id || '').match(/hsk[_-]?(\d+)/i);
  if (idMatch) return Number(idMatch[1]);
  const nameMatch = String(course.courseName || '').match(/\bHSK\s*(\d+)/i);
  if (nameMatch) return Number(nameMatch[1]);
  return null;
}

export function matchesCourseHskFilter(course, filterId = 'all') {
  if (!course) return false;
  if (!filterId || filterId === 'all') return true;

  const bandNum = getCourseHskBandNumber(course);
  const idLower = String(course.id || '').toLowerCase();
  const isCustomNotes =
    idLower === 'preloaded_custom_notes' || idLower.includes('custom_notes');

  if (filterId === 'custom') {
    return (
      isCustomNotes ||
      course.sourceType === 'standard-json' ||
      course.sourceType === 'built-in' ||
      course.sourceType === 'custom' ||
      (course.sourceType !== 'preloaded-hsk' &&
        course.sourceType !== 'complete-hsk-vocabulary' &&
        bandNum === null)
    );
  }

  if (isCustomNotes) return false;
  if (bandNum === null) return false;
  if (filterId === 'hsk_1') return bandNum === 1;
  if (filterId === 'hsk_2') return bandNum === 2;
  if (filterId === 'hsk_3') return bandNum === 3;
  if (filterId === 'hsk_4') return bandNum === 4;
  if (filterId === 'hsk_5_plus') return bandNum >= 5;
  return true;
}

export function getCanonicalCourseRank(course) {
  if (!course || typeof course !== 'object') return 95;
  const id = String(course.id || '').toLowerCase();
  const name = String(course.courseName || '').toLowerCase();
  const band = getCourseHskBandNumber(course);
  const isOfficialPreloaded = id.startsWith('preloaded_new_hsk_');
  const isCustomNotes =
    id === 'preloaded_custom_notes' ||
    id.includes('custom_notes') ||
    name.includes('custom notes');
  const isUserCustomDeck =
    course.sourceType === 'custom' ||
    course.sourceType === 'standard-json';

  if (isCustomNotes) return 15;
  if (id === 'preloaded_new_hsk_1') return 10;
  if (band === 1 && !isUserCustomDeck) return 10;

  if (id === 'preloaded_new_hsk_2' || (band === 2 && !isUserCustomDeck)) return 20;
  if (id === 'preloaded_new_hsk_3' || (band === 3 && !isUserCustomDeck)) return 30;

  if (
    id === 'preloaded_new_hsk_4a' ||
    /(?:^|[\s_-])4a(?:$|[\s_•\-)])/i.test(id) ||
    /\b4a\b/i.test(name)
  ) {
    return 40;
  }
  if (
    id === 'preloaded_new_hsk_4b' ||
    /(?:^|[\s_-])4b(?:$|[\s_•\-)])/i.test(id) ||
    /\b4b\b/i.test(name)
  ) {
    return 45;
  }
  if (band === 4 && !isUserCustomDeck) return 48;
  if (band === 5 && !isUserCustomDeck) return 50;
  if (band === 6 && !isUserCustomDeck) return 60;
  if (band != null && band >= 7 && !isUserCustomDeck) return 70;

  // User-created / manually imported custom courses (tie-broken by courseName)
  if (!isOfficialPreloaded && course.sourceType !== 'preloaded-hsk') return 90;
  return 90;
}

/**
 * Extracts a deterministic numeric lesson index from a lesson object using strict priority:
 * 1. Finite `lesson.lessonNumber`
 * 2. Suffix pattern on `lesson.id`: `/(?:^|[-_])(?:l|lesson|unit|u)[-_]?(\d+)$/i`
 * 3. Title pattern on `lesson.title`: `/\b(?:lesson|unit)\s*(\d+)\b/i`
 * 4. `fallbackIdx`
 */
export function extractLessonOrderNumber(lesson, fallbackIdx = 9999) {
  if (!lesson || typeof lesson !== 'object') return fallbackIdx;

  if (typeof lesson.lessonNumber === 'number' && Number.isFinite(lesson.lessonNumber)) {
    return lesson.lessonNumber;
  }

  const idStr = String(lesson.id || '').trim();
  const idMatch = idStr.match(/(?:^|[-_])(?:l|lesson|unit|u)[-_]?(\d+)$/i);
  if (idMatch && idMatch[1] !== undefined) {
    const parsed = parseInt(idMatch[1], 10);
    if (Number.isFinite(parsed)) return parsed;
  }

  const titleStr = String(lesson.title || '').trim();
  const titleMatch = titleStr.match(/\b(?:lesson|unit)\s*(\d+)\b/i);
  if (titleMatch && titleMatch[1] !== undefined) {
    const parsed = parseInt(titleMatch[1], 10);
    if (Number.isFinite(parsed)) return parsed;
  }

  return fallbackIdx;
}

/**
 * Returns a new course object with its `lessons` array sorted strictly ascending
 * by numeric lesson index (e.g. Lesson 1 -> 15, 4A 1 -> 10, 4B 11 -> 20, Unit 1 -> N).
 */
export function sortCourseLessonsNumerically(course) {
  if (!course || typeof course !== 'object') return course;
  const rawLessons = Array.isArray(course.lessons) ? course.lessons : [];
  if (rawLessons.length <= 1) {
    return {
      ...course,
      lessons: [...rawLessons]
    };
  }

  const sortedLessons = rawLessons
    .map((lesson, idx) => ({
      lesson,
      orderNum: extractLessonOrderNumber(lesson, idx),
      originalIdx: idx
    }))
    .sort((a, b) => {
      if (a.orderNum !== b.orderNum) return a.orderNum - b.orderNum;
      return a.originalIdx - b.originalIdx;
    })
    .map((entry) => entry.lesson);

  return {
    ...course,
    lessons: sortedLessons
  };
}

export function sortCoursesCanonically(courses = []) {
  if (!Array.isArray(courses)) return [];
  return courses
    .map((course) => sortCourseLessonsNumerically(course))
    .sort((a, b) => {
      const rankDiff = getCanonicalCourseRank(a) - getCanonicalCourseRank(b);
      if (rankDiff !== 0) return rankDiff;

      const aOfficial = String(a?.id || '').toLowerCase().startsWith('preloaded_new_hsk_') ? 0 : 1;
      const bOfficial = String(b?.id || '').toLowerCase().startsWith('preloaded_new_hsk_') ? 0 : 1;
      if (aOfficial !== bOfficial) return aOfficial - bOfficial;

      return String(a?.courseName || a?.id || '').localeCompare(
        String(b?.courseName || b?.id || ''),
        undefined,
        { numeric: true, sensitivity: 'base' }
      );
    });
}

// ============================================================================
// WORD ENTRY NORMALIZER, DICTATION CHECKER, SPEECH SIMILARITY & SENTENCE PUZZLE
// ============================================================================
export function normalizeWordEntry(raw = {}, idx = 0) {
  const hanzi = String(raw.hanzi || raw.simplified || '你好').trim();
  const builtInMatch = UNIT_1_WORDS.find((u) => u.hanzi === hanzi);
  if (builtInMatch && !raw.example && !raw.meaning) {
    return builtInMatch;
  }

  const chars = Array.from(hanzi).filter((ch) => CJK_SINGLE_CHAR_REGEX.test(ch));
  const pinyin = String(raw.pinyin || builtInMatch?.pinyin || hanzi).trim();
  const pinyinNum = String(
    raw.pinyinNum || builtInMatch?.pinyinNum || convertPinyinToNumeric(pinyin)
  ).trim();
  const meaning = String(
    raw.meaning || raw.english || builtInMatch?.meaning || 'Mandarin vocabulary'
  ).trim();

  const rawExample = String(raw.example || builtInMatch?.example || '').trim();
  let exampleHanzi = raw.exampleHanzi || builtInMatch?.exampleHanzi || '';
  let exampleEnglish = raw.exampleEnglish || builtInMatch?.exampleEnglish || '';

  if (rawExample.includes('—')) {
    const parts = rawExample.split('—');
    exampleHanzi = exampleHanzi || parts[0].trim();
    exampleEnglish = exampleEnglish || parts.slice(1).join(' — ').trim();
  } else if (rawExample) {
    exampleHanzi = exampleHanzi || rawExample;
    exampleEnglish = exampleEnglish || meaning;
  } else {
    exampleHanzi = exampleHanzi || `${hanzi}！`;
    exampleEnglish = exampleEnglish || meaning;
  }

  const finalExample = `${exampleHanzi} — ${exampleEnglish}`;

  return {
    id: raw.id || builtInMatch?.id || `word_${hanzi}_${idx}`,
    hanzi,
    chars,
    pinyin,
    pinyinNum,
    pinyinNumeric: raw.pinyinNumeric || builtInMatch?.pinyinNumeric || [pinyinNum],
    pinyinToneless: stripToneMarks(pinyin),
    homophones: raw.homophones || builtInMatch?.homophones || chars,
    toneNote: raw.toneNote || builtInMatch?.toneNote || `Pinyin: ${pinyin}`,
    meaning,
    english: meaning,
    literal: raw.literal || builtInMatch?.literal || `Characters: ${chars.join(' + ')}`,
    example: finalExample,
    exampleHanzi,
    examplePinyin: raw.examplePinyin || builtInMatch?.examplePinyin || pinyin,
    exampleEnglish,
    usageTip:
      raw.usageTip ||
      builtInMatch?.usageTip ||
      `Practice writing and pronouncing "${hanzi}" (${pinyin}).`,
    ...(raw.priorityTier ? { priorityTier: raw.priorityTier } : {}),
    ...(typeof raw.priorityWeight === 'number' ? { priorityWeight: raw.priorityWeight } : {}),
    ...(typeof raw.srsMultiplier === 'number' ? { srsMultiplier: raw.srsMultiplier } : {}),
    ...(raw.priorityOverride ? { priorityOverride: raw.priorityOverride } : {}),
    ...(raw.traditional ? { traditional: String(raw.traditional).trim() } : {}),
    ...(Array.isArray(raw.altReadings) && raw.altReadings.length > 0
      ? { altReadings: raw.altReadings }
      : {}),
    ...(raw.linguistics && typeof raw.linguistics === 'object'
      ? { linguistics: raw.linguistics }
      : {})
  };
}

const CITATION_TONE_BY_CHAR = {
  谢: 4,
  妈: 1,
  爸: 4,
  哥: 1,
  姐: 3,
  弟: 4,
  妹: 4,
  友: 3,
  欢: 1,
  道: 4,
  生: 1,
  上: 4,
  子: 3,
  们: 2,
  候: 4,
  服: 2,
  亮: 4,
  气: 4,
  思: 1,
  西: 1,
  系: 4,
  识: 2,
  字: 4,
  什: 2,
  么: 5
};

export function parsePinyinToBaseAndToneList(input = '') {
  const segs = segmentMandarinPinyin(input);
  return segs
    .map((rawSyl) => {
      const lower = rawSyl.toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
      let tone = 5;
      for (const ch of lower) {
        if (TONE_VOWEL_MAP[ch] && TONE_VOWEL_MAP[ch].tone !== 5) {
          tone = TONE_VOWEL_MAP[ch].tone;
          break;
        }
      }
      const digitMatch = lower.match(/([0-5])/);
      if (digitMatch) {
        const d = Number(digitMatch[1]);
        tone = d === 0 ? 5 : d;
      }
      const base = lower
        .split('')
        .map((ch) => (TONE_VOWEL_MAP[ch] ? TONE_VOWEL_MAP[ch].base : ch))
        .join('')
        .replace(/[0-5'’\s\p{P}]/gu, '');
      return { base, tone };
    })
    .filter((item) => item.base.length > 0);
}

export function isPhonologicallyEquivalentPinyin(userSyls, targetSyls, hanziChars = []) {
  if (!userSyls.length || userSyls.length !== targetSyls.length) return false;
  for (let i = 0; i < userSyls.length; i++) {
    if (userSyls[i].base !== targetSyls[i].base) return false;
  }

  const n = targetSyls.length;
  // Build allowed tones per syllable position first, plus sandhi sequence combinations
  const allowedTonesAtPos = targetSyls.map((s, idx) => {
    const set = new Set([s.tone]);
    const ch = hanziChars[idx];
    const prevCh = idx > 0 ? hanziChars[idx - 1] : '';
    const nextCh = idx < n - 1 ? hanziChars[idx + 1] : '';
    const nextTone = idx < n - 1 ? targetSyls[idx + 1]?.tone : null;

    // Neutral-tone / reduplication flexibility on the final syllable of multi-syllable words
    if (idx === n - 1 && n >= 2) {
      if (targetSyls[idx].base === targetSyls[idx - 1].base) {
        // Reduplicated word (e.g. 谢谢 xie4xie4 / xie4xie5, 妈妈 ma1ma1 / ma1ma5)
        set.add(5);
        set.add(targetSyls[idx - 1].tone);
      }
      if (s.tone === 5 && ch && CITATION_TONE_BY_CHAR[ch]) {
        set.add(CITATION_TONE_BY_CHAR[ch]);
      }
    }

    // 不 (bù) context-aware sandhi: allow 2 ONLY before Tone 4 (never before 1/2/3 or when neutral)
    if ((ch === '不' || (hanziChars.length === 0 && s.base === 'bu')) && s.tone !== 5) {
      set.add(4);
      if (nextTone === 4) {
        set.add(2);
      }
    }

    // 一 (yī) context-aware sandhi: allow 2 ONLY before Tone 4, allow 4 ONLY before Tones 1/2/3
    // Exclude ordinal 第一 and calendar/date compounds (一月, 一号, 一日)
    const isExemptDateOrOrdinalYi =
      ch === '一' && (prevCh === '第' || nextCh === '月' || nextCh === '号' || nextCh === '日');
    if (
      ((ch === '一' && !isExemptDateOrOrdinalYi) || (hanziChars.length === 0 && s.base === 'yi')) &&
      s.tone !== 5
    ) {
      set.add(1);
      if (nextTone === 4) {
        set.add(2);
      } else if (nextTone === 1 || nextTone === 2 || nextTone === 3) {
        set.add(4);
      }
    }

    return set;
  });

  // Also allow 3rd-tone sandhi (3 + 3 -> 2 + 3) on any adjacent 3rd-tone syllables
  for (let i = 0; i < n - 1; i++) {
    const nextAllows3 = allowedTonesAtPos[i + 1].has(3);
    if (allowedTonesAtPos[i].has(3) && nextAllows3) {
      allowedTonesAtPos[i].add(2);
    }
  }

  for (let i = 0; i < n; i++) {
    if (!allowedTonesAtPos[i].has(userSyls[i].tone)) {
      return false;
    }
  }

  return true;
}

const NEUTRAL_TONE_PARTICLE_CHARS = new Set(['的', '吗', '呢', '了', '吧', '么']);

export function validateDictationInput(
  userInput = '',
  targetWord = UNIT_1_WORDS[0],
  subMode = 'pinyin',
  _masteryLevel = 0,
  options = {}
) {
  const requireTones = Boolean(options?.requireTones);
  const raw = String(userInput || '').trim();
  if (!raw) {
    return {
      isValid: false,
      matchType: 'Empty',
      feedback: 'Type your answer above and press Check.'
    };
  }

  const cleanUserHanzi = raw.replace(/[\s\p{P}]/gu, '');
  const cleanTargetHanzi = String(targetWord.hanzi || '').replace(/[\s\p{P}]/gu, '');
  if (cleanUserHanzi && cleanTargetHanzi && cleanUserHanzi === cleanTargetHanzi) {
    return {
      isValid: true,
      matchType: 'Exact Hanzi',
      feedback: `${targetWord.hanzi} (${targetWord.pinyin}) — ${targetWord.meaning}`
    };
  }

  if (subMode === 'hanzi') {
    return {
      isValid: false,
      matchType: 'Mismatch',
      feedback: `Expected "${targetWord.hanzi}" (${targetWord.pinyin}).`
    };
  }

  // Expand slash-separated pronunciation variants (e.g. "shéi / shuí", "biān / bian")
  const pinyinVariants = splitPinyinVariants(targetWord.pinyin);
  const rawCandidates = [
    targetWord.pinyin,
    targetWord.pinyinNum,
    ...(targetWord.pinyinNumeric || [])
  ].filter(Boolean);
  const candidateVariants = Array.from(
    new Set(rawCandidates.flatMap((c) => splitPinyinVariants(c)))
  );
  const strippedCandidateVariants = Array.from(
    new Set(
      candidateVariants
        .map((cand) => stripEmbeddedNonCjkTokens(cand, targetWord.hanzi) || cand)
        .filter(Boolean)
    )
  );
  const strippedUserRaw = stripEmbeddedNonCjkTokens(raw, targetWord.hanzi) || raw;

  if (!requireTones) {
    const userToneless = stripToneMarks(raw);
    const userStrippedToneless = stripToneMarks(strippedUserRaw);
    const matchesAnyTonelessVariant =
      pinyinVariants.some((variant) => stripToneMarks(variant) === userToneless) ||
      candidateVariants.some((variant) => stripToneMarks(variant) === userToneless) ||
      strippedCandidateVariants.some(
        (variant) => stripToneMarks(variant) === userStrippedToneless
      );

    if ((userToneless || userStrippedToneless) && matchesAnyTonelessVariant) {
      return {
        isValid: true,
        matchType: 'Pinyin Match',
        feedback: `Spot on! ${targetWord.hanzi} (${targetWord.pinyin}) — ${targetWord.meaning}`
      };
    }

    return {
      isValid: false,
      matchType: 'Incorrect',
      feedback: `Expected "${targetWord.pinyin}" for ${targetWord.hanzi}.`
    };
  }

  const hanziChars = Array.from(cleanTargetHanzi).filter((ch) => /[\u4e00-\u9fff]/.test(ch));
  const isNeutralOnlyParticle =
    hanziChars.length > 0 && hanziChars.every((ch) => NEUTRAL_TONE_PARTICLE_CHARS.has(ch));
  const hasAllNeutralTargetVariant = strippedCandidateVariants.some((cand) => {
    const syls = parsePinyinToBaseAndToneList(cand);
    return syls.length > 0 && syls.every((s) => s.tone === 5);
  });

  // Mandatory Tones Check in Pinyin mode: require tone marks or tone numbers UNLESS every target syllable is neutral (tone 5)
  const hasToneMark = Array.from(strippedUserRaw).some((ch) => {
    const entry = TONE_VOWEL_MAP[ch.toLowerCase()];
    return Boolean(entry && entry.tone !== 5);
  });
  const hasToneNumber = /[0-5]/.test(strippedUserRaw);

  if (!hasToneMark && !hasToneNumber && !hasAllNeutralTargetVariant && !isNeutralOnlyParticle) {
    return {
      isValid: false,
      matchType: 'Tones Required',
      feedback:
        'Tones are required! Include tone marks (e.g. nǐ hǎo) or tone numbers (e.g. ni3 hao3).'
    };
  }

  const normalizeKeepTones = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/u:/g, 'ü')
      .replace(/v/g, 'ü')
      .replace(/['’\s\p{P}]/gu, '');

  const userToneMarked = normalizeKeepTones(raw);
  const userStrippedToneMarked = normalizeKeepTones(strippedUserRaw);
  const matchesDirectToneMarked =
    pinyinVariants.some((variant) => normalizeKeepTones(variant) === userToneMarked) ||
    strippedCandidateVariants.some(
      (variant) => normalizeKeepTones(variant) === userStrippedToneMarked
    );

  if (matchesDirectToneMarked) {
    return {
      isValid: true,
      matchType: hasToneMark ? 'Tone-Marked Pinyin' : 'Neutral-Tone Pinyin',
      feedback: `Spot on! ${targetWord.hanzi} (${targetWord.pinyin}) — ${targetWord.meaning}`
    };
  }

  const userSyls = parsePinyinToBaseAndToneList(strippedUserRaw);

  for (const cand of strippedCandidateVariants) {
    const targetSyls = parsePinyinToBaseAndToneList(cand);
    if (isPhonologicallyEquivalentPinyin(userSyls, targetSyls, hanziChars)) {
      return {
        isValid: true,
        matchType: hasToneMark
          ? 'Tone-Marked Pinyin'
          : hasToneNumber
          ? 'Numbered Pinyin'
          : 'Neutral-Tone Pinyin',
        feedback: `Correct tones! ${targetWord.hanzi} (${targetWord.pinyin}) — ${targetWord.meaning}`
      };
    }
  }

  const userToneless = stripToneMarks(raw);
  const userStrippedToneless = stripToneMarks(strippedUserRaw);
  const matchesAnyTonelessVariant =
    pinyinVariants.some((variant) => stripToneMarks(variant) === userToneless) ||
    strippedCandidateVariants.some(
      (variant) => stripToneMarks(variant) === userStrippedToneless
    );

  if ((userToneless || userStrippedToneless) && matchesAnyTonelessVariant) {
    return {
      isValid: false,
      matchType: 'Tone Mismatch',
      feedback: `Check your tones! Expected "${targetWord.pinyin}" (${targetWord.pinyinNum}) for ${targetWord.hanzi}.`
    };
  }

  return {
    isValid: false,
    matchType: 'Incorrect',
    feedback: `Expected "${targetWord.pinyin}" (${targetWord.pinyinNum}) for ${targetWord.hanzi}.`
  };
}

export function computeSpeechSimilarity(transcript = '', targetWord = UNIT_1_WORDS[0]) {
  const cleanTranscript = String(transcript || '').replace(/[\s\p{P}]/gu, '');
  const cleanTarget = String(targetWord.hanzi || '').replace(/[\s\p{P}]/gu, '');

  if (!cleanTranscript) {
    return {
      score: 0,
      matchedText: '',
      feedback: 'No speech detected. Try speaking closer to the microphone.'
    };
  }

  if (cleanTranscript.includes(cleanTarget)) {
    return {
      score: 100,
      matchedText: cleanTranscript,
      feedback: `Native-level match! Recognized "${targetWord.hanzi}" (${targetWord.pinyin}).`
    };
  }

  const targetChars = Array.from(cleanTarget);
  const spokenChars = Array.from(cleanTranscript);
  const remainingSpoken = [...spokenChars];
  const unmatchedTargetChars = [];
  let exactHits = 0;

  for (let i = 0; i < targetChars.length; i++) {
    const ch = targetChars[i];
    const hitIdx = remainingSpoken.indexOf(ch);
    if (hitIdx !== -1) {
      exactHits += 1;
      remainingSpoken.splice(hitIdx, 1);
    } else {
      unmatchedTargetChars.push(ch);
    }
  }

  // Match homophones at 0.7 weight per unmatched target character position (never double-counting)
  const rawHomophones = Array.isArray(targetWord.homophones) ? targetWord.homophones : [];
  const homophoneChars = new Set();
  rawHomophones.forEach((entry) => {
    Array.from(String(entry || '').replace(/[\s\p{P}]/gu, '')).forEach((c) => {
      if (c) homophoneChars.add(c);
    });
  });

  let homophoneHits = 0;
  if (unmatchedTargetChars.length > 0 && homophoneChars.size > 0) {
    if (rawHomophones.some((h) => String(h || '').replace(/[\s\p{P}]/gu, '') === cleanTranscript)) {
      homophoneHits = unmatchedTargetChars.length;
    } else {
      for (let i = 0; i < remainingSpoken.length && homophoneHits < unmatchedTargetChars.length; i++) {
        if (homophoneChars.has(remainingSpoken[i])) {
          homophoneHits += 1;
        }
      }
    }
  }

  const effectiveHits = exactHits + homophoneHits * 0.7;
  const targetLen = Math.max(1, targetChars.length);
  const denomLen = Math.max(targetLen, spokenChars.length);
  const recall = effectiveHits / targetLen;
  const precision = effectiveHits / denomLen;
  let score =
    precision + recall > 0
      ? Math.round(((2 * precision * recall) / (precision + recall)) * 100)
      : 0;

  // Prevent a single-character partial hit on a 2+ character word (e.g. 学校 or 高 for 学生/高兴)
  // from sneaking past the 50% passing threshold without matching the remaining character or a homophone.
  if (
    targetChars.length >= 2 &&
    exactHits + homophoneHits < targetChars.length &&
    effectiveHits <= targetChars.length * 0.5
  ) {
    score = Math.min(45, score);
  }

  score = Math.max(0, Math.min(95, score));

  if (score >= 50) {
    return {
      score,
      matchedText: cleanTranscript,
      feedback:
        homophoneHits > 0 && exactHits < targetChars.length
          ? `Close pronunciation ("${cleanTranscript}")! Watch the tones on ${targetWord.pinyin}.`
          : `Good pronunciation! Matched ${exactHits}/${targetChars.length} character(s) of ${targetWord.hanzi}.`
    };
  }

  return {
    score,
    matchedText: cleanTranscript,
    feedback: `Heard "${cleanTranscript}". Listen to ${targetWord.hanzi} (${targetWord.pinyin}) and try again!`
  };
}

function hasRealMultiWordExample(normWord) {
  const norm = normWord?.hanzi ? normWord : normalizeWordEntry(normWord || {});
  const rawHanzi = String(
    norm.example?.includes('—')
      ? norm.example.split('—')[0].trim()
      : norm.exampleHanzi || ''
  ).trim();
  const cleanSentence = rawHanzi.replace(/[，。！？、；：“”‘’!?,.\s]/g, '');
  const cleanTarget = String(norm.hanzi || '').replace(/[\s\p{P}]/gu, '');
  return Boolean(
    cleanSentence &&
      cleanTarget &&
      cleanSentence !== cleanTarget &&
      cleanSentence.length > cleanTarget.length
  );
}

export function extractPrimaryMeaning(rawMeaning = '') {
  const str = String(rawMeaning || '').trim();
  if (!str) return '';

  let depth = 0;
  let start = 0;
  let selected = '';

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(' || ch === '（' || ch === '[') {
      depth += 1;
    } else if (ch === ')' || ch === '）' || ch === ']') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && (ch === ';' || ch === '/')) {
      const seg = str.slice(start, i).trim();
      if (seg) {
        selected = seg;
        break;
      }
      start = i + 1;
    }
  }

  if (!selected) {
    selected = str.slice(start).trim();
  }
  if (!selected) return '';

  // Unbalanced parenthesis safeguard (handles upstream truncated glosses like "you (polite" or "you (")
  const openStack = [];
  for (let i = 0; i < selected.length; i++) {
    const ch = selected[i];
    if (ch === '(' || ch === '（' || ch === '[') {
      openStack.push({ ch, index: i });
    } else if (ch === ')' || ch === '）' || ch === ']') {
      if (openStack.length > 0) openStack.pop();
    }
  }

  if (openStack.length > 0) {
    const closeFor = { '(': ')', '（': '）', '[': ']' };
    let fixed = selected;
    // Strip dangling empty openers at the end (e.g. "you (")
    while (openStack.length > 0) {
      const top = openStack[openStack.length - 1];
      const inner = fixed.slice(top.index + 1).trim();
      if (!inner) {
        fixed = fixed.slice(0, top.index).trim();
        openStack.pop();
      } else {
        break;
      }
    }
    // Append missing closing delimiters for readable text inside unclosed parens
    for (let i = openStack.length - 1; i >= 0; i--) {
      fixed += closeFor[openStack[i].ch] || ')';
    }
    selected = fixed.trim();
  }

  return selected;
}

/**
 * Standard unbiased Fisher-Yates shuffle returning a new array copy.
 * @template T
 * @param {T[]} [arr]
 * @returns {T[]}
 */
export function fisherYatesShuffle(arr = []) {
  if (!Array.isArray(arr) || arr.length <= 1) return Array.isArray(arr) ? [...arr] : [];
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Selects pedagogical distractors prioritizing the current active lesson (Tier 1A),
 * with controlled sporadic past-lesson spiral review (Tier 1B) and recency avoidance.
 *
 * @param {any} targetWord
 * @param {number} [count]
 * @param {{
 *   currentLessonWords?: any[],
 *   pastLessonWords?: any[],
 *   discoveredWords?: any[],
 *   lessonWords?: any[],
 *   sameCourseWords?: any[],
 *   sameHskBandWords?: any[],
 *   unlockedWords?: any[],
 *   excludeRecentlyUsedHanzi?: Set<string> | string[] | null,
 *   seed?: number,
 *   randomize?: boolean
 * }} [options]
 */
export function selectPedagogicalDistractors(
  targetWord,
  count = 3,
  {
    currentLessonWords = [],
    pastLessonWords = [],
    discoveredWords = [],
    lessonWords = [],
    sameCourseWords = [],
    sameHskBandWords = [],
    unlockedWords = [],
    excludeRecentlyUsedHanzi = null,
    seed = 0,
    randomize = true
  } = {}
) {
  const safeCount = Math.max(0, Math.floor(Number(count) || 0));
  if (safeCount === 0) return [];

  const normTarget = normalizeWordEntry(targetWord || UNIT_1_WORDS[0], 0);
  const targetHanzi = String(normTarget?.hanzi || '').trim();
  const targetPrimaryMeaning = extractPrimaryMeaning(
    normTarget?.meaning || normTarget?.english || ''
  ).toLowerCase();

  const recentSet = new Set();
  if (excludeRecentlyUsedHanzi instanceof Set) {
    excludeRecentlyUsedHanzi.forEach((h) => {
      const clean = String(h || '').trim();
      if (clean) recentSet.add(clean);
    });
  } else if (Array.isArray(excludeRecentlyUsedHanzi)) {
    excludeRecentlyUsedHanzi.forEach((h) => {
      const clean = String(h || '').trim();
      if (clean) recentSet.add(clean);
    });
  }

  const usedHanzi = new Set(targetHanzi ? [targetHanzi] : []);
  const usedPrimaryMeanings = new Set(targetPrimaryMeaning ? [targetPrimaryMeaning] : []);
  const picked = [];

  const orderTierGroup = (group, tierOffset) => {
    if (group.length <= 1) return group;
    if (randomize) {
      return fisherYatesShuffle(group);
    }
    const shift = Math.abs(Math.floor((Number(seed) || 0) * 3 + tierOffset)) % group.length;
    if (shift === 0) return group;
    return group.map((_, idx) => group[(idx + shift) % group.length]);
  };

  const collectFromTier = (rawList, tierOffset = 0, maxFromThisTier = Infinity) => {
    if (picked.length >= safeCount || !Array.isArray(rawList) || rawList.length === 0) return;
    const remainingBudget = Math.min(safeCount - picked.length, maxFromThisTier);
    if (remainingBudget <= 0) return;

    const freshCandidates = [];
    const recentCandidates = [];
    const tierSeenHanzi = new Set();
    for (let i = 0; i < rawList.length; i++) {
      const raw = rawList[i];
      if (!raw) continue;
      const cand = normalizeWordEntry(raw, i);
      const h = String(cand?.hanzi || '').trim();
      if (!h || usedHanzi.has(h) || tierSeenHanzi.has(h)) continue;
      const primaryMeaning = extractPrimaryMeaning(cand.meaning || cand.english || '').toLowerCase();
      if (primaryMeaning && usedPrimaryMeanings.has(primaryMeaning)) continue;
      tierSeenHanzi.add(h);
      const item = { cand, h, primaryMeaning };
      if (recentSet.has(h)) {
        recentCandidates.push(item);
      } else {
        freshCandidates.push(item);
      }
    }

    if (freshCandidates.length === 0 && recentCandidates.length === 0) return;

    const ordered = [
      ...orderTierGroup(freshCandidates, tierOffset),
      ...orderTierGroup(recentCandidates, tierOffset + 7)
    ];

    let added = 0;
    for (let i = 0; i < ordered.length && picked.length < safeCount && added < remainingBudget; i++) {
      const { cand, h, primaryMeaning } = ordered[i];
      if (usedHanzi.has(h)) continue;
      if (primaryMeaning && usedPrimaryMeanings.has(primaryMeaning)) continue;
      usedHanzi.add(h);
      if (primaryMeaning) usedPrimaryMeanings.add(primaryMeaning);
      picked.push(cand);
      added += 1;
    }
  };

  // Build active HSK band Hanzi set so discoveredWords stay strictly within the active HSK band
  const activeBandHanziSet = new Set();
  const registerBandHanzi = (arr) => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length; i++) {
      const h = String(arr[i]?.hanzi || arr[i]?.simplified || '').trim();
      if (h) activeBandHanziSet.add(h);
    }
  };
  registerBandHanzi(sameHskBandWords);
  registerBandHanzi(sameCourseWords);
  registerBandHanzi(lessonWords);
  registerBandHanzi(currentLessonWords);
  registerBandHanzi(pastLessonWords);

  const discoveredInBand =
    Array.isArray(discoveredWords) && discoveredWords.length > 0
      ? activeBandHanziSet.size > 0
        ? discoveredWords.filter((w) => {
            const h = String(w?.hanzi || w?.simplified || '').trim();
            return Boolean(h && activeBandHanziSet.has(h));
          })
        : discoveredWords
      : [];

  const safeCurrentLesson = Array.isArray(currentLessonWords) ? currentLessonWords : [];
  const safePastLesson = Array.isArray(pastLessonWords) ? pastLessonWords : [];
  const safeLessonWords = Array.isArray(lessonWords) ? lessonWords : [];

  const currentLessonHanziSet = new Set(
    safeCurrentLesson.map((w) => String(w?.hanzi || w?.simplified || '').trim()).filter(Boolean)
  );
  const pastSpiralPool = [
    ...safePastLesson,
    ...discoveredInBand.filter((w) => {
      const h = String(w?.hanzi || w?.simplified || '').trim();
      return Boolean(h && !currentLessonHanziSet.has(h));
    })
  ];

  if (safeCurrentLesson.length > 0) {
    const hasPastCandidates = pastSpiralPool.some((w) => {
      const h = String(w?.hanzi || w?.simplified || '').trim();
      return Boolean(h && h !== targetHanzi);
    });
    const reserveOneSporadicPastSlot =
      safeCount >= 3 && hasPastCandidates && Math.random() < 0.3;

    if (reserveOneSporadicPastSlot) {
      // Tier 1A: Fill 2 slots from current active lesson first
      collectFromTier(safeCurrentLesson, 0, safeCount - 1);
      // Tier 1B: Reserve at most 1 sporadic slot for a past-lesson distractor
      collectFromTier(pastSpiralPool, 1, 1);
      // Top up from current lesson if past slot could not be filled, then past spiral fallback
      collectFromTier(safeCurrentLesson, 0);
      collectFromTier(pastSpiralPool, 1);
    } else {
      // Tier 1A: Current active lesson priority
      collectFromTier(safeCurrentLesson, 0);
      // Tier 1B: Past lessons spiral & small-group fallback (e.g. 3-word Group 1)
      collectFromTier(pastSpiralPool, 1);
    }
    if (picked.length < safeCount && safeLessonWords.length > 0) {
      collectFromTier(safeLessonWords, 2);
    }
  } else {
    // Legacy callers without explicit currentLessonWords: prioritize lessonWords, then past/discovered
    collectFromTier(safeLessonWords, 0);
    collectFromTier(pastSpiralPool, 1);
    collectFromTier(discoveredInBand, 2);
  }

  // Tier 2 (Same Course / Same HSK Band Familiarization — last-resort fallback)
  collectFromTier(sameCourseWords, 3);
  collectFromTier(sameHskBandWords, 4);

  // Tier 3 (Safe Fallback): unlockedWords
  collectFromTier(unlockedWords, 5);

  // Relax primaryMeaning collision across caller's own pools before ever touching global fallbacks
  // so FALLBACK_CLOZE_DISTRACTORS / UNIT_1_WORDS are never injected when >= 4 unique caller words exist.
  if (picked.length < safeCount) {
    const callerPools = [
      ...safeCurrentLesson,
      ...safePastLesson,
      ...discoveredInBand,
      ...safeLessonWords,
      ...(Array.isArray(sameCourseWords) ? sameCourseWords : []),
      ...(Array.isArray(sameHskBandWords) ? sameHskBandWords : []),
      ...(Array.isArray(unlockedWords) ? unlockedWords : [])
    ];
    for (let i = 0; i < callerPools.length && picked.length < safeCount; i++) {
      const raw = callerPools[i];
      if (!raw) continue;
      const cand = normalizeWordEntry(raw, i);
      const h = String(cand?.hanzi || '').trim();
      if (!h || usedHanzi.has(h)) continue;
      usedHanzi.add(h);
      picked.push(cand);
    }
  }

  // Last-resort fallback ONLY when fewer than 4 unique words exist in the caller's pool
  if (picked.length < safeCount) {
    collectFromTier(FALLBACK_CLOZE_DISTRACTORS, 6);
  }
  if (picked.length < safeCount) {
    collectFromTier(UNIT_1_WORDS, 7);
  }

  return picked.slice(0, safeCount);
}


const SENTENCE_BUILDER_BASE_FUNCTION_WORDS = [
  '我',
  '你',
  '他',
  '她',
  '的',
  '了',
  '吗',
  '呢',
  '吧',
  '不',
  '很',
  '是',
  '在',
  '有',
  '也',
  '都',
  '这',
  '那'
];

export function collectionHas(col, key) {
  if (!col || key === undefined || key === null) return false;
  if (col instanceof Set || col instanceof Map) {
    return col.has(key);
  }
  if (Array.isArray(col)) {
    return col.includes(key);
  }
  if (typeof col === 'object') {
    return Object.prototype.hasOwnProperty.call(col, key);
  }
  return false;
}

export function collectionGet(col, key) {
  if (!col || key === undefined || key === null) return undefined;
  if (col instanceof Map) {
    return col.get(key);
  }
  if (typeof col === 'object' && !Array.isArray(col) && !(col instanceof Set)) {
    return Object.prototype.hasOwnProperty.call(col, key) ? col[key] : undefined;
  }
  return undefined;
}

export function segmentSentenceIntoRealWords(
  cleanSentence = '',
  targetHanzi = '',
  unlockedWords = []
) {
  const cleaned = String(cleanSentence || '').replace(/[，。！？、；：“”‘’!?,.\s]/g, '');
  if (!cleaned) return [];

  const cleanTarget = String(targetHanzi || '').replace(/[，。！？、；：“”‘’!?,.\s]/g, '');
  const targetChars = Array.from(cleanTarget);
  const chars = Array.from(cleaned);

  // Build local fast lookup Set (targetHanzi + unlockedWords + UNIT_1_WORDS + KNOWN_CHARACTER_INFO)
  // and pair with O(1) lookup against getMasterLexiconMap() (plain object {}) without cloning it
  const localDictSet = new Set();
  if (cleanTarget) localDictSet.add(cleanTarget);

  if (Array.isArray(unlockedWords)) {
    for (let i = 0; i < unlockedWords.length; i++) {
      const entry = unlockedWords[i];
      const h =
        typeof entry === 'string'
          ? entry.trim()
          : String(entry?.hanzi || entry?.simplified || '').trim();
      if (h) localDictSet.add(h);
    }
  }

  for (let i = 0; i < UNIT_1_WORDS.length; i++) {
    if (UNIT_1_WORDS[i]?.hanzi) localDictSet.add(UNIT_1_WORDS[i].hanzi);
  }
  Object.keys(KNOWN_CHARACTER_INFO || {}).forEach((ch) => {
    if (ch) localDictSet.add(ch);
  });

  const masterLexiconMap =
    typeof getMasterLexiconMap === 'function' ? getMasterLexiconMap() : null;

  const isKnownDictWord = (candidate) =>
    localDictSet.has(candidate) ||
    collectionHas(masterLexiconMap, candidate);

  const tokens = [];
  let cursor = 0;

  while (cursor < chars.length) {
    // Always preserve targetHanzi intact when encountered at cursor
    if (
      targetChars.length > 0 &&
      cursor + targetChars.length <= chars.length &&
      chars.slice(cursor, cursor + targetChars.length).join('') === cleanTarget
    ) {
      tokens.push(cleanTarget);
      cursor += targetChars.length;
      continue;
    }

    // Forward Maximum Matching (FMM): check word lengths 4 -> 3 -> 2
    let matchedWord = null;
    const maxLen = Math.min(4, chars.length - cursor);

    // Find next occurrence of targetHanzi (if multi-char) so we don't slice into it
    let nextTargetStart = -1;
    if (targetChars.length >= 2) {
      for (let pos = cursor + 1; pos <= chars.length - targetChars.length; pos++) {
        if (chars.slice(pos, pos + targetChars.length).join('') === cleanTarget) {
          nextTargetStart = pos;
          break;
        }
      }
    }

    const boundedMaxLen =
      nextTargetStart > cursor ? Math.min(maxLen, nextTargetStart - cursor) : maxLen;

    for (let len = boundedMaxLen; len >= 2; len--) {
      const candidate = chars.slice(cursor, cursor + len).join('');
      if (isKnownDictWord(candidate)) {
        matchedWord = candidate;
        break;
      }
    }

    if (matchedWord) {
      tokens.push(matchedWord);
      cursor += Array.from(matchedWord).length;
    } else {
      // Unrecognized character falls back to a clean 1-char token (never glued onto adjacent words)
      tokens.push(chars[cursor]);
      cursor += 1;
    }
  }

  return tokens;
}

/**
 * @param {any} [word]
 * @param {any[]} [knownWordsPool]
 * @param {any} [prebuiltGenerativeSentence]
 * @param {{ recordRecency?: boolean }} [options]
 */
export function buildSentenceBuilderPuzzle(
  word = UNIT_1_WORDS[0],
  knownWordsPool = [],
  prebuiltGenerativeSentence = null,
  options = {}
) {
  const shouldRecordRecency = options?.recordRecency !== false;
  const norm = normalizeWordEntry(word);
  const safePool = Array.isArray(knownWordsPool) ? knownWordsPool : [];
  const hasPool = safePool.length > 0;

  const stripSentPunct = (str = '') =>
    String(str || '').replace(/[，。！？、；：“”‘’!?,.\s]/g, '');

  const extractCleanTokens = (rawTokens) => {
    if (!Array.isArray(rawTokens)) return [];
    return rawTokens
      .map((t) => {
        const rawText = typeof t === 'string' ? t : t?.hanzi || t?.text || '';
        return stripSentPunct(rawText);
      })
      .filter(Boolean);
  };

  // Build knownSet strictly from target word + knownWordsPool (no unstudied function-word injection)
  const knownSet = new Set();
  const poolPinyinMap = new Map();
  if (norm.hanzi) {
    knownSet.add(norm.hanzi);
    if (norm.pinyin) poolPinyinMap.set(norm.hanzi, norm.pinyin);
  }
  for (let i = 0; i < safePool.length; i++) {
    const entry = safePool[i];
    const h =
      typeof entry === 'string'
        ? entry.trim()
        : String(entry?.hanzi || entry?.simplified || '').trim();
    if (h) {
      knownSet.add(h);
      if (typeof entry === 'object' && entry?.pinyin && !poolPinyinMap.has(h)) {
        poolPinyinMap.set(h, entry.pinyin);
      }
    }
  }

  let rawHanzi = '';
  let cleanSentence = '';
  let englishTranslation = norm.exampleEnglish || norm.meaning;
  let pinyinHint = norm.examplePinyin || norm.pinyin;
  let tokens = [];
  let isFallbackSimple = false;
  const genTokenPinyinMap = new Map();

  // Candidate A: Prebuilt generative i+0 sentence
  let genCandidate = null;
  if (prebuiltGenerativeSentence && Array.isArray(prebuiltGenerativeSentence.tokens)) {
    const genTokens = extractCleanTokens(prebuiltGenerativeSentence.tokens);
    if (genTokens.length >= 2) {
      const genHanzi = String(prebuiltGenerativeSentence.hanzi || genTokens.join('')).trim();
      genCandidate = {
        tokens: genTokens,
        rawHanzi: genHanzi,
        cleanSentence: stripSentPunct(genHanzi),
        pinyinHint: String(prebuiltGenerativeSentence.pinyin || norm.pinyin || '').trim(),
        englishTranslation: String(
          prebuiltGenerativeSentence.english || norm.meaning || norm.english || ''
        ).trim(),
        rawTokenObjs: prebuiltGenerativeSentence.tokens,
        isFresh: !isRecentlyShownSentence(genHanzi)
      };
    }
  }

  // Candidate B: i+0 Corpus Mining for target word (limit: 8 so fresh sentences surface cleanly)
  let corpusCandidate = null;
  if (hasPool) {
    try {
      const corpusMatches = mineCorpusSentences(safePool, {
        mode: 'i0_only',
        targetWord: norm,
        limit: 8
      });
      if (Array.isArray(corpusMatches) && corpusMatches.length > 0) {
        const validMatches = corpusMatches.filter((m) => {
          const cTokens = extractCleanTokens(m?.tokens);
          if (cTokens.length < 2) return false;
          return Boolean(
            m?.matchedTarget ||
              (norm.hanzi &&
                (cTokens.includes(norm.hanzi) ||
                  String(m?.hanzi || '').includes(norm.hanzi)))
          );
        });
        if (validMatches.length > 0) {
          const freshMatches = validMatches.filter((m) => !isRecentlyShownSentence(m.hanzi));
          const chosenMatch =
            freshMatches.length > 0
              ? freshMatches[Math.floor(Math.random() * freshMatches.length)]
              : validMatches[Math.floor(Math.random() * validMatches.length)];
          const cTokens = extractCleanTokens(chosenMatch.tokens);
          const cHanzi = String(chosenMatch.hanzi || cTokens.join('')).trim();
          corpusCandidate = {
            tokens: cTokens,
            rawHanzi: cHanzi,
            cleanSentence: stripSentPunct(cHanzi),
            pinyinHint: String(chosenMatch.pinyin || norm.pinyin || '').trim(),
            englishTranslation: String(
              chosenMatch.english || norm.meaning || norm.english || ''
            ).trim(),
            isFresh: freshMatches.length > 0
          };
        }
      }
    } catch (err) {
      console.warn('[buildSentenceBuilderPuzzle] i+0 corpus mining failed:', err);
    }
  }

  // Alternate ~50/50 when both a valid prebuilt generative sentence and a fresh i+0 corpus sentence exist
  let chosenSource = null;
  if (genCandidate && corpusCandidate) {
    if (corpusCandidate.isFresh && !genCandidate.isFresh) {
      chosenSource = corpusCandidate;
    } else if (genCandidate.isFresh && !corpusCandidate.isFresh) {
      chosenSource = genCandidate;
    } else {
      chosenSource = Math.random() < 0.5 ? genCandidate : corpusCandidate;
    }
  } else if (genCandidate) {
    chosenSource = genCandidate;
  } else if (corpusCandidate) {
    chosenSource = corpusCandidate;
  }

  if (chosenSource) {
    if (Array.isArray(chosenSource.rawTokenObjs)) {
      chosenSource.rawTokenObjs.forEach((tok) => {
        if (tok && typeof tok === 'object') {
          const k = stripSentPunct(tok.hanzi || tok.text || '');
          if (k && tok.pinyin && !genTokenPinyinMap.has(k)) {
            genTokenPinyinMap.set(k, tok.pinyin);
          }
        }
      });
    }
    tokens = chosenSource.tokens;
    rawHanzi = chosenSource.rawHanzi;
    cleanSentence = chosenSource.cleanSentence;
    pinyinHint = chosenSource.pinyinHint;
    englishTranslation = chosenSource.englishTranslation;
  }

  // Priority 3: Verified Comprehensible Example segmented with real-word FMM
  if (tokens.length < 2 && hasRealMultiWordExample(norm)) {
    const candidateRaw = String(
      norm.example?.includes('—')
        ? norm.example.split('—')[0].trim()
        : norm.exampleHanzi || ''
    ).trim();
    const candidateClean = stripSentPunct(candidateRaw);
    const segTokens = segmentSentenceIntoRealWords(candidateClean, norm.hanzi, safePool);

    let isComprehensible = segTokens.length >= 2;
    if (isComprehensible && hasPool) {
      const cjkTokens = segTokens.filter((t) => /[\u4e00-\u9fff]/.test(t));
      if (cjkTokens.length === 0) {
        isComprehensible = false;
      } else {
        let knownCount = 0;
        for (let i = 0; i < cjkTokens.length; i++) {
          if (knownSet.has(cjkTokens[i])) knownCount += 1;
        }
        const unknownCount = cjkTokens.length - knownCount;
        isComprehensible = unknownCount === 0;
      }
    }

    if (isComprehensible) {
      rawHanzi = candidateRaw;
      cleanSentence = candidateClean;
      tokens = segTokens;
      englishTranslation = norm.exampleEnglish || norm.meaning;
      pinyinHint = norm.examplePinyin || norm.pinyin;
    }
  }

  // Never synthesize placeholder sentences ("我学习..." / "这是...") — return null when no real sentence exists
  if (tokens.length < 2) {
    return null;
  }

  if (shouldRecordRecency && rawHanzi) {
    recordRecentlyShownSentence(rawHanzi);
  }

  const masterLexiconMap =
    typeof getMasterLexiconMap === 'function' ? getMasterLexiconMap() : null;

  const deriveTilePinyin = (tileText) => {
    if (genTokenPinyinMap.has(tileText)) return genTokenPinyinMap.get(tileText);
    if (tileText === norm.hanzi) return norm.pinyin;
    if (poolPinyinMap.has(tileText)) return poolPinyinMap.get(tileText);
    const matchWord = UNIT_1_WORDS.find((u) => u.hanzi === tileText);
    if (matchWord?.pinyin) return matchWord.pinyin;
    const lexEntry = collectionGet(masterLexiconMap, tileText);
    if (lexEntry?.pinyin) return lexEntry.pinyin;
    const charPinyins = Array.from(tileText)
      .map(
        (ch) =>
          KNOWN_CHARACTER_INFO[ch]?.pinyin ||
          collectionGet(masterLexiconMap, ch)?.pinyin ||
          ''
      )
      .filter(Boolean);
    if (charPinyins.length === Array.from(tileText).length) {
      return charPinyins.join(' ');
    }
    return '';
  };

  const baseTiles = tokens.map((text, idx) => ({
    tileId: `tile_${idx}_${text}`,
    text,
    pinyin: deriveTilePinyin(text),
    correctIndex: idx
  }));

  const shuffledTiles = [...baseTiles];
  const hasDistinctTokens = new Set(tokens).size > 1;
  if (shuffledTiles.length > 1 && hasDistinctTokens) {
    const matchesCorrectOrder = (arr) =>
      arr.every((tile, idx) => tile.text === tokens[idx]);

    for (let attempt = 0; attempt < 8; attempt++) {
      for (let i = shuffledTiles.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = shuffledTiles[i];
        shuffledTiles[i] = shuffledTiles[j];
        shuffledTiles[j] = tmp;
      }
      if (!matchesCorrectOrder(shuffledTiles)) break;
    }

    if (matchesCorrectOrder(shuffledTiles)) {
      const firstDiffIdx = shuffledTiles.findIndex((t) => t.text !== tokens[0]);
      if (firstDiffIdx > 0) {
        const tmp = shuffledTiles[0];
        shuffledTiles[0] = shuffledTiles[firstDiffIdx];
        shuffledTiles[firstDiffIdx] = tmp;
      } else {
        const first = shuffledTiles.shift();
        shuffledTiles.push(first);
      }
    }
  }

  return {
    targetHanziSentence: rawHanzi,
    cleanSentence,
    englishTranslation,
    pinyinHint,
    correctTokens: tokens,
    shuffledTiles,
    isFallbackSimple
  };
}

// ============================================================================
// FILL-IN-THE-BLANK (选词填空 CLOZE) & TONE SANDHI EAR DRILL (声调辨析) HELPERS
// ============================================================================
export const FALLBACK_CLOZE_DISTRACTORS = [
  ...UNIT_1_WORDS,
  normalizeWordEntry({
    id: 'cloze_pengyou',
    hanzi: '朋友',
    pinyin: 'péngyou',
    pinyinNum: 'peng2 you5',
    meaning: 'friend / companion',
    example: '他是我的好朋友。 — He is my good friend.'
  }),
  normalizeWordEntry({
    id: 'cloze_xuexi',
    hanzi: '学习',
    pinyin: 'xuéxí',
    pinyinNum: 'xue2 xi2',
    meaning: 'to study / to learn',
    example: '我每天学习中文。 — I study Chinese every day.'
  })
];

export const SUPPLEMENTAL_BLITZ_WORDS = [
  ...UNIT_1_WORDS,
  normalizeWordEntry({
    id: 'blitz_pengyou',
    hanzi: '朋友',
    pinyin: 'péngyou',
    meaning: 'Friend / Companion'
  })
];

/**
 * @param {any} [targetWord]
 * @param {any[]} [lessonPool]
 * @param {number} [seed]
 * @param {number} [nodeLevel]
 * @param {any} [distractorContext]
 */
export function buildClozeExerciseData(
  targetWord = UNIT_1_WORDS[0],
  lessonPool = UNIT_1_WORDS,
  seed = 0,
  nodeLevel = 0,
  distractorContext = null
) {
  const cleanNodeLevel = Math.max(0, Math.floor(Number(nodeLevel) || 0));
  const normTarget = normalizeWordEntry(targetWord, seed);

  const ctxObj = Array.isArray(distractorContext)
    ? { sameCourseWords: distractorContext }
    : distractorContext && typeof distractorContext === 'object'
    ? distractorContext
    : {};

  // Build deduplicated studiedPool from discoveredWords, unlockedWords, and lessonPool
  const studiedPoolMap = new Map();
  const registerStudiedWord = (entry, idx) => {
    if (!entry) return;
    const nw =
      typeof entry === 'string'
        ? normalizeWordEntry({ hanzi: entry }, idx)
        : normalizeWordEntry(entry, idx);
    if (nw.hanzi && !studiedPoolMap.has(nw.hanzi)) {
      studiedPoolMap.set(nw.hanzi, nw);
    }
  };
  if (Array.isArray(ctxObj.discoveredWords)) ctxObj.discoveredWords.forEach(registerStudiedWord);
  if (Array.isArray(ctxObj.unlockedWords)) ctxObj.unlockedWords.forEach(registerStudiedWord);
  if (Array.isArray(lessonPool)) lessonPool.forEach(registerStudiedWord);
  const studiedPool = Array.from(studiedPoolMap.values());

  let mandarinPart = '';
  let englishPart = '';
  let pinyinPart = '';

  // Priority 1: Mine a real strictly i+0 corpus sentence containing normTarget.hanzi (preferring unseen sentences)
  if (studiedPool.length > 0 && normTarget.hanzi) {
    try {
      const corpusMatches = mineCorpusSentences(studiedPool, {
        mode: 'i0_only',
        targetWord: normTarget,
        limit: 8
      });
      if (Array.isArray(corpusMatches) && corpusMatches.length > 0) {
        const validMatches = corpusMatches.filter((m) => {
          const h = String(m?.hanzi || '').trim();
          const cleanLen = h.replace(/[，。！？、；：“”‘’!?,.\s]/g, '').length;
          return Boolean(h && h.includes(normTarget.hanzi) && cleanLen > normTarget.hanzi.length);
        });
        if (validMatches.length > 0) {
          const freshMatches = validMatches.filter((m) => !isRecentlyShownSentence(m.hanzi));
          const targetMatch =
            freshMatches.length > 0
              ? freshMatches[Math.floor(Math.random() * freshMatches.length)]
              : validMatches[Math.floor(Math.random() * validMatches.length)];
          mandarinPart = String(targetMatch.hanzi || '').trim();
          englishPart = String(
            targetMatch.english || normTarget.meaning || normTarget.english || ''
          ).trim();
          pinyinPart = String(targetMatch.pinyin || normTarget.pinyin || '').trim();
        }
      }
    } catch (err) {
      console.warn('[buildClozeExerciseData] i+0 corpus mining failed:', err);
    }
  }

  // Priority 2: Use normTarget's own textbook example ONLY when it is a real multi-word sentence
  // containing normTarget.hanzi and every CJK character is readable against studiedPool
  if (!mandarinPart && hasRealMultiWordExample(normTarget)) {
    const rawExample = String(normTarget.example || '').trim();
    const candidateMandarin = rawExample.includes('—')
      ? rawExample.split('—')[0].trim()
      : String(normTarget.exampleHanzi || '').trim();

    if (candidateMandarin && candidateMandarin.includes(normTarget.hanzi)) {
      let isReadable = true;
      if (studiedPool.length > 0) {
        const allowedChars = new Set();
        for (const ch of Array.from(normTarget.hanzi)) {
          if (/[\u4e00-\u9fff]/.test(ch)) allowedChars.add(ch);
        }
        for (let i = 0; i < studiedPool.length; i++) {
          const h = String(studiedPool[i]?.hanzi || '');
          for (const ch of Array.from(h)) {
            if (/[\u4e00-\u9fff]/.test(ch)) allowedChars.add(ch);
          }
        }
        const sentenceCjkChars = Array.from(candidateMandarin).filter((ch) =>
          /[\u4e00-\u9fff]/.test(ch)
        );
        isReadable =
          sentenceCjkChars.length > 0 && sentenceCjkChars.every((ch) => allowedChars.has(ch));
      }

      if (isReadable) {
        mandarinPart = candidateMandarin;
        englishPart = rawExample.includes('—')
          ? rawExample.split('—').slice(1).join(' — ').trim()
          : normTarget.exampleEnglish || normTarget.meaning;
        pinyinPart = normTarget.examplePinyin || normTarget.pinyin;
      }
    }
  }

  // Never synthesize placeholder sentences ("这是..." / "我学习...") — return null if no real sentence exists
  if (!mandarinPart || !mandarinPart.includes(normTarget.hanzi)) {
    return null;
  }

  if (ctxObj.recordRecency !== false) {
    recordRecentlyShownSentence(mandarinPart);
  }

  const blankSentence = mandarinPart.replace(normTarget.hanzi, '[ ___ ]');

  const distractors = selectPedagogicalDistractors(normTarget, 3, {
    currentLessonWords: ctxObj.currentLessonWords || [],
    pastLessonWords: ctxObj.pastLessonWords || [],
    discoveredWords: ctxObj.discoveredWords || [],
    lessonWords: [
      ...(Array.isArray(lessonPool) ? lessonPool : []),
      ...(Array.isArray(ctxObj.lessonWords) ? ctxObj.lessonWords : [])
    ],
    sameCourseWords: ctxObj.sameCourseWords || [],
    sameHskBandWords: ctxObj.sameHskBandWords || [],
    unlockedWords: ctxObj.unlockedWords || [],
    excludeRecentlyUsedHanzi: ctxObj.excludeRecentlyUsedHanzi || null,
    seed: (Number(seed) || 0) + cleanNodeLevel * 3,
    randomize: true
  });

  const rawOptions = [
    {
      id: `cloze_opt_correct_${normTarget.hanzi}`,
      hanzi: normTarget.hanzi,
      pinyin: normTarget.pinyin,
      meaning: extractPrimaryMeaning(normTarget.meaning || normTarget.english || ''),
      isCorrect: true
    },
    ...distractors.slice(0, 3).map((d, idx) => ({
      id: `cloze_opt_d_${idx}_${d.hanzi}`,
      hanzi: d.hanzi,
      pinyin: d.pinyin,
      meaning: extractPrimaryMeaning(d.meaning || d.english || ''),
      isCorrect: false
    }))
  ];

  const options = fisherYatesShuffle(rawOptions);
  if (cleanNodeLevel > 0 && options.length > 1) {
    const extraShift = cleanNodeLevel % options.length;
    if (extraShift > 0) {
      const rotated = options.map((_, idx) => options[(idx + extraShift) % options.length]);
      options.splice(0, options.length, ...rotated);
    }
  }

  return {
    mandarinSentence: mandarinPart,
    blankSentence,
    englishSentence: englishPart,
    pinyinSentence: pinyinPart,
    targetWord: normTarget,
    options
  };
}

export const MIN_REAL_SENTENCES_FOR_CONTEXT_MODES = 4;

/**
 * Returns words from `wordsPool` for which `buildSentenceBuilderPuzzle` yields a real non-null puzzle.
 * @param {any[]} [wordsPool]
 * @param {any[] | null} [knownPool]
 * @returns {any[]}
 */
export function filterWordsWithRealSentenceBuilder(wordsPool = [], knownPool = null) {
  if (!Array.isArray(wordsPool) || wordsPool.length === 0) return [];
  const referencePool = Array.isArray(knownPool) && knownPool.length > 0 ? knownPool : wordsPool;
  return wordsPool.filter((w) => {
    if (!w) return false;
    try {
      return buildSentenceBuilderPuzzle(w, referencePool, null, { recordRecency: false }) !== null;
    } catch {
      return false;
    }
  });
}

/**
 * Returns words from `wordsPool` for which `buildClozeExerciseData` yields a real non-null cloze item.
 * @param {any[]} [wordsPool]
 * @param {any} [distractorContext]
 * @returns {any[]}
 */
export function filterWordsWithRealCloze(wordsPool = [], distractorContext = null) {
  if (!Array.isArray(wordsPool) || wordsPool.length === 0) return [];
  const probeContext =
    distractorContext && typeof distractorContext === 'object' && !Array.isArray(distractorContext)
      ? { ...distractorContext, recordRecency: false }
      : { sameCourseWords: Array.isArray(distractorContext) ? distractorContext : [], recordRecency: false };
  return wordsPool.filter((w) => {
    if (!w) return false;
    try {
      return buildClozeExerciseData(w, wordsPool, 0, 0, probeContext) !== null;
    } catch {
      return false;
    }
  });
}

export function formatToneName(t) {
  if (t === 1) return '1st';
  if (t === 2) return '2nd';
  if (t === 3) return '3rd';
  if (t === 4) return '4th';
  return 'Neutral';
}

export function deriveWordTonePattern(word = UNIT_1_WORDS[0]) {
  const norm = normalizeWordEntry(word);
  const cleanPinyin = stripEmbeddedNonCjkTokens(norm.pinyin || '', norm.hanzi || '');
  const cleanPinyinNum = stripEmbeddedNonCjkTokens(norm.pinyinNum || '', norm.hanzi || '');

  const hasExplicitTone = (str = '') => {
    const s = String(str || '').trim();
    if (!s) return false;
    for (const ch of s) {
      const lower = ch.toLowerCase();
      if (TONE_VOWEL_MAP[lower] && TONE_VOWEL_MAP[lower].tone !== 5) {
        return true;
      }
    }
    return segmentMandarinPinyin(s).some((tok) => /([1-5])r?$/i.test(tok));
  };

  const pinyinHasCjk = /[\u4e00-\u9fff]/.test(cleanPinyin);
  const useDisplayPinyin =
    Boolean(cleanPinyin) &&
    !pinyinHasCjk &&
    (hasExplicitTone(cleanPinyin) || !hasExplicitTone(cleanPinyinNum));

  const chosenSource = useDisplayPinyin
    ? cleanPinyin
    : cleanPinyinNum || (!pinyinHasCjk ? cleanPinyin : '');

  const tokens = segmentMandarinPinyin(chosenSource);
  const tones = tokens.map((tok) => extractToneFromSyllableToken(tok));

  const syllables = parsePinyinSyllablesWithTones(chosenSource, norm.hanzi);
  const rawHanziChars = extractWritableCjkChars(norm.hanzi);
  // Align erhua trailing 儿 so hanziChars aligns with syllable indices (e.g. 一点儿 -> ['一', '点'])
  const alignedHanziChars =
    rawHanziChars.length > tones.length && rawHanziChars[rawHanziChars.length - 1] === '儿'
      ? rawHanziChars.slice(0, rawHanziChars.length - 1)
      : rawHanziChars;
  const hasHanzi = alignedHanziChars.length > 0;

  let has33Sandhi = false;
  let hasBuSandhi = false;
  let hasYiTo2Sandhi = false;
  let hasYiTo4Sandhi = false;
  let yiNextToneFor4 = null;
  let hasMiddleNeutralBu = false;

  const spokenTones = [...tones];
  const citationTones = [...tones];
  const cleanHanziStr = alignedHanziChars.join('');

  for (let i = 0; i < tones.length; i++) {
    const ch = alignedHanziChars[i] || '';
    const cleanSyl = stripToneMarks(syllables[i]?.syllable || tokens[i] || '');
    const isBuChar = hasHanzi ? ch === '不' : cleanSyl === 'bu';
    if (tones.length >= 3 && i > 0 && i < tones.length - 1 && isBuChar && tones[i] === 5) {
      hasMiddleNeutralBu = true;
    }
  }

  for (let i = 0; i < tones.length - 1; i++) {
    const ch = alignedHanziChars[i] || '';
    const prevCh = alignedHanziChars[i - 1] || '';
    const nextCh = alignedHanziChars[i + 1] || '';
    const cleanSyl = stripToneMarks(syllables[i]?.syllable || tokens[i] || '');
    const nextTone = tones[i + 1];

    const isBuChar = hasHanzi ? ch === '不' : cleanSyl === 'bu';
    // Exclude ordinal 第一 and calendar/date compounds (一月, 一号, 一日, 星期一) from 一 tone sandhi
    const isExemptDateOrOrdinalYi =
      ch === '一' &&
      (prevCh === '第' ||
        nextCh === '月' ||
        nextCh === '号' ||
        nextCh === '日' ||
        cleanHanziStr === '星期一' ||
        cleanHanziStr.endsWith('星期一'));
    const isYiChar = hasHanzi
      ? ch === '一' && !isExemptDateOrOrdinalYi
      : cleanSyl === 'yi';

    if (isBuChar && tones[i] !== 5 && nextTone === 4) {
      hasBuSandhi = true;
      spokenTones[i] = 2;
      citationTones[i] = 4;
    } else if (isYiChar && tones[i] !== 5 && nextTone === 4) {
      hasYiTo2Sandhi = true;
      spokenTones[i] = 2;
      citationTones[i] = 1;
    } else if (isYiChar && tones[i] !== 5 && (nextTone === 1 || nextTone === 2 || nextTone === 3)) {
      hasYiTo4Sandhi = true;
      yiNextToneFor4 = nextTone;
      spokenTones[i] = 4;
      citationTones[i] = 1;
    } else if (tones[i] === 3 && nextTone === 3) {
      has33Sandhi = true;
      spokenTones[i] = 2;
    }
  }

  const spokenLabelBase = spokenTones.map(formatToneName).join(' + ');
  let label = '';
  let detailNote = '';

  if (has33Sandhi && tones.length === 2 && !hasBuSandhi && !hasYiTo2Sandhi && !hasYiTo4Sandhi) {
    label = '2nd + 3rd (Sandhi from 3+3)';
    detailNote = '3rd + 3rd tone sandhi: first syllable rises like a 2nd tone (3+3 → 2+3).';
  } else if (has33Sandhi) {
    label = `${spokenLabelBase} (Sandhi from ${citationTones.join('+')})`;
    detailNote = 'Consecutive 3rd tones trigger 3+3 → 2+3 tone sandhi.';
  } else if (hasBuSandhi) {
    label = `${spokenLabelBase} (不 Sandhi: 4+4 → 2+4)`;
    detailNote = '不 (bù) shifts to 2nd tone (bú) before a 4th-tone syllable.';
  } else if (hasYiTo2Sandhi) {
    label = `${spokenLabelBase} (一 Sandhi: 1+4 → 2+4)`;
    detailNote = '一 (yī) shifts to 2nd tone (yí) before a 4th-tone syllable.';
  } else if (hasYiTo4Sandhi) {
    label = `${spokenLabelBase} (一 Sandhi: 1+${yiNextToneFor4} → 4+${yiNextToneFor4})`;
    detailNote = '一 (yī) shifts to 4th tone (yì) before a 1st-, 2nd-, or 3rd-tone syllable.';
  } else if (hasMiddleNeutralBu) {
    label = tones.map(formatToneName).join(' + ');
    detailNote =
      'In potential complements (V + 不 + C like 对不起) and A-not-A forms, 不 (bu) is pronounced in the neutral tone.';
  } else {
    label = tones.map(formatToneName).join(' + ');
    detailNote = `Standard citation tones (${chosenSource || norm.pinyin || norm.pinyinNum}) with no sandhi shift.`;
  }

  return {
    tones,
    citationTones,
    spokenTones,
    label,
    detailNote,
    isSandhi: has33Sandhi || hasBuSandhi || hasYiTo2Sandhi || hasYiTo4Sandhi
  };
}

/**
 * Generates a 4-option Spoken-Tone & Active Sandhi Selection question (`tone_choice`).
 * Always grades the REAL spoken Mandarin pronunciation (with tone sandhi applied) as correct,
 * includes the dictionary citation form as a didactic distractor when sandhi applies,
 * and includes an over-applied sandhi distractor on multi-syllable 不/一 exception words.
 */
export function buildToneChoiceOptions(word = UNIT_1_WORDS[0]) {
  const norm = normalizeWordEntry(word);
  const rawHanziChars = extractWritableCjkChars(norm.hanzi || '');
  if (rawHanziChars.length === 0) return null;

  const primaryDisplayPinyin = splitPinyinVariants(norm.pinyin || '')[0] || '';
  const primaryNumPinyin = splitPinyinVariants(norm.pinyinNum || '')[0] || '';
  const hasDisplayPinyin = Boolean(primaryDisplayPinyin) && !/[\u4e00-\u9fff]/.test(primaryDisplayPinyin);
  const rawPrimary = hasDisplayPinyin ? primaryDisplayPinyin : primaryNumPinyin;
  if (!rawPrimary) return null;

  const hanziStr = String(norm.hanzi || '').trim();
  const leadingAsciiMatch = hanziStr.match(/^([A-Za-z0-9]+)\s*(?=[\u4e00-\u9fff])/);
  const leadingAsciiPrefix = leadingAsciiMatch ? leadingAsciiMatch[1] : '';

  const mandarinPinyinSource = stripEmbeddedNonCjkTokens(rawPrimary, norm.hanzi || '');
  if (!mandarinPinyinSource) return null;

  const trimmedSource = mandarinPinyinSource.trim();
  const usesSpaces = /\s+/.test(trimmedSource);
  const firstSourceChar = Array.from(trimmedSource)[0] || '';
  const startsWithUpper =
    Boolean(firstSourceChar) &&
    firstSourceChar !== firstSourceChar.toLowerCase() &&
    firstSourceChar === firstSourceChar.toUpperCase();

  const segmentedTokens = segmentMandarinPinyin(trimmedSource);
  const pattern = deriveWordTonePattern(norm);
  const spokenTones = Array.isArray(pattern?.spokenTones) ? pattern.spokenTones : [];
  const citationTones = Array.isArray(pattern?.citationTones) ? pattern.citationTones : spokenTones;

  const sylCount = Math.min(segmentedTokens.length, spokenTones.length);
  if (sylCount === 0) return null;

  const baseSyllables = segmentedTokens.slice(0, sylCount).map((tok) => {
    const clean = stripToneMarks(tok);
    return clean || String(tok || '').toLowerCase();
  });
  if (baseSyllables.some((b) => !b)) return null;

  const alignedSpoken = spokenTones.slice(0, sylCount);
  const alignedCitation = citationTones.slice(0, sylCount);
  const alignedHanziChars =
    rawHanziChars.length > sylCount && rawHanziChars[rawHanziChars.length - 1] === '儿'
      ? rawHanziChars.slice(0, rawHanziChars.length - 1)
      : rawHanziChars;

  const formatTonesToPinyin = (toneTuple = []) => {
    const renderedParts = baseSyllables.map((base, idx) => {
      const t = Number(toneTuple[idx] ?? 5);
      if (t === 5) return base;
      // Handle trailing erhua 'r' cleanly (e.g. 'dianr' -> 'diǎnr', preserving 'er' as 'ér')
      if (base.length > 2 && base.endsWith('r') && !base.endsWith('er')) {
        return `${applyToneMarkToPinyin(base.slice(0, -1), t)}r`;
      }
      return applyToneMarkToPinyin(base, t);
    });

    let joined = '';
    if (usesSpaces) {
      joined = renderedParts.join(' ');
    } else {
      for (let i = 0; i < renderedParts.length; i++) {
        const part = renderedParts[i];
        const base = baseSyllables[i];
        if (i > 0 && /^[aoe]/i.test(base)) {
          joined += `'${part}`;
        } else {
          joined += part;
        }
      }
    }

    if (startsWithUpper && joined) {
      const chars = Array.from(joined);
      chars[0] = chars[0].toUpperCase();
      joined = chars.join('');
    }

    return leadingAsciiPrefix ? `${leadingAsciiPrefix} ${joined}` : joined;
  };

  const spokenPinyin = formatTonesToPinyin(alignedSpoken);
  const citationPinyin = formatTonesToPinyin(alignedCitation);
  if (!spokenPinyin) return null;

  const rawOptions = [
    {
      id: 'tc_correct',
      label: spokenPinyin,
      isCorrect: true,
      isCitationDistractor: false,
      isOverappliedSandhi: false
    }
  ];
  const seenLabels = new Set([spokenPinyin]);

  const tryAddDistractor = (toneTuple, meta = {}) => {
    if (rawOptions.length >= 4) return false;
    const lbl = formatTonesToPinyin(toneTuple);
    if (!lbl || seenLabels.has(lbl)) return false;
    seenLabels.add(lbl);
    rawOptions.push({
      id: `tc_opt_${rawOptions.length}`,
      label: lbl,
      isCorrect: false,
      isCitationDistractor: Boolean(meta.isCitationDistractor),
      isOverappliedSandhi: Boolean(meta.isOverappliedSandhi),
      ...(meta.exceptionHint ? { exceptionHint: meta.exceptionHint } : {})
    });
    return true;
  };

  // 1. When sandhi applies, ALWAYS include the dictionary citation form as a didactic distractor
  if (pattern.isSandhi && citationPinyin !== spokenPinyin) {
    tryAddDistractor(alignedCitation, { isCitationDistractor: true });
  }

  // 2. When sandhi does NOT apply on multi-syllable 不/一 exception words, include an over-applied sandhi distractor
  if (!pattern.isSandhi && sylCount >= 2) {
    const buIdx = alignedHanziChars.findIndex((ch) => ch === '不');
    const yiIdx = alignedHanziChars.findIndex((ch) => ch === '一');

    if (buIdx >= 0 && buIdx < sylCount) {
      const mutated = [...alignedSpoken];
      const wasNeutral = alignedSpoken[buIdx] === 5;
      mutated[buIdx] = 2;
      const exceptionHint = wasNeutral
        ? 'In potential complements (V + 不 + C like 对不起) and A-not-A forms, 不 stays neutral (bu) — do not raise it to 2nd tone.'
        : '不 (bù) only shifts to 2nd tone (bú) before a 4th-tone syllable — before 1st, 2nd, or 3rd tones it stays 4th tone (bù).';
      tryAddDistractor(mutated, { isOverappliedSandhi: true, exceptionHint });
    } else if (yiIdx >= 0 && yiIdx < sylCount) {
      const mutated = [...alignedSpoken];
      const nextTone = yiIdx + 1 < sylCount ? alignedSpoken[yiIdx + 1] : null;
      // Before Tone 4 (e.g. 一月, 一号), over-applied sandhi would raise 一 to Tone 2 (yí); otherwise Tone 4 (yì)
      mutated[yiIdx] = nextTone === 4 ? 2 : 4;
      const exceptionHint =
        'In ordinals (第一), dates/months (一月, 一号), and counting, 一 keeps its original 1st tone (yī) with no sandhi shift.';
      tryAddDistractor(mutated, { isOverappliedSandhi: true, exceptionHint });
    }
  }

  // 3. Fill remaining distractor slots (up to 3 total wrong options)
  if (sylCount === 1) {
    const cur = alignedSpoken[0];
    const candidateTones = fisherYatesShuffle([1, 2, 3, 4].filter((t) => t !== cur));
    for (let i = 0; i < candidateTones.length && rawOptions.length < 4; i++) {
      tryAddDistractor([candidateTones[i]]);
    }
  } else {
    const singleMutationsByPos = [];
    for (let pos = 0; pos < sylCount; pos++) {
      const cur = alignedSpoken[pos];
      const altTones = fisherYatesShuffle([1, 2, 3, 4].filter((t) => t !== cur));
      singleMutationsByPos.push(
        altTones.map((t) => {
          const copy = [...alignedSpoken];
          copy[pos] = t;
          return copy;
        })
      );
    }

    const twoPosMutations = [];
    const posPairs = [];
    for (let a = 0; a < sylCount; a++) {
      for (let b = a + 1; b < sylCount; b++) {
        posPairs.push([a, b]);
      }
    }
    const shuffledPairs = fisherYatesShuffle(posPairs);
    for (let p = 0; p < shuffledPairs.length; p++) {
      const [a, b] = shuffledPairs[p];
      const altsA = fisherYatesShuffle([1, 2, 3, 4].filter((t) => t !== alignedSpoken[a]));
      const altsB = fisherYatesShuffle([1, 2, 3, 4].filter((t) => t !== alignedSpoken[b]));
      for (let k = 0; k < Math.min(2, altsA.length, altsB.length); k++) {
        const copy = [...alignedSpoken];
        copy[a] = altsA[k];
        copy[b] = altsB[k];
        twoPosMutations.push(copy);
      }
    }

    // Mix single-syllable mutations on distinct positions + a two-syllable mutation so no single syllable leaks the answer
    const posOrder = fisherYatesShuffle(Array.from({ length: sylCount }, (_, i) => i));
    if (rawOptions.length < 4 && posOrder.length > 0 && singleMutationsByPos[posOrder[0]]?.length > 0) {
      tryAddDistractor(singleMutationsByPos[posOrder[0]].shift());
    }
    if (rawOptions.length < 4 && twoPosMutations.length > 0) {
      tryAddDistractor(twoPosMutations.shift());
    }
    for (let r = 0; r < 3 && rawOptions.length < 4; r++) {
      for (let idx = 0; idx < posOrder.length && rawOptions.length < 4; idx++) {
        const list = singleMutationsByPos[posOrder[idx]];
        if (list && list.length > 0) {
          tryAddDistractor(list.shift());
        }
      }
    }
    for (let i = 0; i < twoPosMutations.length && rawOptions.length < 4; i++) {
      tryAddDistractor(twoPosMutations[i]);
    }
  }

  if (rawOptions.length < 2) return null;

  return {
    spokenPinyin,
    citationPinyin,
    isSandhi: Boolean(pattern.isSandhi),
    pattern,
    options: fisherYatesShuffle(rawOptions)
  };
}

/**
 * Extracts strictly 2-character CJK disyllabic words from a vocabulary pool
 * and enriches each with its citation and spoken (sandhi-adjusted) tone pair
 * keys ("1-1" .. "4-5") for the 20-Pair Tone Pair Drill & 4×5 Heatmap Matrix.
 */
export function extractDisyllabicTonePairWords(wordsPool = []) {
  const safePool = Array.isArray(wordsPool) ? wordsPool : [];
  const seenHanzi = new Set();
  const results = [];

  for (let i = 0; i < safePool.length; i++) {
    const raw = safePool[i];
    if (!raw || typeof raw !== 'object') continue;
    const norm = normalizeWordEntry(raw, i);
    const hanzi = String(norm.hanzi || '').trim();
    const nonWsChars = Array.from(hanzi).filter((ch) => !/\s/.test(ch));
    if (nonWsChars.length !== 2) continue;
    if (!nonWsChars.every((ch) => CJK_SINGLE_CHAR_REGEX.test(ch))) continue;
    if (seenHanzi.has(hanzi)) continue;

    const pattern = deriveWordTonePattern(norm);
    const tones = Array.isArray(pattern?.citationTones)
      ? pattern.citationTones
      : Array.isArray(pattern?.tones)
      ? pattern.tones
      : [];
    const spokenTones = Array.isArray(pattern?.spokenTones) ? pattern.spokenTones : tones;
    if (tones.length !== 2) continue;

    const t1 = Number(tones[0]);
    const t2 = Number(tones[1]);
    if (!(t1 >= 1 && t1 <= 4 && t2 >= 1 && t2 <= 5)) continue;

    const s1 = Number(spokenTones[0] ?? t1);
    const s2 = Number(spokenTones[1] ?? t2);
    const citationPair = `${t1}-${t2}`;
    const spokenPair = `${s1}-${s2}`;

    seenHanzi.add(hanzi);
    results.push({
      word: norm,
      citationPair,
      spokenPair,
      isSandhi: Boolean(pattern.isSandhi) || citationPair !== spokenPair,
      detailNote: pattern.detailNote || ''
    });
  }

  return results;
}

export function buildToneSandhiOptions(word = UNIT_1_WORDS[0], seed = 0) {
  const correctPattern = deriveWordTonePattern(word);
  const syllableCount = Math.max(1, correctPattern.tones.length);
  const baseTones = correctPattern.tones.length > 0 ? correctPattern.tones : [1];
  const citationTones =
    Array.isArray(correctPattern.citationTones) && correctPattern.citationTones.length > 0
      ? correctPattern.citationTones
      : baseTones;
  const spokenPlainLabel = (correctPattern.spokenTones || baseTones).map(formatToneName).join(' + ');
  const candidateLabels = [];

  const addCandidate = (lbl) => {
    if (!lbl || lbl === correctPattern.label || candidateLabels.includes(lbl)) return;
    // When the correct answer is a sandhi pattern (e.g. "2nd + 4th (不 Sandhi: 4+4 → 2+4)"),
    // never add the bare spoken tone string ("2nd + 4th") as a confusing duplicate distractor.
    if (correctPattern.isSandhi && lbl === spokenPlainLabel) return;
    candidateLabels.push(lbl);
  };

  // If the correct answer uses tone sandhi, include its true un-sandhied citation tones as a strong distractor
  if (correctPattern.isSandhi) {
    addCandidate(citationTones.map(formatToneName).join(' + '));
  }

  if (syllableCount === 1) {
    const oneSyllablePool = fisherYatesShuffle([1, 2, 3, 4, 5].map(formatToneName));
    for (let i = 0; i < oneSyllablePool.length; i++) {
      addCandidate(oneSyllablePool[i]);
    }
  } else if (syllableCount === 2) {
    const twoSyllablePool = fisherYatesShuffle([
      '2nd + 3rd (Sandhi from 3+3)',
      '4th + Neutral',
      '4th + 4th',
      '1st + 4th',
      '2nd + 1st',
      '3rd + 4th',
      '1st + 2nd',
      '2nd + 4th (不 Sandhi: 4+4 → 2+4)',
      '2nd + 4th (一 Sandhi: 1+4 → 2+4)',
      '4th + 2nd (一 Sandhi: 1+2 → 4+2)',
      '1st + Neutral',
      '3rd + 2nd',
      '2nd + 4th',
      '3rd + 1st'
    ]);
    for (let i = 0; i < twoSyllablePool.length; i++) {
      addCandidate(twoSyllablePool[i]);
    }
  } else {
    // Dynamically synthesize diverse distractors across ALL syllable positions (>= 3)
    // so remaining syllables are never leaked by identical prefixes/suffixes.
    const activeTones = correctPattern.spokenTones || baseTones;
    const altTonesFor = (origTone) => {
      if (origTone === 5) {
        // Neutral syllables (e.g. 不 in 对不起) are most naturally confused with 4th or 2nd tone
        return [4, 2, ...fisherYatesShuffle([1, 3])];
      }
      return fisherYatesShuffle([1, 2, 3, 4].filter((t) => t !== origTone));
    };

    // Bucket single-position mutations per syllable index
    const singleByPos = Array.from({ length: syllableCount }, (_, pos) => {
      const alts = altTonesFor(activeTones[pos]);
      const list = [];
      for (let i = 0; i < alts.length; i++) {
        const mutated = [...activeTones];
        mutated[pos] = alts[i];
        const lbl = mutated.map(formatToneName).join(' + ');
        if (lbl !== correctPattern.label) list.push(lbl);
      }
      return list;
    });

    // Order positions: prioritize neutral-tone positions first (e.g. middle 不), then shuffle remaining
    const neutralPositions = [];
    const fullPositions = [];
    for (let pos = 0; pos < syllableCount; pos++) {
      if (activeTones[pos] === 5) neutralPositions.push(pos);
      else fullPositions.push(pos);
    }
    const posOrder = [...neutralPositions, ...fisherYatesShuffle(fullPositions)];

    // Build 2-position mutations spanning distinct positions (especially combining the 3rd position + neutral/1st)
    const twoPosCandidates = [];
    const pairCombos = [
      [posOrder[0], posOrder[2] ?? posOrder[1]],
      [posOrder[1], posOrder[2] ?? posOrder[0]],
      [posOrder[0], posOrder[1]]
    ];
    for (let c = 0; c < pairCombos.length; c++) {
      const [pA, pB] = pairCombos[c];
      if (pA === undefined || pB === undefined || pA === pB) continue;
      const altsA = altTonesFor(activeTones[pA], pA);
      const altsB = altTonesFor(activeTones[pB], pB);
      for (let k = 0; k < 2; k++) {
        const mutated = [...activeTones];
        // For neutral pA on first 2-pos combo, use its 2nd confusable tone (2nd) so both 4th and 2nd appear
        mutated[pA] =
          activeTones[pA] === 5 && k === 0
            ? altsA[1] ?? altsA[0]
            : altsA[(c + k) % altsA.length];
        mutated[pB] = altsB[(c + k) % altsB.length];
        const lbl = mutated.map(formatToneName).join(' + ');
        if (lbl !== correctPattern.label && !twoPosCandidates.includes(lbl)) {
          twoPosCandidates.push(lbl);
        }
      }
    }

    // Interleave picks across DIFFERENT positions + 2-position mutations so no syllable stays constant
    if (posOrder.length >= 2) {
      addCandidate(singleByPos[posOrder[0]]?.[0]);
      addCandidate(singleByPos[posOrder[1]]?.[0]);
      addCandidate(twoPosCandidates[0]);
      addCandidate(singleByPos[posOrder[2]]?.[0]);
    }
    for (let i = 0; i < twoPosCandidates.length && candidateLabels.length < 6; i++) {
      addCandidate(twoPosCandidates[i]);
    }
    for (let round = 0; round < 3 && candidateLabels.length < 6; round++) {
      for (let i = 0; i < posOrder.length && candidateLabels.length < 6; i++) {
        addCandidate(singleByPos[posOrder[i]]?.[round]);
      }
    }
  }

  const chosenDistractors = candidateLabels.slice(0, 3);

  const rawChoices = [
    { id: 'tone_correct', label: correctPattern.label, isCorrect: true },
    ...chosenDistractors.map((lbl, idx) => ({
      id: `tone_dist_${idx}`,
      label: lbl,
      isCorrect: false
    }))
  ];

  return {
    correctPattern,
    choices: fisherYatesShuffle(rawChoices)
  };
}

export function buildHskMockExamQuestions(unlockedWords = UNIT_1_WORDS) {
  const basePool =
    Array.isArray(unlockedWords) && unlockedWords.length > 0
      ? unlockedWords.map((w, idx) => normalizeWordEntry(w, idx))
      : UNIT_1_WORDS;

  const distractorPool =
    basePool.length >= 4 ? basePool : [...basePool, ...FALLBACK_CLOZE_DISTRACTORS];
  const shuffledSource = fisherYatesShuffle(basePool);

  const pickDistractors = (targetWord, count = 3) => {
    const picked = [];
    const targetPrimaryMeaning = extractPrimaryMeaning(
      targetWord.meaning || targetWord.english
    ).toLowerCase();
    const usedPrimaryMeanings = new Set(targetPrimaryMeaning ? [targetPrimaryMeaning] : []);
    const shuffledDistractors = fisherYatesShuffle(distractorPool);

    for (let i = 0; i < shuffledDistractors.length && picked.length < count; i++) {
      const cand = normalizeWordEntry(shuffledDistractors[i], i);
      const candPrimaryMeaning = extractPrimaryMeaning(
        cand.meaning || cand.english
      ).toLowerCase();
      if (
        cand.hanzi !== targetWord.hanzi &&
        !picked.some((p) => p.hanzi === cand.hanzi) &&
        (!candPrimaryMeaning || !usedPrimaryMeanings.has(candPrimaryMeaning))
      ) {
        picked.push(cand);
        if (candPrimaryMeaning) usedPrimaryMeanings.add(candPrimaryMeaning);
      }
    }
    return picked;
  };

  const questions = [];

  // Part I: 10 Listening Questions (1–10)
  for (let i = 0; i < 10; i++) {
    const word = normalizeWordEntry(
      shuffledSource[i % shuffledSource.length],
      i
    );
    const distractors = pickDistractors(word, 3);
    const isSentenceListening = i % 2 === 1;

    const rawOptions = isSentenceListening
      ? [
          {
            id: `listen_${i}_correct`,
            label: `${word.hanzi} (${word.pinyin}) — ${extractPrimaryMeaning(
              word.meaning || word.english
            )}`,
            isCorrect: true
          },
          ...distractors.map((d, dIdx) => ({
            id: `listen_${i}_d_${dIdx}`,
            label: `${d.hanzi} (${d.pinyin}) — ${extractPrimaryMeaning(
              d.meaning || d.english
            )}`,
            isCorrect: false
          }))
        ]
      : [
          {
            id: `listen_${i}_correct`,
            label: `${word.meaning || word.english} (${word.pinyin})`,
            isCorrect: true
          },
          ...distractors.map((d, dIdx) => ({
            id: `listen_${i}_d_${dIdx}`,
            label: `${d.meaning || d.english} (${d.pinyin})`,
            isCorrect: false
          }))
        ];

    const options = fisherYatesShuffle(rawOptions);
    const correctOption = options.find((o) => o.isCorrect) || options[0];

    questions.push({
      qNumber: i + 1,
      section: 'Listening',
      subType: isSentenceListening ? 'Sentence Audio Match' : 'Word Audio Comprehension',
      word,
      audioText: isSentenceListening
        ? word.exampleHanzi || word.hanzi
        : word.hanzi,
      prompt: isSentenceListening
        ? 'Listen to the spoken Mandarin sentence and select the matching vocabulary item:'
        : 'Listen to the spoken Mandarin word and choose the correct meaning & Pinyin:',
      displayPromptHanzi: null,
      displayPromptSub: isSentenceListening
        ? 'Audio Prompt: Spoken Mandarin Sentence'
        : 'Audio Prompt: Spoken Mandarin Vocabulary',
      options,
      correctOptionId: correctOption.id,
      correctAnswerText: `${word.hanzi} (${word.pinyin}) — ${word.meaning || word.english}`
    });
  }

  // Part II: 10 Reading / Cloze Questions (11–20)
  for (let j = 0; j < 10; j++) {
    const qNum = j + 11;
    const word = normalizeWordEntry(
      shuffledSource[(j + 10) % shuffledSource.length],
      j + 10
    );
    const isCloze = j % 2 === 0;
    const cloze = isCloze ? buildClozeExerciseData(word, basePool, j + 5) : null;

    if (isCloze && cloze) {
      const options = cloze.options.map((opt) => ({
        id: `read_${qNum}_${opt.id}`,
        label: opt.hanzi,
        isCorrect: opt.isCorrect
      }));
      const correctOption = options.find((o) => o.isCorrect) || options[0];

      questions.push({
        qNumber: qNum,
        section: 'Reading',
        subType: 'Cloze Sentence (选词填空)',
        word,
        audioText: cloze.mandarinSentence,
        prompt: 'Choose the best Mandarin word to complete the sentence blank [ ___ ]:',
        displayPromptHanzi: cloze.blankSentence,
        displayPromptSub: `"${cloze.englishSentence}"`,
        options,
        correctOptionId: correctOption.id,
        correctAnswerText: `${word.hanzi} (${word.pinyin}) in "${cloze.mandarinSentence}"`
      });
    } else {
      const distractors = pickDistractors(word, 3);
      const rawOptions = [
        {
          id: `read_${qNum}_correct`,
          label: `${word.pinyin} — ${word.meaning || word.english}`,
          isCorrect: true
        },
        ...distractors.map((d, dIdx) => ({
          id: `read_${qNum}_d_${dIdx}`,
          label: `${d.pinyin} — ${d.meaning || d.english}`,
          isCorrect: false
        }))
      ];
      const options = fisherYatesShuffle(rawOptions);
      const correctOption = options.find((o) => o.isCorrect) || options[0];

      questions.push({
        qNumber: qNum,
        section: 'Reading',
        subType: 'Hanzi Reading Comprehension',
        word,
        audioText: word.hanzi,
        prompt: 'Select the correct Pinyin and English meaning for this character/word:',
        displayPromptHanzi: word.hanzi,
        displayPromptSub: `Context: ${word.exampleHanzi || word.hanzi}`,
        options,
        correctOptionId: correctOption.id,
        correctAnswerText: `${word.hanzi} (${word.pinyin}) — ${word.meaning || word.english}`
      });
    }
  }

  return questions;
}

export const MAX_WORD_MASTERY = 10;

export function getWordMasteryLevel(masteryMap = {}, word = {}) {
  if (!word) return 0;
  const byId = masteryMap[word.id];
  const byHanzi = masteryMap[word.hanzi];
  const val = typeof byId === 'number' ? byId : typeof byHanzi === 'number' ? byHanzi : 0;
  return Math.max(0, Math.min(MAX_WORD_MASTERY, val));
}

export function getMasteryTierMeta(level = 0) {
  const lv = Math.max(0, Math.min(MAX_WORD_MASTERY, Number(level) || 0));
  if (lv >= 9) {
    return {
      level: lv,
      tier: 'Grandmaster',
      shortTier: 'Grandmaster',
      isMastered: true,
      isGrandmaster: true,
      textClass: 'text-amber-300',
      badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/60',
      barClass: 'bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400',
      segmentFilledClass: 'bg-amber-400 shadow-[0_0_5px_rgba(251,191,36,0.55)]',
      tileClass:
        'bg-gradient-to-br from-amber-400/30 via-yellow-500/25 to-emerald-600/30 border-yellow-300 text-amber-100 shadow-lg shadow-amber-500/15'
    };
  }
  if (lv >= 7) {
    return {
      level: lv,
      tier: 'Scholar',
      shortTier: 'Scholar',
      isMastered: lv >= 8,
      isGrandmaster: false,
      textClass: 'text-emerald-300',
      badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60',
      barClass: 'bg-gradient-to-r from-emerald-500 to-teal-400',
      segmentFilledClass: 'bg-emerald-400',
      tileClass:
        'bg-emerald-500/20 border-emerald-400/60 text-emerald-100 shadow-md shadow-emerald-950/50'
    };
  }
  if (lv >= 5) {
    return {
      level: lv,
      tier: 'Adept',
      shortTier: 'Adept',
      isMastered: false,
      isGrandmaster: false,
      textClass: 'text-sky-300',
      badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/60',
      barClass: 'bg-gradient-to-r from-sky-500 to-cyan-400',
      segmentFilledClass: 'bg-sky-400',
      tileClass:
        'bg-sky-500/20 border-sky-400/60 text-sky-100 shadow-md shadow-sky-950/50'
    };
  }
  if (lv >= 3) {
    return {
      level: lv,
      tier: 'Apprentice',
      shortTier: 'Apprentice',
      isMastered: false,
      isGrandmaster: false,
      textClass: 'text-indigo-300',
      badgeClass: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/60',
      barClass: 'bg-gradient-to-r from-indigo-500 to-sky-400',
      segmentFilledClass: 'bg-indigo-400',
      tileClass:
        'bg-indigo-500/20 border-indigo-400/60 text-indigo-100 shadow-md shadow-indigo-950/50'
    };
  }
  if (lv >= 1) {
    return {
      level: lv,
      tier: 'Novice',
      shortTier: 'Novice',
      isMastered: false,
      isGrandmaster: false,
      textClass: 'text-amber-300',
      badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/60',
      barClass: 'bg-gradient-to-r from-amber-500 to-orange-400',
      segmentFilledClass: 'bg-amber-400',
      tileClass:
        'bg-amber-500/20 border-amber-400/60 text-amber-100 shadow-md shadow-amber-950/50'
    };
  }
  return {
    level: 0,
    tier: 'Unseen',
    shortTier: 'Unseen',
    isMastered: false,
    isGrandmaster: false,
    textClass: 'text-slate-400',
    badgeClass: 'bg-slate-800 text-slate-400 border-slate-700',
    barClass: 'bg-slate-700',
    segmentFilledClass: 'bg-slate-600',
    tileClass: 'bg-slate-900/90 border-slate-700 text-slate-300 hover:border-slate-500'
  };
}

export function getWordWritingCompletions(progress, word) {
  if (!progress || !word) return 0;
  const hanziKey = typeof word.hanzi === 'string' ? word.hanzi.trim() : '';
  const idKey = word.id != null ? String(word.id).trim() : '';
  const maps = [progress.skillTelemetry, progress.wordSkillTelemetry].filter(
    (m) => m && typeof m === 'object'
  );
  let maxCompletions = 0;
  for (const telemetryMap of maps) {
    const entryByHanzi = hanziKey ? telemetryMap[hanziKey] : null;
    const entryById = idKey ? telemetryMap[idKey] : null;
    const candidate = Math.max(
      Number(entryByHanzi?.writing?.completions || 0),
      Number(entryById?.writing?.completions || 0)
    );
    if (Number.isFinite(candidate) && candidate > maxCompletions) {
      maxCompletions = candidate;
    }
  }
  return maxCompletions;
}

export function getAdaptiveWritingConfig(
  masteryLv = 0,
  nodeLevel = 0,
  writingCompletions = null
) {
  if (writingCompletions !== null && Number(writingCompletions) < 1) {
    return {
      initialStage: 1,
      minStage: 1,
      stagesCount: 3,
      isBlindRecall: false,
      hidePinyin: false,
      hideHanzi: false,
      badgeLabel: 'First-Time Writing • 3-Stage Guided'
    };
  }
  const lv = Math.max(0, Math.min(10, Math.round(Number(masteryLv) || 0)));
  const nLv = Math.max(0, Math.floor(Number(nodeLevel) || 0));
  if (lv >= 7 || nLv >= 2) {
    return {
      initialStage: 3,
      minStage: 3,
      stagesCount: 1,
      isBlindRecall: true,
      hidePinyin: true,
      hideHanzi: lv >= 7,
      badgeLabel: lv >= 7 ? 'Lv.7+ Blind Recall' : 'Trial 3/3 • Stage 3 Blind Memory'
    };
  }
  if (lv >= 4 || nLv === 1) {
    return {
      initialStage: 2,
      minStage: 2,
      stagesCount: 2,
      isBlindRecall: false,
      hidePinyin: true,
      hideHanzi: false,
      badgeLabel: lv >= 4 ? 'Lv.4–6 Skip Guided (2-Stage)' : 'Run 2/3 • Stage 2 Trace → Memory'
    };
  }
  return {
    initialStage: 1,
    minStage: 1,
    stagesCount: 3,
    isBlindRecall: false,
    hidePinyin: false,
    hideHanzi: false,
    badgeLabel: null
  };
}

export function getPreferredModalitiesForMastery(masteryLv = 0) {
  const lv = Math.max(0, Math.min(10, Math.round(Number(masteryLv) || 0)));
  if (lv >= 7) {
    return ['sentence_builder', 'cloze', 'writing'];
  }
  if (lv >= 4) {
    return ['writing', 'speaking'];
  }
  return ['recognition', 'listening'];
}

export function formatSessionClock(seconds = 0) {
  const safeSecs = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(safeSecs / 60);
  const secs = safeSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTotalStudyTime(totalSeconds = 0) {
  const safeSecs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (safeSecs === 0) return '0 min';
  const totalMins = Math.max(1, Math.round(safeSecs / 60));
  if (totalMins >= 60) {
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    return `${h}h ${m}m`;
  }
  return `${totalMins} min`;
}

export function formatTodayStudyTime(dailySeconds = 0) {
  const safeSecs = Math.max(0, Math.floor(Number(dailySeconds) || 0));
  if (safeSecs === 0) return '0 min today';
  const mins = Math.max(1, Math.round(safeSecs / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${m}m today`;
  }
  return `${mins} min today`;
}

export function useSessionTimer(isActive = true, onFlush = undefined) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const unflushedSecondsRef = useRef(0);
  const onFlushRef = useRef(onFlush);

  useEffect(() => {
    onFlushRef.current = onFlush;
  }, [onFlush]);

  useEffect(() => {
    if (!isActive) return;
    const intervalId = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      unflushedSecondsRef.current += 1;
    }, 1000);
    return () => clearInterval(intervalId);
  }, [isActive]);

  const flushSessionTime = useCallback(() => {
    const delta = unflushedSecondsRef.current;
    unflushedSecondsRef.current = 0;
    if (delta > 0 && typeof onFlushRef.current === 'function') {
      onFlushRef.current(delta);
    }
    return delta;
  }, []);

  useEffect(() => {
    return () => {
      const delta = unflushedSecondsRef.current;
      unflushedSecondsRef.current = 0;
      if (delta > 0 && typeof onFlushRef.current === 'function') {
        onFlushRef.current(delta);
      }
    };
  }, []);

  return {
    elapsedSeconds,
    formattedClock: formatSessionClock(elapsedSeconds),
    flushSessionTime
  };
}

export function getWordSkillTelemetry(telemetryMap = {}, word = {}) {
  const key = word?.hanzi || word?.id || 'default';
  const entry = telemetryMap[key] || telemetryMap[word?.id] || {};
  return {
    recognition: {
      mistakes: entry.recognition?.mistakes || 0,
      completions: entry.recognition?.completions || 0
    },
    meaning_mc: {
      mistakes: entry.meaning_mc?.mistakes || 0,
      completions: entry.meaning_mc?.completions || 0
    },
    reverse_meaning_mc: {
      mistakes: entry.reverse_meaning_mc?.mistakes || 0,
      completions: entry.reverse_meaning_mc?.completions || 0
    },
    writing: {
      mistakes: entry.writing?.mistakes || 0,
      completions: entry.writing?.completions || 0
    },
    listening: {
      mistakes: entry.listening?.mistakes || 0,
      completions: entry.listening?.completions || 0
    },
    dictation: {
      mistakes: entry.dictation?.mistakes || 0,
      completions: entry.dictation?.completions || 0
    },
    tone_choice: {
      mistakes: entry.tone_choice?.mistakes || 0,
      completions: entry.tone_choice?.completions || 0
    },
    speaking: {
      mistakes: entry.speaking?.mistakes || 0,
      completions: entry.speaking?.completions || 0
    },
    sentence_builder: {
      mistakes: entry.sentence_builder?.mistakes || 0,
      completions: entry.sentence_builder?.completions || 0
    },
    cloze: {
      mistakes: entry.cloze?.mistakes || 0,
      completions: entry.cloze?.completions || 0
    },
    classifier_drill: {
      mistakes: entry.classifier_drill?.mistakes || 0,
      completions: entry.classifier_drill?.completions || 0
    },
    dialogue_qa: {
      mistakes: entry.dialogue_qa?.mistakes || 0,
      completions: entry.dialogue_qa?.completions || 0
    },
    translation_prod: {
      mistakes: entry.translation_prod?.mistakes || 0,
      completions: entry.translation_prod?.completions || 0
    },
    open_cloze: {
      mistakes: entry.open_cloze?.mistakes || 0,
      completions: entry.open_cloze?.completions || 0
    },
    syntax_transform: {
      mistakes: entry.syntax_transform?.mistakes || 0,
      completions: entry.syntax_transform?.completions || 0
    },
    error_spotter: {
      mistakes: entry.error_spotter?.mistakes || 0,
      completions: entry.error_spotter?.completions || 0
    },
    contextual_writing: {
      mistakes: entry.contextual_writing?.mistakes || 0,
      completions: entry.contextual_writing?.completions || 0
    },
    grammar_lab: {
      mistakes: entry.grammar_lab?.mistakes || 0,
      completions: entry.grammar_lab?.completions || 0
    },
    micro_reading: {
      mistakes: entry.micro_reading?.mistakes || 0,
      completions: entry.micro_reading?.completions || 0
    },
    paragraph_cloze: {
      mistakes: entry.paragraph_cloze?.mistakes || 0,
      completions: entry.paragraph_cloze?.completions || 0
    },
    confusable_chars: {
      mistakes: entry.confusable_chars?.mistakes || 0,
      completions: entry.confusable_chars?.completions || 0
    }
  };
}

export function computeUnlockedWordsPool(courses = [], activeCourse = null, activeLesson = null, progress = {}) {
  const wordMap = new Map();

  // Precompute a fast Set of mastery >= 1 keys so locked courses avoid calling normalizeWordEntry on every word
  const masteredKeySet = new Set();
  if (progress?.mastery && typeof progress.mastery === 'object') {
    Object.entries(progress.mastery).forEach(([key, val]) => {
      if (Number(val) >= 1) masteredKeySet.add(key);
    });
  }

  const isRawWordMastered = (w) => {
    if (!w || typeof w !== 'object' || masteredKeySet.size === 0) return false;
    const rawHanzi =
      typeof w.hanzi === 'string'
        ? w.hanzi.trim()
        : typeof w.simplified === 'string'
        ? w.simplified.trim()
        : '';
    const rawId = typeof w.id === 'string' ? w.id.trim() : '';
    return Boolean((rawHanzi && masteredKeySet.has(rawHanzi)) || (rawId && masteredKeySet.has(rawId)));
  };

  const isLessonBossCompleted = (lessonObj, lpEntry) => {
    if (!lessonObj || !lpEntry) return false;
    const bossStageId = buildProportionalUnitNodes(lessonObj.words).length;
    const bossNodeLevel = Number(lpEntry.nodeLevels?.[String(bossStageId)] || 0);
    return (
      bossNodeLevel >= 1 ||
      (Array.isArray(lpEntry.completedStages) && lpEntry.completedStages.includes(bossStageId))
    );
  };

  const canonicalCourses = sortCoursesCanonically(courses);

  canonicalCourses.forEach((course) => {
    const sortedCourse = sortCourseLessonsNumerically(course);
    const lessons = sortedCourse?.lessons || [];
    lessons.forEach((lesson, lIdx) => {
      const lessonKey = `${course.id}__${lesson.id}`;
      const lp = progress.lessonProgress?.[lessonKey];

      const prevLesson = lIdx > 0 ? lessons[lIdx - 1] : null;
      const prevLessonKey = prevLesson ? `${course.id}__${prevLesson.id}` : null;
      const prevLp = prevLessonKey ? progress.lessonProgress?.[prevLessonKey] : null;
      const prevLessonCompleted = Boolean(prevLesson && isLessonBossCompleted(prevLesson, prevLp));

      const isDefaultUnit1 =
        course.id === 'course_default_unit1' && lesson.id === 'lesson_unit_1';
      const hasDefaultProgress =
        isDefaultUnit1 &&
        ((progress.unlockedStage || 1) > 1 || (progress.completedStages?.length || 0) > 0);

      const hasRecordedLessonProgress = Boolean(
        lp &&
          ((lp.unlockedStage || 1) > 1 ||
            (Array.isArray(lp.completedStages) && lp.completedStages.length > 0) ||
            Object.values(lp.nodeLevels || {}).some((lv) => Number(lv) >= 1))
      );

      const isActiveCourse = Boolean(activeCourse?.id && course.id === activeCourse.id);
      const isActiveCourseFirstOrSelectedLesson =
        isActiveCourse && (lIdx === 0 || (activeLesson?.id && lesson.id === activeLesson.id));

      // Strictly isolate unstarted higher-HSK lessons: never unlock a lesson via shared mastered characters
      const isUnlockedOrStarted =
        isActiveCourseFirstOrSelectedLesson ||
        hasDefaultProgress ||
        prevLessonCompleted ||
        hasRecordedLessonProgress;

      if (isUnlockedOrStarted) {
        (lesson.words || []).forEach((w, wIdx) => {
          const norm = normalizeWordEntry(w, wIdx);
          if (norm.hanzi && !wordMap.has(norm.hanzi)) {
            wordMap.set(norm.hanzi, norm);
          }
        });
      }
    });
  });

  if (masteredKeySet.size > 0) {
    canonicalCourses.forEach((course) => {
      (course.lessons || []).forEach((lesson) => {
        (lesson.words || []).forEach((w, wIdx) => {
          if (!isRawWordMastered(w)) return;
          const norm = normalizeWordEntry(w, wIdx);
          // Never overwrite lower-level entries with higher-HSK duplicates
          if (
            norm.hanzi &&
            !wordMap.has(norm.hanzi) &&
            getWordMasteryLevel(progress.mastery, norm) >= 1
          ) {
            wordMap.set(norm.hanzi, norm);
          }
        });
      });
    });
  }

  const defaultUnitKey = 'course_default_unit1__lesson_unit_1';
  const defaultCourse = courses.find((c) => c.id === 'course_default_unit1');
  const defaultLesson =
    defaultCourse?.lessons?.find((l) => l.id === 'lesson_unit_1') || { words: UNIT_1_WORDS };
  const defaultBossStageId = buildProportionalUnitNodes(defaultLesson.words).length;
  const defaultLp = progress.lessonProgress?.[defaultUnitKey];
  const defaultUnitDone =
    isLessonBossCompleted(defaultLesson, defaultLp) ||
    (Array.isArray(progress.completedStages) &&
      progress.completedStages.includes(defaultBossStageId));

  const wordsArray = Array.from(wordMap.values());
  const effectiveCount = defaultUnitDone
    ? Math.max(12, wordsArray.length)
    : wordsArray.length;

  return {
    unlockedWords: wordsArray,
    unlockedWordsCount: effectiveCount
  };
}

export function partitionLessonWordsIntoChunks(lessonWords = UNIT_1_WORDS) {
  const normalized = (Array.isArray(lessonWords) && lessonWords.length > 0
    ? lessonWords
    : UNIT_1_WORDS
  ).map((w, idx) => normalizeWordEntry(w, idx));

  const chunkSize = 3;
  const chunks = [];
  for (let i = 0; i < normalized.length; i += chunkSize) {
    chunks.push(normalized.slice(i, i + chunkSize));
  }
  return chunks.length > 0 ? chunks : [normalized];
}

export function collectPastLessonWords(activeCourse, activeLessonIndex = 0, currentWords = []) {
  if (!activeCourse || !Array.isArray(activeCourse.lessons) || activeLessonIndex < 1) {
    return [];
  }
  const currentHanziSet = new Set(
    (Array.isArray(currentWords) ? currentWords : []).map((w) => w?.hanzi).filter(Boolean)
  );
  const seenHanzi = new Set();
  const pastPool = [];

  for (let lIdx = 0; lIdx < activeLessonIndex; lIdx++) {
    const lesson = activeCourse.lessons[lIdx];
    if (!lesson || !Array.isArray(lesson.words)) continue;
    lesson.words.forEach((rawWord, wIdx) => {
      const norm = normalizeWordEntry(rawWord, wIdx);
      if (norm.hanzi && !currentHanziSet.has(norm.hanzi) && !seenHanzi.has(norm.hanzi)) {
        seenHanzi.add(norm.hanzi);
        pastPool.push({
          ...norm,
          pastLessonTitle: lesson.title || `Lesson ${lIdx + 1}`
        });
      }
    });
  }
  return pastPool;
}

export function buildProportionalUnitNodes(lessonWords = UNIT_1_WORDS) {
  const allNormalized = (Array.isArray(lessonWords) && lessonWords.length > 0
    ? lessonWords
    : UNIT_1_WORDS
  ).map((w, idx) => normalizeWordEntry(w, idx));

  const chunks = partitionLessonWordsIntoChunks(allNormalized);
  const totalChunks = chunks.length;
  const hasMultipleChunks = totalChunks > 1;
  const nodes = [];
  let nextNodeId = 1;

  chunks.forEach((chunkWords, chunkIdx) => {
    const partLabel = hasMultipleChunks ? ` (Group ${chunkIdx + 1}/${totalChunks})` : '';
    const shortPartBadge = hasMultipleChunks ? `Group ${chunkIdx + 1} • ` : 'Micro-Group • ';
    const chunkHanziPreview = chunkWords.map((w) => w.hanzi).join(' · ');

    // Node A — Discovery (flashcards): 2-tap 3D flashcards for this 3-word group
    nodes.push({
      id: nextNodeId,
      title: `Stage ${nextNodeId} • Discovery${partLabel}`,
      shortTitle: `${nextNodeId}. Discovery`,
      subtitle: `2-Tap 3D Flashcards (${chunkHanziPreview})`,
      description: `Explore Hanzi, Pinyin pitch contours, and context sentences for ${chunkHanziPreview}.`,
      iconName: 'Layers',
      accentColor: 'from-rose-500 to-red-600',
      nodeCategory: 'single',
      badgeText: `${shortPartBadge}3D Cards`,
      xpReward: 15,
      launchType: 'flashcards',
      allowedModalities: ['recognition'],
      words: chunkWords,
      chunkIndex: chunkIdx
    });
    nextNodeId += 1;

    // Node B — Meaning Quiz (meaning_mc): Dedicated 4-option Multiple-Choice quiz
    nodes.push({
      id: nextNodeId,
      title: `Stage ${nextNodeId} • Meaning Quiz${partLabel}`,
      shortTitle: `${nextNodeId}. Meaning Quiz`,
      subtitle: `4-Option Meaning & Pinyin Quiz (${chunkHanziPreview})`,
      description: `Test Hanzi ↔ English Meaning & Pinyin comprehension for ${chunkHanziPreview} with adaptive Pinyin visibility.`,
      iconName: 'Target',
      accentColor: 'from-indigo-500 to-blue-600',
      nodeCategory: 'single',
      badgeText: `${shortPartBadge}Meaning Quiz`,
      xpReward: 20,
      launchType: 'meaning_mc',
      allowedModalities: ['meaning_mc'],
      words: chunkWords,
      chunkIndex: chunkIdx
    });
    nextNodeId += 1;

    // Node C — Calligraphy (writing): Adaptive stroke-order writing (HanziWriter)
    nodes.push({
      id: nextNodeId,
      title: `Stage ${nextNodeId} • Calligraphy${partLabel}`,
      shortTitle: `${nextNodeId}. Calligraphy`,
      subtitle: `Adaptive Stroke Writing (${chunkHanziPreview})`,
      description: `Master stroke order through Guided, Ghost Trace, and Memory stages for ${chunkHanziPreview}.`,
      iconName: 'PenTool',
      accentColor: 'from-amber-500 to-orange-600',
      nodeCategory: 'single',
      badgeText: `${shortPartBadge}Stroke Write`,
      xpReward: 25,
      launchType: 'writing',
      allowedModalities: ['writing'],
      words: chunkWords,
      chunkIndex: chunkIdx
    });
    nextNodeId += 1;

    // Node D — Skill Mix (mixed): Interleaved Pinyin Dictation, Spoken Tones, Speaking, Cloze (选词填空), and Sentence Builder
    nodes.push({
      id: nextNodeId,
      title: `Stage ${nextNodeId} • Skill Mix${partLabel}`,
      shortTitle: `${nextNodeId}. Skill Mix`,
      subtitle: `Dictation, Tones, Speaking, Cloze & Sentence (${chunkHanziPreview})`,
      description: `Interleaves Pinyin Dictation, Spoken Tones & Sandhi, Speaking, Cloze (选词填空), and Sentence Builder for ${chunkHanziPreview}.`,
      iconName: 'Headphones',
      accentColor: 'from-emerald-500 to-teal-600',
      nodeCategory: 'mix',
      badgeText: `${shortPartBadge}Skill Mix`,
      xpReward: 25,
      launchType: 'mixed',
      allowedModalities: ['dictation', 'tone_choice', 'speaking', 'cloze', 'sentence_builder'],
      words: chunkWords,
      chunkIndex: chunkIdx
    });
    nextNodeId += 1;

    // Every 2 micro-groups (6 words), insert an intermediate Checkpoint Gauntlet node
    if ((chunkIdx + 1) % 2 === 0 && allNormalized.length >= 6) {
      const prevChunkWords = chunks[chunkIdx - 1] || [];
      const gauntletWords = [...prevChunkWords, ...chunkWords];
      const gauntletPreview = gauntletWords
        .slice(0, 6)
        .map((w) => w.hanzi)
        .join(' · ');

      nodes.push({
        id: nextNodeId,
        title: `Stage ${nextNodeId} • Checkpoint Gauntlet`,
        shortTitle: `${nextNodeId}. Checkpoint Gauntlet`,
        subtitle: `6-Word Synthesis Gauntlet (${gauntletPreview})`,
        description: `Synthesize meaning, dictation, spoken tones, grammar, and sentence context across ${gauntletWords.length} unit words.`,
        iconName: 'Flame',
        accentColor: 'from-fuchsia-600 to-rose-600',
        nodeCategory: 'gauntlet',
        badgeText: 'Checkpoint Gauntlet • Cloze & Order',
        xpReward: 25,
        launchType: 'mixed',
        allowedModalities: ['meaning_mc', 'dictation', 'tone_choice', 'cloze', 'sentence_builder'],
        words: gauntletWords,
        chunkIndex: chunkIdx
      });
      nextNodeId += 1;
    }
  });

  // Final Node: Unit Boss Battle covering the entire lesson
  nodes.push({
    id: nextNodeId,
    title: `Stage ${nextNodeId} • Unit Boss Battle`,
    shortTitle: `${nextNodeId}. Unit Boss`,
    subtitle: `Jade Dragon Guardian Battle (${allNormalized.length} Words • 15s Timer)`,
    description: 'Deplete the Boss HP bar before your 3 hearts or 15-second turn clock run out!',
    iconName: 'Trophy',
    accentColor: 'from-purple-600 to-indigo-700',
    nodeCategory: 'boss',
    badgeText: 'Boss Battle',
    xpReward: 45,
    launchType: 'boss',
    allowedModalities: ['meaning_mc', 'recognition', 'listening'],
    words: allNormalized,
    chunkIndex: totalChunks
  });

  return nodes;
}

const NON_WRITING_REVIEW_MODALITIES = [
  'meaning_mc',
  'reverse_meaning_mc',
  'listening',
  'dictation',
  'tone_choice',
  'speaking',
  'cloze',
  'sentence_builder',
  'classifier_drill',
  'dialogue_qa'
];

function shuffleArrayWithGuarantee(items = [], shiftFallback = 1) {
  const arr = [...items];
  if (arr.length <= 1) return arr;
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  const isIdenticalOrder = arr.every((item, idx) => item === items[idx]);
  if (isIdenticalOrder) {
    const offset = ((Math.max(1, shiftFallback) % (arr.length - 1)) + 1) % arr.length || 1;
    return arr.map((_, idx) => items[(idx + offset) % items.length]);
  }
  return arr;
}

const MAX_RECENT_SPIRAL_WORDS = 12;
const recentSpiralReviewWords = [];

function isRecentSpiralReviewWord(hanzi) {
  const key = String(hanzi || '').trim();
  return Boolean(key) && recentSpiralReviewWords.includes(key);
}

function recordRecentSpiralReviewWords(words = []) {
  if (!Array.isArray(words)) return;
  for (let i = 0; i < words.length; i++) {
    const key = String(words[i]?.hanzi || '').trim();
    if (!key) continue;
    const existingIdx = recentSpiralReviewWords.indexOf(key);
    if (existingIdx !== -1) recentSpiralReviewWords.splice(existingIdx, 1);
    recentSpiralReviewWords.push(key);
    while (recentSpiralReviewWords.length > MAX_RECENT_SPIRAL_WORDS) {
      recentSpiralReviewWords.shift();
    }
  }
}

/**
 * Samples up to `count` items without replacement using softened `priorityWeight`
 * and down-weighting recently sampled spiral review words by 0.25x.
 */
export function sampleWeightedWordsWithoutReplacement(words = [], count = 1) {
  if (!Array.isArray(words) || words.length === 0) return [];
  const safeCount = Math.max(0, Math.min(words.length, Math.floor(Number(count) || 0)));
  if (safeCount === 0) return [];

  const pool = [...words];
  const selected = [];

  while (selected.length < safeCount && pool.length > 0) {
    const weights = pool.map((w) => {
      const rawW = Number(w?.priorityWeight ?? w?.linguistics?.priorityWeight ?? 1.0);
      const safeRaw = Number.isFinite(rawW) && rawW > 0 ? rawW : 1.0;
      const softWeight = Math.max(0.25, 1 + (safeRaw - 1) * 0.4);
      const recencyMult = isRecentSpiralReviewWord(w?.hanzi) ? 0.25 : 1.0;
      return softWeight * recencyMult;
    });
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);

    if (totalWeight <= 0) {
      const idx = Math.floor(Math.random() * pool.length);
      selected.push(pool.splice(idx, 1)[0]);
      continue;
    }

    let r = Math.random() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        chosenIdx = i;
        break;
      }
    }
    selected.push(pool.splice(chosenIdx, 1)[0]);
  }

  recordRecentSpiralReviewWords(selected);
  return selected;
}

export function getNodeCompletionLevel(lessonProg, stageId) {
  if (!lessonProg || stageId == null) return 0;
  const raw = lessonProg.nodeLevels?.[String(stageId)];
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.min(3, Math.floor(raw)));
  }
  if (Array.isArray(lessonProg.completedStages) && lessonProg.completedStages.includes(stageId)) {
    return 3;
  }
  return 0;
}

export function migrateLessonProgressNodeLevels(
  lessonProgressMap = {},
  legacyCompletedStages = [],
  defaultLessonKey = 'course_default_unit1__lesson_unit_1'
) {
  const nextMap = {};
  Object.entries(lessonProgressMap || {}).forEach(([lessonKey, entry]) => {
    if (!entry || typeof entry !== 'object') return;
    const completed = Array.isArray(entry.completedStages) ? [...entry.completedStages] : [];
    const existingLevels =
      entry.nodeLevels && typeof entry.nodeLevels === 'object' ? { ...entry.nodeLevels } : {};
    completed.forEach((sid) => {
      const keyStr = String(sid);
      if (typeof existingLevels[keyStr] !== 'number') {
        existingLevels[keyStr] = 3;
      }
    });
    nextMap[lessonKey] = {
      unlockedStage: entry.unlockedStage || 1,
      completedStages: completed,
      nodeLevels: existingLevels
    };
  });

  if (Array.isArray(legacyCompletedStages) && legacyCompletedStages.length > 0) {
    const defEntry = nextMap[defaultLessonKey] || {
      unlockedStage: 1,
      completedStages: [],
      nodeLevels: {}
    };
    legacyCompletedStages.forEach((sid) => {
      const keyStr = String(sid);
      if (typeof defEntry.nodeLevels[keyStr] !== 'number') {
        defEntry.nodeLevels[keyStr] = 3;
      }
      if (!defEntry.completedStages.includes(sid)) {
        defEntry.completedStages.push(sid);
      }
    });
    nextMap[defaultLessonKey] = defEntry;
  }

  return nextMap;
}

export const ALLOWED_REVIEW_SESSION_SIZES = [5, 10, 20];

export function normalizeReviewSessionSize(size) {
  const num = Number(size);
  if (num === 5 || num === 10 || num === 20) return num;
  return 10;
}

/**
 * Pure deterministic progress-state migrator used for both localStorage hydration
 * and JSON backup import. Merges missing defaults from INITIAL_PROGRESS_STATE
 * without wiping mastery, SRS records, lessonProgress, skillTelemetry, tonePairStats,
 * or wordLinguisticOverrides, runs migrateLessonProgressNodeLevels when needed,
 * clamps reviewSessionSize to 5 | 10 | 20, and stamps CURRENT_SCHEMA_VERSION.
 */
export function migrateProgressState(rawProgress) {
  const baseDefaults = {
    ...INITIAL_PROGRESS_STATE,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    reviewSessionSize: 10,
    lastBackupAt: null,
    dailyStudySeconds: {
      date: null,
      seconds: 0
    },
    wordNotes: {},
    wordLinguisticOverrides: {},
    wordPriorityOverrides: {},
    knownWords: {},
    completedStages: [],
    completedStrokeRules: [],
    lessonProgress: {},
    mastery: {},
    srsData: {},
    skillTelemetry: {},
    tonePairStats: {},
    stats: { ...INITIAL_PROGRESS_STATE.stats }
  };

  if (!rawProgress || typeof rawProgress !== 'object' || Array.isArray(rawProgress)) {
    return baseDefaults;
  }

  const {
    dailyQuests: _legacyDailyQuests,
    achievements: _legacyAchievements,
    unlockedAchievements: _legacyUnlockedAchievements,
    ...clean
  } = rawProgress;

  const isSlowMode = Boolean(
    clean.isSlowMode || clean.preferredSpeed === 0.65 || clean.preferredSpeed === 0.5
  );
  const soundMuted = Boolean(clean.soundMuted);

  const rawLessonProgress =
    clean.lessonProgress && typeof clean.lessonProgress === 'object' && !Array.isArray(clean.lessonProgress)
      ? clean.lessonProgress
      : {};
  const rawCompletedStages = Array.isArray(clean.completedStages) ? clean.completedStages : [];
  const needsNodeLevelMigration =
    rawCompletedStages.length > 0 ||
    Object.values(rawLessonProgress).some(
      (entry) => entry && typeof entry === 'object' && (!entry.nodeLevels || typeof entry.nodeLevels !== 'object')
    );
  const migratedLessonProgress = needsNodeLevelMigration
    ? migrateLessonProgressNodeLevels(rawLessonProgress, rawCompletedStages)
    : { ...rawLessonProgress };

  const rawSrsSource =
    clean.srsData && typeof clean.srsData === 'object' && !Array.isArray(clean.srsData) && Object.keys(clean.srsData).length > 0
      ? clean.srsData
      : clean.srsSchedule && typeof clean.srsSchedule === 'object' && !Array.isArray(clean.srsSchedule)
      ? clean.srsSchedule
      : clean.srsData && typeof clean.srsData === 'object' && !Array.isArray(clean.srsData)
      ? clean.srsData
      : {};

  // Schema v3 Dual-Track SRS migration: upgrade legacy flat entries into { receptive, productive: null }
  // without inventing fake overdue productive reviews.
  const rawSrs = {};
  Object.entries(rawSrsSource).forEach(([srsKey, srsVal]) => {
    if (!srsKey || !srsVal || typeof srsVal !== 'object') return;
    const normalized = normalizeSrsEntry(srsVal);
    if (normalized) {
      rawSrs[srsKey] = normalized;
    }
  });

  const sanitizedKnownWords = {};
  if (clean.knownWords && typeof clean.knownWords === 'object' && !Array.isArray(clean.knownWords)) {
    Object.entries(clean.knownWords).forEach(([hanziKey, entry]) => {
      const k = String(hanziKey || '').trim();
      if (!k || !entry) return;
      if (typeof entry === 'object') {
        sanitizedKnownWords[k] = {
          markedAt:
            typeof entry.markedAt === 'number' && Number.isFinite(entry.markedAt)
              ? entry.markedAt
              : Date.now(),
          ...(typeof entry.prevMastery === 'number' && Number.isFinite(entry.prevMastery)
            ? { prevMastery: Math.max(0, Math.min(MAX_WORD_MASTERY, Math.floor(entry.prevMastery))) }
            : {})
        };
      } else if (entry === true) {
        sanitizedKnownWords[k] = { markedAt: Date.now(), prevMastery: 0 };
      }
    });
  }

  const lastBackupAt =
    typeof clean.lastBackupAt === 'number' && Number.isFinite(clean.lastBackupAt) && clean.lastBackupAt > 0
      ? clean.lastBackupAt
      : null;

  return {
    ...baseDefaults,
    ...clean,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    reviewSessionSize: normalizeReviewSessionSize(clean.reviewSessionSize),
    lastBackupAt,
    isSlowMode,
    preferredSpeed: isSlowMode ? 0.65 : 1.0,
    soundMuted,
    showTraditional: Boolean(clean.showTraditional),
    dailyGoalXp: Number(clean.dailyGoalXp) > 0 ? Number(clean.dailyGoalXp) : 30,
    totalStudySeconds: Math.max(0, Number(clean.totalStudySeconds) || 0),
    dailyStudySeconds:
      clean.dailyStudySeconds && typeof clean.dailyStudySeconds === 'object'
        ? {
            date: clean.dailyStudySeconds.date || null,
            seconds: Math.max(0, Number(clean.dailyStudySeconds.seconds) || 0)
          }
        : { date: null, seconds: 0 },
    completedStages: rawCompletedStages,
    completedStrokeRules: Array.isArray(clean.completedStrokeRules)
      ? [...clean.completedStrokeRules]
      : [],
    lessonProgress: migratedLessonProgress,
    wordNotes:
      clean.wordNotes && typeof clean.wordNotes === 'object' && !Array.isArray(clean.wordNotes)
        ? { ...clean.wordNotes }
        : {},
    wordLinguisticOverrides:
      clean.wordLinguisticOverrides &&
      typeof clean.wordLinguisticOverrides === 'object' &&
      !Array.isArray(clean.wordLinguisticOverrides)
        ? { ...clean.wordLinguisticOverrides }
        : {},
    wordPriorityOverrides:
      clean.wordPriorityOverrides &&
      typeof clean.wordPriorityOverrides === 'object' &&
      !Array.isArray(clean.wordPriorityOverrides)
        ? { ...clean.wordPriorityOverrides }
        : {},
    knownWords: sanitizedKnownWords,
    mastery:
      clean.mastery && typeof clean.mastery === 'object' && !Array.isArray(clean.mastery)
        ? { ...INITIAL_PROGRESS_STATE.mastery, ...clean.mastery }
        : { ...INITIAL_PROGRESS_STATE.mastery },
    srsData: rawSrs,
    skillTelemetry:
      clean.skillTelemetry &&
      typeof clean.skillTelemetry === 'object' &&
      !Array.isArray(clean.skillTelemetry)
        ? { ...clean.skillTelemetry }
        : {},
    tonePairStats:
      clean.tonePairStats &&
      typeof clean.tonePairStats === 'object' &&
      !Array.isArray(clean.tonePairStats)
        ? { ...clean.tonePairStats }
        : {},
    stats: {
      ...INITIAL_PROGRESS_STATE.stats,
      ...(clean.stats && typeof clean.stats === 'object' ? clean.stats : {})
    }
  };
}

export function computeNodeLevelXpMultiplier(currentNodeLevel = 0) {
  // Run 1 (0 -> 1): base XP (1.0x)
  // Run 2 (1 -> 2): +25% bonus XP (1.25x)
  // Run 3 (2 -> 3 MAX) & MAX replays: +50% bonus XP (1.5x)
  const lv = Math.max(0, Math.min(3, Math.floor(Number(currentNodeLevel) || 0)));
  if (lv >= 2) return 1.5;
  if (lv === 1) return 1.25;
  return 1.0;
}

/**
 * Pre-flight detection for Web SpeechRecognition support.
 * @returns {boolean}
 */
export function isSpeechRecognitionSupported() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
}

/**
 * @param {any[]} [words]
 * @param {string[]} [allowedModalities]
 * @param {string} [badgeText]
 * @param {number} [lessonIndex]
 * @param {any[]} [pastLessonWords]
 * @param {number} [nodeLevel]
 * @param {any[]} [unlockedWordsPool]
 * @param {any} [generativeReadiness]
 */
export function buildDynamicModalityQueue(
  words = UNIT_1_WORDS,
  allowedModalities = ['recognition'],
  badgeText = 'Dynamic Mix',
  lessonIndex = 0,
  pastLessonWords = [],
  nodeLevel = 0,
  unlockedWordsPool = [],
  generativeReadiness,
  options = {}
) {
  const cleanNodeLevel = Math.max(0, Math.floor(Number(nodeLevel) || 0));
  const speechRecAvailable =
    isSpeechRecognitionSupported() &&
    (typeof navigator === 'undefined' || navigator.onLine !== false);
  const safeWords =
    Array.isArray(words) && words.length > 0 ? words : UNIT_1_WORDS;
  const normalizedSafeWords = safeWords.map((w, idx) => ({
    ...normalizeWordEntry(w, idx),
    __origIdx: idx
  }));
  const safeWordHanziSet = new Set(normalizedSafeWords.map((w) => w.hanzi).filter(Boolean));

  const rawBaseModes =
    Array.isArray(allowedModalities) && allowedModalities.length > 0
      ? [...allowedModalities]
      : ['recognition'];

  // Substitute 'speaking' with 'listening' (Audio Dictation) when SpeechRecognition is unavailable or offline
  const normalizedBaseModes = rawBaseModes.map((m) =>
    m === 'speaking' && !speechRecAvailable ? 'listening' : m
  );

  // Mix reverse_meaning_mc into meaning_mc nodes on Run 2 (nodeLevel === 1) and alongside cloze on Run 3 (nodeLevel >= 2)
  const baseModes = Array.from(new Set(normalizedBaseModes));
  if (baseModes.includes('meaning_mc')) {
    if (cleanNodeLevel === 1 && !baseModes.includes('reverse_meaning_mc')) {
      baseModes.unshift('reverse_meaning_mc');
    } else if (cleanNodeLevel >= 2) {
      if (!baseModes.includes('cloze')) {
        baseModes.unshift('cloze');
      }
      if (!baseModes.includes('reverse_meaning_mc')) {
        baseModes.unshift('reverse_meaning_mc');
      }
    }
  } else if (
    cleanNodeLevel >= 1 &&
    baseModes.length > 1 &&
    !baseModes.every((m) => m === 'writing') &&
    !baseModes.includes('reverse_meaning_mc')
  ) {
    baseModes.push('reverse_meaning_mc');
  }

  const effectiveUnlockedPool =
    Array.isArray(unlockedWordsPool) && unlockedWordsPool.length > 0
      ? unlockedWordsPool
      : [...normalizedSafeWords, ...(Array.isArray(pastLessonWords) ? pastLessonWords : [])];

  const isSentenceBuilderPoolReady =
    filterWordsWithRealSentenceBuilder(effectiveUnlockedPool).length >=
    MIN_REAL_SENTENCES_FOR_CONTEXT_MODES;
  const isClozePoolReady =
    filterWordsWithRealCloze(effectiveUnlockedPool, {
      discoveredWords: effectiveUnlockedPool
    }).length >= MIN_REAL_SENTENCES_FOR_CONTEXT_MODES;

  // Phase 4 Adventure Map Run 2 & Run 3 Generative Modality Integration (strictly gated on scoped generativeReadiness)
  const isPureWritingOnly = rawBaseModes.every((m) => m === 'writing');
  const hasWritingInNode = rawBaseModes.includes('writing');
  const isMeaningOrMultiNode =
    rawBaseModes.includes('meaning_mc') ||
    rawBaseModes.includes('reverse_meaning_mc') ||
    rawBaseModes.length > 1;
  const isGenerativeAllowedForLesson =
    Boolean(generativeReadiness) &&
    (lessonIndex >= 1 ||
      (effectiveUnlockedPool.length >= 12 &&
        (!Number.isFinite(generativeReadiness?.unlockedWordsCount) ||
          generativeReadiness.unlockedWordsCount <= effectiveUnlockedPool.length)));

  if (isGenerativeAllowedForLesson && !isPureWritingOnly) {
    if (cleanNodeLevel === 1) {
      // Run 2: include open_cloze in Meaning Quiz, Skill Mix & Gauntlet; include contextual_writing alongside writing in Skill Mix & Gauntlet
      if (isMeaningOrMultiNode && generativeReadiness.open_cloze?.unlocked && !baseModes.includes('open_cloze')) {
        baseModes.push('open_cloze');
      }
      if (
        hasWritingInNode &&
        rawBaseModes.length > 1 &&
        generativeReadiness.contextual_writing?.unlocked &&
        !baseModes.includes('contextual_writing')
      ) {
        baseModes.push('contextual_writing');
      }
    } else if (cleanNodeLevel >= 2) {
      // Run 3 MAX Trial: mix unlocked generative modes into Discovery, Meaning Quiz, Skill Mix & Gauntlet
      const run3GenerativeCandidates = [
        'translation_prod',
        'open_cloze',
        'syntax_transform',
        'error_spotter',
        'contextual_writing'
      ];
      run3GenerativeCandidates.forEach((gMode) => {
        if (generativeReadiness[gMode]?.unlocked && !baseModes.includes(gMode)) {
          baseModes.push(gMode);
        }
      });
    }
  }

  const classifierGate = getClassifierDrillUnlockStatus(effectiveUnlockedPool);
  const dialogueGate = getDialogueQaUnlockStatus(effectiveUnlockedPool);

  // Strictly enforce minimum vocabulary & lesson gates for classifier_drill, dialogue_qa, and generative modes
  const GENERATIVE_GATE_KEYS = new Set([
    'translation_prod',
    'open_cloze',
    'syntax_transform',
    'error_spotter',
    'contextual_writing',
    'grammar_lab',
    'micro_reading',
    'paragraph_cloze'
  ]);
  const gatedModes = baseModes.filter((m) => {
    if (m === 'classifier_drill') return lessonIndex >= 1 && classifierGate.unlocked;
    if (m === 'dialogue_qa') return lessonIndex >= 1 && dialogueGate.unlocked;
    if (GENERATIVE_GATE_KEYS.has(m)) {
      return isGenerativeAllowedForLesson && Boolean(generativeReadiness?.[m]?.unlocked);
    }
    return true;
  });

  if (
    lessonIndex >= 2 &&
    isClozePoolReady &&
    gatedModes.length > 1 &&
    !gatedModes.includes('cloze')
  ) {
    gatedModes.push('cloze');
  }
  const modes = gatedModes.length > 0 ? gatedModes : ['recognition'];
  const isMixedMultiSkillNode =
    modes.length > 1 && !modes.every((m) => m === 'writing');

  const classifierMatchesWord = (item, w) => {
    if (!item || !w?.hanzi) return false;
    return item.nounHanzi === w.hanzi || item.sourceWord?.hanzi === w.hanzi;
  };

  const dialogueMatchesWord = (pair, w) => {
    if (!pair || !w?.hanzi) return false;
    return pair.sourceWord?.hanzi === w.hanzi;
  };

  // Core modes stay bound to safeWords; never displace a target micro-group word with an unrelated global item
  const coreModes = modes.filter((m) => m !== 'classifier_drill' && m !== 'dialogue_qa');
  const rawActiveCoreModes = coreModes.length > 0 ? coreModes : modes;

  // On Run 3 MAX Trial (nodeLevel >= 2), prioritize active-production/context & unlocked generative modalities
  const RUN3_PRIORITY_ORDER = [
    'translation_prod',
    'open_cloze',
    'syntax_transform',
    'error_spotter',
    'contextual_writing',
    'cloze',
    'sentence_builder',
    'reverse_meaning_mc',
    'dictation',
    'tone_choice',
    'listening',
    'speaking',
    'meaning_mc',
    'recognition',
    'writing'
  ];
  const activeCoreModes =
    cleanNodeLevel >= 2
      ? [...rawActiveCoreModes].sort((a, b) => {
          const idxA = RUN3_PRIORITY_ORDER.indexOf(a);
          const idxB = RUN3_PRIORITY_ORDER.indexOf(b);
          return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
        })
      : rawActiveCoreModes;

  // Permute & shuffle word order when nodeLevel >= 1 so Run 1, Run 2, and Run 3 never present words in the same sequence
  const totalWords = normalizedSafeWords.length;
  const pass1Words =
    cleanNodeLevel === 0
      ? normalizedSafeWords
      : shuffleArrayWithGuarantee(normalizedSafeWords, cleanNodeLevel);
  const pass2Words =
    cleanNodeLevel === 0
      ? normalizedSafeWords
      : shuffleArrayWithGuarantee(normalizedSafeWords, cleanNodeLevel + 1);
  const permutedWordsSequence = [...pass1Words, ...pass2Words];

  // Guarantee thorough per-word practice for 2–4 word Adventure Map micro-groups (2 passes),
  // while capping larger pools cleanly and honoring explicit session caps (`options.maxSteps`).
  const rawMaxSteps = Number(options?.maxSteps);
  const hasExplicitMaxSteps = Number.isFinite(rawMaxSteps) && rawMaxSteps > 0;
  const targetSteps = hasExplicitMaxSteps
    ? Math.max(1, Math.min(totalWords, Math.floor(rawMaxSteps)))
    : totalWords <= 4
    ? totalWords * 2
    : Math.min(8, totalWords);
  const coreQueue = [];
  const usedClassifierIds = new Set();
  const usedDialogueIds = new Set();
  let injectedCoreClassifier = false;
  let injectedCoreDialogue = false;

  // Modality shift by nodeLevel: Run 1 -> +0, Run 2 -> +1, Run 3+ -> +2+
  const modalityLevelOffset = cleanNodeLevel;

  for (let i = 0; i < targetSteps; i++) {
    const word = permutedWordsSequence[i % permutedWordsSequence.length];
    const passIdx = Math.floor(i / Math.max(1, totalWords));
    const origWordIdx = typeof word.__origIdx === 'number' ? word.__origIdx : i;
    const prev1 = coreQueue.length >= 1 ? coreQueue[coreQueue.length - 1].modality : null;
    const prev2 = coreQueue.length >= 2 ? coreQueue[coreQueue.length - 2].modality : null;

    const candidates = activeCoreModes.filter((m) => !(m === prev1 && m === prev2));
    const poolToPick = candidates.length > 0 ? candidates : activeCoreModes;
    const shiftedModalityIndex =
      (origWordIdx + passIdx + modalityLevelOffset) % poolToPick.length;
    let chosenModality = poolToPick[shiftedModalityIndex];
    let classifierItem = null;
    let dialoguePair = null;
    const stepWord = word;

    // On second pass of mixed nodes (Lesson 2+ ONLY), inject classifier_drill / dialogue_qa in-place ONLY when its noun/sourceWord is explicitly in safeWords
    if (lessonIndex >= 1 && isMixedMultiSkillNode && i >= totalWords) {
      if (classifierGate.unlocked && !injectedCoreClassifier) {
        const matchClf = classifierGate.items.find(
          (it) =>
            !usedClassifierIds.has(it.id) &&
            classifierMatchesWord(it, word) &&
            (safeWordHanziSet.has(it.nounHanzi) || safeWordHanziSet.has(it.sourceWord?.hanzi))
        );
        if (matchClf) {
          chosenModality = 'classifier_drill';
          classifierItem = { ...matchClf, sourceWord: word };
          usedClassifierIds.add(matchClf.id);
          injectedCoreClassifier = true;
        }
      }
      if (
        chosenModality !== 'classifier_drill' &&
        dialogueGate.unlocked &&
        !injectedCoreDialogue
      ) {
        const matchQa = dialogueGate.pairs.find(
          (p) =>
            !usedDialogueIds.has(p.id) &&
            dialogueMatchesWord(p, word) &&
            Boolean(p.sourceWord?.hanzi && safeWordHanziSet.has(p.sourceWord.hanzi))
        );
        if (matchQa) {
          chosenModality = 'dialogue_qa';
          dialoguePair = { ...matchQa, sourceWord: word };
          usedDialogueIds.add(matchQa.id);
          injectedCoreDialogue = true;
        }
      }
    }

    // Handle explicit single-mode classifier_drill / dialogue_qa requests (Lesson 2+ ONLY, strictly matching safeWords)
    if (chosenModality === 'classifier_drill' && !classifierItem) {
      const matchClf =
        lessonIndex >= 1
          ? classifierGate.items.find(
              (it) =>
                !usedClassifierIds.has(it.id) &&
                (classifierMatchesWord(it, word) ||
                  safeWordHanziSet.has(it.nounHanzi) ||
                  safeWordHanziSet.has(it.sourceWord?.hanzi))
            )
          : null;
      if (matchClf) {
        classifierItem = matchClf;
        usedClassifierIds.add(matchClf.id);
      } else {
        chosenModality = cleanNodeLevel >= 1 ? 'reverse_meaning_mc' : 'meaning_mc';
      }
    } else if (chosenModality === 'dialogue_qa' && !dialoguePair) {
      const matchQa =
        lessonIndex >= 1
          ? dialogueGate.pairs.find(
              (p) =>
                !usedDialogueIds.has(p.id) &&
                Boolean(p.sourceWord?.hanzi && safeWordHanziSet.has(p.sourceWord.hanzi)) &&
                (dialogueMatchesWord(p, word) || safeWordHanziSet.has(p.sourceWord?.hanzi))
            )
          : null;
      if (matchQa) {
        dialoguePair = matchQa;
        usedDialogueIds.add(matchQa.id);
      } else {
        chosenModality = cleanNodeLevel >= 1 ? 'reverse_meaning_mc' : 'meaning_mc';
      }
    }

    // Real-sentence guardrail: require >=4 real pool sentences AND a real non-null sentence for stepWord
    if (chosenModality === 'cloze' || chosenModality === 'sentence_builder') {
      let hasRealContextForStep = false;
      if (chosenModality === 'sentence_builder' && isSentenceBuilderPoolReady) {
        try {
          hasRealContextForStep =
            buildSentenceBuilderPuzzle(stepWord, effectiveUnlockedPool, null, {
              recordRecency: false
            }) !== null;
        } catch {
          hasRealContextForStep = false;
        }
      } else if (chosenModality === 'cloze' && isClozePoolReady) {
        try {
          hasRealContextForStep =
            buildClozeExerciseData(stepWord, effectiveUnlockedPool, i, cleanNodeLevel, {
              discoveredWords: effectiveUnlockedPool,
              recordRecency: false
            }) !== null;
        } catch {
          hasRealContextForStep = false;
        }
      }
      if (!hasRealContextForStep) {
        const fallbackQuizMode = cleanNodeLevel >= 1 ? 'reverse_meaning_mc' : 'meaning_mc';
        chosenModality =
          (i + modalityLevelOffset) % 2 === 0
            ? fallbackQuizMode
            : activeCoreModes.includes('listening')
            ? 'listening'
            : fallbackQuizMode;
      }
    }

    coreQueue.push({
      stepId: `mix_${stepWord.id}_${chosenModality}_lv${cleanNodeLevel}_${i}`,
      word: stepWord,
      modality: chosenModality,
      classifierItem,
      dialoguePair,
      isPastLessonReview: false,
      reason: `${badgeText} • ${MODALITY_META[chosenModality]?.label || chosenModality}`
    });
  }

  // On Run 3 MAX Trial (nodeLevel >= 2), shuffle the queue so the question sequence is fully randomized
  if (cleanNodeLevel >= 2 && coreQueue.length > 2) {
    const shuffledCore = shuffleArrayWithGuarantee(coreQueue, 2);
    coreQueue.splice(0, coreQueue.length, ...shuffledCore);
  }

  // Sporadic Spiral Review of Past Lessons (Strictly Excluding Writing)
  // Run 2+ (nodeLevel >= 1) adds +1 past-lesson review item (strictly excluding writing)
  const hasOnlyWriting = modes.every((m) => m === 'writing');
  if (
    lessonIndex >= 1 &&
    !hasOnlyWriting &&
    Array.isArray(pastLessonWords) &&
    pastLessonWords.length > 0
  ) {
    const normalizedPastWords = pastLessonWords.map((w, idx) => normalizeWordEntry(w, 100 + idx));
    const pastWordHanziSet = new Set(normalizedPastWords.map((w) => w.hanzi).filter(Boolean));
    const pastMatchingClassifiers = classifierGate.unlocked
      ? classifierGate.items.filter(
          (it) => it.sourceWord?.hanzi && pastWordHanziSet.has(it.sourceWord.hanzi)
        )
      : [];
    const pastMatchingDialogues = dialogueGate.unlocked
      ? dialogueGate.pairs.filter(
          (p) => p.sourceWord?.hanzi && pastWordHanziSet.has(p.sourceWord.hanzi)
        )
      : [];

    // Strictly exclude 'writing' and 'contextual_writing' from allowed review modalities
    const validReviewModes = modes
      .map((m) => (m === 'recognition' ? 'meaning_mc' : m))
      .filter(
        (m) =>
          m !== 'writing' &&
          m !== 'contextual_writing' &&
          NON_WRITING_REVIEW_MODALITIES.includes(m)
      );
    if (cleanNodeLevel >= 1 && !validReviewModes.includes('reverse_meaning_mc')) {
      validReviewModes.push('reverse_meaning_mc');
    }
    if (pastMatchingDialogues.length > 0 && !validReviewModes.includes('dialogue_qa')) {
      validReviewModes.push('dialogue_qa');
    }
    if (pastMatchingClassifiers.length > 0 && !validReviewModes.includes('classifier_drill')) {
      validReviewModes.push('classifier_drill');
    }
    const reviewModePool =
      validReviewModes.length > 0
        ? validReviewModes
        : ['reverse_meaning_mc', 'meaning_mc', 'listening', 'cloze'];
    const fallbackPastModes =
      cleanNodeLevel >= 1
        ? [
            'reverse_meaning_mc',
            'tone_choice',
            'dictation',
            'cloze',
            ...(speechRecAvailable ? ['speaking'] : [])
          ]
        : [
            'meaning_mc',
            'tone_choice',
            'dictation',
            ...(speechRecAvailable ? ['speaking'] : []),
            'cloze'
          ];

    // ~20% of the node's question queue (1 to 2 review items) + 1 extra item on Run 2/3 (nodeLevel >= 1)
    const baseReviewCount = coreQueue.length >= 6 ? 2 : 1;
    const extraNodeLevelReview = cleanNodeLevel >= 1 ? 1 : 0;
    const reviewCount = Math.min(
      normalizedPastWords.length,
      baseReviewCount + extraNodeLevelReview
    );

    // Pick distinct past-lesson words using priorityWeight-weighted sampling without replacement
    const unlockedWeightByHanzi = new Map();
    if (Array.isArray(unlockedWordsPool)) {
      unlockedWordsPool.forEach((uw) => {
        if (uw?.hanzi) {
          unlockedWeightByHanzi.set(uw.hanzi, uw);
        }
      });
    }
    const weightedPastCandidates = normalizedPastWords.map((pw) => {
      const enrichedRef = unlockedWeightByHanzi.get(pw.hanzi);
      if (!enrichedRef) return pw;
      return {
        ...pw,
        priorityTier: pw.priorityTier || enrichedRef.priorityTier,
        priorityWeight:
          typeof pw.priorityWeight === 'number'
            ? pw.priorityWeight
            : enrichedRef.priorityWeight ?? enrichedRef.linguistics?.priorityWeight ?? 1.0,
        srsMultiplier:
          typeof pw.srsMultiplier === 'number'
            ? pw.srsMultiplier
            : enrichedRef.srsMultiplier ?? enrichedRef.linguistics?.srsMultiplier ?? 1.0
      };
    });
    const selectedReviewWords = sampleWeightedWordsWithoutReplacement(
      weightedPastCandidates,
      reviewCount
    );
    const insertSlots = [2, 5, 7];

    selectedReviewWords.forEach((normalizedRev, rIdx) => {
      // Strictly never 'writing' or 'contextual_writing'
      const chosenReviewModality =
        reviewModePool[(rIdx + cleanNodeLevel + Math.floor(Math.random() * reviewModePool.length)) % reviewModePool.length];
      let safeReviewModality =
        chosenReviewModality === 'writing' || chosenReviewModality === 'contextual_writing'
          ? 'meaning_mc'
          : chosenReviewModality;
      let revClassifierItem = null;
      let revDialoguePair = null;
      let revStepWord = normalizedRev;

      if (safeReviewModality === 'dialogue_qa') {
        const matchedPastQa =
          pastMatchingDialogues.find(
            (p) => !usedDialogueIds.has(p.id) && p.sourceWord?.hanzi === normalizedRev.hanzi
          ) ||
          pastMatchingDialogues.find((p) => !usedDialogueIds.has(p.id));
        if (matchedPastQa && pastWordHanziSet.has(matchedPastQa.sourceWord?.hanzi)) {
          revDialoguePair = matchedPastQa;
          usedDialogueIds.add(matchedPastQa.id);
          revStepWord = matchedPastQa.sourceWord;
        } else {
          safeReviewModality = fallbackPastModes[rIdx % fallbackPastModes.length];
        }
      } else if (safeReviewModality === 'classifier_drill') {
        const matchedPastClf =
          pastMatchingClassifiers.find(
            (it) => !usedClassifierIds.has(it.id) && it.sourceWord?.hanzi === normalizedRev.hanzi
          ) ||
          pastMatchingClassifiers.find((it) => !usedClassifierIds.has(it.id));
        if (matchedPastClf && pastWordHanziSet.has(matchedPastClf.sourceWord?.hanzi)) {
          revClassifierItem = matchedPastClf;
          usedClassifierIds.add(matchedPastClf.id);
          revStepWord = matchedPastClf.sourceWord;
        } else {
          safeReviewModality = fallbackPastModes[rIdx % fallbackPastModes.length];
        }
      }

      if (safeReviewModality === 'cloze' || safeReviewModality === 'sentence_builder') {
        let hasRealContextForReview = false;
        if (safeReviewModality === 'sentence_builder' && isSentenceBuilderPoolReady) {
          try {
            hasRealContextForReview =
              buildSentenceBuilderPuzzle(revStepWord, effectiveUnlockedPool, null, {
                recordRecency: false
              }) !== null;
          } catch {
            hasRealContextForReview = false;
          }
        } else if (safeReviewModality === 'cloze' && isClozePoolReady) {
          try {
            hasRealContextForReview =
              buildClozeExerciseData(revStepWord, effectiveUnlockedPool, rIdx, cleanNodeLevel, {
                discoveredWords: effectiveUnlockedPool,
                recordRecency: false
              }) !== null;
          } catch {
            hasRealContextForReview = false;
          }
        }
        if (!hasRealContextForReview) {
          safeReviewModality =
            rIdx % 2 === 0
              ? cleanNodeLevel >= 1
                ? 'reverse_meaning_mc'
                : 'meaning_mc'
              : 'listening';
        }
      }

      const reviewItem = {
        stepId: `spiral_review_${revStepWord.id}_${safeReviewModality}_${rIdx}`,
        word: revStepWord,
        modality: safeReviewModality,
        classifierItem: revClassifierItem,
        dialoguePair: revDialoguePair,
        isPastLessonReview: true,
        reviewBadge: 'Past Lesson Review',
        reason: `Past Lesson Review • ${MODALITY_META[safeReviewModality]?.label || safeReviewModality}`
      };

      const insertAt = Math.min(coreQueue.length, insertSlots[rIdx] ?? coreQueue.length);
      coreQueue.splice(insertAt, 0, reviewItem);
    });
  }

  return coreQueue;
}

export function getBossDifficultyConfig(nodeLevel = 0) {
  const lv = Math.max(0, Math.floor(Number(nodeLevel) || 0));
  if (lv === 0) {
    return {
      baseQuestionCount: 6,
      maxPastReview: 2,
      turnSeconds: 15,
      totalTimeLimitSec: null,
      allowPinyinHint: true,
      tierLabel: 'Run 1/3 • Guardian Trial'
    };
  }
  if (lv === 1) {
    return {
      baseQuestionCount: 8,
      maxPastReview: 2,
      turnSeconds: 12,
      totalTimeLimitSec: 90,
      allowPinyinHint: true,
      tierLabel: 'Run 2/3 • Enraged Guardian'
    };
  }
  return {
    baseQuestionCount: 10,
    maxPastReview: 2,
    turnSeconds: 9,
    totalTimeLimitSec: 75,
    allowPinyinHint: false,
    tierLabel: 'Trial 3/3 • Jade Emperor'
  };
}

export function buildBossQuestionsForWords(
  words = UNIT_1_WORDS,
  pastLessonWords = [],
  nodeLevel = 0,
  sameCourseWords = []
) {
  const cleanNodeLevel = Math.max(0, Math.floor(Number(nodeLevel) || 0));
  const bossCfg = getBossDifficultyConfig(cleanNodeLevel);
  const normalizedPool = (words.length > 0 ? words : UNIT_1_WORDS).map((w, idx) =>
    normalizeWordEntry(w, idx)
  );
  const normalizedPastPool = (Array.isArray(pastLessonWords) ? pastLessonWords : []).map((w, idx) =>
    normalizeWordEntry(w, 200 + idx)
  );

  const ctxObj = Array.isArray(sameCourseWords)
    ? { sameCourseWords }
    : sameCourseWords && typeof sameCourseWords === 'object'
    ? sameCourseWords
    : {};

  const bossDistractorContext = {
    currentLessonWords: normalizedPool,
    pastLessonWords: normalizedPastPool,
    discoveredWords: ctxObj.discoveredWords || [],
    lessonWords: [
      ...normalizedPool,
      ...normalizedPastPool,
      ...(Array.isArray(ctxObj.lessonWords) ? ctxObj.lessonWords : [])
    ],
    sameCourseWords: ctxObj.sameCourseWords || [],
    sameHskBandWords: ctxObj.sameHskBandWords || [],
    unlockedWords: ctxObj.unlockedWords || []
  };

  const recentBossDistractors = new Set();

  const createQuestionForWord = (word, idx, isPastReview = false, questionType = 'meaning') => {
    const pickedDistractors = selectPedagogicalDistractors(word, 3, {
      ...bossDistractorContext,
      excludeRecentlyUsedHanzi: recentBossDistractors,
      seed: idx + cleanNodeLevel * 5,
      randomize: true
    });
    recentBossDistractors.clear();
    pickedDistractors.forEach((d) => {
      if (d?.hanzi) recentBossDistractors.add(d.hanzi);
    });
    const d1 = pickedDistractors[0] || UNIT_1_WORDS[0];
    const d2 = pickedDistractors[1] || UNIT_1_WORDS[1];
    const d3 = pickedDistractors[2] || UNIT_1_WORDS[2];

    const permuteBossOptions = (opts) => fisherYatesShuffle(opts);

    if (questionType === 'reverse_meaning') {
      const reverseOpts = [
        { id: `${word.id}_rm_correct_${idx}`, text: word.hanzi, isCorrect: true },
        { id: `${word.id}_rm_d1_${idx}`, text: d1.hanzi, isCorrect: false },
        { id: `${word.id}_rm_d2_${idx}`, text: d2.hanzi, isCorrect: false },
        { id: `${word.id}_rm_d3_${idx}`, text: d3.hanzi, isCorrect: false }
      ];
      const rotatedReverseOpts = permuteBossOptions(reverseOpts, idx + 2);

      return {
        id: `boss_q_rev_meaning_${word.id}_${idx}`,
        wordId: word.id,
        questionType: 'reverse_meaning',
        optionsHavePinyin: true,
        optionsAreHanzi: true,
        isPastLessonReview: isPastReview,
        reviewBadge: isPastReview ? 'Past Lesson Review' : null,
        prompt: 'Select the Mandarin characters (Hanzi) that match this English meaning:',
        focusHanzi: word.hanzi,
        displayFocusText: `"${word.meaning || word.english}"`,
        focusPinyin: 'Active Recall • Meaning → Hanzi',
        speechText: word.hanzi,
        explanation: `${word.hanzi} (${word.pinyin}) means "${word.meaning || word.english}".`,
        options: rotatedReverseOpts
      };
    }

    if (questionType === 'cloze') {
      const clozeData = buildClozeExerciseData(
        word,
        [...normalizedPool, ...normalizedPastPool],
        idx + 3,
        cleanNodeLevel,
        bossDistractorContext
      );
      if (clozeData) {
        const clozeOpts = clozeData.options.map((opt, oIdx) => ({
          id: `${word.id}_clz_${oIdx}_${idx}`,
          text: opt.hanzi,
          isCorrect: Boolean(opt.isCorrect)
        }));

        return {
          id: `boss_q_cloze_${word.id}_${idx}`,
          wordId: word.id,
          questionType: 'cloze',
          optionsHavePinyin: true,
          optionsAreHanzi: true,
          isPastLessonReview: isPastReview,
          reviewBadge: isPastReview ? 'Past Lesson Review' : null,
          prompt: 'Choose the Mandarin word that best completes the sentence blank [ ___ ]:',
          focusHanzi: word.hanzi,
          displayFocusText: clozeData.blankSentence,
          focusPinyin: `"${clozeData.englishSentence}"`,
          clozePinyin: clozeData.pinyinSentence,
          speechText: clozeData.mandarinSentence || word.exampleHanzi || word.hanzi,
          explanation: `${clozeData.mandarinSentence} (${clozeData.pinyinSentence}) — "${clozeData.englishSentence}"`,
          options: clozeOpts
        };
      }
      return createQuestionForWord(
        word,
        idx,
        isPastReview,
        cleanNodeLevel >= 1 ? 'reverse_meaning' : 'meaning'
      );
    }

    if (questionType === 'meaning') {
      const meaningOpts = [
        { id: `${word.id}_m_correct_${idx}`, text: word.meaning || word.english, isCorrect: true },
        { id: `${word.id}_m_d1_${idx}`, text: d1.meaning || d1.english, isCorrect: false },
        { id: `${word.id}_m_d2_${idx}`, text: d2.meaning || d2.english, isCorrect: false },
        { id: `${word.id}_m_d3_${idx}`, text: d3.meaning || d3.english, isCorrect: false }
      ];
      const rotatedMeaningOpts = permuteBossOptions(meaningOpts, idx);

      return {
        id: `boss_q_meaning_${word.id}_${idx}`,
        wordId: word.id,
        questionType: 'meaning',
        optionsHavePinyin: false,
        optionsAreHanzi: false,
        isPastLessonReview: isPastReview,
        reviewBadge: isPastReview ? 'Past Lesson Review' : null,
        prompt: 'Select the correct English meaning for this Mandarin word:',
        focusHanzi: word.hanzi,
        displayFocusText: word.hanzi,
        focusPinyin: word.pinyin,
        speechText: word.hanzi,
        explanation: `${word.hanzi} (${word.pinyin}) means "${word.meaning || word.english}".`,
        options: rotatedMeaningOpts
      };
    }

    const pinyinOpts = [
      {
        id: `${word.id}_p_correct_${idx}`,
        text: `${word.pinyin} — "${extractPrimaryMeaning(word.meaning || word.english)}"`,
        isCorrect: true
      },
      {
        id: `${word.id}_p_d1_${idx}`,
        text: `${d1.pinyin} — "${extractPrimaryMeaning(d1.meaning || d1.english)}"`,
        isCorrect: false
      },
      {
        id: `${word.id}_p_d2_${idx}`,
        text: `${d2.pinyin} — "${extractPrimaryMeaning(d2.meaning || d2.english)}"`,
        isCorrect: false
      },
      {
        id: `${word.id}_p_d3_${idx}`,
        text: `${d3.pinyin} — "${extractPrimaryMeaning(d3.meaning || d3.english)}"`,
        isCorrect: false
      }
    ];
    const rotatedPinyinOpts = permuteBossOptions(pinyinOpts, idx + 1);

    return {
      id: `boss_q_pinyin_${word.id}_${idx}`,
      wordId: word.id,
      questionType: 'pinyin',
      optionsHavePinyin: true,
      optionsAreHanzi: false,
      isPastLessonReview: isPastReview,
      reviewBadge: isPastReview ? 'Past Lesson Review' : null,
      prompt: `Which Pinyin & meaning matches "${word.hanzi}" in "${word.exampleHanzi}"?`,
      focusHanzi: word.hanzi,
      displayFocusText: word.hanzi,
      focusPinyin: 'Identify Pinyin & Meaning',
      speechText: word.exampleHanzi || word.hanzi,
      explanation: `${word.exampleHanzi} (${word.examplePinyin}) — "${word.exampleEnglish}"`,
      options: rotatedPinyinOpts
    };
  };

  // Shuffle normalizedPool uniformly via Fisher-Yates so large lessons sample across all distinct words
  const shuffledNormalizedPool = fisherYatesShuffle(normalizedPool);

  const questions = [];
  const usedPairs = new Set();
  const pushDistinctQuestion = (word, seqIdx, qType) => {
    const q = createQuestionForWord(word, seqIdx, false, qType);
    questions.push(q);
    usedPairs.add(`${word.id}__${qType}`);
  };

  const runTypeCycle =
    cleanNodeLevel === 0
      ? ['meaning', 'pinyin']
      : cleanNodeLevel === 1
      ? ['reverse_meaning', 'cloze', 'pinyin', 'meaning']
      : ['cloze', 'reverse_meaning', 'pinyin', 'meaning'];

  // Pass 1: 1 question per distinct word across shuffledNormalizedPool up to baseQuestionCount
  // (e.g., 15-word lesson covers 6/8/10 distinct words instead of 3-5 words repeated twice)
  for (
    let idx = 0;
    idx < shuffledNormalizedPool.length && questions.length < bossCfg.baseQuestionCount;
    idx++
  ) {
    const word = shuffledNormalizedPool[idx];
    const firstType = runTypeCycle[idx % runTypeCycle.length];
    pushDistinctQuestion(word, idx * 2, firstType);
  }

  // Pass 2: ONLY when the lesson has fewer distinct words than baseQuestionCount,
  // add a second distinct question type per word before any extra-type filler loop
  if (questions.length < bossCfg.baseQuestionCount) {
    for (
      let idx = 0;
      idx < shuffledNormalizedPool.length && questions.length < bossCfg.baseQuestionCount;
      idx++
    ) {
      const word = shuffledNormalizedPool[idx];
      const secondType = runTypeCycle[(idx + 1) % runTypeCycle.length];
      pushDistinctQuestion(word, idx * 2 + 1, secondType);
    }
  }

  // If a smaller lesson produces fewer than baseQuestionCount items, expand with distinct
  // additional question types across lesson words without repeating identical (wordId, questionType) back-to-back.
  const extraTypeCycle =
    cleanNodeLevel === 0
      ? ['reverse_meaning', 'cloze', 'meaning', 'pinyin']
      : ['reverse_meaning', 'cloze', 'pinyin', 'meaning'];
  let extraSeq = questions.length + 100;
  let guard = 0;
  while (
    questions.length < bossCfg.baseQuestionCount &&
    shuffledNormalizedPool.length > 0 &&
    guard < bossCfg.baseQuestionCount * 6
  ) {
    guard += 1;
    const prevQ = questions[questions.length - 1];
    let chosenWord = null;
    let chosenType = null;

    // Pass 1: find an unused (wordId, questionType) pair that doesn't match prevQ's wordId+type
    for (let wOffset = 0; wOffset < shuffledNormalizedPool.length && !chosenWord; wOffset++) {
      const candWord =
        shuffledNormalizedPool[(guard + wOffset) % shuffledNormalizedPool.length];
      for (let tIdx = 0; tIdx < extraTypeCycle.length; tIdx++) {
        const candType = extraTypeCycle[(guard + tIdx) % extraTypeCycle.length];
        const pairKey = `${candWord.id}__${candType}`;
        const sameAsPrev =
          prevQ && prevQ.wordId === candWord.id && prevQ.questionType === candType;
        if (!usedPairs.has(pairKey) && !sameAsPrev) {
          chosenWord = candWord;
          chosenType = candType;
          break;
        }
      }
    }

    // Pass 2 (tiny 1-2 word deck): allow reusing a pair as long as not identical back-to-back
    if (!chosenWord) {
      for (let wOffset = 0; wOffset < shuffledNormalizedPool.length && !chosenWord; wOffset++) {
        const candWord =
          shuffledNormalizedPool[(guard + wOffset) % shuffledNormalizedPool.length];
        for (let tIdx = 0; tIdx < extraTypeCycle.length; tIdx++) {
          const candType = extraTypeCycle[(guard + tIdx) % extraTypeCycle.length];
          const sameAsPrev =
            prevQ && prevQ.wordId === candWord.id && prevQ.questionType === candType;
          if (!sameAsPrev) {
            chosenWord = candWord;
            chosenType = candType;
            break;
          }
        }
      }
    }

    if (!chosenWord) break;
    pushDistinctQuestion(chosenWord, extraSeq++, chosenType);
  }

  let baseQuestions = questions.slice(0, bossCfg.baseQuestionCount);
  if (cleanNodeLevel >= 1) {
    baseQuestions = shuffleArrayWithGuarantee(baseQuestions, cleanNodeLevel);
  }

  // Prevent identical (wordId, questionType) pairs from appearing back-to-back after shuffling
  for (let i = 1; i < baseQuestions.length; i++) {
    const prev = baseQuestions[i - 1];
    const curr = baseQuestions[i];
    if (prev.wordId === curr.wordId && prev.questionType === curr.questionType) {
      const swapIdx = baseQuestions.findIndex(
        (cand, idx) =>
          idx > i &&
          (cand.wordId !== prev.wordId || cand.questionType !== prev.questionType)
      );
      if (swapIdx > i) {
        const tmp = baseQuestions[i];
        baseQuestions[i] = baseQuestions[swapIdx];
        baseQuestions[swapIdx] = tmp;
      }
    }
  }

  if (normalizedPastPool.length > 0 && bossCfg.maxPastReview > 0) {
    const reviewCount = Math.min(normalizedPastPool.length, bossCfg.maxPastReview);
    const shuffledPast = shuffleArrayWithGuarantee(normalizedPastPool, cleanNodeLevel + 1);
    const insertSlots = [2, 6];
    const pastTypeCycle =
      cleanNodeLevel === 0
        ? ['meaning', 'pinyin']
        : cleanNodeLevel === 1
        ? ['reverse_meaning', 'cloze', 'pinyin', 'meaning']
        : ['cloze', 'reverse_meaning', 'pinyin', 'meaning'];
    shuffledPast.slice(0, reviewCount).forEach((revWord, rIdx) => {
      const qType = pastTypeCycle[(rIdx + cleanNodeLevel) % pastTypeCycle.length];
      const revQ = createQuestionForWord(revWord, 50 + rIdx, true, qType);
      const insertPos = Math.min(baseQuestions.length, insertSlots[rIdx] ?? baseQuestions.length);
      baseQuestions.splice(insertPos, 0, revQ);
    });
  }

  return baseQuestions;
}

/**
 * Global Anti-Spoiler Audio Guardrail
 * Returns true ONLY for passive Discovery flashcards ('flashcards') and pure Listening/Speaking
 * exercises ('listening', 'speaking', 'tone_sandhi_drill', 'hsk_mock_listening').
 * Returns false for reading, context, or word-order exercises ('meaning_mc', 'reverse_meaning_mc',
 * 'cloze', 'sentence_builder', 'recognition', 'hsk_mock_reading', and any Boss question whose options
 * contain Pinyin or test visual comprehension).
 */
export function canExposeAudioBeforeAnswer(modality, optionsHavePinyin = false) {
  const normalized = String(modality || '').toLowerCase();
  const audioAllowedModalities = [
    'flashcards',
    'listening',
    'dictation',
    'tone_choice',
    'speaking',
    'tone_sandhi_drill',
    'tone_pair_drill',
    'hsk_mock_listening'
  ];

  if (!audioAllowedModalities.includes(normalized)) {
    return false;
  }

  if (
    optionsHavePinyin &&
    normalized !== 'listening' &&
    normalized !== 'dictation' &&
    normalized !== 'tone_choice' &&
    normalized !== 'hsk_mock_listening' &&
    normalized !== 'tone_sandhi_drill' &&
    normalized !== 'tone_pair_drill'
  ) {
    return false;
  }

  return true;
}

export function highlightRadicalOutlineStrokes(containerEl, radStrokes = [], shouldHighlight = true) {
  if (!containerEl || !Array.isArray(radStrokes) || radStrokes.length === 0) return;
  try {
    const svgPaths = containerEl.querySelectorAll('svg path');
    radStrokes.forEach((strokeIdx) => {
      const targetPath = svgPaths[strokeIdx];
      if (targetPath) {
        targetPath.style.stroke = shouldHighlight ? '#dc2626' : '';
        targetPath.style.fill = shouldHighlight ? '#dc2626' : '';
        targetPath.style.opacity = shouldHighlight ? '0.68' : '';
      }
    });
  } catch (e) {
    // Ignore DOM query issues
  }
}

export function getWritingStageMeta(stageNum = 1) {
  return (
    WRITING_MASTERY_STAGES.find((s) => s.stage === stageNum) ||
    WRITING_MASTERY_STAGES[0]
  );
}

let hanziWriterLoadPromise = null;

export function loadHanziWriterScript() {
  if (typeof window !== 'undefined' && window['HanziWriter']) {
    return Promise.resolve(window['HanziWriter']);
  }
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('HanziWriter requires a browser DOM environment.'));
  }
  if (hanziWriterLoadPromise) {
    return hanziWriterLoadPromise;
  }

  const LOAD_TIMEOUT_MS = 3500;

  hanziWriterLoadPromise = new Promise((resolve, reject) => {
    let settled = false;
    let timeoutId = null;
    let offlineTickId = null;

    const existingScript = document.querySelector(`script[src="${HANZI_WRITER_CDN}"]`);
    let targetScript = existingScript;
    let createdNewScript = false;

    // Replace a previously failed script tag on manual retry
    if (targetScript && targetScript.getAttribute('data-hw-failed') === 'true') {
      try {
        targetScript.remove();
      } catch {
        // Ignore removal errors
      }
      targetScript = null;
    }

    const cleanupListeners = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (offlineTickId !== null) {
        clearTimeout(offlineTickId);
        offlineTickId = null;
      }
      if (targetScript) {
        targetScript.removeEventListener('load', onLoad);
        targetScript.removeEventListener('error', onError);
      }
    };

    const failLoad = (message, removeScript = false) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      if (targetScript) {
        try {
          targetScript.setAttribute('data-hw-failed', 'true');
          if (removeScript) targetScript.remove();
        } catch {
          // Ignore DOM cleanup errors
        }
      }
      hanziWriterLoadPromise = null;
      reject(new Error(message));
    };

    const succeedLoad = () => {
      if (settled) return;
      if (typeof window !== 'undefined' && window['HanziWriter']) {
        settled = true;
        cleanupListeners();
        resolve(window['HanziWriter']);
      } else {
        failLoad('HanziWriter loaded but global object was not found.', createdNewScript);
      }
    };

    const onLoad = () => succeedLoad();
    const onError = () => failLoad('Failed to load hanzi-writer from CDN.', createdNewScript);

    if (targetScript) {
      if (typeof window !== 'undefined' && window['HanziWriter']) {
        succeedLoad();
        return;
      }
      targetScript.addEventListener('load', onLoad, { once: true });
      targetScript.addEventListener('error', onError, { once: true });

      // If the page is offline and the defer tag already failed before mount, fail fast cleanly
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        offlineTickId = setTimeout(() => {
          if (typeof window !== 'undefined' && window['HanziWriter']) {
            succeedLoad();
          } else {
            failLoad('HanziWriter unavailable while offline.', false);
          }
        }, 120);
      }

      timeoutId = setTimeout(() => {
        if (typeof window !== 'undefined' && window['HanziWriter']) {
          succeedLoad();
        } else {
          failLoad('Timed out waiting for hanzi-writer script.', false);
        }
      }, LOAD_TIMEOUT_MS);
      return;
    }

    createdNewScript = true;
    targetScript = document.createElement('script');
    targetScript.src = HANZI_WRITER_CDN;
    targetScript.async = true;
    targetScript.addEventListener('load', onLoad, { once: true });
    targetScript.addEventListener('error', onError, { once: true });

    timeoutId = setTimeout(() => {
      if (typeof window !== 'undefined' && window['HanziWriter']) {
        succeedLoad();
      } else {
        failLoad('Timed out loading hanzi-writer from CDN.', true);
      }
    }, LOAD_TIMEOUT_MS);

    document.head.appendChild(targetScript);
  });

  return hanziWriterLoadPromise;
}

// ============================================================================
// TEMPORAL SPACED REPETITION (SRS) FORGETTING CURVE HELPERS
// ============================================================================
export const MS_PER_HOUR = 60 * 60 * 1000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;
export const SRS_ACTIVATION_MIN_WORDS = 10;

function clampEaseFactor(rawEase) {
  const minEase = SRS_STABILITY_CONFIG?.minEase ?? 1.3;
  const maxEase = SRS_STABILITY_CONFIG?.maxEase ?? 2.5;
  const defaultEase = SRS_STABILITY_CONFIG?.defaultEase ?? 2.0;
  const num = Number(rawEase);
  if (!Number.isFinite(num)) return defaultEase;
  return Math.round(Math.max(minEase, Math.min(maxEase, num)) * 100) / 100;
}

export const PRODUCTIVE_SRS_MODALITIES = new Set([
  'writing',
  'dictation',
  'speaking',
  'reverse_meaning_mc',
  'reverse_hanzi',
  'sentence_builder',
  'open_cloze',
  'contextual_writing',
  'syntax_transform',
  'translation_prod'
]);

/**
 * Classifies a modality key into either the 'productive' (active recall / output)
 * or 'receptive' (recognition / comprehension) SRS track.
 */
export function getSrsTrackForModality(modeKey = '') {
  const key = String(modeKey || '').trim().toLowerCase();
  if (PRODUCTIVE_SRS_MODALITIES.has(key)) {
    return 'productive';
  }
  return 'receptive';
}

function normalizeSrsTrackRecord(rawTrack = null) {
  if (!rawTrack || typeof rawTrack !== 'object') return null;
  const easeFactor = clampEaseFactor(rawTrack.easeFactor);
  const lapseCount = Math.max(0, Math.floor(Number(rawTrack.lapseCount) || 0));
  const consecutiveCorrect = Math.max(0, Math.floor(Number(rawTrack.consecutiveCorrect) || 0));
  const leechLapseMin = SRS_STABILITY_CONFIG?.leechLapseThreshold ?? 4;
  const leechEaseMax = SRS_STABILITY_CONFIG?.leechEaseThreshold ?? 1.55;
  const isLeech =
    typeof rawTrack.isLeech === 'boolean'
      ? rawTrack.isLeech
      : lapseCount >= leechLapseMin && easeFactor <= leechEaseMax;
  const nextDueAt =
    typeof rawTrack.nextDueAt === 'number'
      ? rawTrack.nextDueAt
      : typeof rawTrack.nextReviewAt === 'number'
      ? rawTrack.nextReviewAt
      : 0;
  const intervalDays = Math.max(0, Number(rawTrack.intervalDays) || 0);
  const intervalMs =
    typeof rawTrack.intervalMs === 'number' && Number.isFinite(rawTrack.intervalMs) && rawTrack.intervalMs >= 0
      ? rawTrack.intervalMs
      : Math.round(intervalDays * MS_PER_DAY);

  return {
    lastReviewedAt: Number(rawTrack.lastReviewedAt) || 0,
    nextReviewAt: nextDueAt,
    nextDueAt,
    intervalDays: intervalDays || Math.round((intervalMs / MS_PER_DAY) * 100) / 100,
    intervalMs,
    easeFactor,
    lapseCount,
    consecutiveCorrect,
    isLeech
  };
}

function syncDualSrsSummary(receptiveTrack = null, productiveTrack = null) {
  const defaultEase = SRS_STABILITY_CONFIG?.defaultEase ?? 2.0;
  const rec = normalizeSrsTrackRecord(receptiveTrack);
  const prod = normalizeSrsTrackRecord(productiveTrack);
  const activeTracks = [rec, prod].filter(Boolean);

  if (activeTracks.length === 0) return null;

  const dueCandidates = activeTracks.map((t) => t.nextDueAt);
  const nextDueAt = Math.min(...dueCandidates);
  const easeFactor = Math.min(...activeTracks.map((t) => t.easeFactor));
  const lapseCount = (rec?.lapseCount || 0) + (prod?.lapseCount || 0);
  const isLeech = Boolean(rec?.isLeech || prod?.isLeech);
  const lastReviewedAt = Math.max(rec?.lastReviewedAt || 0, prod?.lastReviewedAt || 0);

  const urgentTrack =
    rec && prod
      ? rec.nextDueAt <= prod.nextDueAt
        ? rec
        : prod
      : rec || prod;
  const mostRecentTrack =
    rec && prod
      ? prod.lastReviewedAt >= rec.lastReviewedAt
        ? prod
        : rec
      : rec || prod;

  return {
    lastReviewedAt,
    nextReviewAt: nextDueAt,
    nextDueAt,
    intervalDays: urgentTrack?.intervalDays || 0,
    intervalMs: urgentTrack?.intervalMs || 0,
    easeFactor: Number.isFinite(easeFactor) ? easeFactor : defaultEase,
    lapseCount,
    consecutiveCorrect: mostRecentTrack?.consecutiveCorrect || 0,
    isLeech,
    receptive: rec,
    productive: prod
  };
}

/**
 * Normalizes a legacy (v1/v2 flat) or upgraded (v3 dual-track) SRS entry so
 * both nested `receptive` / `productive` sub-records and top-level urgent summary
 * fields always exist and remain synchronized.
 */
export function normalizeSrsEntry(rawEntry = null) {
  if (!rawEntry || typeof rawEntry !== 'object') return null;

  const hasSubTracks =
    (rawEntry.receptive && typeof rawEntry.receptive === 'object') ||
    (rawEntry.productive && typeof rawEntry.productive === 'object');

  if (hasSubTracks) {
    return syncDualSrsSummary(rawEntry.receptive || null, rawEntry.productive || null);
  }

  // Legacy flat entry -> place into `receptive` and leave `productive: null`
  const legacyTrack = normalizeSrsTrackRecord(rawEntry);
  return syncDualSrsSummary(legacyTrack, null);
}

/**
 * Escalating review intervals (in days) mapped to the 0–10 word mastery scale:
 * - Lv. 0–1: 0 days (immediate review)
 * - Lv. 2–3: 1 day
 * - Lv. 4–5: 3 days
 * - Lv. 6–7: 7 days
 * - Lv. 8–9: 15 days
 * - Lv. 10:  30 days
 */
export function getSrsIntervalDays(masteryLevel = 0) {
  const lv = Math.max(0, Math.min(10, Math.round(Number(masteryLevel) || 0)));
  if (lv <= 1) return 0;
  if (lv <= 3) return 1;
  if (lv <= 5) return 3;
  if (lv <= 7) return 7;
  if (lv <= 9) return 15;
  return 30;
}

export function buildUpdatedSrsEntry(
  masteryLevel = 0,
  nowMs = Date.now(),
  srsMultiplier = 1.0,
  prevEntry = null,
  outcome = 'pass'
) {
  const minEase = SRS_STABILITY_CONFIG?.minEase ?? 1.3;
  const maxEase = SRS_STABILITY_CONFIG?.maxEase ?? 2.5;
  const defaultEase = SRS_STABILITY_CONFIG?.defaultEase ?? 2.0;
  const passDelta = SRS_STABILITY_CONFIG?.passEaseDelta ?? 0.1;
  const failDelta = SRS_STABILITY_CONFIG?.failEaseDelta ?? -0.2;
  const leechLapseMin = SRS_STABILITY_CONFIG?.leechLapseThreshold ?? 4;
  const leechEaseMax = SRS_STABILITY_CONFIG?.leechEaseThreshold ?? 1.55;
  const leechRecoveryStreak = SRS_STABILITY_CONFIG?.leechRecoveryStreak ?? 3;
  const failMinHours = SRS_STABILITY_CONFIG?.failMinHours ?? 4;
  const failMaxHours = SRS_STABILITY_CONFIG?.failMaxHours ?? 12;

  const prev = normalizeSrsTrackRecord(prevEntry);
  const prevEase = prev ? prev.easeFactor : defaultEase;
  const prevLapses = prev ? prev.lapseCount : 0;
  const prevConsecutive = prev ? prev.consecutiveCorrect : 0;
  const prevIsLeech = prev ? Boolean(prev.isLeech) : false;

  const lv = Math.max(0, Math.min(10, Math.round(Number(masteryLevel) || 0)));
  const mult =
    typeof srsMultiplier === 'number' && Number.isFinite(srsMultiplier) && srsMultiplier > 0
      ? srsMultiplier
      : 1.0;
  const ts = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const isFail = outcome === 'fail';

  if (isFail) {
    const newEase = clampEaseFactor(prevEase + failDelta);
    const shouldIncrementLapse = lv >= 2 || prevLapses > 0;
    const newLapseCount = shouldIncrementLapse ? prevLapses + 1 : prevLapses;
    const newIsLeech =
      prevIsLeech || (newLapseCount >= leechLapseMin && newEase <= leechEaseMax);

    // Shorten nextDueAt so the failed word returns within 4–12 hours
    const easeRange = Math.max(0.1, maxEase - minEase);
    const easeRatio = Math.max(0, Math.min(1, (newEase - minEase) / easeRange));
    const failHours = newIsLeech
      ? failMinHours
      : Math.max(
          failMinHours,
          Math.min(failMaxHours, Math.round(failMinHours + easeRatio * (failMaxHours - failMinHours)))
        );
    const intervalMs = failHours * MS_PER_HOUR;
    const nextDue = ts + intervalMs;
    const intervalDays = Math.round((failHours / 24) * 100) / 100;

    return {
      lastReviewedAt: ts,
      nextReviewAt: nextDue,
      nextDueAt: nextDue,
      intervalDays,
      intervalMs,
      easeFactor: newEase,
      lapseCount: newLapseCount,
      consecutiveCorrect: 0,
      isLeech: newIsLeech
    };
  }

  // Clean completion ('pass')
  const newEase = clampEaseFactor(prevEase + passDelta);
  const newConsecutive = prevConsecutive + 1;
  const newIsLeech = prevIsLeech
    ? newConsecutive >= leechRecoveryStreak
      ? false
      : true
    : false;
  const baseDays = getSrsIntervalDays(lv);
  const easeScale = newEase / defaultEase;
  const intervalDays =
    baseDays === 0 ? 0 : Math.max(0.5, Math.round(baseDays * easeScale * mult * 10) / 10);
  const intervalMs = Math.round(intervalDays * MS_PER_DAY);
  const nextDue = ts + intervalMs;

  return {
    lastReviewedAt: ts,
    nextReviewAt: nextDue,
    nextDueAt: nextDue,
    intervalDays,
    intervalMs,
    easeFactor: newEase,
    lapseCount: prevLapses,
    consecutiveCorrect: newConsecutive,
    isLeech: newIsLeech
  };
}

export function getWordSrsEntry(srsData = {}, word = null) {
  if (!srsData || typeof srsData !== 'object' || !word) return null;
  const byHanzi = word.hanzi ? srsData[word.hanzi] : null;
  const byId = word.id ? srsData[word.id] : null;
  let picked = null;
  if (byHanzi && byId) {
    picked = (byHanzi.lastReviewedAt || 0) >= (byId.lastReviewedAt || 0) ? byHanzi : byId;
  } else {
    picked = byHanzi || byId || null;
  }
  return normalizeSrsEntry(picked);
}

/**
 * Updates a word's Dual-Track SRS entry.
 * `trackOrModeKey` may be `'receptive' | 'productive' | 'both'` OR any modality key
 * (automatically classified via `getSrsTrackForModality`). Defaults to `'receptive'` for
 * legacy callers.
 */
export function writeWordSrsEntry(
  srsMap,
  word,
  masteryLevel = 0,
  nowMs = Date.now(),
  srsMultiplier,
  outcome = 'pass',
  trackOrModeKey = 'receptive'
) {
  if (!srsMap || !word) return srsMap;
  const resolvedMult =
    typeof srsMultiplier === 'number' && Number.isFinite(srsMultiplier) && srsMultiplier > 0
      ? srsMultiplier
      : Number(word?.srsMultiplier ?? word?.linguistics?.srsMultiplier ?? 1.0) || 1.0;

  const rawTrackArg = String(trackOrModeKey || 'receptive').trim().toLowerCase();
  const resolvedTrack =
    rawTrackArg === 'receptive' || rawTrackArg === 'productive' || rawTrackArg === 'both'
      ? rawTrackArg
      : getSrsTrackForModality(rawTrackArg);

  const prevEntry = getWordSrsEntry(srsMap, word);
  let nextReceptive = prevEntry?.receptive ? { ...prevEntry.receptive } : null;
  let nextProductive = prevEntry?.productive ? { ...prevEntry.productive } : null;

  if (resolvedTrack === 'receptive' || resolvedTrack === 'both') {
    nextReceptive = buildUpdatedSrsEntry(masteryLevel, nowMs, resolvedMult, nextReceptive, outcome);
  }
  if (resolvedTrack === 'productive' || resolvedTrack === 'both') {
    nextProductive = buildUpdatedSrsEntry(masteryLevel, nowMs, resolvedMult, nextProductive, outcome);
  }

  const entry = syncDualSrsSummary(nextReceptive, nextProductive);
  if (entry) {
    if (word.hanzi) srsMap[word.hanzi] = entry;
    if (word.id) srsMap[word.id] = entry;
  }
  return srsMap;
}

export function isWordSrsDue(srsData = {}, word = null, masteryLevel = 0, nowMs = Date.now()) {
  if (!word) return false;
  const entry = getWordSrsEntry(srsData, word);
  const dueTs =
    entry && typeof entry.nextDueAt === 'number' && entry.nextDueAt > 0
      ? entry.nextDueAt
      : entry && typeof entry.nextReviewAt === 'number' && entry.nextReviewAt > 0
      ? entry.nextReviewAt
      : null;
  if (dueTs !== null) {
    return dueTs <= nowMs;
  }
  // If a word already has Lv. 1+ mastery from prior sessions before SRS was tracked, treat it as due.
  return Number(masteryLevel) >= 1;
}

export function getSrsOverdueMs(srsData = {}, word = null, nowMs = Date.now()) {
  const entry = getWordSrsEntry(srsData, word);
  const dueTs =
    entry && typeof entry.nextDueAt === 'number' && entry.nextDueAt > 0
      ? entry.nextDueAt
      : entry && typeof entry.nextReviewAt === 'number' && entry.nextReviewAt > 0
      ? entry.nextReviewAt
      : null;
  if (dueTs !== null) {
    return nowMs - dueTs;
  }
  return 0;
}

/**
 * Computes compact SRS workload forecast across studied words using the existing
 * SRS getter (supports both srsData and srsSchedule maps):
 * - dueNow: nextDueAt <= nowMs
 * - dueTomorrow: nowMs < nextDueAt <= nowMs + 24h
 * - dueNext7Days: nowMs < nextDueAt <= nowMs + 7d
 */
export function computeSrsForecast(words = [], srsMap = {}, nowMs = Date.now()) {
  if (!Array.isArray(words) || words.length === 0) {
    return { dueNow: 0, dueTomorrow: 0, dueNext7Days: 0 };
  }
  const effectiveSrsMap =
    srsMap && typeof srsMap === 'object'
      ? srsMap.srsData || srsMap.srsSchedule || srsMap
      : {};
  const ts = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const tomorrowCutoff = ts + MS_PER_DAY;
  const sevenDayCutoff = ts + 7 * MS_PER_DAY;

  const seen = new Set();
  let dueNow = 0;
  let dueTomorrow = 0;
  let dueNext7Days = 0;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!word) continue;
    const key = String(word.hanzi || word.id || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const entry = getWordSrsEntry(effectiveSrsMap, word);
    const dueTs =
      entry && typeof entry.nextDueAt === 'number' && entry.nextDueAt > 0
        ? entry.nextDueAt
        : entry && typeof entry.nextReviewAt === 'number' && entry.nextReviewAt > 0
        ? entry.nextReviewAt
        : null;
    if (dueTs === null) continue;

    if (dueTs <= ts) {
      dueNow += 1;
    } else {
      if (dueTs <= tomorrowCutoff) {
        dueTomorrow += 1;
      }
      if (dueTs <= sevenDayCutoff) {
        dueNext7Days += 1;
      }
    }
  }

  return { dueNow, dueTomorrow, dueNext7Days };
}

/**
 * Computes Dual-Track SRS due breakdown across studied words:
 * returns `{ dueReceptive, dueProductive, dueTotal, receptiveWords, productiveWords }`.
 */
export function computeDualSrsBreakdown(words = [], srsMap = {}, nowMs = Date.now()) {
  if (!Array.isArray(words) || words.length === 0) {
    return {
      dueReceptive: 0,
      dueProductive: 0,
      dueTotal: 0,
      receptiveWords: [],
      productiveWords: []
    };
  }

  const effectiveSrsMap =
    srsMap && typeof srsMap === 'object'
      ? srsMap.srsData || srsMap.srsSchedule || srsMap
      : {};
  const ts = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const seen = new Set();
  const receptiveWords = [];
  const productiveWords = [];
  let dueTotal = 0;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!word) continue;
    const key = String(word.hanzi || word.id || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const entry = getWordSrsEntry(effectiveSrsMap, word);
    if (!entry) continue;

    const recDue = Boolean(
      entry.receptive &&
        typeof entry.receptive.nextDueAt === 'number' &&
        entry.receptive.nextDueAt > 0 &&
        entry.receptive.nextDueAt <= ts
    );
    const prodDue = Boolean(
      entry.productive &&
        typeof entry.productive.nextDueAt === 'number' &&
        entry.productive.nextDueAt > 0 &&
        entry.productive.nextDueAt <= ts
    );

    if (recDue) receptiveWords.push(word);
    if (prodDue) productiveWords.push(word);
    if (recDue || prodDue) dueTotal += 1;
  }

  return {
    dueReceptive: receptiveWords.length,
    dueProductive: productiveWords.length,
    dueTotal,
    receptiveWords,
    productiveWords
  };
}

/**
 * Adaptive "Weakest Area" Diagnostic Engine.
 * Evaluates ONLY studied words (`discoveredWords`) and modalities unlocked at the
 * learner's current vocabulary level (HSK 1–9 gradual scaling).
 * @param {{ discoveredWords?: any[], srsMap?: any, skillTelemetry?: any, tonePairStats?: any, leechWords?: any[], generativeReadiness?: any, nowMs?: number }} [params]
 */
export function diagnoseWeakestStudyTarget({
  discoveredWords = [],
  srsMap = {},
  skillTelemetry = {},
  tonePairStats = {},
  leechWords,
  generativeReadiness = {},
  nowMs = Date.now()
} = {}) {
  const studiedWords = [];
  const studiedKeySet = new Set();

  if (Array.isArray(discoveredWords)) {
    for (let i = 0; i < discoveredWords.length; i++) {
      const w = discoveredWords[i];
      if (!w) continue;
      const hanzi = String(w.hanzi || w.simplified || '').trim();
      const id = String(w.id || '').trim();
      const dedupeKey = hanzi || id;
      if (!dedupeKey || studiedKeySet.has(dedupeKey)) continue;
      studiedWords.push(w);
      if (hanzi) studiedKeySet.add(hanzi);
      if (id) studiedKeySet.add(id);
    }
  }

  if (studiedWords.length === 0) {
    return {
      targetType: 'start_map',
      title: 'Start Lesson 1 on Map',
      detail: 'Learn your first words to unlock smart drills',
      actionKey: 'start_map',
      words: []
    };
  }

  // Priority 1 — Stubborn Leeches (leechWords.length >= 2, strictly within studiedWords)
  const rawLeeches = Array.isArray(leechWords)
    ? leechWords
    : getLeechWords(studiedWords, srsMap);
  const safeLeeches = rawLeeches.filter((w) => {
    if (!w) return false;
    const h = String(w.hanzi || w.simplified || '').trim();
    const id = String(w.id || '').trim();
    return Boolean((h && studiedKeySet.has(h)) || (id && studiedKeySet.has(id)));
  });

  if (safeLeeches.length >= 2) {
    return {
      targetType: 'leeches',
      title: 'Clear Stubborn Leeches',
      detail: `${safeLeeches.length} words with repeated lapses`,
      actionKey: 'leech_remediation',
      words: safeLeeches
    };
  }

  // Priority 2 — Weakest Tone Pair (total >= 3, acc < 72%, >= 2 studied disyllabic words)
  if (tonePairStats && typeof tonePairStats === 'object') {
    const disyllabicEntries = extractDisyllabicTonePairWords(studiedWords);
    const byPair = {};
    for (let i = 0; i < disyllabicEntries.length; i++) {
      const entry = disyllabicEntries[i];
      if (!byPair[entry.citationPair]) byPair[entry.citationPair] = [];
      byPair[entry.citationPair].push(entry.word);
    }

    let weakestPair = null;
    Object.entries(tonePairStats).forEach(([pairKey, stat]) => {
      if (!stat || typeof stat !== 'object') return;
      const total = Math.max(0, Math.floor(Number(stat.total) || 0));
      const correct = Math.max(0, Math.floor(Number(stat.correct) || 0));
      if (total < 3) return;
      const acc = correct / total;
      if (acc >= 0.72) return;
      const matchingWords = byPair[pairKey] || [];
      if (matchingWords.length < 2) return;

      if (
        !weakestPair ||
        acc < weakestPair.acc ||
        (Math.abs(acc - weakestPair.acc) < 0.001 && total > weakestPair.total)
      ) {
        weakestPair = { pairKey, correct, total, acc, words: matchingWords };
      }
    });

    if (weakestPair) {
      const pct = Math.round(weakestPair.acc * 100);
      return {
        targetType: 'tone_pair',
        pairKey: weakestPair.pairKey,
        title: `Fix Tone Pair ${weakestPair.pairKey}`,
        detail: `${pct}% accuracy across ${weakestPair.total} tries`,
        actionKey: 'tone_pair_drill',
        words: weakestPair.words
      };
    }
  }

  // Priority 3 — Productive vs. Receptive Backlog (gradually scaled modalities)
  const dual = computeDualSrsBreakdown(studiedWords, srsMap, nowMs);
  const unlockedProductiveModalities = [
    'writing',
    'reverse_meaning_mc',
    'dictation',
    ...(studiedWords.length >= (ADVANCED_MODE_UNLOCK_THRESHOLDS?.sentence_builder ?? 12)
      ? ['sentence_builder']
      : []),
    ...(studiedWords.length >= 12 && generativeReadiness?.open_cloze?.unlocked ? ['open_cloze'] : []),
    ...(studiedWords.length >= 12 && generativeReadiness?.contextual_writing?.unlocked
      ? ['contextual_writing']
      : [])
  ];
  const unlockedReceptiveModalities = [
    'recognition',
    'tone_choice',
    'listening',
    ...(studiedWords.length >= (ADVANCED_MODE_UNLOCK_THRESHOLDS?.cloze ?? 6) ? ['cloze'] : [])
  ];

  if (dual.dueProductive >= 3 && dual.dueProductive >= dual.dueReceptive) {
    return {
      targetType: 'productive_srs',
      title: 'Active Recall & Production',
      detail: `${dual.dueProductive} studied words due for active recall`,
      actionKey: 'productive_review',
      words: dual.productiveWords,
      modalities: unlockedProductiveModalities
    };
  }

  if (dual.dueReceptive >= 3) {
    return {
      targetType: 'receptive_srs',
      title: 'Due Recognition Review',
      detail: `${dual.dueReceptive} studied words due now`,
      actionKey: 'receptive_review',
      words: dual.receptiveWords,
      modalities: unlockedReceptiveModalities
    };
  }

  // Priority 4 — Weakest Telemetry Modality (attempts >= 4, acc < 78%, unlocked for studiedWords.length)
  const speechRecAvailable =
    isSpeechRecognitionSupported() &&
    (typeof navigator === 'undefined' || navigator.onLine !== false);
  const unlockedModalitySet = new Set([
    'recognition',
    'meaning_mc',
    'writing',
    'listening',
    'dictation',
    'tone_choice',
    'reverse_meaning_mc',
    ...(speechRecAvailable ? ['speaking'] : [])
  ]);
  if (studiedWords.length >= (ADVANCED_MODE_UNLOCK_THRESHOLDS?.cloze ?? 6)) {
    unlockedModalitySet.add('cloze');
  }
  if (studiedWords.length >= (ADVANCED_MODE_UNLOCK_THRESHOLDS?.sentence_builder ?? 12)) {
    unlockedModalitySet.add('sentence_builder');
  }
  if (studiedWords.length >= 15) {
    unlockedModalitySet.add('classifier_drill');
  }
  if (studiedWords.length >= 20) {
    unlockedModalitySet.add('dialogue_qa');
  }
  if (studiedWords.length >= 12 && generativeReadiness && typeof generativeReadiness === 'object') {
    const genKeys = [
      'translation_prod',
      'open_cloze',
      'syntax_transform',
      'error_spotter',
      'contextual_writing',
      'grammar_lab',
      'micro_reading',
      'paragraph_cloze',
      'confusable_chars'
    ];
    genKeys.forEach((gk) => {
      if (generativeReadiness[gk]?.unlocked) {
        unlockedModalitySet.add(gk);
      }
    });
  }

  if (skillTelemetry && typeof skillTelemetry === 'object') {
    const agg = {};
    Object.entries(skillTelemetry).forEach(([wordKey, entry]) => {
      if (!studiedKeySet.has(wordKey) || !entry || typeof entry !== 'object') return;
      Object.entries(entry).forEach(([modKey, stat]) => {
        if (!unlockedModalitySet.has(modKey) || !stat || typeof stat !== 'object') return;
        if (!agg[modKey]) agg[modKey] = { key: modKey, mistakes: 0, completions: 0 };
        agg[modKey].mistakes += Math.max(0, Number(stat.mistakes) || 0);
        agg[modKey].completions += Math.max(0, Number(stat.completions) || 0);
      });
    });

    let weakestMod = null;
    Object.values(agg).forEach((m) => {
      const attempts = m.mistakes + m.completions;
      if (attempts < 4) return;
      const acc = m.completions / attempts;
      if (acc >= 0.78) return;
      if (
        !weakestMod ||
        acc < weakestMod.acc ||
        (Math.abs(acc - weakestMod.acc) < 0.001 && m.mistakes > weakestMod.mistakes)
      ) {
        weakestMod = { ...m, attempts, acc };
      }
    });

    if (weakestMod) {
      const metaLabel = MODALITY_META?.[weakestMod.key]?.label || weakestMod.key;
      const pct = Math.round(weakestMod.acc * 100);
      return {
        targetType: 'weak_modality',
        modalityKey: weakestMod.key,
        title: `Train ${metaLabel}`,
        detail: `${pct}% accuracy across ${weakestMod.attempts} tries`,
        actionKey: 'weak_modality',
        words: studiedWords
      };
    }
  }

  // Fallback — Balanced / Early HSK 1
  return {
    targetType: 'weakest_words',
    title: 'Strengthen Weakest Words',
    detail: 'Mixed recall on your studied vocabulary',
    actionKey: 'weakest_words',
    words: studiedWords
  };
}

/**
 * Returns all unlocked words currently flagged as `isLeech`, sorted by `lapseCount`
 * descending (tie-broken by lowest `easeFactor`).
 */
export function getLeechWords(unlockedWords = [], srsSchedule = {}) {
  if (!Array.isArray(unlockedWords) || unlockedWords.length === 0) return [];
  if (!srsSchedule || typeof srsSchedule !== 'object') return [];

  const seen = new Set();
  const flagged = [];

  unlockedWords.forEach((word) => {
    if (!word) return;
    const key = word.hanzi || word.id;
    if (!key || seen.has(key)) return;
    seen.add(key);

    const entry = getWordSrsEntry(srsSchedule, word);
    if (entry && entry.isLeech) {
      flagged.push({
        word,
        lapseCount: entry.lapseCount || 0,
        easeFactor: entry.easeFactor ?? 2.0
      });
    }
  });

  flagged.sort((a, b) => {
    if (b.lapseCount !== a.lapseCount) return b.lapseCount - a.lapseCount;
    return a.easeFactor - b.easeFactor;
  });

  return flagged.map((item) => item.word);
}

/**
 * Returns true ONLY if the learner has actual study history for `word`:
 * - mastery >= 1 (`progress.mastery[hanzi] >= 1` or by `word.id`), OR
 * - recorded skill telemetry across any modality (`totalCompletions > 0 || totalMistakes > 0`
 *   in `progress.wordSkillTelemetry` or `progress.skillTelemetry`), OR
 * - a recorded SRS review (`Boolean(srsEntry.lastReviewedAt)` in `progress.srsSchedule` or `progress.srsData`).
 *
 * Words with mastery === 0, zero telemetry, and no prior SRS review strictly return `false`
 * even if they belong to an unlocked lesson or active course.
 */
export function isWordDiscovered(word, progress) {
  if (!word || !progress || typeof progress !== 'object') return false;

  const hanzi =
    typeof word === 'string'
      ? word.trim()
      : String(word?.hanzi || word?.simplified || '').trim();
  const wordId = typeof word === 'object' && word?.id ? String(word.id) : '';
  if (!hanzi && !wordId) return false;

  // 0. Manually marked as Known ("Ya la sé")
  if (
    hanzi &&
    progress.knownWords &&
    typeof progress.knownWords === 'object' &&
    Boolean(progress.knownWords[hanzi])
  ) {
    return true;
  }

  // 1. Mastery >= 1
  const masteryMap = progress.mastery;
  if (masteryMap && typeof masteryMap === 'object') {
    const byHanzi = hanzi ? Number(masteryMap[hanzi] || 0) : 0;
    const byId = wordId ? Number(masteryMap[wordId] || 0) : 0;
    if (Math.max(byHanzi, byId) >= 1) return true;
  }

  // 2. Recorded skill telemetry across any modality
  const telemetryMaps = [progress.wordSkillTelemetry, progress.skillTelemetry].filter(
    (m) => m && typeof m === 'object'
  );
  for (let mIdx = 0; mIdx < telemetryMaps.length; mIdx++) {
    const tMap = telemetryMaps[mIdx];
    const entries = [];
    if (hanzi && tMap[hanzi] && typeof tMap[hanzi] === 'object') entries.push(tMap[hanzi]);
    if (wordId && wordId !== hanzi && tMap[wordId] && typeof tMap[wordId] === 'object') {
      entries.push(tMap[wordId]);
    }
    for (let eIdx = 0; eIdx < entries.length; eIdx++) {
      const entry = entries[eIdx];
      if (Number(entry.totalCompletions || 0) > 0 || Number(entry.totalMistakes || 0) > 0) {
        return true;
      }
      const modValues = Object.values(entry);
      for (let vIdx = 0; vIdx < modValues.length; vIdx++) {
        const mod = modValues[vIdx];
        if (
          mod &&
          typeof mod === 'object' &&
          (Number(mod.completions || 0) > 0 || Number(mod.mistakes || 0) > 0)
        ) {
          return true;
        }
      }
    }
  }

  // 3. Recorded SRS review
  const srsMaps = [progress.srsSchedule, progress.srsData].filter(
    (m) => m && typeof m === 'object'
  );
  for (let sIdx = 0; sIdx < srsMaps.length; sIdx++) {
    const sMap = srsMaps[sIdx];
    const byHanzi = hanzi ? sMap[hanzi] : null;
    const byId = wordId ? sMap[wordId] : null;
    if (Boolean(byHanzi?.lastReviewedAt) || Boolean(byId?.lastReviewedAt)) {
      return true;
    }
  }

  return false;
}

/**
 * Collects the Set of trimmed Hanzi belonging to Map stages with completion level >= 1
 * across all courses/lessons (including legacy `completedStages` for default Unit 1).
 * Skips untouched lessons without building proportional nodes for performance.
 */
export function getCompletedMapWordHanziSet(courses = [], progress = {}) {
  const completedSet = new Set();
  if (!Array.isArray(courses) || courses.length === 0) return completedSet;

  const lessonProgressMap =
    progress && progress.lessonProgress && typeof progress.lessonProgress === 'object'
      ? progress.lessonProgress
      : {};
  const legacyCompleted = Array.isArray(progress?.completedStages) ? progress.completedStages : [];

  for (let cIdx = 0; cIdx < courses.length; cIdx++) {
    const course = courses[cIdx];
    if (!course || !Array.isArray(course.lessons)) continue;

    for (let lIdx = 0; lIdx < course.lessons.length; lIdx++) {
      const lesson = course.lessons[lIdx];
      if (!lesson) continue;

      const lessonKey = `${course.id}__${lesson.id}`;
      const rawLp = lessonProgressMap[lessonKey];
      const isDefaultUnit1 =
        course.id === 'course_default_unit1' && lesson.id === 'lesson_unit_1';
      const hasLegacyForLesson = isDefaultUnit1 && legacyCompleted.length > 0;

      if (!rawLp && !hasLegacyForLesson) continue;

      const effectiveLp = rawLp
        ? hasLegacyForLesson
          ? {
              ...rawLp,
              completedStages: Array.from(
                new Set([
                  ...(Array.isArray(rawLp.completedStages) ? rawLp.completedStages : []),
                  ...legacyCompleted
                ])
              )
            }
          : rawLp
        : { completedStages: legacyCompleted, nodeLevels: {} };

      const hasCompletedNodeLevel =
        effectiveLp.nodeLevels &&
        typeof effectiveLp.nodeLevels === 'object' &&
        Object.values(effectiveLp.nodeLevels).some((lv) => Number(lv || 0) >= 1);
      const hasCompletedStageId =
        Array.isArray(effectiveLp.completedStages) && effectiveLp.completedStages.length > 0;

      if (!hasCompletedNodeLevel && !hasCompletedStageId) continue;

      const lessonWords = Array.isArray(lesson.words) ? lesson.words : [];
      if (lessonWords.length === 0) continue;

      const stages = buildProportionalUnitNodes(lessonWords);
      for (let sIdx = 0; sIdx < stages.length; sIdx++) {
        const stage = stages[sIdx];
        if (!stage) continue;
        if (getNodeCompletionLevel(effectiveLp, stage.id) >= 1) {
          const stageWords = Array.isArray(stage.words) ? stage.words : [];
          for (let wIdx = 0; wIdx < stageWords.length; wIdx++) {
            const h = String(stageWords[wIdx]?.hanzi || stageWords[wIdx]?.simplified || '').trim();
            if (h) completedSet.add(h);
          }
        }
      }
    }
  }

  return completedSet;
}

/**
 * Determines whether a word is eligible to enter Review & Practice pools.
 * Requires actual study discovery (`isWordDiscovered`) AND membership in either:
 * - explicitly marked `knownWords`,
 * - a practiced custom deck (`customDeckHanziSet`),
 * - a completed Map stage group (`completedMapHanziSet`), or
 * - legacy `mastery >= 1` when no `lessonProgress` entries exist yet.
 *
 * @param {any} word
 * @param {Record<string, any>} [progress]
 * @param {Set<string> | null} [completedMapHanziSet]
 * @param {Set<string> | null} [customDeckHanziSet]
 * @returns {boolean}
 */
export function isWordEligibleForReview(
  word,
  progress = {},
  completedMapHanziSet = null,
  customDeckHanziSet = null
) {
  if (!isWordDiscovered(word, progress)) return false;

  const hanzi =
    typeof word === 'string'
      ? word.trim()
      : String(word?.hanzi || word?.simplified || '').trim();
  if (!hanzi) return false;

  if (
    progress?.knownWords &&
    typeof progress.knownWords === 'object' &&
    Boolean(progress.knownWords[hanzi])
  ) {
    return true;
  }

  if (customDeckHanziSet instanceof Set && customDeckHanziSet.has(hanzi)) {
    return true;
  }

  if (completedMapHanziSet instanceof Set && completedMapHanziSet.size > 0) {
    return completedMapHanziSet.has(hanzi);
  }

  const hasAnyLessonProgress =
    progress?.lessonProgress &&
    typeof progress.lessonProgress === 'object' &&
    Object.keys(progress.lessonProgress).length > 0;
  const wordObj = typeof word === 'string' ? { hanzi } : word;

  if (!hasAnyLessonProgress && getWordMasteryLevel(progress?.mastery, wordObj) >= 1) {
    return true;
  }

  return false;
}

/**
 * Filters `candidateWords` strictly through `isWordDiscovered(w, progress)` and ranks
 * them from weakest to strongest using mastery, mistake count/rate, SRS easeFactor,
 * leech status, and word priorityWeight. Never pads with unstudied words.
 */
export function rankWeakestDiscoveredWords(candidateWords = [], progress = {}) {
  if (!Array.isArray(candidateWords) || candidateWords.length === 0) return [];
  const srsMap = progress?.srsSchedule || progress?.srsData || {};
  const telemetryMap = progress?.wordSkillTelemetry || progress?.skillTelemetry || {};
  const seen = new Set();
  const scored = [];

  for (let i = 0; i < candidateWords.length; i++) {
    const word = candidateWords[i];
    if (!word) continue;
    const key = String(word.hanzi || word.id || '').trim();
    if (!key || seen.has(key)) continue;
    if (!isWordDiscovered(word, progress)) continue;
    seen.add(key);

    const mastery = getWordMasteryLevel(progress?.mastery, word);
    const telemetry = getWordSkillTelemetry(telemetryMap, word);
    let totalMistakes = 0;
    let totalCompletions = 0;
    Object.values(telemetry).forEach((m) => {
      if (m && typeof m === 'object') {
        totalMistakes += Number(m.mistakes || 0);
        totalCompletions += Number(m.completions || 0);
      }
    });
    const rawEntry = telemetryMap[word.hanzi] || telemetryMap[word.id] || null;
    if (rawEntry && typeof rawEntry === 'object') {
      totalMistakes = Math.max(totalMistakes, Number(rawEntry.totalMistakes || 0));
      totalCompletions = Math.max(totalCompletions, Number(rawEntry.totalCompletions || 0));
    }

    const totalAttempts = totalMistakes + totalCompletions;
    const mistakeRate = totalAttempts > 0 ? totalMistakes / totalAttempts : 0;
    const srsEntry = getWordSrsEntry(srsMap, word);
    const easeFactor =
      typeof srsEntry?.easeFactor === 'number' && Number.isFinite(srsEntry.easeFactor)
        ? srsEntry.easeFactor
        : 2.0;
    const isLeech = Boolean(srsEntry?.isLeech);
    const lapseCount = Number(srsEntry?.lapseCount || 0);
    const priorityWeight =
      typeof word.priorityWeight === 'number' && Number.isFinite(word.priorityWeight)
        ? word.priorityWeight
        : typeof word.linguistics?.priorityWeight === 'number' &&
          Number.isFinite(word.linguistics.priorityWeight)
        ? word.linguistics.priorityWeight
        : 1.0;

    const effectiveWeight = 1 + (priorityWeight - 1) * 0.45;
    const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
    const lastReviewedAt = Number(srsEntry?.lastReviewedAt || 0);
    const consecutiveCorrect = Number(srsEntry?.consecutiveCorrect || 0);
    const recencyCooldownPenalty =
      lastReviewedAt > 0 && Date.now() - lastReviewedAt < FIFTEEN_MINUTES_MS && consecutiveCorrect > 0
        ? 95
        : 0;

    const lowMasteryScore = (10 - Math.min(10, mastery)) * 10;
    const mistakeScore = totalMistakes * 8 + mistakeRate * 45;
    const lowEaseScore = Math.max(0, 2.5 - easeFactor) * 40;
    const leechBonus = isLeech ? 120 + Math.min(60, lapseCount * 10) : 0;
    const weaknessScore =
      (lowMasteryScore + mistakeScore + lowEaseScore) * effectiveWeight +
      leechBonus -
      recencyCooldownPenalty;

    scored.push({
      word,
      mastery,
      totalMistakes,
      mistakeRate,
      easeFactor,
      priorityWeight,
      weaknessScore
    });
  }

  scored.sort((a, b) => {
    if (Math.abs(b.weaknessScore - a.weaknessScore) > 0.01) {
      return b.weaknessScore - a.weaknessScore;
    }
    if (a.mastery !== b.mastery) return a.mastery - b.mastery;
    if (b.totalMistakes !== a.totalMistakes) return b.totalMistakes - a.totalMistakes;
    if (a.easeFactor !== b.easeFactor) return a.easeFactor - b.easeFactor;
    return b.priorityWeight - a.priorityWeight;
  });

  return scored.map((item) => item.word);
}

/**
 * Counts unique words in wordsList (or masteryMap keys when wordsList is empty)
 * that have reached at least `minLevel` mastery.
 */
export function countWordsAtLeastLevel(masteryMap = {}, wordsList = [], minLevel = 1) {
  const seen = new Set();
  let count = 0;

  if (Array.isArray(wordsList) && wordsList.length > 0) {
    wordsList.forEach((word) => {
      if (!word) return;
      const key = word.hanzi || word.id;
      if (!key || seen.has(key)) return;
      seen.add(key);
      if (getWordMasteryLevel(masteryMap, word) >= minLevel) {
        count += 1;
      }
    });
    return count;
  }

  Object.entries(masteryMap || {}).forEach(([k, v]) => {
    if (/[\u4e00-\u9fff]/.test(k) && Number(v) >= minLevel) {
      count += 1;
    }
  });
  return count;
}

// ============================================================================
// POST-ANSWER INTERACTIVE CHARACTER INSPECTOR RESOLVER
// ============================================================================
// SIMPLIFIED → TRADITIONAL FALLBACK MAP & CHARACTER INSPECTOR RESOLVER
// ============================================================================
const SIMPLIFIED_TO_TRADITIONAL_CHAR_MAP = {
  个: '個', 么: '麼', 义: '義', 习: '習', 乡: '鄉', 书: '書', 买: '買', 乱: '亂',
  争: '爭', 亏: '虧', 亚: '亞', 产: '產', 亩: '畝', 亲: '親', 亿: '億', 仅: '僅',
  从: '從', 仓: '倉', 仪: '儀', 们: '們', 价: '價', 众: '眾', 优: '優', 会: '會',
  伞: '傘', 伟: '偉', 传: '傳', 伤: '傷', 伦: '倫', 体: '體', 俩: '倆', 债: '債',
  倾: '傾', 偿: '償', 储: '儲', 儿: '兒', 党: '黨', 兰: '蘭', 关: '關', 兴: '興',
  养: '養', 兽: '獸', 内: '內', 册: '冊', 写: '寫', 军: '軍', 农: '農', 冲: '衝',
  决: '決', 况: '況', 冻: '凍', 净: '淨', 准: '準', 凉: '涼', 减: '減', 几: '幾',
  凤: '鳳', 凭: '憑', 击: '擊', 划: '劃', 刘: '劉', 则: '則', 刚: '剛', 创: '創',
  删: '刪', 别: '別', 制: '製', 剂: '劑', 剑: '劍', 剧: '劇', 劝: '勸', 办: '辦',
  务: '務', 动: '動', 励: '勵', 劲: '勁', 劳: '勞', 势: '勢', 汇: '匯', 医: '醫',
  华: '華', 协: '協', 单: '單', 卖: '賣', 卫: '衛', 却: '卻', 厂: '廠', 厅: '廳',
  历: '歷', 厉: '厲', 压: '壓', 厌: '厭', 厕: '廁', 厢: '廂', 厦: '廈', 厨: '廚',
  县: '縣', 参: '參', 双: '雙', 发: '發', 变: '變', 号: '號', 叹: '嘆', 吓: '嚇',
  吗: '嗎', 吨: '噸', 听: '聽', 启: '啟', 吴: '吳', 员: '員', 哑: '啞', 响: '響',
  唤: '喚', 喷: '噴', 团: '團', 园: '園', 围: '圍', 图: '圖', 圆: '圓', 国: '國',
  圣: '聖', 场: '場', 坏: '壞', 块: '塊', 坚: '堅', 坛: '壇', 垫: '墊', 报: '報',
  声: '聲', 壳: '殼', 处: '處', 备: '備', 复: '複', 够: '夠', 梦: '夢', 头: '頭',
  夸: '誇', 夹: '夾', 夺: '奪', 奋: '奮', 奖: '獎', 奥: '奧', 妇: '婦', 妈: '媽',
  妆: '妝', 娱: '娛', 婴: '嬰', 孙: '孫', 宁: '寧', 实: '實', 审: '審', 宪: '憲',
  宽: '寬', 宾: '賓', 宝: '寶', 宠: '寵', 寻: '尋', 导: '導', 寿: '壽', 将: '將',
  专: '專', 对: '對', 尔: '爾', 尘: '塵', 尝: '嘗', 尽: '盡', 层: '層', 届: '屆',
  属: '屬', 岁: '歲', 岛: '島', 岭: '嶺', 峡: '峽', 币: '幣', 帅: '帥', 师: '師',
  帐: '帳', 带: '帶', 帮: '幫', 并: '並', 广: '廣', 庄: '莊', 庆: '慶', 应: '應',
  庙: '廟', 废: '廢', 异: '異', 弃: '棄', 张: '張', 弯: '彎', 弹: '彈', 强: '強',
  当: '當', 录: '錄', 归: '歸', 彻: '徹', 径: '徑', 忆: '憶', 忧: '憂', 怀: '懷',
  态: '態', 怜: '憐', 总: '總', 恋: '戀', 恒: '恆', 恳: '懇', 恶: '惡', 恼: '惱',
  悦: '悅', 悬: '懸', 惊: '驚', 惧: '懼', 惨: '慘', 惯: '慣', 愤: '憤', 愿: '願',
  懒: '懶', 戏: '戲', 战: '戰', 户: '戶', 扑: '撲', 执: '執', 扫: '掃', 扬: '揚',
  护: '護', 拟: '擬', 拥: '擁', 拨: '撥', 拦: '攔', 挤: '擠', 挥: '揮', 挣: '掙',
  损: '損', 捡: '撿', 换: '換', 据: '據', 摆: '擺', 摊: '攤', 撑: '撐', 扰: '擾',
  扩: '擴', 抢: '搶', 敌: '敵', 数: '數', 断: '斷', 无: '無', 旧: '舊', 时: '時',
  晒: '曬', 晓: '曉', 晕: '暈', 暂: '暫', 术: '術', 机: '機', 杀: '殺', 杂: '雜',
  权: '權', 条: '條', 来: '來', 杨: '楊', 极: '極', 构: '構', 杰: '傑', 标: '標',
  栋: '棟', 栏: '欄', 树: '樹', 样: '樣', 档: '檔', 桥: '橋', 检: '檢', 楼: '樓',
  乐: '樂', 枪: '槍', 柜: '櫃', 欢: '歡', 欧: '歐', 残: '殘', 毁: '毀', 毕: '畢',
  气: '氣', 汉: '漢', 汤: '湯', 沟: '溝', 没: '沒', 泪: '淚', 泽: '澤', 洁: '潔',
  洒: '灑', 浅: '淺', 测: '測', 济: '濟', 浑: '渾', 浓: '濃', 涂: '塗', 涌: '湧',
  涛: '濤', 润: '潤', 涨: '漲', 渐: '漸', 渔: '漁', 温: '溫', 游: '遊', 湾: '灣',
  湿: '濕', 滚: '滾', 满: '滿', 滤: '濾', 滥: '濫', 滨: '濱', 滩: '灘', 潜: '潛',
  灭: '滅', 灯: '燈', 灵: '靈', 灾: '災', 灿: '燦', 炉: '爐', 炼: '煉', 烂: '爛',
  烦: '煩', 烧: '燒', 烫: '燙', 热: '熱', 爱: '愛', 爷: '爺', 墙: '牆', 牵: '牽',
  牺: '犧', 犹: '猶', 状: '狀', 独: '獨', 狭: '狹', 狮: '獅', 狱: '獄', 猎: '獵',
  猪: '豬', 猫: '貓', 献: '獻', 环: '環', 现: '現', 画: '畫', 畅: '暢', 疗: '療',
  疯: '瘋', 痒: '癢', 痴: '癡', 盐: '鹽', 监: '監', 盖: '蓋', 盗: '盜', 盘: '盤',
  睁: '睜', 矿: '礦', 码: '碼', 砖: '磚', 硕: '碩', 确: '確', 礼: '禮', 祸: '禍',
  离: '離', 积: '積', 称: '稱', 税: '稅', 稳: '穩', 穷: '窮', 窃: '竊', 窝: '窩',
  竞: '競', 笔: '筆', 筑: '築', 筹: '籌', 签: '簽', 简: '簡', 节: '節', 范: '範',
  篮: '籃', 粮: '糧', 系: '係', 纠: '糾', 红: '紅', 纤: '纖', 约: '約', 级: '級',
  纪: '紀', 纯: '純', 纱: '紗', 纲: '綱', 纳: '納', 纵: '縱', 纷: '紛', 纸: '紙',
  纹: '紋', 纺: '紡', 纽: '紐', 线: '線', 练: '練', 组: '組', 细: '細', 织: '織',
  终: '終', 绍: '紹', 经: '經', 绑: '綁', 结: '結', 绕: '繞', 绘: '繪', 给: '給',
  络: '絡', 绝: '絕', 统: '統', 继: '繼', 绩: '績', 绪: '緒', 续: '續', 绳: '繩',
  维: '維', 绵: '綿', 综: '綜', 绿: '綠', 缓: '緩', 编: '編', 缘: '緣', 缝: '縫',
  缠: '纏', 缩: '縮', 缴: '繳', 网: '網', 罗: '羅', 罚: '罰', 罢: '罷', 职: '職',
  联: '聯', 聪: '聰', 肃: '肅', 肠: '腸', 肤: '膚', 肾: '腎', 肿: '腫', 胀: '脹',
  胆: '膽', 胜: '勝', 胶: '膠', 脉: '脈', 脏: '臟', 脑: '腦', 脚: '腳', 脱: '脫',
  脸: '臉', 腾: '騰', 艺: '藝', 苏: '蘇', 苹: '蘋', 荐: '薦', 荡: '蕩', 荣: '榮',
  药: '藥', 获: '獲', 营: '營', 葱: '蔥', 蓝: '藍', 虑: '慮', 虚: '虛', 虫: '蟲',
  虽: '雖', 虾: '蝦', 蚁: '蟻', 蚂: '螞', 补: '補', 衬: '襯', 袜: '襪', 袭: '襲',
  装: '裝', 裤: '褲', 见: '見', 观: '觀', 规: '規', 视: '視', 览: '覽', 觉: '覺',
  触: '觸', 计: '計', 订: '訂', 认: '認', 讨: '討', 让: '讓', 训: '訓', 议: '議',
  讯: '訊', 记: '記', 讲: '講', 许: '許', 论: '論', 设: '設', 访: '訪', 证: '證',
  评: '評', 识: '識', 诉: '訴', 词: '詞', 译: '譯', 试: '試', 诗: '詩', 诚: '誠',
  话: '話', 诞: '誕', 询: '詢', 该: '該', 详: '詳', 语: '語', 误: '誤', 说: '說',
  请: '請', 诸: '諸', 诺: '諾', 读: '讀', 课: '課', 谁: '誰', 调: '調', 谅: '諒',
  谈: '談', 谊: '誼', 谋: '謀', 谓: '謂', 谜: '謎', 谢: '謝', 谣: '謠', 谨: '謹',
  谱: '譜', 贝: '貝', 负: '負', 贡: '貢', 财: '財', 责: '責', 贤: '賢', 败: '敗',
  账: '賬', 货: '貨', 质: '質', 贪: '貪', 贫: '貧', 购: '購', 贯: '貫', 贱: '賤',
  贴: '貼', 贵: '貴', 贷: '貸', 贸: '貿', 费: '費', 贺: '賀', 贼: '賊', 资: '資',
  赋: '賦', 赌: '賭', 赏: '賞', 赐: '賜', 赔: '賠', 赖: '賴', 赚: '賺', 赛: '賽',
  赞: '贊', 赠: '贈', 赢: '贏', 赶: '趕', 趋: '趨', 跃: '躍', 践: '踐', 踊: '踴',
  踪: '蹤', 躯: '軀', 车: '車', 轨: '軌', 转: '轉', 轮: '輪', 软: '軟', 轰: '轟',
  轻: '輕', 载: '載', 轿: '轎', 较: '較', 辅: '輔', 辆: '輛', 辈: '輩', 辉: '輝',
  辑: '輯', 输: '輸', 辞: '辭', 辩: '辯', 边: '邊', 达: '達', 迁: '遷', 过: '過',
  迈: '邁', 运: '運', 还: '還', 这: '這', 进: '進', 远: '遠', 违: '違', 连: '連',
  迟: '遲', 迹: '跡', 适: '適', 选: '選', 递: '遞', 逻: '邏', 遗: '遺', 邮: '郵',
  邻: '鄰', 酱: '醬', 释: '釋', 鉴: '鑒', 针: '針', 钉: '釘', 钓: '釣', 钟: '鐘',
  钢: '鋼', 钥: '鑰', 钱: '錢', 钻: '鑽', 铁: '鐵', 铃: '鈴', 铅: '鉛', 铜: '銅',
  银: '銀', 铺: '鋪', 链: '鏈', 销: '銷', 锁: '鎖', 锅: '鍋', 锋: '鋒', 错: '錯',
  锦: '錦', 键: '鍵', 锻: '鍛', 镇: '鎮', 镜: '鏡', 长: '長', 门: '門', 闪: '閃',
  闭: '閉', 问: '問', 闯: '闖', 闲: '閒', 间: '間', 闷: '悶', 闹: '鬧', 闻: '聞',
  阁: '閣', 阅: '閱', 队: '隊', 阳: '陽', 阴: '陰', 阵: '陣', 阶: '階', 际: '際',
  陆: '陸', 险: '險', 随: '隨', 隐: '隱', 难: '難', 雾: '霧', 静: '靜', 页: '頁',
  顶: '頂', 项: '項', 顺: '順', 须: '須', 顽: '頑', 顾: '顧', 顿: '頓', 颁: '頒',
  预: '預', 领: '領', 颇: '頗', 颈: '頸', 频: '頻', 颗: '顆', 题: '題', 颜: '顏',
  额: '額', 颠: '顛', 颤: '顫', 风: '風', 飘: '飄', 飞: '飛', 饥: '飢', 饭: '飯',
  饮: '飲', 饰: '飾', 饱: '飽', 饺: '餃', 饼: '餅', 饿: '餓', 馆: '館', 馅: '餡',
  馋: '饞', 馒: '饅', 马: '馬', 驱: '驅', 驶: '駛', 驻: '駐', 驼: '駝', 驾: '駕',
  骂: '罵', 骄: '驕', 验: '驗', 骑: '騎', 骗: '騙', 骤: '驟', 鱼: '魚', 鲜: '鮮',
  鲸: '鯨', 鸟: '鳥', 鸡: '雞', 鸣: '鳴', 鸭: '鴨', 鹅: '鵝', 鸽: '鴿', 鹰: '鷹',
  麦: '麥', 黄: '黃', 齐: '齊', 齿: '齒', 龄: '齡', 龙: '龍', 龟: '龜', 点: '點',
  东: '東', 学: '學', 电: '電', 开: '開', 为: '為', 两: '兩', 万: '萬', 与: '與',
  业: '業', 临: '臨', 举: '舉'
};

/**
 * Converts Simplified Mandarin text to Traditional Chinese (繁体字) using
 * lexicon `traditional` fields first and falling back to the built-in HSK 1-4 map.
 * Returns '' when the Traditional form is identical to the Simplified input.
 */
export function toTraditionalHanzi(text = '') {
  const clean = String(text || '').trim();
  if (!clean) return '';

  const wholeEntry = getLexiconEntry(clean);
  if (wholeEntry?.traditional && String(wholeEntry.traditional).trim()) {
    const wholeTrad = String(wholeEntry.traditional).trim();
    if (wholeTrad !== clean) return wholeTrad;
  }

  const converted = Array.from(clean)
    .map((ch) => {
      const charEntry = getLexiconEntry(ch);
      if (charEntry?.traditional) {
        const tradChar = String(charEntry.traditional).trim();
        if (Array.from(tradChar).length === 1) return tradChar;
      }
      return Object.prototype.hasOwnProperty.call(SIMPLIFIED_TO_TRADITIONAL_CHAR_MAP, ch)
        ? SIMPLIFIED_TO_TRADITIONAL_CHAR_MAP[ch]
        : ch;
    })
    .join('');

  return converted !== clean ? converted : '';
}

/**
 * Resolves a single Chinese character's Pinyin, core English meaning, mastery level,
 * traditional equivalent, alternate polyphone readings, and Known Compounds Network.
 */
export function resolveCharacterInspectorInfo(
  char,
  { courseWords = [], masteryMap = {}, progress = null } = {}
) {
  const cleanChar = String(char || '').trim();
  const known = KNOWN_CHARACTER_INFO[cleanChar] || null;
  const lexEntry = getLexiconEntry(cleanChar) || null;
  const polyEntry = getPreferredPolyphoneEntry(cleanChar) || null;
  const normalizedWords = Array.isArray(courseWords) ? courseWords : [];
  const effectiveMasteryMap =
    masteryMap && Object.keys(masteryMap).length > 0
      ? masteryMap
      : progress?.mastery || {};

  // 1. Exact single-character match in loaded courses/decks
  const exactWord = normalizedWords.find((w) => w && w.hanzi === cleanChar) || null;

  // 2. Compound word containing this character in loaded courses/decks
  const containingWord =
    !exactWord
      ? normalizedWords.find(
          (w) => w && typeof w.hanzi === 'string' && w.hanzi.includes(cleanChar)
        ) || null
      : null;

  // Resolve syllable pinyin (exactWord -> polyEntry -> lexEntry -> KNOWN_CHARACTER_INFO -> containingWord)
  let derivedPinyin = '';
  if (exactWord?.pinyin) {
    derivedPinyin = exactWord.pinyin;
  } else if (polyEntry?.pinyin) {
    derivedPinyin = polyEntry.pinyin;
  } else if (known?.pinyin) {
    derivedPinyin = known.pinyin;
  } else if (lexEntry?.pinyin) {
    derivedPinyin = lexEntry.pinyin;
  } else if (containingWord?.pinyin) {
    const chars = Array.from(containingWord.hanzi).filter((c) => /[\u4e00-\u9fff]/.test(c));
    const idx = chars.indexOf(cleanChar);
    const parsedSyllables = parsePinyinSyllablesWithTones(
      containingWord.pinyin,
      containingWord.hanzi
    );
    if (idx >= 0 && parsedSyllables[idx]?.syllable) {
      derivedPinyin = parsedSyllables[idx].syllable;
    } else {
      derivedPinyin = containingWord.pinyin;
    }
  }

  // Resolve core English meaning (exactWord -> polyEntry -> KNOWN_CHARACTER_INFO -> master lexicon -> compound context)
  let meaning = '';
  if (exactWord?.meaning || exactWord?.english) {
    meaning = exactWord.meaning || exactWord.english;
  } else if (polyEntry?.meaning) {
    meaning = polyEntry.meaning;
  } else if (known?.meaning) {
    meaning = known.meaning;
  } else if (lexEntry?.meaning) {
    meaning = lexEntry.meaning;
  } else if (containingWord) {
    const shortCompMeaning = extractPrimaryMeaning(
      containingWord.meaning || containingWord.english || ''
    );
    meaning = `Part of ${containingWord.hanzi} (${shortCompMeaning})`;
  } else {
    meaning = 'Mandarin character (tap Listen to hear pronunciation)';
  }

  // Resolve mastery level: direct character mastery -> exactWord -> containingWord
  let masteryLevel = 0;
  if (exactWord) {
    masteryLevel = getWordMasteryLevel(effectiveMasteryMap, exactWord);
  } else if (effectiveMasteryMap && typeof effectiveMasteryMap[cleanChar] === 'number') {
    masteryLevel = Math.max(0, Math.min(10, Math.round(effectiveMasteryMap[cleanChar])));
  } else if (containingWord) {
    masteryLevel = getWordMasteryLevel(effectiveMasteryMap, containingWord);
  }

  const tierMeta = getMasteryTierMeta(masteryLevel);
  const traditional = toTraditionalHanzi(cleanChar);

  // Resolve deduplicated alternate polyphone readings (excluding primary derivedPinyin)
  const seenAltPy = new Set();
  if (derivedPinyin) seenAltPy.add(String(derivedPinyin).trim().toLowerCase());
  const rawAlts = [
    ...(Array.isArray(lexEntry?.altReadings) ? lexEntry.altReadings : []),
    ...(Array.isArray(polyEntry?.altReadings) ? polyEntry.altReadings : []),
    ...(Array.isArray(exactWord?.altReadings) ? exactWord.altReadings : [])
  ];
  const altReadings = [];
  for (let i = 0; i < rawAlts.length; i++) {
    const ar = rawAlts[i];
    if (!ar || !ar.pinyin) continue;
    const pyNorm = String(ar.pinyin).trim().toLowerCase();
    if (!pyNorm || seenAltPy.has(pyNorm)) continue;
    seenAltPy.add(pyNorm);
    altReadings.push({
      pinyin: String(ar.pinyin).trim(),
      meaning: String(ar.meaning || '').trim()
    });
    if (altReadings.length >= 3) break;
  }

  // Resolve Known Compounds Network (multi-character words containing cleanChar)
  const seenCompounds = new Set();
  const compoundCandidates = [];
  for (let i = 0; i < normalizedWords.length; i++) {
    const w = normalizedWords[i];
    if (!w || typeof w.hanzi !== 'string') continue;
    const wHanzi = w.hanzi.trim();
    if (!wHanzi || seenCompounds.has(wHanzi)) continue;
    if (Array.from(wHanzi).length < 2 || !wHanzi.includes(cleanChar)) continue;
    seenCompounds.add(wHanzi);

    const wMastery = getWordMasteryLevel(effectiveMasteryMap, w);
    const discovered = progress ? isWordDiscovered(w, progress) : wMastery >= 1;
    compoundCandidates.push({
      hanzi: wHanzi,
      pinyin: String(w.pinyin || '').trim(),
      meaning: extractPrimaryMeaning(w.meaning || w.english || ''),
      masteryLevel: wMastery,
      discovered
    });
  }

  compoundCandidates.sort((a, b) => {
    if (a.discovered !== b.discovered) return a.discovered ? -1 : 1;
    if (b.masteryLevel !== a.masteryLevel) return b.masteryLevel - a.masteryLevel;
    return Array.from(a.hanzi).length - Array.from(b.hanzi).length;
  });

  const knownCompounds = compoundCandidates.slice(0, 6);

  return {
    char: cleanChar,
    traditional,
    altReadings,
    knownCompounds,
    pinyin: derivedPinyin || '—',
    meaning,
    radical: known?.radical || lexEntry?.radical || null,
    compoundHint:
      containingWord && !exactWord
        ? `${containingWord.hanzi} (${containingWord.pinyin}) — ${extractPrimaryMeaning(
            containingWord.meaning || containingWord.english || ''
          )}`
        : null,
    masteryLevel,
    tierTitle: tierMeta.tier,
    badgeClass: tierMeta.badgeClass
  };
}

// ============================================================================
// MEASURE WORDS / CLASSIFIERS TRAINER (量词 — classifier_drill)
// Strictly gated: unlockedWords.length >= 15 AND >= 3 distinct classifiers attested
// ============================================================================
export const CLASSIFIER_MIN_UNLOCKED_WORDS = 15;
export const CLASSIFIER_MIN_DISTINCT_COUNT = 3;

export const HSK1_CLASSIFIER_CATALOG = {
  个: { pinyin: 'gè', usage: 'general measure word for people & everyday objects' },
  口: { pinyin: 'kǒu', usage: 'members of a household / family' },
  本: { pinyin: 'běn', usage: 'bound books, notebooks & magazines' },
  杯: { pinyin: 'bēi', usage: 'cups, glasses & mugs of beverages' },
  只: { pinyin: 'zhī', usage: 'small animals (cats, dogs, birds) & single items' },
  条: { pinyin: 'tiáo', usage: 'long/flexible things, fish, pants & dogs' },
  件: { pinyin: 'jiàn', usage: 'upper-body garments, clothing & matters' },
  家: { pinyin: 'jiā', usage: 'families, restaurants, hospitals & businesses' },
  位: { pinyin: 'wèi', usage: 'polite measure word for respected people & teachers' },
  张: { pinyin: 'zhāng', usage: 'flat surfaces (tables, chairs, beds, photos, tickets)' },
  块: { pinyin: 'kuài', usage: 'pieces, chunks & yuan currency (钱)' }
};

export const ATTESTED_CLASSIFIER_PHRASES = [
  // 杯 (cups of drinks)
  {
    id: 'clf_bei_cha',
    numberHanzi: '一',
    classifier: '杯',
    acceptedClassifiers: ['杯'],
    nounHanzi: '茶',
    matchTriggers: ['茶', '喝茶'],
    fullPhraseHanzi: '一杯茶',
    fullPhrasePinyin: 'yī bēi chá',
    englishMeaning: 'a cup of tea',
    grammarNote: '杯 (bēi) measures cups or glasses of drinks like tea, water, and coffee.'
  },
  {
    id: 'clf_bei_shui',
    numberHanzi: '一',
    classifier: '杯',
    acceptedClassifiers: ['杯'],
    nounHanzi: '水',
    matchTriggers: ['水', '喝水'],
    fullPhraseHanzi: '一杯水',
    fullPhrasePinyin: 'yī bēi shuǐ',
    englishMeaning: 'a glass of water',
    grammarNote: '杯 (bēi) is used for glasses or cups of water and beverages.'
  },
  {
    id: 'clf_bei_kafei',
    numberHanzi: '两',
    classifier: '杯',
    acceptedClassifiers: ['杯'],
    nounHanzi: '咖啡',
    matchTriggers: ['咖啡'],
    fullPhraseHanzi: '两杯咖啡',
    fullPhrasePinyin: 'liǎng bēi kāfēi',
    englishMeaning: 'two cups of coffee',
    grammarNote: 'Use 两 (liǎng) + 杯 (bēi) for two cups of coffee.'
  },
  // 口 (household / family members)
  {
    id: 'clf_kou_ren',
    numberHanzi: '三',
    classifier: '口',
    acceptedClassifiers: ['口'],
    nounHanzi: '人',
    matchTriggers: ['人'],
    fullPhraseHanzi: '三口人',
    fullPhrasePinyin: 'sān kǒu rén',
    englishMeaning: 'a family of three people (household members)',
    grammarNote: '口 (kǒu) specifically counts members of a family or household.'
  },
  // 本 (books)
  {
    id: 'clf_ben_shu',
    numberHanzi: '一',
    classifier: '本',
    acceptedClassifiers: ['本'],
    nounHanzi: '书',
    matchTriggers: ['书', '看书', '汉语书'],
    fullPhraseHanzi: '一本书',
    fullPhrasePinyin: 'yī běn shū',
    englishMeaning: 'a book',
    grammarNote: '本 (běn) measures bound volumes such as books, notebooks, and dictionaries.'
  },
  // 只 / 条 (animals & long things)
  {
    id: 'clf_zhi_mao',
    numberHanzi: '一',
    classifier: '只',
    acceptedClassifiers: ['只'],
    nounHanzi: '猫',
    matchTriggers: ['猫', '小猫'],
    fullPhraseHanzi: '一只猫',
    fullPhrasePinyin: 'yī zhī māo',
    englishMeaning: 'a cat',
    grammarNote: '只 (zhī) is the standard classifier for cats and most small animals.'
  },
  {
    id: 'clf_zhi_gou',
    numberHanzi: '一',
    classifier: '只',
    acceptedClassifiers: ['只', '条'],
    nounHanzi: '狗',
    matchTriggers: ['狗', '小狗'],
    fullPhraseHanzi: '一只狗',
    fullPhrasePinyin: 'yī zhī gǒu',
    englishMeaning: 'a dog',
    grammarNote: 'Both 只 (zhī) and 条 (tiáo) are commonly used as classifiers for dogs in Mandarin.'
  },
  {
    id: 'clf_tiao_yu',
    numberHanzi: '一',
    classifier: '条',
    acceptedClassifiers: ['条'],
    nounHanzi: '鱼',
    matchTriggers: ['鱼'],
    fullPhraseHanzi: '一条鱼',
    fullPhrasePinyin: 'yī tiáo yú',
    englishMeaning: 'a fish',
    grammarNote: '条 (tiáo) measures long, slender, or sinuous nouns including fish, rivers, and roads.'
  },
  {
    id: 'clf_tiao_kuzi',
    numberHanzi: '一',
    classifier: '条',
    acceptedClassifiers: ['条'],
    nounHanzi: '裤子',
    matchTriggers: ['裤子'],
    fullPhraseHanzi: '一条裤子',
    fullPhrasePinyin: 'yī tiáo kùzi',
    englishMeaning: 'a pair of pants',
    grammarNote: '条 (tiáo) is used for lower-body garments like pants and skirts.'
  },
  // 件 (clothing & matters)
  {
    id: 'clf_jian_yifu',
    numberHanzi: '一',
    classifier: '件',
    acceptedClassifiers: ['件'],
    nounHanzi: '衣服',
    matchTriggers: ['衣服'],
    fullPhraseHanzi: '一件衣服',
    fullPhrasePinyin: 'yī jiàn yīfu',
    englishMeaning: 'a piece of clothing',
    grammarNote: '件 (jiàn) measures garments/clothes (衣服) as well as matters/events (事情).'
  },
  {
    id: 'clf_jian_shi',
    numberHanzi: '一',
    classifier: '件',
    acceptedClassifiers: ['件'],
    nounHanzi: '事情',
    matchTriggers: ['事情'],
    fullPhraseHanzi: '一件事情',
    fullPhrasePinyin: 'yī jiàn shìqing',
    englishMeaning: 'a matter / affair',
    grammarNote: '件 (jiàn) counts individual matters, tasks, or affairs.'
  },
  // 家 (establishments & businesses)
  {
    id: 'clf_jia_fanguan',
    numberHanzi: '一',
    classifier: '家',
    acceptedClassifiers: ['家'],
    nounHanzi: '饭馆',
    matchTriggers: ['饭馆'],
    fullPhraseHanzi: '一家饭馆',
    fullPhrasePinyin: 'yī jiā fànguǎn',
    englishMeaning: 'a restaurant',
    grammarNote: '家 (jiā) measures businesses, shops, restaurants, and hospitals.'
  },
  {
    id: 'clf_jia_yiyuan',
    numberHanzi: '一',
    classifier: '家',
    acceptedClassifiers: ['家'],
    nounHanzi: '医院',
    matchTriggers: ['医院'],
    fullPhraseHanzi: '一家医院',
    fullPhrasePinyin: 'yī jiā yīyuàn',
    englishMeaning: 'a hospital',
    grammarNote: '家 (jiā) is used for institutions and service establishments like hospitals.'
  },
  {
    id: 'clf_jia_shangdian',
    numberHanzi: '一',
    classifier: '家',
    acceptedClassifiers: ['家'],
    nounHanzi: '商店',
    matchTriggers: ['商店'],
    fullPhraseHanzi: '一家商店',
    fullPhrasePinyin: 'yī jiā shāngdiàn',
    englishMeaning: 'a shop / store',
    grammarNote: '家 (jiā) measures shops, stores, and companies.'
  },
  // 位 (polite classifier for people)
  {
    id: 'clf_wei_laoshi',
    numberHanzi: '一',
    classifier: '位',
    acceptedClassifiers: ['位'],
    nounHanzi: '老师',
    matchTriggers: ['老师'],
    fullPhraseHanzi: '一位老师',
    fullPhrasePinyin: 'yī wèi lǎoshī',
    englishMeaning: 'a teacher (polite)',
    grammarNote: '位 (wèi) is the polite, respectful measure word for teachers, guests, and professionals.'
  },
  {
    id: 'clf_wei_yisheng',
    numberHanzi: '一',
    classifier: '位',
    acceptedClassifiers: ['位'],
    nounHanzi: '医生',
    matchTriggers: ['医生'],
    fullPhraseHanzi: '一位医生',
    fullPhrasePinyin: 'yī wèi yīshēng',
    englishMeaning: 'a doctor (polite)',
    grammarNote: '位 (wèi) politely counts respected roles such as doctors and professors.'
  },
  {
    id: 'clf_wei_xiansheng',
    numberHanzi: '一',
    classifier: '位',
    acceptedClassifiers: ['位'],
    nounHanzi: '先生',
    matchTriggers: ['先生'],
    fullPhraseHanzi: '一位先生',
    fullPhrasePinyin: 'yī wèi xiānsheng',
    englishMeaning: 'a gentleman / Mr. (polite)',
    grammarNote: '位 (wèi) is the polite measure word when referring to people.'
  },
  // 张 (flat surfaces)
  {
    id: 'clf_zhang_zhuozi',
    numberHanzi: '一',
    classifier: '张',
    acceptedClassifiers: ['张'],
    nounHanzi: '桌子',
    matchTriggers: ['桌子'],
    fullPhraseHanzi: '一张桌子',
    fullPhrasePinyin: 'yī zhāng zhuōzi',
    englishMeaning: 'a table / desk',
    grammarNote: '张 (zhāng) measures flat-surfaced objects like tables, beds, paper, and photos.'
  },
  {
    id: 'clf_zhang_yizi',
    numberHanzi: '两',
    classifier: '张',
    acceptedClassifiers: ['张'],
    nounHanzi: '椅子',
    matchTriggers: ['椅子'],
    fullPhraseHanzi: '两张椅子',
    fullPhrasePinyin: 'liǎng zhāng yǐzi',
    englishMeaning: 'two chairs',
    grammarNote: '张 (zhāng) can be used for chairs, tables, and flat furniture.'
  },
  {
    id: 'clf_zhang_zhaopian',
    numberHanzi: '一',
    classifier: '张',
    acceptedClassifiers: ['张'],
    nounHanzi: '照片',
    matchTriggers: ['照片'],
    fullPhraseHanzi: '一张照片',
    fullPhrasePinyin: 'yī zhāng zhàopiàn',
    englishMeaning: 'a photograph',
    grammarNote: '张 (zhāng) is used for flat sheets such as photographs, paper, and tickets.'
  },
  // 块 (currency / pieces)
  {
    id: 'clf_kuai_qian',
    numberHanzi: '十',
    classifier: '块',
    acceptedClassifiers: ['块'],
    nounHanzi: '钱',
    matchTriggers: ['钱'],
    fullPhraseHanzi: '十块钱',
    fullPhrasePinyin: 'shí kuài qián',
    englishMeaning: 'ten yuan (money)',
    grammarNote: '块 (kuài) is the everyday spoken classifier for Chinese yuan currency (钱).'
  },
  // 个 (general classifier)
  {
    id: 'clf_ge_pengyou',
    numberHanzi: '一',
    classifier: '个',
    acceptedClassifiers: ['个'],
    nounHanzi: '朋友',
    matchTriggers: ['朋友'],
    fullPhraseHanzi: '一个朋友',
    fullPhrasePinyin: 'yī gè péngyou',
    englishMeaning: 'a friend',
    grammarNote: '个 (gè) is the general measure word for friends, students, and everyday nouns.'
  },
  {
    id: 'clf_ge_pingguo',
    numberHanzi: '两',
    classifier: '个',
    acceptedClassifiers: ['个'],
    nounHanzi: '苹果',
    matchTriggers: ['苹果'],
    fullPhraseHanzi: '两个苹果',
    fullPhrasePinyin: 'liǎng gè píngguǒ',
    englishMeaning: 'two apples',
    grammarNote: '个 (gè) is used for round fruits like apples and general countable nouns.'
  },
  {
    id: 'clf_ge_xuesheng',
    numberHanzi: '三',
    classifier: '个',
    acceptedClassifiers: ['个'],
    nounHanzi: '学生',
    matchTriggers: ['学生'],
    fullPhraseHanzi: '三个学生',
    fullPhrasePinyin: 'sān gè xuésheng',
    englishMeaning: 'three students',
    grammarNote: '个 (gè) is the standard everyday classifier for students and classmates.'
  },
  {
    id: 'clf_ge_xingqi',
    numberHanzi: '一',
    classifier: '个',
    acceptedClassifiers: ['个'],
    nounHanzi: '星期',
    matchTriggers: ['星期'],
    fullPhraseHanzi: '一个星期',
    fullPhrasePinyin: 'yī gè xīngqī',
    englishMeaning: 'one week',
    grammarNote: '个 (gè) is used with time units like 星期 (week) and 月 (month).'
  },
  {
    id: 'clf_ge_beizi',
    numberHanzi: '一',
    classifier: '个',
    acceptedClassifiers: ['个'],
    nounHanzi: '杯子',
    matchTriggers: ['杯子'],
    fullPhraseHanzi: '一个杯子',
    fullPhrasePinyin: 'yī gè bēizi',
    englishMeaning: 'a cup / mug (the object itself)',
    grammarNote: '个 (gè) counts the cup/mug object itself (杯子), whereas 杯 measures its liquid contents.'
  }
];

/**
 * Matches attested [Number + Classifier + Noun] phrases from the learner's unlocked vocabulary.
 * Strictly requires BOTH exact `phrase.nounHanzi` AND `phrase.classifier` to be present in `unlockedWords`.
 */
export function getUnlockedClassifierItems(unlockedWords = []) {
  const safePool = Array.isArray(unlockedWords) ? unlockedWords : [];
  if (safePool.length === 0) return [];

  const unlockedHanziMap = new Map();
  const unlockedCharSet = new Set();

  safePool.forEach((w) => {
    if (!w || typeof w.hanzi !== 'string') return;
    const h = w.hanzi.trim();
    if (!h) return;
    if (!unlockedHanziMap.has(h)) {
      unlockedHanziMap.set(h, w);
    }
    for (const ch of Array.from(h)) {
      unlockedCharSet.add(ch);
    }
  });

  const matched = [];
  const seenIds = new Set();

  ATTESTED_CLASSIFIER_PHRASES.forEach((phrase) => {
    const matchedWord = unlockedHanziMap.get(phrase.nounHanzi) || null;
    if (!matchedWord) return;

    const hasClassifier = unlockedHanziMap.has(phrase.classifier);
    if (!hasClassifier) return;

    if (!seenIds.has(phrase.id)) {
      seenIds.add(phrase.id);
      matched.push({
        ...phrase,
        blankPhraseHanzi: `${phrase.numberHanzi} [ ___ ] ${phrase.nounHanzi}`,
        sourceWord: normalizeWordEntry(matchedWord)
      });
    }
  });

  return matched;
}

export function getClassifierDrillUnlockStatus(unlockedWords = []) {
  const safePool = Array.isArray(unlockedWords) ? unlockedWords : [];
  const items = getUnlockedClassifierItems(safePool);
  const distinctClassifiers = Array.from(new Set(items.map((it) => it.classifier)));
  const unlocked =
    safePool.length >= CLASSIFIER_MIN_UNLOCKED_WORDS &&
    distinctClassifiers.length >= CLASSIFIER_MIN_DISTINCT_COUNT;

  return {
    unlocked,
    items,
    distinctClassifiers,
    distinctClassifiersCount: distinctClassifiers.length,
    unlockedWordsCount: safePool.length,
    requiredWords: CLASSIFIER_MIN_UNLOCKED_WORDS,
    requiredClassifiers: CLASSIFIER_MIN_DISTINCT_COUNT
  };
}

export function buildClassifierExerciseData(classifierItem, seed = 0, unlockedClassifiers = []) {
  const item = classifierItem || {
    ...ATTESTED_CLASSIFIER_PHRASES[0],
    blankPhraseHanzi: `${ATTESTED_CLASSIFIER_PHRASES[0].numberHanzi} [ ___ ] ${ATTESTED_CLASSIFIER_PHRASES[0].nounHanzi}`,
    sourceWord: UNIT_1_WORDS[0]
  };
  const accepted = new Set(item.acceptedClassifiers || [item.classifier]);
  const allClassifiers = Object.keys(HSK1_CLASSIFIER_CATALOG);
  const validUnlockedPool = Array.from(
    new Set(
      (Array.isArray(unlockedClassifiers) ? unlockedClassifiers : []).filter(
        (clf) => typeof clf === 'string' && HSK1_CLASSIFIER_CATALOG[clf] && !accepted.has(clf)
      )
    )
  );
  const fallbackPool = allClassifiers.filter((clf) => !accepted.has(clf));
  const useStrictUnlockedOnly = validUnlockedPool.length >= 2;
  const maxDistractors = useStrictUnlockedOnly ? Math.min(3, validUnlockedPool.length) : 3;

  const chosenDistractors = [];
  if (useStrictUnlockedOnly) {
    const shuffledUnlocked = fisherYatesShuffle(validUnlockedPool);
    for (let i = 0; i < shuffledUnlocked.length && chosenDistractors.length < maxDistractors; i++) {
      const pick = shuffledUnlocked[i];
      if (!chosenDistractors.includes(pick)) {
        chosenDistractors.push(pick);
      }
    }
  } else {
    fisherYatesShuffle(validUnlockedPool).forEach((clf) => {
      if (chosenDistractors.length < 3 && !chosenDistractors.includes(clf)) {
        chosenDistractors.push(clf);
      }
    });
    const shuffledFallback = fisherYatesShuffle(fallbackPool);
    for (let i = 0; i < shuffledFallback.length && chosenDistractors.length < 3; i++) {
      const pick = shuffledFallback[i];
      if (!chosenDistractors.includes(pick)) {
        chosenDistractors.push(pick);
      }
    }
  }

  const rawOptions = [
    {
      id: `clf_opt_correct_${item.id}_${item.classifier}`,
      classifier: item.classifier,
      pinyin: HSK1_CLASSIFIER_CATALOG[item.classifier]?.pinyin || '',
      usage: HSK1_CLASSIFIER_CATALOG[item.classifier]?.usage || '',
      isCorrect: true
    },
    ...chosenDistractors.map((clf, idx) => ({
      id: `clf_opt_d_${idx}_${clf}`,
      classifier: clf,
      pinyin: HSK1_CLASSIFIER_CATALOG[clf]?.pinyin || '',
      usage: HSK1_CLASSIFIER_CATALOG[clf]?.usage || '',
      isCorrect: false
    }))
  ];

  const options = fisherYatesShuffle(rawOptions);

  return {
    ...item,
    blankPhraseHanzi:
      item.blankPhraseHanzi || `${item.numberHanzi} [ ___ ] ${item.nounHanzi}`,
    options
  };
}

// ============================================================================
// CONVERSATIONAL Q&A MINI-DIALOGUES ENGINE (问答 — dialogue_qa)
// Strictly gated: unlockedWords.length >= 20 AND >= 4 attested Q&A pairs
// ============================================================================
export const DIALOGUE_QA_MIN_UNLOCKED_WORDS = 20;
export const DIALOGUE_QA_MIN_PAIRS = 4;

export const HSK1_DIALOGUE_QA_BANK = [
  // 吗 (Yes/No Questions)
  {
    id: 'qa_ma_zuofan',
    grammarTag: '吗',
    requiredWordGroups: [['会'], ['做', '饭', '做饭']],
    questionHanzi: '你会做饭吗？',
    questionPinyin: 'Nǐ huì zuòfàn ma?',
    questionEnglish: 'Can you cook?',
    correctReply: {
      hanzi: '我会做饭。',
      pinyin: 'Wǒ huì zuòfàn.',
      english: 'Yes, I can cook.'
    },
    distractorReplies: [
      {
        hanzi: '今天天气很好。',
        pinyin: 'Jīntiān tiānqì hěn hǎo.',
        english: 'Today the weather is very nice.'
      },
      {
        hanzi: '我家有四口人。',
        pinyin: 'Wǒ jiā yǒu sì kǒu rén.',
        english: 'My family has four people.'
      }
    ]
  },
  {
    id: 'qa_ma_zhongguo',
    grammarTag: '吗',
    requiredWordGroups: [['是'], ['中国', '中国人']],
    questionHanzi: '你是中国人吗？',
    questionPinyin: 'Nǐ shì Zhōngguórén ma?',
    questionEnglish: 'Are you Chinese?',
    correctReply: {
      hanzi: '我是中国人。',
      pinyin: 'Wǒ shì Zhōngguórén.',
      english: 'Yes, I am Chinese.'
    },
    distractorReplies: [
      {
        hanzi: '现在八点了。',
        pinyin: 'Xiànzài bā diǎn le.',
        english: 'It is eight o’clock now.'
      },
      {
        hanzi: '这个苹果五块钱。',
        pinyin: 'Zhège píngguǒ wǔ kuài qián.',
        english: 'This apple costs five yuan.'
      }
    ]
  },
  {
    id: 'qa_ma_hecha',
    grammarTag: '吗',
    requiredWordGroups: [['喜欢'], ['茶', '喝']],
    questionHanzi: '你喜欢喝茶吗？',
    questionPinyin: 'Nǐ xǐhuan hē chá ma?',
    questionEnglish: 'Do you like drinking tea?',
    correctReply: {
      hanzi: '我很喜欢喝茶。',
      pinyin: 'Wǒ hěn xǐhuan hē chá.',
      english: 'I like drinking tea very much.'
    },
    distractorReplies: [
      {
        hanzi: '我叫王明。',
        pinyin: 'Wǒ jiào Wáng Míng.',
        english: 'My name is Wang Ming.'
      },
      {
        hanzi: '明天见！',
        pinyin: 'Míngtiān jiàn!',
        english: 'See you tomorrow!'
      }
    ]
  },
  {
    id: 'qa_ma_renshi',
    grammarTag: '吗',
    requiredWordGroups: [['认识'], ['他', '她', '朋友']],
    questionHanzi: '你认识他吗？',
    questionPinyin: 'Nǐ rènshi tā ma?',
    questionEnglish: 'Do you know him?',
    correctReply: {
      hanzi: '我认识他，他是我的朋友。',
      pinyin: 'Wǒ rènshi tā, tā shì wǒ de péngyou.',
      english: 'Yes, I know him; he is my friend.'
    },
    distractorReplies: [
      {
        hanzi: '我去商店买水果。',
        pinyin: 'Wǒ qù shāngdiàn mǎi shuǐguǒ.',
        english: 'I am going to the store to buy fruit.'
      },
      {
        hanzi: '今天是星期三。',
        pinyin: 'Jīntiān shì xīngqīsān.',
        english: 'Today is Wednesday.'
      }
    ]
  },
  {
    id: 'qa_ma_nihao',
    grammarTag: '吗',
    requiredWordGroups: [['你好', '好'], ['谢谢']],
    questionHanzi: '你最近好吗？',
    questionPinyin: 'Nǐ zuìjìn hǎo ma?',
    questionEnglish: 'How have you been lately?',
    correctReply: {
      hanzi: '我很好，谢谢！',
      pinyin: 'Wǒ hěn hǎo, xièxie!',
      english: 'I am very well, thank you!'
    },
    distractorReplies: [
      {
        hanzi: '我有三本书。',
        pinyin: 'Wǒ yǒu sān běn shū.',
        english: 'I have three books.'
      },
      {
        hanzi: '他在医院工作。',
        pinyin: 'Tā zài yīyuàn gōngzuò.',
        english: 'He works at the hospital.'
      }
    ]
  },
  // 几 (How many — small numbers)
  {
    id: 'qa_ji_kouren',
    grammarTag: '几',
    requiredWordGroups: [['家'], ['几', '人', '有']],
    questionHanzi: '你家有几口人？',
    questionPinyin: 'Nǐ jiā yǒu jǐ kǒu rén?',
    questionEnglish: 'How many people are in your family?',
    correctReply: {
      hanzi: '我家有四口人。',
      pinyin: 'Wǒ jiā yǒu sì kǒu rén.',
      english: 'There are four people in my family.'
    },
    distractorReplies: [
      {
        hanzi: '我想喝一杯水。',
        pinyin: 'Wǒ xiǎng hē yī bēi shuǐ.',
        english: 'I would like to drink a glass of water.'
      },
      {
        hanzi: '今天天气很冷。',
        pinyin: 'Jīntiān tiānqì hěn lěng.',
        english: 'The weather is very cold today.'
      }
    ]
  },
  {
    id: 'qa_ji_dian',
    grammarTag: '几',
    requiredWordGroups: [['现在', '点'], ['几', '点']],
    questionHanzi: '现在几点了？',
    questionPinyin: 'Xiànzài jǐ diǎn le?',
    questionEnglish: 'What time is it now?',
    correctReply: {
      hanzi: '现在八点了。',
      pinyin: 'Xiànzài bā diǎn le.',
      english: 'It is eight o’clock now.'
    },
    distractorReplies: [
      {
        hanzi: '这是我的汉语老师。',
        pinyin: 'Zhè shì wǒ de Hànyǔ lǎoshī.',
        english: 'This is my Chinese teacher.'
      },
      {
        hanzi: '我喜欢吃苹果。',
        pinyin: 'Wǒ xǐhuan chī píngguǒ.',
        english: 'I like eating apples.'
      }
    ]
  },
  {
    id: 'qa_ji_xingqi',
    grammarTag: '几',
    requiredWordGroups: [['今天'], ['星期']],
    questionHanzi: '今天是星期几？',
    questionPinyin: 'Jīntiān shì xīngqī jǐ?',
    questionEnglish: 'What day of the week is today?',
    correctReply: {
      hanzi: '今天是星期三。',
      pinyin: 'Jīntiān shì xīngqīsān.',
      english: 'Today is Wednesday.'
    },
    distractorReplies: [
      {
        hanzi: '我住在北京。',
        pinyin: 'Wǒ zhù zài Běijīng.',
        english: 'I live in Beijing.'
      },
      {
        hanzi: '谢谢你，不客气。',
        pinyin: 'Xièxie nǐ, bù kèqi.',
        english: 'Thank you, you are welcome.'
      }
    ]
  },
  {
    id: 'qa_ji_shu',
    grammarTag: '几',
    requiredWordGroups: [['有'], ['书']],
    questionHanzi: '你有几本书？',
    questionPinyin: 'Nǐ yǒu jǐ běn shū?',
    questionEnglish: 'How many books do you have?',
    correctReply: {
      hanzi: '我有三本书。',
      pinyin: 'Wǒ yǒu sān běn shū.',
      english: 'I have three books.'
    },
    distractorReplies: [
      {
        hanzi: '我会说汉语。',
        pinyin: 'Wǒ huì shuō Hànyǔ.',
        english: 'I can speak Chinese.'
      },
      {
        hanzi: '对不起，没关系。',
        pinyin: 'Duìbuqǐ, méi guānxi.',
        english: 'Sorry, it does not matter.'
      }
    ]
  },
  // 多少 (How much / How many / Numbers)
  {
    id: 'qa_duoshao_shouji',
    grammarTag: '多少',
    requiredWordGroups: [['多少'], ['电话', '号', '手机']],
    questionHanzi: '你的手机号是多少？',
    questionPinyin: 'Nǐ de shǒujī hào shì duōshao?',
    questionEnglish: 'What is your mobile phone number?',
    correctReply: {
      hanzi: '我的手机号是138-0013。',
      pinyin: 'Wǒ de shǒujī hào shì yāo-sān-bā líng-líng-yāo-sān.',
      english: 'My mobile number is 138-0013.'
    },
    distractorReplies: [
      {
        hanzi: '我明天去学校。',
        pinyin: 'Wǒ míngtiān qù xuéxiào.',
        english: 'I am going to school tomorrow.'
      },
      {
        hanzi: '那只猫很漂亮。',
        pinyin: 'Nà zhī māo hěn piàoliang.',
        english: 'That cat is very pretty.'
      }
    ]
  },
  {
    id: 'qa_duoshao_qian',
    grammarTag: '多少',
    requiredWordGroups: [['多少'], ['钱', '块', '买']],
    questionHanzi: '这个苹果多少钱？',
    questionPinyin: 'Zhège píngguǒ duōshao qián?',
    questionEnglish: 'How much is this apple?',
    correctReply: {
      hanzi: '这个苹果五块钱。',
      pinyin: 'Zhège píngguǒ wǔ kuài qián.',
      english: 'This apple is five yuan.'
    },
    distractorReplies: [
      {
        hanzi: '我是学生。',
        pinyin: 'Wǒ shì xuésheng.',
        english: 'I am a student.'
      },
      {
        hanzi: '她在看书。',
        pinyin: 'Tā zài kànshū.',
        english: 'She is reading a book.'
      }
    ]
  },
  {
    id: 'qa_duoshao_xuesheng',
    grammarTag: '多少',
    requiredWordGroups: [['学校'], ['学生']],
    questionHanzi: '你们学校有多少学生？',
    questionPinyin: 'Nǐmen xuéxiào yǒu duōshao xuésheng?',
    questionEnglish: 'How many students does your school have?',
    correctReply: {
      hanzi: '我们学校有很多学生。',
      pinyin: 'Wǒmen xuéxiào yǒu hěn duō xuésheng.',
      english: 'Our school has many students.'
    },
    distractorReplies: [
      {
        hanzi: '我想吃米饭。',
        pinyin: 'Wǒ xiǎng chī mǐfàn.',
        english: 'I want to eat rice.'
      },
      {
        hanzi: '今天天气很热。',
        pinyin: 'Jīntiān tiānqì hěn rè.',
        english: 'The weather is very hot today.'
      }
    ]
  },
  // 什么 (What)
  {
    id: 'qa_shenme_mingzi',
    grammarTag: '什么',
    requiredWordGroups: [['什么', '叫'], ['名字']],
    questionHanzi: '你叫什么名字？',
    questionPinyin: 'Nǐ jiào shénme míngzi?',
    questionEnglish: 'What is your name?',
    correctReply: {
      hanzi: '我叫李明。',
      pinyin: 'Wǒ jiào Lǐ Míng.',
      english: 'My name is Li Ming.'
    },
    distractorReplies: [
      {
        hanzi: '现在十点了。',
        pinyin: 'Xiànzài shí diǎn le.',
        english: 'It is ten o’clock now.'
      },
      {
        hanzi: '我喝一杯茶。',
        pinyin: 'Wǒ hē yī bēi chá.',
        english: 'I drink a cup of tea.'
      }
    ]
  },
  {
    id: 'qa_shenme_chi',
    grammarTag: '什么',
    requiredWordGroups: [['什么'], ['吃', '米饭', '菜']],
    questionHanzi: '你想吃什么？',
    questionPinyin: 'Nǐ xiǎng chī shénme?',
    questionEnglish: 'What would you like to eat?',
    correctReply: {
      hanzi: '我想吃米饭和菜。',
      pinyin: 'Wǒ xiǎng chī mǐfàn hé cài.',
      english: 'I would like to eat rice and dishes.'
    },
    distractorReplies: [
      {
        hanzi: '我今年二十岁。',
        pinyin: 'Wǒ jīnnián èrshí suì.',
        english: 'I am twenty years old this year.'
      },
      {
        hanzi: '他是我哥哥。',
        pinyin: 'Tā shì wǒ gēge.',
        english: 'He is my older brother.'
      }
    ]
  },
  {
    id: 'qa_shenme_he',
    grammarTag: '什么',
    requiredWordGroups: [['什么'], ['喝', '水', '茶']],
    questionHanzi: '你想喝什么？',
    questionPinyin: 'Nǐ xiǎng hē shénme?',
    questionEnglish: 'What would you like to drink?',
    correctReply: {
      hanzi: '我想喝一杯茶。',
      pinyin: 'Wǒ xiǎng hē yī bēi chá.',
      english: 'I would like to drink a cup of tea.'
    },
    distractorReplies: [
      {
        hanzi: '我家有三口人。',
        pinyin: 'Wǒ jiā yǒu sān kǒu rén.',
        english: 'My family has three people.'
      },
      {
        hanzi: '我去学校学习。',
        pinyin: 'Wǒ qù xuéxiào xuéxí.',
        english: 'I go to school to study.'
      }
    ]
  },
  // 哪儿 (Where)
  {
    id: 'qa_nar_qu',
    grammarTag: '哪儿',
    requiredWordGroups: [['去'], ['哪儿', '哪']],
    questionHanzi: '你去哪儿？',
    questionPinyin: 'Nǐ qù nǎr?',
    questionEnglish: 'Where are you going?',
    correctReply: {
      hanzi: '我去商店买水果。',
      pinyin: 'Wǒ qù shāngdiàn mǎi shuǐguǒ.',
      english: 'I am going to the store to buy fruit.'
    },
    distractorReplies: [
      {
        hanzi: '我很高兴认识你。',
        pinyin: 'Wǒ hěn gāoxìng rènshi nǐ.',
        english: 'I am very glad to meet you.'
      },
      {
        hanzi: '这本书十块钱。',
        pinyin: 'Zhè běn shū shí kuài qián.',
        english: 'This book costs ten yuan.'
      }
    ]
  },
  {
    id: 'qa_nar_gongzuo',
    grammarTag: '哪儿',
    requiredWordGroups: [['工作'], ['哪儿', '在', '医院']],
    questionHanzi: '你在哪儿工作？',
    questionPinyin: 'Nǐ zài nǎr gōngzuò?',
    questionEnglish: 'Where do you work?',
    correctReply: {
      hanzi: '我在医院工作。',
      pinyin: 'Wǒ zài yīyuàn gōngzuò.',
      english: 'I work at a hospital.'
    },
    distractorReplies: [
      {
        hanzi: '今天是星期五。',
        pinyin: 'Jīntiān shì xīngqīwǔ.',
        english: 'Today is Friday.'
      },
      {
        hanzi: '我有一只小狗。',
        pinyin: 'Wǒ yǒu yī zhī xiǎogǒu.',
        english: 'I have a little dog.'
      }
    ]
  },
  {
    id: 'qa_nar_zhu',
    grammarTag: '哪儿',
    requiredWordGroups: [['住'], ['北京', '哪儿']],
    questionHanzi: '你住在哪儿？',
    questionPinyin: 'Nǐ zhù zài nǎr?',
    questionEnglish: 'Where do you live?',
    correctReply: {
      hanzi: '我住在北京。',
      pinyin: 'Wǒ zhù zài Běijīng.',
      english: 'I live in Beijing.'
    },
    distractorReplies: [
      {
        hanzi: '我不会做饭。',
        pinyin: 'Wǒ bù huì zuòfàn.',
        english: 'I cannot cook.'
      },
      {
        hanzi: '谢谢你的帮助。',
        pinyin: 'Xièxie nǐ de bāngzhù.',
        english: 'Thank you for your help.'
      }
    ]
  },
  // 怎么样 (How is it)
  {
    id: 'qa_zenmeyang_tianqi',
    grammarTag: '怎么样',
    requiredWordGroups: [['天气'], ['怎么样', '今天']],
    questionHanzi: '今天天气怎么样？',
    questionPinyin: 'Jīntiān tiānqì zěnmeyàng?',
    questionEnglish: 'How is the weather today?',
    correctReply: {
      hanzi: '今天天气很好。',
      pinyin: 'Jīntiān tiānqì hěn hǎo.',
      english: 'The weather is very nice today.'
    },
    distractorReplies: [
      {
        hanzi: '他是我的同学。',
        pinyin: 'Tā shì wǒ de tóngxué.',
        english: 'He is my classmate.'
      },
      {
        hanzi: '我有两杯茶。',
        pinyin: 'Wǒ yǒu liǎng bēi chá.',
        english: 'I have two cups of tea.'
      }
    ]
  },
  {
    id: 'qa_zenmeyang_hanyu',
    grammarTag: '怎么样',
    requiredWordGroups: [['汉语', '中文'], ['怎么样', '会', '说']],
    questionHanzi: '你的汉语怎么样？',
    questionPinyin: 'Nǐ de Hànyǔ zěnmeyàng?',
    questionEnglish: 'How is your Chinese?',
    correctReply: {
      hanzi: '我会说一点儿汉语。',
      pinyin: 'Wǒ huì shuō yīdiǎnr Hànyǔ.',
      english: 'I can speak a little Chinese.'
    },
    distractorReplies: [
      {
        hanzi: '现在九点半。',
        pinyin: 'Xiànzài jiǔ diǎn bàn.',
        english: 'It is nine thirty now.'
      },
      {
        hanzi: '那个杯子在桌子上。',
        pinyin: 'Nàge bēizi zài zhuōzi shàng.',
        english: 'That cup is on the table.'
      }
    ]
  },
  // 谁 (Who)
  {
    id: 'qa_shei_laoshi',
    grammarTag: '谁',
    requiredWordGroups: [['谁'], ['老师', '人']],
    questionHanzi: '那个人是谁？',
    questionPinyin: 'Nàge rén shì shéi?',
    questionEnglish: 'Who is that person?',
    correctReply: {
      hanzi: '他是我的汉语老师。',
      pinyin: 'Tā shì wǒ de Hànyǔ lǎoshī.',
      english: 'He is my Chinese teacher.'
    },
    distractorReplies: [
      {
        hanzi: '明天会下雨。',
        pinyin: 'Míngtiān huì xiàyǔ.',
        english: 'It will rain tomorrow.'
      },
      {
        hanzi: '这个苹果很甜。',
        pinyin: 'Zhège píngguǒ hěn tián.',
        english: 'This apple is very sweet.'
      }
    ]
  },
  {
    id: 'qa_shei_shu',
    grammarTag: '谁',
    requiredWordGroups: [['谁'], ['书', '朋友']],
    questionHanzi: '这是谁的书？',
    questionPinyin: 'Zhè shì shéi de shū?',
    questionEnglish: 'Whose book is this?',
    correctReply: {
      hanzi: '这是我朋友的书。',
      pinyin: 'Zhè shì wǒ péngyou de shū.',
      english: 'This is my friend’s book.'
    },
    distractorReplies: [
      {
        hanzi: '我喜欢喝水。',
        pinyin: 'Wǒ xǐhuan hē shuǐ.',
        english: 'I like drinking water.'
      },
      {
        hanzi: '我们坐出租车去。',
        pinyin: 'Wǒmen zuò chūzūchē qù.',
        english: 'We are going by taxi.'
      }
    ]
  },
  // 不 (Negation / A-not-A Questions)
  {
    id: 'qa_bu_kafei',
    grammarTag: '不',
    requiredWordGroups: [['不'], ['喝', '水', '茶', '咖啡']],
    questionHanzi: '你喝不喝茶？',
    questionPinyin: 'Nǐ hē bù hē chá?',
    questionEnglish: 'Do you drink tea or not?',
    correctReply: {
      hanzi: '谢谢，我不喝茶，我喝水。',
      pinyin: 'Xièxie, wǒ bù hē chá, wǒ hē shuǐ.',
      english: 'Thanks, I do not drink tea; I drink water.'
    },
    distractorReplies: [
      {
        hanzi: '我的学校很大。',
        pinyin: 'Wǒ de xuéxiào hěn dà.',
        english: 'My school is very big.'
      },
      {
        hanzi: '他今年二十五岁。',
        pinyin: 'Tā jīnnián èrshíwǔ suì.',
        english: 'He is twenty-five years old this year.'
      }
    ]
  },
  {
    id: 'qa_bu_qubeijing',
    grammarTag: '不',
    requiredWordGroups: [['不'], ['去', '明天', '北京']],
    questionHanzi: '你明天去不去北京？',
    questionPinyin: 'Nǐ míngtiān qù bù qù Běijīng?',
    questionEnglish: 'Are you going to Beijing tomorrow?',
    correctReply: {
      hanzi: '我不去北京，我明天工作。',
      pinyin: 'Wǒ bù qù Běijīng, wǒ míngtiān gōngzuò.',
      english: 'I am not going to Beijing; I work tomorrow.'
    },
    distractorReplies: [
      {
        hanzi: '这件衣服很好看。',
        pinyin: 'Zhè jiàn yīfu hěn hǎokàn.',
        english: 'This piece of clothing looks very nice.'
      },
      {
        hanzi: '我有两张桌子。',
        pinyin: 'Wǒ yǒu liǎng zhāng zhuōzi.',
        english: 'I have two tables.'
      }
    ]
  }
];

/**
 * Filters HSK 1 Q&A mini-dialogue pairs strictly to pairs whose core words appear in unlockedWords.
 */
export function getUnlockedDialoguePairs(unlockedWords = []) {
  const safePool = Array.isArray(unlockedWords) ? unlockedWords : [];
  if (safePool.length === 0) return [];

  const exactByHanzi = new Map();
  const studiedCharSet = new Set();

  for (let i = 0; i < safePool.length; i++) {
    const w = safePool[i];
    const hz = String(w?.hanzi || '').trim();
    if (!hz) continue;
    if (!exactByHanzi.has(hz)) {
      exactByHanzi.set(hz, w);
    }
    Array.from(hz).forEach((ch) => {
      if (/[\u4e00-\u9fff]/.test(ch)) studiedCharSet.add(ch);
    });
  }

  // Strictly require exact token matches (no loose single-character substring matching)
  const findGroupMatch = (group = []) => {
    for (const token of group) {
      const exact = exactByHanzi.get(String(token || '').trim());
      if (exact) return exact;
    }
    return null;
  };

  const hasSufficientCharCoverage = (sentence = '') => {
    const chars = Array.from(String(sentence || '')).filter((ch) => /[\u4e00-\u9fff]/.test(ch));
    if (chars.length === 0) return true;
    let known = 0;
    for (let i = 0; i < chars.length; i++) {
      if (studiedCharSet.has(chars[i])) known += 1;
    }
    return known / chars.length >= 0.95;
  };

  const matched = [];
  HSK1_DIALOGUE_QA_BANK.forEach((pair) => {
    let primaryMatchedWord = null;
    const allGroupsMatched = pair.requiredWordGroups.every((group) => {
      const hit = findGroupMatch(group);
      if (hit && !primaryMatchedWord) primaryMatchedWord = hit;
      return Boolean(hit);
    });

    if (
      allGroupsMatched &&
      hasSufficientCharCoverage(pair.questionHanzi) &&
      hasSufficientCharCoverage(pair.correctReply?.hanzi)
    ) {
      matched.push({
        ...pair,
        sourceWord: normalizeWordEntry(primaryMatchedWord || safePool[0])
      });
    }
  });

  return matched;
}

export function getDialogueQaUnlockStatus(unlockedWords = []) {
  const safePool = Array.isArray(unlockedWords) ? unlockedWords : [];
  const pairs = getUnlockedDialoguePairs(safePool);
  const unlocked =
    safePool.length >= DIALOGUE_QA_MIN_UNLOCKED_WORDS &&
    pairs.length >= DIALOGUE_QA_MIN_PAIRS;

  return {
    unlocked,
    pairs,
    pairsCount: pairs.length,
    unlockedWordsCount: safePool.length,
    requiredWords: DIALOGUE_QA_MIN_UNLOCKED_WORDS,
    requiredPairs: DIALOGUE_QA_MIN_PAIRS
  };
}

export function buildDialogueQaExerciseData(dialoguePair, seed = 0, unlockedPairs = []) {
  const pair = dialoguePair || {
    ...HSK1_DIALOGUE_QA_BANK[0],
    sourceWord: UNIT_1_WORDS[0]
  };

  const chosenDistractors = [];
  const usedReplyHanzi = new Set([String(pair.correctReply?.hanzi || '').trim()]);

  // When >= 2 studied dialogue pairs are unlocked, pull distractors from other studied pairs first
  // (preferring different grammarTag and distinct replies) to prevent unstudied distractor leaks.
  const safeUnlockedPairs = Array.isArray(unlockedPairs) ? unlockedPairs : [];
  if (safeUnlockedPairs.length >= 2) {
    const others = safeUnlockedPairs.filter(
      (p) =>
        p &&
        p.id !== pair.id &&
        p.correctReply?.hanzi &&
        !usedReplyHanzi.has(String(p.correctReply.hanzi).trim())
    );
    const diffTag = others.filter((p) => p.grammarTag !== pair.grammarTag);
    const sameTag = others.filter((p) => p.grammarTag === pair.grammarTag);

    const orderedCandidates = [
      ...fisherYatesShuffle(diffTag),
      ...fisherYatesShuffle(sameTag)
    ];

    for (let i = 0; i < orderedCandidates.length && chosenDistractors.length < 2; i++) {
      const reply = orderedCandidates[i].correctReply;
      const replyHz = String(reply?.hanzi || '').trim();
      if (!replyHz || usedReplyHanzi.has(replyHz)) continue;
      usedReplyHanzi.add(replyHz);
      chosenDistractors.push(reply);
    }
  }

  // Fallback to built-in distractor replies only if fewer than 2 distinct studied replies were found
  const fallbackReplies = fisherYatesShuffle(
    Array.isArray(pair.distractorReplies) ? pair.distractorReplies : []
  );
  for (let i = 0; i < fallbackReplies.length && chosenDistractors.length < 2; i++) {
    const reply = fallbackReplies[i];
    const replyHz = String(reply?.hanzi || '').trim();
    if (!replyHz || usedReplyHanzi.has(replyHz)) continue;
    usedReplyHanzi.add(replyHz);
    chosenDistractors.push(reply);
  }

  const rawOptions = [
    {
      id: `qa_opt_correct_${pair.id}`,
      hanzi: pair.correctReply.hanzi,
      pinyin: pair.correctReply.pinyin,
      english: pair.correctReply.english,
      isCorrect: true
    },
    ...chosenDistractors.slice(0, 2).map((d, idx) => ({
      id: `qa_opt_d_${idx}_${pair.id}`,
      hanzi: d.hanzi,
      pinyin: d.pinyin,
      english: d.english,
      isCorrect: false
    }))
  ];

  const options = fisherYatesShuffle(rawOptions);

  return {
    ...pair,
    options
  };
}

// ============================================================================
// PROCEDURAL NUMBERS, TIME & PRICES LAB ENGINE (数字与时间)
// Strictly gated: unlockedWords.length >= 25 AND >= 4 core number/time morphemes
// ============================================================================
export const NUMBERS_TIME_MIN_UNLOCKED_WORDS = 25;
export const NUMBERS_TIME_MIN_CORE_CHARS = 4;
export const NUMBERS_TIME_CORE_CHARS = [
  '一',
  '二',
  '三',
  '四',
  '五',
  '六',
  '七',
  '八',
  '九',
  '十',
  '百',
  '点',
  '分',
  '半',
  '月',
  '号',
  '块',
  '元'
];

export function getNumbersTimeLabUnlockStatus(unlockedWords = []) {
  const safePool = Array.isArray(unlockedWords) ? unlockedWords : [];
  const charSet = new Set();
  safePool.forEach((w) => {
    if (w && typeof w.hanzi === 'string') {
      Array.from(w.hanzi).forEach((ch) => charSet.add(ch));
    }
  });

  const matchedCoreChars = NUMBERS_TIME_CORE_CHARS.filter((ch) => charSet.has(ch));
  const unlocked =
    safePool.length >= NUMBERS_TIME_MIN_UNLOCKED_WORDS &&
    matchedCoreChars.length >= NUMBERS_TIME_MIN_CORE_CHARS;

  return {
    unlocked,
    unlockedWordsCount: safePool.length,
    matchedCoreChars,
    matchedCoreCharsCount: matchedCoreChars.length,
    requiredWords: NUMBERS_TIME_MIN_UNLOCKED_WORDS,
    requiredCoreChars: NUMBERS_TIME_MIN_CORE_CHARS
  };
}

const MANDARIN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const MANDARIN_DIGITS_PINYIN = [
  'líng',
  'yī',
  'èr',
  'sān',
  'sì',
  'wǔ',
  'liù',
  'qī',
  'bā',
  'jiǔ'
];

const MONTH_ABBR_EN = [
  '',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
];

/**
 * Converts an integer 0..999 into natural Standard Mandarin Hanzi and Pinyin.
 * Examples: 0 -> 零, 25 -> 二十五, 108 -> 一百零八, 115 -> 一百一十五, 340 -> 三百四十
 */
export function integerToMandarin(rawNum, { useLiangForTwo = false } = {}) {
  const n = Math.max(0, Math.min(999, Math.floor(Number(rawNum) || 0)));
  if (n === 0) {
    return { hanzi: '零', pinyin: 'líng' };
  }
  if (n === 2 && useLiangForTwo) {
    return { hanzi: '两', pinyin: 'liǎng' };
  }
  if (n < 10) {
    return { hanzi: MANDARIN_DIGITS[n], pinyin: MANDARIN_DIGITS_PINYIN[n] };
  }
  if (n < 20) {
    const ones = n % 10;
    return ones === 0
      ? { hanzi: '十', pinyin: 'shí' }
      : {
          hanzi: `十${MANDARIN_DIGITS[ones]}`,
          pinyin: `shí${MANDARIN_DIGITS_PINYIN[ones]}`
        };
  }
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return ones === 0
      ? {
          hanzi: `${MANDARIN_DIGITS[tens]}十`,
          pinyin: `${MANDARIN_DIGITS_PINYIN[tens]}shí`
        }
      : {
          hanzi: `${MANDARIN_DIGITS[tens]}十${MANDARIN_DIGITS[ones]}`,
          pinyin: `${MANDARIN_DIGITS_PINYIN[tens]}shí${MANDARIN_DIGITS_PINYIN[ones]}`
        };
  }

  // 100..999
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const hHanzi = `${MANDARIN_DIGITS[hundreds]}百`;
  const hPinyin = `${MANDARIN_DIGITS_PINYIN[hundreds]}bǎi`;

  if (rem === 0) {
    return { hanzi: hHanzi, pinyin: hPinyin };
  }
  if (rem < 10) {
    return {
      hanzi: `${hHanzi}零${MANDARIN_DIGITS[rem]}`,
      pinyin: `${hPinyin} líng ${MANDARIN_DIGITS_PINYIN[rem]}`
    };
  }
  const tens = Math.floor(rem / 10);
  const ones = rem % 10;
  const tailHanzi =
    ones === 0
      ? `${MANDARIN_DIGITS[tens]}十`
      : `${MANDARIN_DIGITS[tens]}十${MANDARIN_DIGITS[ones]}`;
  const tailPinyin =
    ones === 0
      ? `${MANDARIN_DIGITS_PINYIN[tens]}shí`
      : `${MANDARIN_DIGITS_PINYIN[tens]}shí${MANDARIN_DIGITS_PINYIN[ones]}`;

  return {
    hanzi: `${hHanzi}${tailHanzi}`,
    pinyin: `${hPinyin} ${tailPinyin}`
  };
}

function formatClockTimeEntry(hour, minute) {
  const h = Math.max(1, Math.min(12, hour));
  const m = Math.max(0, Math.min(59, minute));
  const hConv = integerToMandarin(h, { useLiangForTwo: true });
  const padH = String(h).padStart(2, '0');
  const padM = String(m).padStart(2, '0');
  const numericDisplay = `${padH}:${padM}`;
  const shortNumeric = `${h}:${padM}`;

  let hanzi = '';
  let pinyin = '';
  if (m === 0) {
    hanzi = `${hConv.hanzi}点`;
    pinyin = `${hConv.pinyin} diǎn`;
  } else if (m === 30) {
    hanzi = `${hConv.hanzi}点半`;
    pinyin = `${hConv.pinyin} diǎn bàn`;
  } else if (m < 10) {
    const mConv = integerToMandarin(m);
    hanzi = `${hConv.hanzi}点零${mConv.hanzi}分`;
    pinyin = `${hConv.pinyin} diǎn líng ${mConv.pinyin} fēn`;
  } else if (m === 20 || m === 40 || m === 50) {
    const mConv = integerToMandarin(m);
    hanzi = `${hConv.hanzi}点${mConv.hanzi}`;
    pinyin = `${hConv.pinyin} diǎn ${mConv.pinyin}`;
  } else {
    const mConv = integerToMandarin(m);
    hanzi = `${hConv.hanzi}点${mConv.hanzi}分`;
    pinyin = `${hConv.pinyin} diǎn ${mConv.pinyin} fēn`;
  }

  return {
    kind: 'time',
    hour: h,
    minute: m,
    hanzi,
    pinyin,
    numericDisplay,
    shortNumeric,
    canonicalNumeric: shortNumeric,
    englishLabel: `Clock Time (${numericDisplay})`,
    inputPlaceholder: 'e.g. 8:30 or 08:30'
  };
}

function formatDateEntry(month, day) {
  const mo = Math.max(1, Math.min(12, month));
  const da = Math.max(1, Math.min(28, day));
  const moConv = integerToMandarin(mo);
  const daConv = integerToMandarin(da);
  const numericDisplay = `${mo}/${da}`;
  const englishDate = `${MONTH_ABBR_EN[mo]} ${da}`;

  return {
    kind: 'date',
    month: mo,
    day: da,
    hanzi: `${moConv.hanzi}月${daConv.hanzi}号`,
    pinyin: `${moConv.pinyin} yuè ${daConv.pinyin} hào`,
    numericDisplay: `${englishDate} (${numericDisplay})`,
    shortNumeric: numericDisplay,
    canonicalNumeric: numericDisplay,
    englishLabel: `Calendar Date (${englishDate})`,
    inputPlaceholder: 'e.g. 5/20 or 9/16'
  };
}

function formatRmbPriceEntry(yuan, jiao) {
  const y = Math.max(1, Math.min(199, yuan));
  const j = Math.max(0, Math.min(9, jiao));
  const yConv = integerToMandarin(y, { useLiangForTwo: true });

  if (j === 0) {
    return {
      kind: 'price',
      yuan: y,
      jiao: 0,
      hanzi: `${yConv.hanzi}块`,
      pinyin: `${yConv.pinyin} kuài`,
      numericDisplay: `¥${y}`,
      shortNumeric: `${y}`,
      canonicalNumeric: `${y}`,
      englishLabel: `RMB Price (¥${y}.00)`,
      inputPlaceholder: 'e.g. 65 or 28.5'
    };
  }

  const jConv = integerToMandarin(j);
  return {
    kind: 'price',
    yuan: y,
    jiao: j,
    hanzi: `${yConv.hanzi}块${jConv.hanzi}`,
    pinyin: `${yConv.pinyin} kuài ${jConv.pinyin}`,
    numericDisplay: `¥${y}.${j}0`,
    shortNumeric: `${y}.${j}`,
    canonicalNumeric: `${y}.${j}`,
    englishLabel: `RMB Price (¥${y}.${j}0)`,
    inputPlaceholder: 'e.g. 28.5 or 3.20'
  };
}

function randomIntBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffleList(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Generates an infinite randomized procedural challenge for Numbers (0-999),
 * Clock Time & Dates (时间与日期), or RMB Prices (人民币价格).
 */
export function buildNumbersTimeChallenge(subMode = 'numbers', format = 'listening') {
  const mode = ['numbers', 'time_date', 'prices'].includes(subMode) ? subMode : 'numbers';
  const challengeFormat = format === 'reading' ? 'reading' : 'listening';
  const uid = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;

  let target = null;
  const distractors = [];
  const usedKeys = new Set();

  if (mode === 'numbers') {
    // Weighted across 0-19, 20-99, and 100-999 so learners practice every range
    const bandRoll = Math.random();
    let n = 0;
    if (bandRoll < 0.18) {
      n = randomIntBetween(0, 19);
    } else if (bandRoll < 0.55) {
      n = randomIntBetween(20, 99);
    } else {
      // Include plenty of X0Y (108) and XY0 (340) patterns
      const subRoll = Math.random();
      if (subRoll < 0.35) {
        n = randomIntBetween(1, 9) * 100 + randomIntBetween(1, 9);
      } else if (subRoll < 0.65) {
        n = randomIntBetween(1, 9) * 100 + randomIntBetween(1, 9) * 10;
      } else {
        n = randomIntBetween(100, 999);
      }
    }

    const conv = integerToMandarin(n);
    target = {
      kind: 'number',
      value: n,
      hanzi: conv.hanzi,
      pinyin: conv.pinyin,
      numericDisplay: String(n),
      shortNumeric: String(n),
      canonicalNumeric: String(n),
      englishLabel: `Number (${n})`,
      inputPlaceholder: 'Type number (e.g. 108)'
    };
    usedKeys.add(target.hanzi);

    // Build plausible close numeric distractors
    const candidateNums = [];
    if (n >= 100) {
      const h = Math.floor(n / 100);
      const t = Math.floor((n % 100) / 10);
      const o = n % 10;
      candidateNums.push(h * 100 + o * 10 + t);
      candidateNums.push(Math.max(10, n + (Math.random() < 0.5 ? 10 : -10)));
      candidateNums.push(Math.min(999, Math.max(100, (h === 9 ? 8 : h + 1) * 100 + (n % 100))));
      candidateNums.push(Math.max(0, n + (o === 9 ? -2 : 2)));
    } else if (n >= 10) {
      const t = Math.floor(n / 10);
      const o = n % 10;
      if (o > 0) candidateNums.push(o * 10 + t);
      candidateNums.push(Math.min(99, n + 10));
      candidateNums.push(Math.max(1, n - 10));
      candidateNums.push(Math.min(99, n + 1));
    } else {
      candidateNums.push((n + 1) % 10, (n + 3) % 10, (n + 5) % 10, n + 10);
    }

    candidateNums.forEach((cand) => {
      if (distractors.length >= 3) return;
      const safeCand = Math.max(0, Math.min(999, Math.floor(cand)));
      const dConv = integerToMandarin(safeCand);
      if (!usedKeys.has(dConv.hanzi)) {
        usedKeys.add(dConv.hanzi);
        distractors.push({
          hanzi: dConv.hanzi,
          pinyin: dConv.pinyin,
          numericDisplay: String(safeCand),
          shortNumeric: String(safeCand)
        });
      }
    });

    while (distractors.length < 3) {
      const fallbackN =
        n >= 100 ? randomIntBetween(100, 999) : n >= 10 ? randomIntBetween(10, 99) : randomIntBetween(0, 19);
      const dConv = integerToMandarin(fallbackN);
      if (!usedKeys.has(dConv.hanzi)) {
        usedKeys.add(dConv.hanzi);
        distractors.push({
          hanzi: dConv.hanzi,
          pinyin: dConv.pinyin,
          numericDisplay: String(fallbackN),
          shortNumeric: String(fallbackN)
        });
      }
    }
  } else if (mode === 'time_date') {
    const isClockTime = Math.random() < 0.58;
    if (isClockTime) {
      const minuteChoices = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
      const h = randomIntBetween(1, 12);
      const m = minuteChoices[randomIntBetween(0, minuteChoices.length - 1)];
      target = formatClockTimeEntry(h, m);
      usedKeys.add(target.hanzi);

      const candidatePairs = [
        [h, minuteChoices[(minuteChoices.indexOf(m) + 3) % minuteChoices.length]],
        [((h % 12) + 1), m],
        [h === 1 ? 12 : h - 1, m === 30 ? 15 : 30],
        [h, m === 0 ? 30 : 0]
      ];
      candidatePairs.forEach(([ch, cm]) => {
        if (distractors.length >= 3) return;
        const entry = formatClockTimeEntry(ch, cm);
        if (!usedKeys.has(entry.hanzi)) {
          usedKeys.add(entry.hanzi);
          distractors.push(entry);
        }
      });
      while (distractors.length < 3) {
        const entry = formatClockTimeEntry(
          randomIntBetween(1, 12),
          minuteChoices[randomIntBetween(0, minuteChoices.length - 1)]
        );
        if (!usedKeys.has(entry.hanzi)) {
          usedKeys.add(entry.hanzi);
          distractors.push(entry);
        }
      }
    } else {
      const mo = randomIntBetween(1, 12);
      const da = randomIntBetween(1, 28);
      target = formatDateEntry(mo, da);
      usedKeys.add(target.hanzi);

      const candidateDates = [
        [mo, ((da + 5 - 1) % 28) + 1],
        [((mo + 2 - 1) % 12) + 1, da],
        [da <= 12 ? da : ((mo % 12) + 1), mo <= 28 ? mo : ((da + 9 - 1) % 28) + 1],
        [mo, da === 1 ? 10 : Math.max(1, da - 3)]
      ];
      candidateDates.forEach(([cm, cd]) => {
        if (distractors.length >= 3) return;
        const entry = formatDateEntry(cm, cd);
        if (!usedKeys.has(entry.hanzi)) {
          usedKeys.add(entry.hanzi);
          distractors.push(entry);
        }
      });
      while (distractors.length < 3) {
        const entry = formatDateEntry(randomIntBetween(1, 12), randomIntBetween(1, 28));
        if (!usedKeys.has(entry.hanzi)) {
          usedKeys.add(entry.hanzi);
          distractors.push(entry);
        }
      }
    }
  } else {
    // RMB Prices: mix of whole yuan (¥65) and yuan + jiao (¥3.20, ¥28.50)
    const hasJiao = Math.random() < 0.65;
    const yuan = Math.random() < 0.45 ? randomIntBetween(1, 19) : randomIntBetween(20, 120);
    const jiao = hasJiao ? randomIntBetween(1, 9) : 0;
    target = formatRmbPriceEntry(yuan, jiao);
    usedKeys.add(target.hanzi);

    const candidatePrices = [
      [yuan, jiao === 0 ? 5 : (jiao + 3) % 9 + 1],
      [Math.min(199, yuan + (yuan < 10 ? 2 : 10)), jiao],
      [Math.max(1, yuan - (yuan > 12 ? 10 : 1)), jiao === 0 ? 0 : 0],
      [Math.min(199, yuan + 1), jiao === 5 ? 2 : 5]
    ];
    candidatePrices.forEach(([cy, cj]) => {
      if (distractors.length >= 3) return;
      const entry = formatRmbPriceEntry(cy, cj);
      if (!usedKeys.has(entry.hanzi)) {
        usedKeys.add(entry.hanzi);
        distractors.push(entry);
      }
    });
    while (distractors.length < 3) {
      const entry = formatRmbPriceEntry(
        randomIntBetween(1, 120),
        Math.random() < 0.6 ? randomIntBetween(1, 9) : 0
      );
      if (!usedKeys.has(entry.hanzi)) {
        usedKeys.add(entry.hanzi);
        distractors.push(entry);
      }
    }
  }

  const rawOptions = [
    {
      id: `nt_correct_${uid}`,
      hanzi: target.hanzi,
      pinyin: target.pinyin,
      numericDisplay: target.numericDisplay,
      shortNumeric: target.shortNumeric,
      isCorrect: true
    },
    ...distractors.slice(0, 3).map((d, idx) => ({
      id: `nt_d_${idx}_${uid}`,
      hanzi: d.hanzi,
      pinyin: d.pinyin,
      numericDisplay: d.numericDisplay,
      shortNumeric: d.shortNumeric,
      isCorrect: false
    }))
  ];

  return {
    id: `nt_q_${uid}`,
    subMode: mode,
    format: challengeFormat,
    ...target,
    options: shuffleList(rawOptions)
  };
}

/**
 * Validates typed numeric input for Numbers (108), Clock Times (8:30 / 08:30),
 * Dates (5/20 / 05-20 / May 20), and RMB Prices (28.5 / 28.50 / ¥28.50 / 65).
 */
export function validateNumbersTimeTypedInput(rawInput, challenge) {
  if (!challenge) return false;
  const cleaned = String(rawInput || '').trim();
  if (!cleaned) return false;

  if (challenge.kind === 'number') {
    const digitsOnly = cleaned.replace(/[,\s]/g, '');
    if (!/^\d+$/.test(digitsOnly)) return false;
    return Number(digitsOnly) === Number(challenge.value);
  }

  if (challenge.kind === 'time') {
    const normalized = cleaned.replace(/[：.]/g, ':').replace(/\s+/g, '');
    const m = normalized.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      return Number(m[1]) === challenge.hour && Number(m[2]) === challenge.minute;
    }
    if (challenge.minute === 0 && /^\d{1,2}$/.test(normalized)) {
      return Number(normalized) === challenge.hour;
    }
    return false;
  }

  if (challenge.kind === 'date') {
    const lower = cleaned.toLowerCase().replace(/\s+/g, ' ').trim();
    const slashMatch = lower.match(/^(\d{1,2})[\/\-.\s](\d{1,2})$/);
    if (slashMatch) {
      return Number(slashMatch[1]) === challenge.month && Number(slashMatch[2]) === challenge.day;
    }
    const abbr = MONTH_ABBR_EN[challenge.month]?.toLowerCase() || '';
    if (abbr && lower === `${abbr} ${challenge.day}`) {
      return true;
    }
    return false;
  }

  if (challenge.kind === 'price') {
    const stripped = cleaned.replace(/[¥￥$元块\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(stripped)) return false;
    const expected = Number(`${challenge.yuan}.${challenge.jiao}`);
    return Math.abs(Number(stripped) - expected) < 0.001;
  }

  return false;
}

// ============================================================================
// CONFUSABLE CHARACTERS TRAINER ENGINE (形近字 Visual Twins & 同音字 Homophones)
// 100% Client-Side, Offline-Ready with Curated Sets + Dynamic Homophone Mining
// ============================================================================

export const CURATED_CONFUSABLE_GROUPS = [
  {
    id: 'ren_ru_ba',
    chars: ['人', '入', '八'],
    contrastType: 'visual',
    contrastNote: '人 leans left-over-right, 入 hooks right-over-left ("enter"), and 八 keeps both strokes separated ("eight").'
  },
  {
    id: 'da_tai_tian_fu',
    chars: ['大', '太', '天', '夫'],
    contrastType: 'visual',
    contrastNote: 'All build on 大 (big): 太 adds a bottom dot ("too"), 天 adds a top bar ("sky/day"), 夫 pokes through the top ("husband").'
  },
  {
    id: 'ri_mu_bai_bai',
    chars: ['日', '目', '白', '百'],
    contrastType: 'visual',
    contrastNote: '日 (sun/day) has 1 inner bar, 目 (eye) has 2 inner bars, 白 (white) adds a top tick, 百 (hundred) adds a top bar over 白.'
  },
  {
    id: 'mai_mai',
    chars: ['买', '卖'],
    contrastType: 'visual',
    contrastNote: '卖 (sell, mài) has 十 on top of 买 (buy, mǎi) — think of adding extra goods on top to sell!'
  },
  {
    id: 'qing_family',
    chars: ['请', '清', '晴', '情'],
    contrastType: 'visual',
    contrastNote: 'Same phonetic component 青, different semantic radicals: 讠 speech (请 please), 氵 water (清 clear), 日 sun (晴 sunny), 忄 heart (情 feeling).'
  },
  {
    id: 'ji_yi_si',
    chars: ['己', '已'],
    contrastType: 'visual',
    contrastNote: 'Watch the left vertical stroke: 己 (self) is open at the top-left, while 已 (already) is half-closed.'
  },
  {
    id: 'wu_niu',
    chars: ['午', '牛'],
    contrastType: 'visual',
    contrastNote: '午 (noon) stops cleanly at the top horizontal bar; 牛 (cow/ox) pokes its vertical stroke upward like horns.'
  },
  {
    id: 'gan_qian_yu',
    chars: ['干', '千', '于'],
    contrastType: 'visual',
    contrastNote: '干 has a flat top bar, 千 tilts the top stroke down-left (thousand), and 于 hooks left at the bottom.'
  },
  {
    id: 'mu_ben_ti_xiu',
    chars: ['木', '本', '体', '休'],
    contrastType: 'visual',
    contrastNote: '木 (tree) + root line = 本 (root/book measure); 亻+本 = 体 (body); 亻+木 = 休 (rest by a tree).'
  },
  {
    id: 'wang_yu_zhu',
    chars: ['王', '玉', '主'],
    contrastType: 'visual',
    contrastNote: '王 (king) has no dot, 玉 (jade) carries a gem dot on the side, 主 (host/main) wears a dot crown on top.'
  },
  {
    id: 'men_wen_jian_wen',
    chars: ['门', '问', '间', '闻'],
    contrastType: 'visual',
    contrastNote: 'Inside the 门 (door) frame: 口 mouth = 问 (ask), 日 sun = 间 (room/between), 耳 ear = 闻 (hear/smell).'
  },
  {
    id: 'he_ke',
    chars: ['喝', '渴'],
    contrastType: 'visual',
    contrastNote: 'Same right phonetic 曷: 口 (mouth) = 喝 (to drink), 氵 (water) = 渴 (thirsty).'
  },
  {
    id: 'hua_huo',
    chars: ['话', '活'],
    contrastType: 'visual',
    contrastNote: 'Same right component 舌 (tongue): 讠 (speech) = 话 (words/speech), 氵 (water) = 活 (to live/alive).'
  },
  {
    id: 'gen_hen',
    chars: ['跟', '很'],
    contrastType: 'visual',
    contrastNote: 'Same right component 艮: ⻊ (foot) = 跟 (follow/with), 彳 (step) = 很 (very).'
  },
  {
    id: 'zhao_wo',
    chars: ['找', '我'],
    contrastType: 'visual',
    contrastNote: '找 (look for) uses the 扌 (hand) radical on the left; 我 (I/me) has a top-left slanting stroke instead.'
  },
  {
    id: 'kan_zhe',
    chars: ['看', '着'],
    contrastType: 'visual',
    contrastNote: 'Both end in 目 (eye): 看 places 手 (hand) over eye to look; 着 has a sheep-horn top (aspect particle / touch).'
  },
  {
    id: 'ta_ta_ta_de',
    chars: ['他', '她', '它', '地'],
    contrastType: 'homophone',
    contrastNote: '他 (he, 亻 person), 她 (she, 女 woman), 它 (it, 宀 roof) all share tā; 地 (earth/adverbial -ly) uses 土 earth with 也.'
  },
  {
    id: 'zuo_family',
    chars: ['做', '作', '坐', '座'],
    contrastType: 'homophone',
    contrastNote: 'All pronounced zuò: 做 (do/make), 作 (work/compose), 坐 (sit — two people on earth 土), 座 (seat — under shelter 广).'
  },
  {
    id: 'zai_zai',
    chars: ['在', '再'],
    contrastType: 'homophone',
    contrastNote: 'Both pronounced zài: 在 marks location/ongoing action ("at/in"), while 再 means "again" (as in 再见).'
  },
  {
    id: 'shi_family',
    chars: ['是', '事', '市', '室'],
    contrastType: 'homophone',
    contrastNote: 'All pronounced shì: 是 (to be), 事 (matter/affair), 市 (city/market), 室 (room, under roof 宀).'
  },
  {
    id: 'ji_ji',
    chars: ['几', '机'],
    contrastType: 'homophone',
    contrastNote: '几 (jǐ, how many/a few) is the phonetic core of 机 (jī, machine/opportunity) with 木 (wood/framework) on the left.'
  },
  {
    id: 'qi_qi',
    chars: ['气', '汽'],
    contrastType: 'homophone',
    contrastNote: 'Both pronounced qì: 气 (air/energy/weather) vs 汽 (steam/vapor/motor, adding 氵 water radical).'
  },
  {
    id: 'kuai_kuai',
    chars: ['块', '快'],
    contrastType: 'homophone',
    contrastNote: 'Both pronounced kuài: 块 uses 土 (earth) for piece/yuan; 快 uses 忄 (heart) for fast/happy.'
  },
  {
    id: 'na_na',
    chars: ['哪', '那'],
    contrastType: 'homophone',
    contrastNote: '哪 (nǎ, which?) adds 口 (mouth) on the left to ask a question; 那 (nà, that) points without 口.'
  }
];

const CONFUSABLE_CHAR_FALLBACK_INFO = {
  人: { pinyin: 'rén', meaning: 'person / people', radical: '人 (Person)' },
  入: { pinyin: 'rù', meaning: 'to enter', radical: '入 (Enter)' },
  八: { pinyin: 'bā', meaning: 'eight', radical: '八 (Eight)' },
  大: { pinyin: 'dà', meaning: 'big / large', radical: '大 (Big)' },
  太: { pinyin: 'tài', meaning: 'too / extremely', radical: '大 (Big)' },
  天: { pinyin: 'tiān', meaning: 'sky / day', radical: '大 (Big)' },
  夫: { pinyin: 'fū', meaning: 'husband / man', radical: '大 (Big)' },
  日: { pinyin: 'rì', meaning: 'sun / day', radical: '日 (Sun)' },
  目: { pinyin: 'mù', meaning: 'eye / item', radical: '目 (Eye)' },
  白: { pinyin: 'bái', meaning: 'white / clear', radical: '白 (White)' },
  百: { pinyin: 'bǎi', meaning: 'hundred', radical: '白 (White)' },
  买: { pinyin: 'mǎi', meaning: 'to buy', radical: '乙 (Second)' },
  卖: { pinyin: 'mài', meaning: 'to sell', radical: '十 (Ten)' },
  请: { pinyin: 'qǐng', meaning: 'please / to invite', radical: '讠 (Speech)' },
  清: { pinyin: 'qīng', meaning: 'clear / pure', radical: '氵 (Water)' },
  晴: { pinyin: 'qíng', meaning: 'sunny / clear sky', radical: '日 (Sun)' },
  情: { pinyin: 'qíng', meaning: 'feeling / emotion', radical: '忄 (Heart)' },
  己: { pinyin: 'jǐ', meaning: 'self / oneself', radical: '己 (Self)' },
  已: { pinyin: 'yǐ', meaning: 'already', radical: '己 (Self)' },
  午: { pinyin: 'wǔ', meaning: 'noon / midday', radical: '十 (Ten)' },
  牛: { pinyin: 'niú', meaning: 'cow / ox / beef', radical: '牛 (Cow)' },
  干: { pinyin: 'gān / gàn', meaning: 'dry / to do', radical: '干 (Dry)' },
  千: { pinyin: 'qiān', meaning: 'thousand', radical: '十 (Ten)' },
  于: { pinyin: 'yú', meaning: 'in / at / than', radical: '二 (Two)' },
  木: { pinyin: 'mù', meaning: 'wood / tree', radical: '木 (Wood)' },
  本: { pinyin: 'běn', meaning: 'root / measure word for books', radical: '木 (Wood)' },
  体: { pinyin: 'tǐ', meaning: 'body / form', radical: '亻 (Person)' },
  休: { pinyin: 'xiū', meaning: 'to rest', radical: '亻 (Person)' },
  王: { pinyin: 'wáng', meaning: 'king / surname Wang', radical: '王 (Jade/King)' },
  玉: { pinyin: 'yù', meaning: 'jade', radical: '玉 (Jade)' },
  主: { pinyin: 'zhǔ', meaning: 'host / main / owner', radical: '丶 (Dot)' },
  门: { pinyin: 'mén', meaning: 'door / gate', radical: '门 (Gate)' },
  问: { pinyin: 'wèn', meaning: 'to ask', radical: '门 (Gate) + 口 (Mouth)' },
  间: { pinyin: 'jiān', meaning: 'room / between', radical: '门 (Gate) + 日 (Sun)' },
  闻: { pinyin: 'wén', meaning: 'to hear / news / smell', radical: '门 (Gate) + 耳 (Ear)' },
  喝: { pinyin: 'hē', meaning: 'to drink', radical: '口 (Mouth)' },
  渴: { pinyin: 'kě', meaning: 'thirsty', radical: '氵 (Water)' },
  话: { pinyin: 'huà', meaning: 'words / speech / language', radical: '讠 (Speech)' },
  活: { pinyin: 'huó', meaning: 'to live / alive / work', radical: '氵 (Water)' },
  跟: { pinyin: 'gēn', meaning: 'with / to follow', radical: '⻊ (Foot)' },
  很: { pinyin: 'hěn', meaning: 'very / quite', radical: '彳 (Step)' },
  找: { pinyin: 'zhǎo', meaning: 'to look for / find', radical: '扌 (Hand)' },
  我: { pinyin: 'wǒ', meaning: 'I / me', radical: '戈 (Halberd)' },
  看: { pinyin: 'kàn', meaning: 'to look / watch / read', radical: '目 (Eye)' },
  着: { pinyin: 'zhe / zháo', meaning: 'continuous particle / touch', radical: '目 (Eye)' },
  他: { pinyin: 'tā', meaning: 'he / him', radical: '亻 (Person)' },
  她: { pinyin: 'tā', meaning: 'she / her', radical: '女 (Woman)' },
  它: { pinyin: 'tā', meaning: 'it', radical: '宀 (Roof)' },
  地: { pinyin: 'dì / de', meaning: 'earth / adverbial -ly', radical: '土 (Earth)' },
  做: { pinyin: 'zuò', meaning: 'to do / to make', radical: '亻 (Person)' },
  作: { pinyin: 'zuò', meaning: 'to work / compose', radical: '亻 (Person)' },
  坐: { pinyin: 'zuò', meaning: 'to sit / ride', radical: '土 (Earth)' },
  座: { pinyin: 'zuò', meaning: 'seat / measure for buildings', radical: '广 (Shelter)' },
  在: { pinyin: 'zài', meaning: 'at / in / ongoing action', radical: '土 (Earth)' },
  再: { pinyin: 'zài', meaning: 'again / once more', radical: '冂 (Border)' },
  是: { pinyin: 'shì', meaning: 'to be / yes', radical: '日 (Sun)' },
  事: { pinyin: 'shì', meaning: 'matter / thing / affair', radical: '亅 (Hook)' },
  市: { pinyin: 'shì', meaning: 'city / market', radical: '巾 (Cloth)' },
  室: { pinyin: 'shì', meaning: 'room / chamber', radical: '宀 (Roof)' },
  几: { pinyin: 'jǐ', meaning: 'how many / a few', radical: '几 (Table)' },
  机: { pinyin: 'jī', meaning: 'machine / opportunity', radical: '木 (Wood)' },
  气: { pinyin: 'qì', meaning: 'air / gas / weather / spirit', radical: '气 (Steam)' },
  汽: { pinyin: 'qì', meaning: 'vapor / steam / motor', radical: '氵 (Water)' },
  块: { pinyin: 'kuài', meaning: 'piece / lump / yuan', radical: '土 (Earth)' },
  快: { pinyin: 'kuài', meaning: 'fast / quick / happy', radical: '忄 (Heart)' },
  哪: { pinyin: 'nǎ', meaning: 'which?', radical: '口 (Mouth)' },
  那: { pinyin: 'nà', meaning: 'that', radical: '阝 (City)' },
  实: { pinyin: 'shí', meaning: 'real / solid / true', radical: '宀 (Roof)' },
  读: { pinyin: 'dú', meaning: 'to read aloud', radical: '讠 (Speech)' },
  生: { pinyin: 'shēng', meaning: 'life / to be born / student', radical: '生 (Life)' },
  半: { pinyin: 'bàn', meaning: 'half', radical: '十 (Ten)' },
  唱: { pinyin: 'chàng', meaning: 'to sing', radical: '口 (Mouth)' },
  吃: { pinyin: 'chī', meaning: 'to eat', radical: '口 (Mouth)' },
  甜: { pinyin: 'tián', meaning: 'sweet', radical: '舌 (Tongue)' },
  说: { pinyin: 'shuō', meaning: 'to speak / say', radical: '讠 (Speech)' },
  银: { pinyin: 'yín', meaning: 'silver / bank', radical: '钅 (Metal)' },
  行: { pinyin: 'xíng / háng', meaning: 'walk / okay / row', radical: '行 (Walk)' },
  钱: { pinyin: 'qián', meaning: 'money / coin', radical: '钅 (Metal)' },
  戏: { pinyin: 'xì', meaning: 'play / drama / game', radical: '戈 (Halberd)' },
  省: { pinyin: 'shěng', meaning: 'province / to save', radical: '目 (Eye)' },
  真: { pinyin: 'zhēn', meaning: 'true / really', radical: '目 (Eye)' },
  左: { pinyin: 'zuǒ', meaning: 'left', radical: '工 (Work)' },
  右: { pinyin: 'yòu', meaning: 'right', radical: '口 (Mouth)' },
  风: { pinyin: 'fēng', meaning: 'wind', radical: '风 (Wind)' },
  凡: { pinyin: 'fán', meaning: 'ordinary / every', radical: '几 (Table)' },
  水: { pinyin: 'shuǐ', meaning: 'water', radical: '水 (Water)' },
  决: { pinyin: 'jué', meaning: 'to decide / definitely', radical: '冫 (Ice)' },
  都: { pinyin: 'dōu', meaning: 'all / both', radical: '阝 (City)' },
  吧: { pinyin: 'ba', meaning: 'suggestion particle', radical: '口 (Mouth)' }
};

const CONFUSABLE_PAIR_SUPPLEMENTS = {
  mai_mai: ['实', '读'],
  wu_niu: ['生', '半'],
  he_ke: ['唱', '吃'],
  hua_huo: ['甜', '说'],
  gen_hen: ['银', '行'],
  zhao_wo: ['钱', '戏'],
  kan_zhe: ['省', '真'],
  zai_zai: ['左', '右'],
  ji_ji: ['风', '凡'],
  qi_qi: ['风', '水'],
  kuai_kuai: ['决', '地'],
  na_na: ['都', '吧']
};

function resolveConfusableCharMetadata(char, unlockedByHanzi, masterLexiconMap = {}) {
  const clean = String(char || '').trim();
  const unlocked = collectionGet(unlockedByHanzi, clean) || null;
  const lex = collectionGet(masterLexiconMap, clean) || null;
  const known = KNOWN_CHARACTER_INFO?.[clean] || null;
  const fallback = CONFUSABLE_CHAR_FALLBACK_INFO?.[clean] || null;

  const pinyin =
    unlocked?.pinyin ||
    lex?.pinyin ||
    known?.pinyin ||
    fallback?.pinyin ||
    '';

  const meaning =
    unlocked?.meaning ||
    unlocked?.english ||
    lex?.meaning ||
    known?.meaning ||
    fallback?.meaning ||
    'Mandarin character';

  const radicalRaw =
    known?.radical ||
    fallback?.radical ||
    lex?.radical ||
    '';

  const radical = radicalRaw ? String(radicalRaw) : 'Component';

  return {
    hanzi: clean,
    pinyin,
    meaning,
    radical
  };
}

function buildConfusableContextCloze(targetWord, targetHanzi) {
  const cleanTarget = String(targetHanzi || '').trim();
  if (!cleanTarget) return null;

  const exHanzi = String(targetWord?.exampleHanzi || '').trim();
  if (hasRealMultiWordExample(targetWord) && exHanzi && exHanzi.includes(cleanTarget)) {
    return exHanzi.split(cleanTarget).join('[ ___ ]');
  }

  const wordHanzi = String(targetWord?.hanzi || '').trim();
  if (wordHanzi.length > cleanTarget.length && wordHanzi.includes(cleanTarget)) {
    const maskedWord = wordHanzi.split(cleanTarget).join('[ ___ ]');
    const wordMeaning = targetWord?.meaning || targetWord?.english || '';
    return wordMeaning ? `${maskedWord}  (${wordMeaning})` : maskedWord;
  }

  return null;
}

/**
 * Builds anti-spoiler Confusable Characters drill items (形近字 visually similar &
 * 同音字 homophones) from the learner's unlocked vocabulary + optional master lexicon.
 * Returns up to `maxItems` items with 3–4 Hanzi-only options each and full contrast metadata.
 */
export function buildConfusableDrillItems(
  unlockedWords = [],
  masterLexiconMap = {},
  maxItems = 8,
  activeLessonWords = []
) {
  const normalizedWords = (Array.isArray(unlockedWords) ? unlockedWords : [])
    .filter((w) => w && typeof w.hanzi === 'string' && w.hanzi.trim().length > 0)
    .map((w, idx) => normalizeWordEntry(w, idx));

  if (normalizedWords.length === 0) return [];

  const unlockedByHanzi = new Map();
  const unlockedCharOwners = new Map();

  normalizedWords.forEach((w) => {
    const hz = w.hanzi.trim();
    if (!unlockedByHanzi.has(hz)) {
      unlockedByHanzi.set(hz, w);
    }
    const chars = Array.from(hz).filter((ch) => /[\u4e00-\u9fff]/.test(ch));
    chars.forEach((ch) => {
      const existing = unlockedCharOwners.get(ch);
      if (!existing || (existing.hanzi.length > 1 && hz.length === 1)) {
        unlockedCharOwners.set(ch, w);
      }
    });
  });

  // Track studied active-lesson words & characters for tier-1 prioritization (never leaks unstudied words)
  const activeStudiedHanziSet = new Set();
  const activeStudiedCharSet = new Set();
  (Array.isArray(activeLessonWords) ? activeLessonWords : []).forEach((w) => {
    const hz = String(typeof w === 'string' ? w : w?.hanzi || '').trim();
    if (!hz || !unlockedByHanzi.has(hz)) return;
    activeStudiedHanziSet.add(hz);
    Array.from(hz)
      .filter((ch) => /[\u4e00-\u9fff]/.test(ch))
      .forEach((ch) => activeStudiedCharSet.add(ch));
  });

  const singleCharUnlockedList = normalizedWords.filter(
    (w) => Array.from(w.hanzi.trim()).length === 1 && /[\u4e00-\u9fff]/.test(w.hanzi.trim())
  );

  const items = [];
  const usedTargets = new Set();

  const countStudiedCharsInGroup = (group) => {
    if (!group || !Array.isArray(group.chars)) return 0;
    let count = 0;
    for (const ch of group.chars) {
      if (unlockedByHanzi.has(ch) || unlockedCharOwners.has(ch)) count += 1;
    }
    return count;
  };

  const pickSupplementChars = (groupId, excludeSet, neededCount) => {
    const chosen = [];
    const preferredSupplements = CONFUSABLE_PAIR_SUPPLEMENTS[groupId] || [];

    // 1. Prefer studied single-character words first (preferring curated pair supplements if studied)
    for (const ch of preferredSupplements) {
      if (chosen.length >= neededCount) break;
      if (
        !excludeSet.has(ch) &&
        !chosen.includes(ch) &&
        (unlockedByHanzi.has(ch) || unlockedCharOwners.has(ch))
      ) {
        chosen.push(ch);
      }
    }
    for (const w of shuffleList(singleCharUnlockedList)) {
      if (chosen.length >= neededCount) break;
      const ch = w.hanzi.trim();
      if (!excludeSet.has(ch) && !chosen.includes(ch)) {
        chosen.push(ch);
      }
    }
    // 2. Also prefer any studied component characters from multi-character studied words
    for (const ch of shuffleList(Array.from(unlockedCharOwners.keys()))) {
      if (chosen.length >= neededCount) break;
      if (!excludeSet.has(ch) && !chosen.includes(ch)) {
        chosen.push(ch);
      }
    }
    // 3. Only fall back to unstudied supplements / CONFUSABLE_CHAR_FALLBACK_INFO if studied chars are insufficient
    for (const ch of preferredSupplements) {
      if (chosen.length >= neededCount) break;
      if (!excludeSet.has(ch) && !chosen.includes(ch)) {
        chosen.push(ch);
      }
    }
    for (const ch of Object.keys(CONFUSABLE_CHAR_FALLBACK_INFO)) {
      if (chosen.length >= neededCount) break;
      if (!excludeSet.has(ch) && !chosen.includes(ch)) {
        chosen.push(ch);
      }
    }
    return chosen;
  };

  const buildCuratedItemForChar = (group, targetChar, ownerWord) => {
    if (!targetChar || usedTargets.has(targetChar)) return null;
    if (countStudiedCharsInGroup(group) < 2) return null;

    const targetMeta = resolveConfusableCharMetadata(
      targetChar,
      unlockedByHanzi,
      masterLexiconMap
    );

    const otherGroupChars = group.chars.filter((c) => c !== targetChar);
    const unlockedTwins = otherGroupChars.filter(
      (c) => unlockedByHanzi.has(c) || unlockedCharOwners.has(c)
    );
    const orderedDistractors = [...unlockedTwins].slice(0, 3);

    const excludeSet = new Set([targetChar, ...orderedDistractors]);
    if (orderedDistractors.length < 2) {
      const extras = pickSupplementChars(group.id, excludeSet, 2 - orderedDistractors.length);
      extras.forEach((ch) => {
        if (!excludeSet.has(ch)) {
          excludeSet.add(ch);
          orderedDistractors.push(ch);
        }
      });
    }

    const rawOptions = [
      { ...targetMeta, isCorrect: true },
      ...orderedDistractors.slice(0, 3).map((ch) => ({
        ...resolveConfusableCharMetadata(ch, unlockedByHanzi, masterLexiconMap),
        isCorrect: false
      }))
    ];

    if (rawOptions.length < 3) return null;

    const exactWordObj = unlockedByHanzi.get(targetChar) || {
      ...ownerWord,
      hanzi: targetChar,
      chars: [targetChar],
      pinyin: targetMeta.pinyin || ownerWord?.pinyin || '',
      meaning: targetMeta.meaning || ownerWord?.meaning || '',
      english: targetMeta.meaning || ownerWord?.english || ''
    };

    const contextCloze = buildConfusableContextCloze(ownerWord || exactWordObj, targetChar);

    usedTargets.add(targetChar);
    return {
      id: `conf_${group.id}_${targetChar}`,
      targetWord: exactWordObj,
      contrastType: group.contrastType === 'homophone' ? 'homophone' : 'visual',
      promptMeaning: targetMeta.meaning || exactWordObj.meaning || exactWordObj.english,
      contextCloze,
      options: shuffleList(rawOptions),
      contrastNote: group.contrastNote
    };
  };

  // Strictly gate curated confusable groups to groups with >= 2 studied characters,
  // prioritizing groups containing at least one studied active-lesson character first
  const rawEligibleCurated = CURATED_CONFUSABLE_GROUPS.filter(
    (group) => countStudiedCharsInGroup(group) >= 2
  );
  const groupHasActiveChar = (group) =>
    activeStudiedCharSet.size > 0 &&
    Array.isArray(group?.chars) &&
    group.chars.some((ch) => activeStudiedCharSet.has(ch));
  const eligibleCuratedGroups = [
    ...shuffleList(rawEligibleCurated.filter(groupHasActiveChar)),
    ...shuffleList(rawEligibleCurated.filter((g) => !groupHasActiveChar(g)))
  ];

  // Pass 1: Curated sets matching exact single-char unlocked words first (active-lesson chars first)
  for (const group of eligibleCuratedGroups) {
    const allExact = group.chars.filter((ch) => unlockedByHanzi.has(ch));
    const exactMatches = [
      ...shuffleList(allExact.filter((ch) => activeStudiedCharSet.has(ch))),
      ...shuffleList(allExact.filter((ch) => !activeStudiedCharSet.has(ch)))
    ];
    for (const ch of exactMatches) {
      const built = buildCuratedItemForChar(group, ch, unlockedByHanzi.get(ch));
      if (built) {
        items.push(built);
        break;
      }
    }
  }

  // Pass 2: Dynamic homophone / near-homophone mining across unlocked words (active-lesson buckets first)
  const tonelessBuckets = new Map();
  normalizedWords.forEach((w) => {
    const hz = w.hanzi.trim();
    const baseKey = stripToneMarks(w.pinyin || '')
      .toLowerCase()
      .replace(/[^a-züv]/g, '');
    if (!baseKey) return;
    const bucketKey = `${Array.from(hz).length}::${baseKey}`;
    if (!tonelessBuckets.has(bucketKey)) {
      tonelessBuckets.set(bucketKey, []);
    }
    const list = tonelessBuckets.get(bucketKey);
    if (!list.some((existing) => existing.hanzi === hz)) {
      list.push(w);
    }
  });

  const rawBucketEntries = Array.from(tonelessBuckets.entries());
  const bucketHasActive = ([, list]) =>
    activeStudiedHanziSet.size > 0 &&
    list.some((w) => activeStudiedHanziSet.has(w.hanzi.trim()));
  const shuffledBucketEntries = [
    ...shuffleList(rawBucketEntries.filter(bucketHasActive)),
    ...shuffleList(rawBucketEntries.filter((e) => !bucketHasActive(e)))
  ];
  shuffledBucketEntries.forEach(([bucketKey, rawBucketWords]) => {
    const activeInBucket = shuffleList(
      rawBucketWords.filter((w) => activeStudiedHanziSet.has(w.hanzi.trim()))
    );
    const otherInBucket = shuffleList(
      rawBucketWords.filter((w) => !activeStudiedHanziSet.has(w.hanzi.trim()))
    );
    const bucketWords = [...activeInBucket, ...otherInBucket];
    if (bucketWords.length < 2) return;
    const baseSyllable = bucketKey.split('::')[1] || '';
    const targetWord = bucketWords.find((w) => !usedTargets.has(w.hanzi.trim()));
    if (!targetWord) return;

    const targetHz = targetWord.hanzi.trim();
    const targetLen = Array.from(targetHz).length;
    const homophoneTwins = bucketWords
      .filter((w) => w.hanzi.trim() !== targetHz)
      .slice(0, 3);

    const distractorObjs = homophoneTwins.map((w) => {
      const firstChar = Array.from(w.hanzi.trim())[0];
      const meta = resolveConfusableCharMetadata(firstChar, unlockedByHanzi, masterLexiconMap);
      return {
        hanzi: w.hanzi.trim(),
        pinyin: w.pinyin || meta.pinyin,
        meaning: w.meaning || w.english || meta.meaning,
        radical: targetLen === 1 ? meta.radical : Array.from(w.hanzi.trim()).join(' + '),
        isCorrect: false
      };
    });

    if (distractorObjs.length < 2) {
      const usedOptHz = new Set([targetHz, ...distractorObjs.map((d) => d.hanzi)]);
      const sameLenPool = normalizedWords.filter(
        (w) =>
          Array.from(w.hanzi.trim()).length === targetLen &&
          !usedOptHz.has(w.hanzi.trim())
      );
      for (const cand of shuffleList(sameLenPool)) {
        if (distractorObjs.length >= 2) break;
        const candHz = cand.hanzi.trim();
        const candFirst = Array.from(candHz)[0];
        const candMeta = resolveConfusableCharMetadata(
          candFirst,
          unlockedByHanzi,
          masterLexiconMap
        );
        usedOptHz.add(candHz);
        distractorObjs.push({
          hanzi: candHz,
          pinyin: cand.pinyin || candMeta.pinyin,
          meaning: cand.meaning || cand.english || candMeta.meaning,
          radical: targetLen === 1 ? candMeta.radical : Array.from(candHz).join(' + '),
          isCorrect: false
        });
      }
    }

    if (distractorObjs.length < 2) return;

    const targetFirst = Array.from(targetHz)[0];
    const targetFirstMeta = resolveConfusableCharMetadata(
      targetFirst,
      unlockedByHanzi,
      masterLexiconMap
    );

    const targetOption = {
      hanzi: targetHz,
      pinyin: targetWord.pinyin || targetFirstMeta.pinyin,
      meaning: targetWord.meaning || targetWord.english || targetFirstMeta.meaning,
      radical: targetLen === 1 ? targetFirstMeta.radical : Array.from(targetHz).join(' + '),
      isCorrect: true
    };

    const twinSummary = [targetOption, ...distractorObjs.slice(0, homophoneTwins.length)]
      .map((o) => `${o.hanzi} (${o.pinyin}: ${o.meaning})`)
      .join(' vs ');

    usedTargets.add(targetHz);
    items.push({
      id: `conf_homo_${targetHz}_${baseSyllable}`,
      targetWord,
      contrastType: 'homophone',
      promptMeaning: targetOption.meaning,
      contextCloze: buildConfusableContextCloze(targetWord, targetHz),
      options: shuffleList([targetOption, ...distractorObjs.slice(0, 3)]),
      contrastNote: `Homophone contrast (${baseSyllable}): ${twinSummary}.`
    });
  });

  // Pass 3: Curated sets (>= 2 studied chars) matching characters embedded inside unlocked multi-char words
  if (items.length < maxItems) {
    for (const group of shuffleList(eligibleCuratedGroups)) {
      if (items.length >= maxItems) break;
      const embeddedMatches = shuffleList(
        group.chars.filter((ch) => !usedTargets.has(ch) && unlockedCharOwners.has(ch))
      );
      for (const ch of embeddedMatches) {
        const built = buildCuratedItemForChar(group, ch, unlockedCharOwners.get(ch));
        if (built) {
          items.push(built);
          break;
        }
      }
    }
  }

  // Pass 4: Secondary curated twins from eligible groups where 2+ members are unlocked
  if (items.length < maxItems) {
    for (const group of shuffleList(eligibleCuratedGroups)) {
      if (items.length >= maxItems) break;
      const remainingUnlocked = shuffleList(
        group.chars.filter(
          (ch) => !usedTargets.has(ch) && (unlockedByHanzi.has(ch) || unlockedCharOwners.has(ch))
        )
      );
      for (const ch of remainingUnlocked) {
        if (items.length >= maxItems) break;
        const owner = unlockedByHanzi.get(ch) || unlockedCharOwners.get(ch);
        const built = buildCuratedItemForChar(group, ch, owner);
        if (built) items.push(built);
      }
    }
  }

  // Interleave shuffled visual and homophone items, prioritizing active-lesson items first
  const itemHasActiveOverlap = (it) => {
    if (activeStudiedHanziSet.size === 0 && activeStudiedCharSet.size === 0) return false;
    const tHz = String(it?.targetWord?.hanzi || '').trim();
    if (activeStudiedHanziSet.has(tHz)) return true;
    if (Array.from(tHz).some((ch) => activeStudiedCharSet.has(ch))) return true;
    if (
      Array.isArray(it?.options) &&
      it.options.some((opt) => {
        const oh = String(opt?.hanzi || '').trim();
        return activeStudiedHanziSet.has(oh) || Array.from(oh).some((ch) => activeStudiedCharSet.has(ch));
      })
    ) {
      return true;
    }
    return false;
  };

  const interleaveBucket = (bucket) => {
    const visual = shuffleList(bucket.filter((it) => it.contrastType === 'visual'));
    const homophone = shuffleList(bucket.filter((it) => it.contrastType === 'homophone'));
    const out = [];
    const maxLen = Math.max(visual.length, homophone.length);
    for (let i = 0; i < maxLen; i++) {
      if (visual[i]) out.push(visual[i]);
      if (homophone[i]) out.push(homophone[i]);
    }
    return out;
  };

  const activeTierItems = interleaveBucket(items.filter(itemHasActiveOverlap));
  const pastTierItems = interleaveBucket(items.filter((it) => !itemHasActiveOverlap(it)));

  return [...activeTierItems, ...pastTierItems].slice(0, Math.max(1, maxItems));
}

export function computePostAnswerAutoAdvanceMs({
  isCorrect = true,
  explanationText = '',
  hasSandhiNote = false,
  hasSubstantiveExplanation = false
} = {}) {
  const cleanText = String(explanationText || '').trim();
  const hasExplanation = Boolean(
    hasSubstantiveExplanation || hasSandhiNote || cleanText.length > 0
  );
  if (isCorrect && !hasExplanation) {
    return 1600;
  }
  if (!isCorrect && !hasExplanation) {
    return 2600;
  }
  const base = isCorrect ? 3000 : 3800;
  const sandhiBonus = hasSandhiNote ? 600 : 0;
  const readingBonus = Math.min(2200, Math.ceil(cleanText.length / 20) * 320);
  return Math.min(6000, base + sandhiBonus + readingBonus);
}





