// ============================================================================
// GENERATIVE GRAMMAR, TRANSFORM, ERROR-SPOTTER & PASSAGE ENGINE (100% Offline)
// Strictly draws words ONLY from `enrichedUnlockedWords`—never pulling locked
// vocabulary from the silent master lexicon.
// ============================================================================

import { enrichWordEntry } from './lexiconEnricher.js';
import { getMasterLexiconMap } from './linguisticDataLoader.js';
import {
  GRAMMAR_SCHEMAS,
  buildUnlockedPoolMap,
  checkRequiredParticlesUnlocked,
  doesClassifierMatchNoun,
  doesModifierMatchSeparable,
  getParticleEntry,
  getWordPos,
  hasAnyFeature,
  hasFeature,
  realizeEnglishNoun,
  realizeEnglishVerb,
  realizeSubjectEnglish,
  splitSeparableVerbParts
} from './grammarSchemas.js';
import {
  mineCorpusSentences,
  minedSentenceToOpenClozeItem,
  minedSentenceToTranslationItem,
  minedSentenceToMicroReadingPassage,
  recordRecentlyShownSentence,
  isRecentlyShownSentence
} from './corpusMiner.js';

const SCHEMA_BY_ID = new Map(GRAMMAR_SCHEMAS.map((s) => [s.id, s]));

function normalizeUnlockedPool(enrichedUnlockedWords = []) {
  if (!Array.isArray(enrichedUnlockedWords)) return [];
  const seen = new Set();
  const list = [];
  for (let i = 0; i < enrichedUnlockedWords.length; i++) {
    const raw = enrichedUnlockedWords[i];
    if (!raw || typeof raw !== 'object' || typeof raw.hanzi !== 'string') continue;
    const key = raw.hanzi.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    try {
      list.push(raw.linguistics ? raw : enrichWordEntry(raw));
    } catch (err) {
      console.warn('[GrammarEngine] Failed to enrich unlocked word:', key, err);
    }
  }
  return list;
}

function shuffleCopy(arr = []) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function getWordPriorityWeight(word) {
  const raw = Number(word?.priorityWeight ?? word?.linguistics?.priorityWeight ?? 1.0);
  return Number.isFinite(raw) && raw > 0 ? raw : 1.0;
}

function weightedShuffleWords(arr = []) {
  if (!Array.isArray(arr) || arr.length <= 1) return [...(arr || [])];
  const pool = [...arr];
  const ordered = [];
  while (pool.length > 0) {
    const weights = pool.map((w) => Math.max(0.25, 1 + (getWordPriorityWeight(w) - 1) * 0.35));
    const total = weights.reduce((acc, w) => acc + w, 0);
    if (total <= 0) {
      ordered.push(...shuffleCopy(pool));
      break;
    }
    let r = Math.random() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    ordered.push(pool.splice(idx, 1)[0]);
  }
  return ordered;
}

export function scoreCandidateWord(word, { focusSet = null, srsSet = null } = {}) {
  const softWeight = Math.max(0.25, 1 + (getWordPriorityWeight(word) - 1) * 0.3);
  let score = Math.random() * 2.4 * softWeight;
  if (focusSet?.has(word.hanzi)) score += 2.2;
  if (srsSet?.has(word.hanzi)) score += 1.4;
  return score;
}

const MAX_BACKTRACK_STEPS = 300;

function safeSlotFilter(slotDef, word, chosen, poolMap) {
  if (!slotDef || typeof slotDef.filter !== 'function' || !word) return false;
  try {
    return Boolean(slotDef.filter(word, chosen, poolMap));
  } catch (err) {
    console.warn('[GrammarEngine] Slot filter error:', slotDef.role, err);
    return false;
  }
}

function createMulberry32(seed) {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleCopyWithRng(arr = [], rng = Math.random) {
  const copy = [...arr];
  const nextRand = typeof rng === 'function' ? rng : Math.random;
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function scoreDeterministicCandidate(word) {
  const priorityWeight = getWordPriorityWeight(word);
  const feats = word?.features || word?.linguistics?.features || [];
  const cls = word?.classifiers || word?.linguistics?.classifiers || [];
  const hasValence = Boolean(word?.valence || word?.linguistics?.valence);
  return (
    priorityWeight * 10 +
    (hasValence ? 4 : 0) +
    (Array.isArray(feats) ? Math.min(feats.length, 6) * 1.5 : 0) +
    (Array.isArray(cls) ? Math.min(cls.length, 4) * 1.2 : 0)
  );
}

/**
 * Backtracking slot solver that finds a semantically valid slot assignment for
 * a schema strictly from `pool`, optionally locking `targetWord` into one of
 * the slots (or matching a required particle).
 */
function findSlotAssignment(
  schema,
  pool,
  poolMap,
  {
    targetWord = null,
    fixedSlots = null,
    focusSet = null,
    srsSet = null,
    deterministic = false
  } = {}
) {
  if (!schema || !Array.isArray(pool) || pool.length === 0) return null;
  if (!checkRequiredParticlesUnlocked(schema, poolMap)) return null;

  const targetHanzi = targetWord?.hanzi || null;
  const targetIsRequiredParticle =
    Boolean(targetHanzi) && (schema.requiredParticles || []).includes(targetHanzi);

  const slotDefs = Array.isArray(schema.slots) ? schema.slots : [];
  const chosen = fixedSlots ? { ...fixedSlots } : {};
  const maxSteps = deterministic ? 800 : MAX_BACKTRACK_STEPS;
  const branchCap = deterministic ? 24 : 8;
  let steps = 0;

  const solve = (slotIdx, targetPlaced) => {
    if (steps >= maxSteps) return false;
    steps += 1;

    if (slotIdx >= slotDefs.length) {
      return !targetHanzi || targetPlaced || targetIsRequiredParticle;
    }

    const slotDef = slotDefs[slotIdx];
    const role = slotDef?.role;
    if (!role) return false;

    // Respect pre-pinned slot (used by Syntax Transform so base & target share exact words)
    if (chosen[role]) {
      const pinned = chosen[role];
      if (!safeSlotFilter(slotDef, pinned, chosen, poolMap)) return false;
      const nowPlaced = targetPlaced || (targetHanzi && pinned.hanzi === targetHanzi);
      return solve(slotIdx + 1, nowPlaced);
    }

    let candidates = pool.filter((w) => safeSlotFilter(slotDef, w, chosen, poolMap));
    if (candidates.length === 0) return false;

    // Prioritize targetWord first if it fits this slot, then deterministic valence/priority or focus/SRS + light randomness
    candidates = candidates
      .map((w) => ({
        w,
        score:
          (targetHanzi && w.hanzi === targetHanzi && !targetPlaced ? 100 : 0) +
          (deterministic
            ? scoreDeterministicCandidate(w)
            : scoreCandidateWord(w, { focusSet, srsSet }))
      }))
      .sort((a, b) =>
        b.score !== a.score
          ? b.score - a.score
          : String(a.w?.hanzi || '').localeCompare(String(b.w?.hanzi || ''))
      )
      .map((entry) => entry.w);

    const maxBranch = Math.min(candidates.length, branchCap);
    for (let i = 0; i < maxBranch; i++) {
      if (steps >= maxSteps) return false;
      const cand = candidates[i];
      chosen[role] = cand;
      const nowPlaced = targetPlaced || (targetHanzi && cand.hanzi === targetHanzi);
      if (solve(slotIdx + 1, nowPlaced)) {
        return true;
      }
      delete chosen[role];
    }

    return false;
  };

  try {
    const success = solve(0, false);
    return success ? chosen : null;
  } catch (err) {
    console.warn('[GrammarEngine] Slot solver failed for schema:', schema?.id, err);
    return null;
  }
}

function finalizeGeneratedSentence(schema, slots, poolMap, targetWord = null) {
  if (!schema || typeof schema.realize !== 'function' || !slots) return null;
  try {
    const realized = schema.realize(slots, poolMap);
    if (!realized || !Array.isArray(realized.tokens) || realized.tokens.length === 0) {
      return null;
    }
    const targetHanzi = targetWord?.hanzi || null;
    const tokens = realized.tokens.map((tok) => ({
      ...tok,
      isTarget: Boolean(
        targetHanzi &&
          (tok.hanzi === targetHanzi || tok.sourceWord?.hanzi === targetHanzi)
      )
    }));

    return {
      id: `gen_${schema.id}_${tokens.map((t) => t.hanzi).join('')}_${Math.floor(Math.random() * 10000)}`,
      schemaId: schema.id,
      hskLevel: schema.hskLevel,
      title: schema.title,
      ruleSummary: schema.ruleSummary,
      targetWord: targetWord || null,
      slots,
      ...realized,
      tokens
    };
  } catch (err) {
    console.warn('[GrammarEngine] Realization failed for schema:', schema?.id, err);
    return null;
  }
}

// ============================================================================
// 1. ACTIVE GRAMMAR SCHEMAS INSPECTOR
// ============================================================================

/**
 * Returns only schemas whose `requiredParticles` AND semantic slots can be
 * fully satisfied using the learner's `enrichedUnlockedWords`.
 */
export function getActiveGrammarSchemas(enrichedUnlockedWords = []) {
  try {
    const pool = normalizeUnlockedPool(enrichedUnlockedWords);
    if (pool.length === 0) return [];
    const poolMap = buildUnlockedPoolMap(pool);

    return GRAMMAR_SCHEMAS.filter((schema) => {
      try {
        if (!checkRequiredParticlesUnlocked(schema, poolMap)) return false;
        return Boolean(findSlotAssignment(schema, pool, poolMap, { deterministic: true }));
      } catch (err) {
        console.warn('[GrammarEngine] Active schema check failed:', schema?.id, err);
        return false;
      }
    });
  } catch (err) {
    console.warn('[GrammarEngine] getActiveGrammarSchemas failed:', err);
    return [];
  }
}

// ============================================================================
// 2. SINGLE-WORD SENTENCE GENERATOR
// ============================================================================

/**
 * Generates a coherent Mandarin sentence featuring `targetWord` using strictly
 * unlocked vocabulary, or returns `null` if no valid schema matches yet.
 */
export function generateSentenceForWord(
  targetWord,
  enrichedUnlockedWords = [],
  options = {}
) {
  const pool = normalizeUnlockedPool(enrichedUnlockedWords);
  if (pool.length === 0) return null;

  const enrichedTarget = targetWord
    ? targetWord.linguistics
      ? targetWord
      : enrichWordEntry(targetWord)
    : null;

  // Ensure targetWord itself is in the pool if caller passed a valid unlocked word
  const poolMap = buildUnlockedPoolMap(pool);
  if (enrichedTarget?.hanzi && !poolMap.has(enrichedTarget.hanzi)) {
    return null;
  }

  const {
    schemaId = null,
    excludeSchemaIds = [],
    srsDueHanziSet = new Set(),
    focusWords = []
  } = options || {};

  const excludeSet = new Set(Array.isArray(excludeSchemaIds) ? excludeSchemaIds : []);
  const focusSet = new Set(
    (Array.isArray(focusWords) ? focusWords : []).map((w) => (typeof w === 'string' ? w : w?.hanzi)).filter(Boolean)
  );
  if (enrichedTarget?.hanzi) focusSet.add(enrichedTarget.hanzi);

  const srsSet =
    srsDueHanziSet instanceof Set
      ? srsDueHanziSet
      : new Set(Array.isArray(srsDueHanziSet) ? srsDueHanziSet : []);

  let candidateSchemas = schemaId
    ? [SCHEMA_BY_ID.get(schemaId)].filter(Boolean)
    : shuffleCopy(GRAMMAR_SCHEMAS).filter((s) => !excludeSet.has(s.id));

  // If targeting a separable verb, prefer separable schemas first!
  if (enrichedTarget && (enrichedTarget.isSeparable || enrichedTarget.linguistics?.isSeparable)) {
    candidateSchemas = [
      ...candidateSchemas.filter((s) => s.id.startsWith('separable_')),
      ...candidateSchemas.filter((s) => !s.id.startsWith('separable_'))
    ];
  }

  let fallbackRecent = null;

  for (let i = 0; i < candidateSchemas.length; i++) {
    const schema = candidateSchemas[i];
    try {
      const slots = findSlotAssignment(schema, pool, poolMap, {
        targetWord: enrichedTarget,
        focusSet,
        srsSet
      });
      if (slots) {
        const finalized = finalizeGeneratedSentence(schema, slots, poolMap, enrichedTarget);
        if (finalized) {
          if (!isRecentlyShownSentence(finalized.hanzi)) {
            recordRecentlyShownSentence(finalized.hanzi);
            return finalized;
          }
          if (!fallbackRecent) {
            fallbackRecent = finalized;
          }
        }
      }
    } catch (err) {
      console.warn('[GrammarEngine] generateSentenceForWord schema failed:', schema?.id, err);
    }
  }

  if (fallbackRecent) {
    recordRecentlyShownSentence(fallbackRecent.hanzi);
    return fallbackRecent;
  }

  return null;
}

// ============================================================================
// 3. GENERATIVE BATCH BUILDER
// ============================================================================

/**
 * Generates a deduplicated hybrid batch of sentences (~50% i+0 corpus-mined items
 * when available + ~50% schema-generated sentences), prioritizing `focusWords`
 * and `srsDueHanziSet`.
 * @param {any[]} enrichedUnlockedWords
 * @param {{ count?: number, focusWords?: any[], srsDueHanziSet?: Set<string> | string[], mode?: string }} [options]
 */
export function generateGenerativeBatch(
  enrichedUnlockedWords = [],
  { count = 6, focusWords = [], srsDueHanziSet = new Set(), mode = 'translation_prod' } = {}
) {
  const pool = normalizeUnlockedPool(enrichedUnlockedWords);
  if (pool.length === 0) return [];
  const poolMap = buildUnlockedPoolMap(pool);

  const srsSet =
    srsDueHanziSet instanceof Set
      ? srsDueHanziSet
      : new Set(Array.isArray(srsDueHanziSet) ? srsDueHanziSet : []);

  const focusList = (Array.isArray(focusWords) ? focusWords : [])
    .map((w) => (typeof w === 'string' ? poolMap.get(w) : poolMap.get(w?.hanzi)))
    .filter(Boolean);
  const srsList = pool.filter(
    (w) => srsSet.has(w.hanzi) && !focusList.some((f) => f.hanzi === w.hanzi)
  );
  const remainingList = weightedShuffleWords(
    pool.filter(
      (w) =>
        !focusList.some((f) => f.hanzi === w.hanzi) &&
        !srsList.some((s) => s.hanzi === w.hanzi)
    )
  );

  const priorityQueue = [
    ...weightedShuffleWords(focusList),
    ...weightedShuffleWords(srsList),
    ...remainingList
  ];
  const results = [];
  const seenHanzi = new Set();
  const usedSchemaIds = [];

  // Hybrid Phase 5A Blending: mine ~50% i+0 natural corpus sentences rotating across focusList
  const corpusTargetCount = Math.floor(count / 2);
  const backupCorpusItems = [];
  if (corpusTargetCount > 0) {
    try {
      const shuffledFocus = weightedShuffleWords(focusList);
      const focusTargets =
        shuffledFocus.length > 0
          ? shuffledFocus.slice(0, Math.min(shuffledFocus.length, Math.max(2, corpusTargetCount)))
          : [null];
      const minedList = [];
      const seenMinedHanzi = new Set();

      const perTargetLimit = Math.max(2, Math.ceil(count / focusTargets.length));
      for (let fIdx = 0; fIdx < focusTargets.length && minedList.length < count * 2; fIdx++) {
        const partial = mineCorpusSentences(pool, {
          mode: 'i0_only',
          targetWord: focusTargets[fIdx] || null,
          srsDueHanziSet: srsSet,
          limit: perTargetLimit
        });
        for (let p = 0; p < partial.length; p++) {
          const m = partial[p];
          if (m && m.hanzi && !seenMinedHanzi.has(m.hanzi)) {
            seenMinedHanzi.add(m.hanzi);
            minedList.push(m);
          }
        }
      }

      if (minedList.length < count) {
        const extraMined = mineCorpusSentences(pool, {
          mode: 'i0_only',
          targetWord: null,
          srsDueHanziSet: srsSet,
          limit: count
        });
        for (let p = 0; p < extraMined.length; p++) {
          const m = extraMined[p];
          if (m && m.hanzi && !seenMinedHanzi.has(m.hanzi)) {
            seenMinedHanzi.add(m.hanzi);
            minedList.push(m);
          }
        }
      }

      for (let i = 0; i < minedList.length; i++) {
        const mined = minedList[i];
        if (!mined || !mined.hanzi || seenHanzi.has(mined.hanzi)) continue;
        const converted =
          mode === 'open_cloze'
            ? minedSentenceToOpenClozeItem(mined, pool)
            : minedSentenceToTranslationItem(mined, pool);
        if (!converted) continue;
        if (results.length < corpusTargetCount) {
          seenHanzi.add(converted.hanzi);
          results.push(converted);
        } else {
          backupCorpusItems.push(converted);
        }
      }
    } catch (err) {
      console.warn('[GrammarEngine] Corpus blend skipped due to error:', err);
    }
  }

  // Pass 1: maximize schema diversity while prioritizing focus & SRS words
  for (let i = 0; i < priorityQueue.length && results.length < count; i++) {
    const word = priorityQueue[i];
    const sent = generateSentenceForWord(word, pool, {
      excludeSchemaIds: usedSchemaIds,
      focusWords: focusList,
      srsDueHanziSet: srsSet
    });
    if (sent && !seenHanzi.has(sent.hanzi)) {
      seenHanzi.add(sent.hanzi);
      usedSchemaIds.push(sent.schemaId);
      results.push(sent);
    }
  }

  // Pass 2: allow schema reuse if still below requested count
  let guard = 0;
  while (results.length < count && guard < count * 5) {
    guard++;
    const word = priorityQueue[guard % Math.max(1, priorityQueue.length)];
    const sent = generateSentenceForWord(word, pool, {
      focusWords: focusList,
      srsDueHanziSet: srsSet
    });
    if (sent && !seenHanzi.has(sent.hanzi)) {
      seenHanzi.add(sent.hanzi);
      results.push(sent);
    }
  }

  // Top up from any remaining unused i+0 corpus items if schema generation fell short
  for (let i = 0; i < backupCorpusItems.length && results.length < count; i++) {
    const item = backupCorpusItems[i];
    if (item && !seenHanzi.has(item.hanzi)) {
      seenHanzi.add(item.hanzi);
      results.push(item);
    }
  }

  return shuffleCopy(results);
}

// ============================================================================
// 4. SYNTAX TRANSFORMATION GENERATOR
// ============================================================================

const SYNTAX_TRANSFORM_PAIRS = [
  {
    transformType: 'to_yes_no_ma',
    baseSchemaId: 'shi_identity',
    targetSchemaId: 'shi_ma',
    instruction: 'Transform this statement into a Yes/No question using 吗 (ma).'
  },
  {
    transformType: 'to_negation',
    baseSchemaId: 'shi_identity',
    targetSchemaId: 'shi_neg',
    instruction: 'Negate this identity statement using 不 (bù).'
  },
  {
    transformType: 'to_negation',
    baseSchemaId: 'adj_hen',
    targetSchemaId: 'adj_neg',
    instruction: 'Negate this adjective description using 不 (bù) (drop 很).'
  },
  {
    transformType: 'to_negation',
    baseSchemaId: 'you_possession',
    targetSchemaId: 'you_neg',
    instruction: 'Negate this possession sentence using 没有 (méiyǒu) (never 不有).'
  },
  {
    transformType: 'to_a_not_a',
    baseSchemaId: 'adj_hen',
    targetSchemaId: 'a_not_a_adj',
    instruction: 'Rewrite this description as an A-not-A question (Adj + 不 + Adj, no 吗).'
  },
  {
    transformType: 'to_a_not_a',
    baseSchemaId: 'time_action',
    targetSchemaId: 'a_not_a_verb',
    instruction: 'Turn the core action into an A-not-A question (V + 不 + V, no 吗).'
  },
  {
    transformType: 'to_past_negative',
    baseSchemaId: 'completed_le_obj',
    targetSchemaId: 'past_neg_mei',
    instruction: 'Negate this completed past action using 没 (méi) and drop 了.'
  },
  {
    transformType: 'to_progressive',
    baseSchemaId: 'modal_xiang',
    targetSchemaId: 'progressive_zhengzai',
    instruction: 'Change this desire into an ongoing action happening right now using 正在...呢.'
  },
  {
    transformType: 'to_suggestion_ba',
    baseSchemaId: 'modal_xiang',
    targetSchemaId: 'suggestion_ba',
    instruction: 'Turn this into a friendly group suggestion using 我们...吧 ("Let\'s...").'
  },
  {
    transformType: 'to_compare_meiyou',
    baseSchemaId: 'compare_bi',
    targetSchemaId: 'compare_meiyou',
    instruction: 'Rewrite this 比 comparison as a negative comparison using 没有 (A 没有 B + Adj).'
  },
  {
    transformType: 'to_choice_haishi',
    baseSchemaId: 'choice_huozhe_stmt',
    targetSchemaId: 'choice_haishi_q',
    instruction: 'Turn this 或者 ("or") statement into a choice question using 还是 (háishi).'
  }
];

/**
 * Generates a paired Syntax Transformation task where both base and expected
 * sentences share the same unlocked semantic slots.
 */
export function generateSyntaxTransformItem(enrichedUnlockedWords = [], focusWord = null) {
  const pool = normalizeUnlockedPool(enrichedUnlockedWords);
  if (pool.length === 0) return null;
  const poolMap = buildUnlockedPoolMap(pool);

  const enrichedFocus = focusWord
    ? poolMap.get(typeof focusWord === 'string' ? focusWord : focusWord.hanzi) || null
    : null;

  const shuffledPairs = shuffleCopy(SYNTAX_TRANSFORM_PAIRS);
  let fallbackRecentItem = null;

  for (let i = 0; i < shuffledPairs.length; i++) {
    const pair = shuffledPairs[i];
    try {
      const baseSchema = SCHEMA_BY_ID.get(pair.baseSchemaId);
      const targetSchema = SCHEMA_BY_ID.get(pair.targetSchemaId);
      if (!baseSchema || !targetSchema) continue;
      if (
        !checkRequiredParticlesUnlocked(baseSchema, poolMap) ||
        !checkRequiredParticlesUnlocked(targetSchema, poolMap)
      ) {
        continue;
      }

      // Solve target schema first (often more constrained, e.g. single-char verb/adj or classifier)
      const targetSlots = findSlotAssignment(targetSchema, pool, poolMap, {
        targetWord: enrichedFocus
      });
      if (!targetSlots) continue;

      // Carry overlapping semantic slots into the base schema
      const sharedSlots = {};
      const baseRoles = new Set((baseSchema.slots || []).map((s) => s.role));
      Object.keys(targetSlots).forEach((role) => {
        if (baseRoles.has(role)) sharedSlots[role] = targetSlots[role];
      });
      // Bridge noun <-> subject for adj_hen <-> a_not_a_adj
      if (pair.baseSchemaId === 'adj_hen' && pair.targetSchemaId === 'a_not_a_adj' && targetSlots.noun) {
        sharedSlots.subject = targetSlots.noun;
      }
      // Bridge object <-> noun for completed_le_obj <-> past_neg_mei / time_action
      if (pair.targetSchemaId === 'completed_le_obj' && targetSlots.noun && baseRoles.has('object')) {
        sharedSlots.object = targetSlots.noun;
      }
      if (pair.baseSchemaId === 'completed_le_obj' && targetSlots.object && baseRoles.has('noun')) {
        sharedSlots.noun = targetSlots.object;
      }
      // Bridge subject -> 我们 for modal_xiang -> suggestion_ba so base & target share protagonist
      if (pair.targetSchemaId === 'suggestion_ba' && baseRoles.has('subject')) {
        const women = getParticleEntry('我们', poolMap);
        if (women) sharedSlots.subject = women;
      }

      // For time_action -> a_not_a_verb, restrict time slot to non-past so present V不V matches naturally
      if (pair.baseSchemaId === 'time_action' && pair.targetSchemaId === 'a_not_a_verb') {
        const nonPastTime = shuffleCopy(
          pool.filter(
            (w) =>
              getWordPos(w) === 'time' &&
              !hasFeature(w, 'time_past') &&
              hasAnyFeature(w, ['time_present', 'time_future', 'part_of_day', 'weekday', 'habitual'])
          )
        )[0];
        if (!nonPastTime) continue;
        sharedSlots.time = nonPastTime;
      }

      const baseSlots = findSlotAssignment(baseSchema, pool, poolMap, {
        fixedSlots: sharedSlots
      });
      if (!baseSlots) continue;

      const baseSentence = finalizeGeneratedSentence(baseSchema, baseSlots, poolMap, enrichedFocus);
      const expectedSentence = finalizeGeneratedSentence(
        targetSchema,
        targetSlots,
        poolMap,
        enrichedFocus
      );
      if (!baseSentence || !expectedSentence) continue;

      const candidate = {
        id: `xform_${pair.transformType}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        transformType: pair.transformType,
        baseSentence,
        instruction: pair.instruction,
        targetGrammarPoint: expectedSentence.grammarPoint,
        expectedSentence
      };

      if (
        isRecentlyShownSentence(baseSentence.hanzi) ||
        isRecentlyShownSentence(expectedSentence.hanzi)
      ) {
        if (!fallbackRecentItem) fallbackRecentItem = candidate;
        continue;
      }

      recordRecentlyShownSentence(baseSentence.hanzi);
      recordRecentlyShownSentence(expectedSentence.hanzi);
      return candidate;
    } catch (err) {
      console.warn('[GrammarEngine] generateSyntaxTransformItem pair failed:', pair?.transformType, err);
    }
  }

  if (fallbackRecentItem) {
    recordRecentlyShownSentence(fallbackRecentItem.baseSentence?.hanzi);
    recordRecentlyShownSentence(fallbackRecentItem.expectedSentence?.hanzi);
    return fallbackRecentItem;
  }

  return null;
}

// ============================================================================
// 5. ERROR-SPOTTER GENERATOR (7 REALISTIC L2 MANDARIN ERROR CATEGORIES)
// ============================================================================

function buildErrorItem({
  errorType,
  brokenTokens,
  errorTokenIndex,
  errorTokenIndices = null,
  correctedSentence,
  fixOptions,
  explanation
}) {
  const punct = correctedSentence.hanzi.slice(-1).match(/[。！？]/)
    ? correctedSentence.hanzi.slice(-1)
    : '。';
  const normalizedErrorIndices =
    Array.isArray(errorTokenIndices) && errorTokenIndices.length > 0
      ? Array.from(new Set([errorTokenIndex, ...errorTokenIndices]))
      : [errorTokenIndex];
  return {
    id: `err_${errorType}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    errorType,
    brokenTokens,
    brokenHanzi: `${brokenTokens.map((t) => t.hanzi).join('')}${punct}`,
    errorTokenIndex,
    errorTokenIndices: normalizedErrorIndices,
    correctedTokens: correctedSentence.tokens,
    correctedHanzi: correctedSentence.hanzi,
    correctedPinyin: correctedSentence.pinyin,
    english: correctedSentence.english,
    fixOptions: shuffleCopy(fixOptions),
    explanation
  };
}

/**
 * Generates a valid sentence from unlocked words and injects 1 realistic
 * Mandarin learner error with clickable fix options and explanation.
 */
export function generateErrorSpotterItem(enrichedUnlockedWords = [], focusWord = null) {
  const pool = normalizeUnlockedPool(enrichedUnlockedWords);
  if (pool.length === 0) return null;
  const poolMap = buildUnlockedPoolMap(pool);
  const enrichedFocus = focusWord
    ? poolMap.get(typeof focusWord === 'string' ? focusWord : focusWord.hanzi) || null
    : null;

  const builders = shuffleCopy([
    // 1. place_after_verb: S + 在 + Place + V + O -> *S + V + O + 在 + Place
    () => {
      const schema = SCHEMA_BY_ID.get('zai_location_action');
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const [tSubj, tZai, tPlace, tVerb, tObj] = correct.tokens;
      const brokenTokens = [tSubj, tVerb, tObj, tZai, tPlace];
      return buildErrorItem({
        errorType: 'place_after_verb',
        brokenTokens,
        errorTokenIndex: 3,
        errorTokenIndices: [3, 4],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: `Move 在${tPlace.hanzi} BEFORE ${tVerb.hanzi}${tObj.hanzi}`, isCorrect: true },
          { id: 'fix_d1', text: `Replace 在 with 是`, isCorrect: false },
          { id: 'fix_d2', text: `Add 的 after ${tVerb.hanzi}`, isCorrect: false }
        ],
        explanation: `In Mandarin, location (在 + Place) must come BEFORE the verb: "${correct.hanzi}" (never at the end like English).`
      });
    },

    // 2. bu_with_you: S + 没有 + N -> *S + 不 + 有 + N
    () => {
      const schema = SCHEMA_BY_ID.get('you_neg');
      const bu = getParticleEntry('不', poolMap);
      const you = getParticleEntry('有', poolMap);
      if (!bu || !you) return null;
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const [tSubj, , tNoun] = correct.tokens;
      const brokenTokens = [
        tSubj,
        { id: 'err_bu', role: 'negation', hanzi: '不', pinyin: bu.pinyin || 'bù', pos: 'adv', sourceWord: bu },
        { id: 'err_you', role: 'verb', hanzi: '有', pinyin: you.pinyin || 'yǒu', pos: 'verb', sourceWord: you },
        tNoun
      ];
      return buildErrorItem({
        errorType: 'bu_with_you',
        brokenTokens,
        errorTokenIndex: 1,
        errorTokenIndices: [1],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: 'Replace 不 with 没 (没有)', isCorrect: true },
          { id: 'fix_d1', text: 'Replace 有 with 是', isCorrect: false },
          { id: 'fix_d2', text: 'Add 了 at the end', isCorrect: false }
        ],
        explanation: `The verb 有 (to have) is ALWAYS negated with 没 (没有), never 不有 → "${correct.hanzi}".`
      });
    },

    // 3. bu_with_past: S + TimePast + 没 + V + O -> *S + TimePast + 不 + V + O
    () => {
      const schema = SCHEMA_BY_ID.get('past_neg_mei');
      const bu = getParticleEntry('不', poolMap);
      if (!bu) return null;
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const brokenTokens = correct.tokens.map((t, idx) =>
        idx === 2 ? { ...t, id: 'err_bu_past', hanzi: '不', pinyin: bu.pinyin || 'bù', sourceWord: bu } : t
      );
      return buildErrorItem({
        errorType: 'bu_with_past',
        brokenTokens,
        errorTokenIndex: 2,
        errorTokenIndices: [2],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: 'Replace 不 with 没 for past negation', isCorrect: true },
          { id: 'fix_d1', text: 'Add 了 after the verb', isCorrect: false },
          { id: 'fix_d2', text: `Move ${slots.timePast.hanzi} to the end`, isCorrect: false }
        ],
        explanation: `Past events (like ${slots.timePast.hanzi}) are negated with 没 (méi), not 不 (bù) → "${correct.hanzi}".`
      });
    },

    // 4. er_before_classifier: S + 有 + 两 + CL + N -> *S + 有 + 二 + CL + N
    () => {
      const schema = SCHEMA_BY_ID.get('you_possession');
      const liang = getParticleEntry('两', poolMap);
      const er = getParticleEntry('二', poolMap);
      if (!liang || !er) return null;
      const slots = findSlotAssignment(schema, pool, poolMap, {
        targetWord: enrichedFocus,
        fixedSlots: { number: liang }
      });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const brokenTokens = correct.tokens.map((t, idx) =>
        idx === 2 ? { ...t, id: 'err_er', hanzi: '二', pinyin: er.pinyin || 'èr', sourceWord: er } : t
      );
      return buildErrorItem({
        errorType: 'er_before_classifier',
        brokenTokens,
        errorTokenIndex: 2,
        errorTokenIndices: [2],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: `Replace 二 with 两 before ${slots.classifier.hanzi}`, isCorrect: true },
          { id: 'fix_d1', text: `Delete the classifier ${slots.classifier.hanzi}`, isCorrect: false },
          { id: 'fix_d2', text: 'Replace 有 with 是', isCorrect: false }
        ],
        explanation: `Always use 两 (liǎng), never 二 (èr), directly before a measure word/classifier → "${correct.hanzi}".`
      });
    },

    // 5. wrong_classifier: S + 有 + Num + CL + N -> *S + 有 + Num + WrongCL + N
    () => {
      const schema = SCHEMA_BY_ID.get('you_possession');
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const wrongCl = shuffleCopy(pool).find(
        (w) =>
          getWordPos(w) === 'classifier' &&
          w.hanzi !== slots.classifier.hanzi &&
          !['岁', '些', '元', '块'].includes(w.hanzi) &&
          !doesClassifierMatchNoun(w, slots.noun)
      );
      if (!wrongCl) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const brokenTokens = correct.tokens.map((t, idx) =>
        idx === 3
          ? { ...t, id: `err_cl_${wrongCl.hanzi}`, hanzi: wrongCl.hanzi, pinyin: wrongCl.pinyin || '', sourceWord: wrongCl }
          : t
      );
      return buildErrorItem({
        errorType: 'wrong_classifier',
        brokenTokens,
        errorTokenIndex: 3,
        errorTokenIndices: [3],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: `Replace ${wrongCl.hanzi} with ${slots.classifier.hanzi}`, isCorrect: true },
          { id: 'fix_d1', text: `Remove ${slots.number.hanzi}`, isCorrect: false },
          { id: 'fix_d2', text: 'Move 有 to the end', isCorrect: false }
        ],
        explanation: `${slots.noun.hanzi} pairs with the measure word ${slots.classifier.hanzi}, not ${wrongCl.hanzi} → "${correct.hanzi}".`
      });
    },

    // 6. misplaced_adverb_ye_dou: PluralS + 都 + V + O -> *都 + PluralS + V + O
    () => {
      const schema = SCHEMA_BY_ID.get('scope_dou');
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const [tSubj, tDou, tVerb, tObj] = correct.tokens;
      const brokenTokens = [tDou, tSubj, tVerb, tObj];
      return buildErrorItem({
        errorType: 'misplaced_adverb_ye_dou',
        brokenTokens,
        errorTokenIndex: 0,
        errorTokenIndices: [0],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: `Move 都 AFTER ${tSubj.hanzi} (before ${tVerb.hanzi})`, isCorrect: true },
          { id: 'fix_d1', text: 'Move 都 to the very end', isCorrect: false },
          { id: 'fix_d2', text: 'Replace 都 with 很', isCorrect: false }
        ],
        explanation: `Adverbs like 都 (dōu) and 也 (yě) always go AFTER the subject and BEFORE the verb → "${correct.hanzi}".`
      });
    },

    // 7. separable_object_error: S + V1 + Mod + V2 -> *S + V1V2 + Mod (e.g. *我上课中文)
    () => {
      const schema = SCHEMA_BY_ID.get('separable_modifier');
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const [tSubj, tV1, tMod, tV2] = correct.tokens;
      const brokenTokens = [tSubj, tV1, tV2, tMod];
      return buildErrorItem({
        errorType: 'separable_object_error',
        brokenTokens,
        errorTokenIndex: 3,
        errorTokenIndices: [2, 3],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: `Insert ${tMod.hanzi} INSIDE ${tV1.hanzi} + ${tV2.hanzi} (${tV1.hanzi}${tMod.hanzi}${tV2.hanzi})`, isCorrect: true },
          { id: 'fix_d1', text: `Move ${tMod.hanzi} before ${tSubj.hanzi}`, isCorrect: false },
          { id: 'fix_d2', text: `Add 很 before ${tV1.hanzi}${tV2.hanzi}`, isCorrect: false }
        ],
        explanation: `${slots.separableVerb.hanzi} is a separable verb (离合词): modifiers go INSIDE between ${tV1.hanzi} and ${tV2.hanzi} → "${correct.hanzi}".`
      });
    },

    // 8. de_instead_of_de_comp: S + V + 得 + 很 + Adj -> *S + V + 的 + 很 + Adj
    () => {
      const schema = SCHEMA_BY_ID.get('state_complement_de');
      const deAttr = getParticleEntry('的', poolMap);
      if (!schema || !deAttr) return null;
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const brokenTokens = correct.tokens.map((t, idx) =>
        idx === 2
          ? { ...t, id: 'err_de_comp', hanzi: '的', pinyin: deAttr.pinyin || 'de', sourceWord: deAttr }
          : t
      );
      return buildErrorItem({
        errorType: 'de_instead_of_de_comp',
        brokenTokens,
        errorTokenIndex: 2,
        errorTokenIndices: [2],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: `Replace 的 with 得 after ${slots.verb.hanzi}`, isCorrect: true },
          { id: 'fix_d1', text: 'Delete 很 before the adjective', isCorrect: false },
          { id: 'fix_d2', text: 'Move 的 to the end of the sentence', isCorrect: false }
        ],
        explanation: `After a verb describing how an action is done, ALWAYS use complement particle 得 (de), never possessive 的 → "${correct.hanzi}".`
      });
    },

    // 9. huozhe_in_question: S + 想 + V + O1 + 还是 + O2？ -> *S + 想 + V + O1 + 或者 + O2？
    () => {
      const schema = SCHEMA_BY_ID.get('choice_haishi_q');
      const huozhe = getParticleEntry('或者', poolMap);
      if (!schema || !huozhe) return null;
      const slots = findSlotAssignment(schema, pool, poolMap, { targetWord: enrichedFocus });
      if (!slots) return null;
      const correct = finalizeGeneratedSentence(schema, slots, poolMap, enrichedFocus);
      if (!correct) return null;
      const brokenTokens = correct.tokens.map((t, idx) =>
        idx === 4
          ? { ...t, id: 'err_huozhe_q', hanzi: '或者', pinyin: huozhe.pinyin || 'huòzhě', sourceWord: huozhe }
          : t
      );
      return buildErrorItem({
        errorType: 'huozhe_in_question',
        brokenTokens,
        errorTokenIndex: 4,
        errorTokenIndices: [4],
        correctedSentence: correct,
        fixOptions: [
          { id: 'fix_ok', text: 'Replace 或者 with 还是 for a choice question', isCorrect: true },
          { id: 'fix_d1', text: 'Add 吗 at the end of the question', isCorrect: false },
          { id: 'fix_d2', text: 'Replace 想 with 是', isCorrect: false }
        ],
        explanation: `Use 还是 (háishi) for "or" inside questions; 或者 (huòzhě) is only used in statements → "${correct.hanzi}".`
      });
    }
  ]);

  let fallbackRecentItem = null;
  for (let i = 0; i < builders.length; i++) {
    try {
      const item = builders[i]();
      if (!item) continue;
      if (isRecentlyShownSentence(item.correctedHanzi)) {
        if (!fallbackRecentItem) fallbackRecentItem = item;
        continue;
      }
      recordRecentlyShownSentence(item.correctedHanzi);
      return item;
    } catch (err) {
      console.warn('[GrammarEngine] generateErrorSpotterItem builder failed:', err);
    }
  }

  if (fallbackRecentItem) {
    recordRecentlyShownSentence(fallbackRecentItem.correctedHanzi);
    return fallbackRecentItem;
  }

  return null;
}

// ============================================================================
// 6. SEPARABLE VERB LAB (离合词) GENERATOR
// ============================================================================

/**
 * Generates a targeted `离合词` exercise strictly gated on unlocked separable verbs
 * (e.g. 上课 → 上了课 / 上中文课, 睡觉 → 睡了觉, 看病 → 看了病).
 */
export function generateSeparableVerbLabItem(enrichedUnlockedWords = [], focusWords = []) {
  const pool = normalizeUnlockedPool(enrichedUnlockedWords);
  if (pool.length === 0) return null;
  const poolMap = buildUnlockedPoolMap(pool);
  const focusSet = new Set(
    (Array.isArray(focusWords) ? focusWords : [])
      .map((w) => (typeof w === 'string' ? w : w?.hanzi))
      .filter(Boolean)
  );

  const unlockedSeparables = pool.filter(
    (w) =>
      Boolean(w.isSeparable || w.linguistics?.isSeparable) &&
      Array.isArray(w.sepParts || w.linguistics?.sepParts) &&
      (w.sepParts || w.linguistics?.sepParts).length === 2
  );
  if (unlockedSeparables.length === 0) return null;

  const focusSeparables = unlockedSeparables.filter((w) => focusSet.has(w.hanzi));
  const otherSeparables = unlockedSeparables.filter((w) => !focusSet.has(w.hanzi));
  const shuffledSep =
    focusSeparables.length > 0 && Math.random() < 0.7
      ? [...weightedShuffleWords(focusSeparables), ...weightedShuffleWords(otherSeparables)]
      : weightedShuffleWords(unlockedSeparables);
  const le = getParticleEntry('了', poolMap);
  let fallbackRecentItem = null;

  const acceptOrDefer = (candidate) => {
    if (!candidate) return null;
    if (isRecentlyShownSentence(candidate.targetHanzi)) {
      if (!fallbackRecentItem) fallbackRecentItem = candidate;
      return null;
    }
    recordRecentlyShownSentence(candidate.targetHanzi);
    return candidate;
  };

  for (let i = 0; i < shuffledSep.length; i++) {
    try {
      const sepWord = shuffledSep[i];
      const parts = splitSeparableVerbParts(sepWord);
      if (!parts) continue;

      // Try modifier insertion first if an unlocked modifier matches (e.g., 上中文课, 看汉语书)
      const matchingMods = pool.filter((m) => doesModifierMatchSeparable(sepWord, m));
      const focusMatchingMods = matchingMods.filter((m) => focusSet.has(m.hanzi));
      const matchingMod =
        focusMatchingMods.length > 0 && Math.random() < 0.7
          ? weightedShuffleWords(focusMatchingMods)[0]
          : weightedShuffleWords(matchingMods)[0];
      const preferModifier = Boolean(matchingMod) && (!le || Math.random() < 0.5);

      if (preferModifier && matchingMod) {
        const modSchema = SCHEMA_BY_ID.get('separable_modifier');
        const slots = findSlotAssignment(modSchema, pool, poolMap, {
          fixedSlots: { separableVerb: sepWord, modifier: matchingMod },
          focusSet: focusSet.size > 0 ? focusSet : null
        });
        if (slots) {
          const realized = finalizeGeneratedSentence(modSchema, slots, poolMap, sepWord);
          if (realized) {
            const correctForm = `${parts.v1}${matchingMod.hanzi}${parts.v2}`;
            const wrong1 = `${sepWord.hanzi}${matchingMod.hanzi}`;
            const wrong2 = `${matchingMod.hanzi}${sepWord.hanzi}`;
            const wrong3 = `${parts.v2}${matchingMod.hanzi}${parts.v1}`;

            const accepted = acceptOrDefer({
              id: `seplab_mod_${sepWord.hanzi}_${Date.now()}`,
              labType: 'insert_modifier',
              separableWord: sepWord,
              sepParts: [parts.v1, parts.v2],
              insertedElement: matchingMod.hanzi,
              promptEnglish: realized.english,
              brokenExample: `${slots.subject.hanzi}${wrong1}。`,
              targetTokens: realized.tokens,
              targetHanzi: realized.hanzi,
              targetPinyin: realized.pinyin,
              english: realized.english,
              options: shuffleCopy([
                { id: 'sep_ok', hanzi: correctForm, isCorrect: true },
                { id: 'sep_w1', hanzi: wrong1, isCorrect: false },
                { id: 'sep_w2', hanzi: wrong2, isCorrect: false },
                { id: 'sep_w3', hanzi: wrong3, isCorrect: false }
              ]),
              explanation: `${sepWord.hanzi} splits into ${parts.v1} + ${parts.v2} (离合词), placing "${matchingMod.hanzi}" inside: ${correctForm} (${realized.hanzi}).`
            });
            if (accepted) return accepted;
          }
        }
      }

      // Completed aspect 了 insertion inside V1 + 了 + V2 (e.g., 上了课, 睡了觉, 看了病)
      if (le) {
        const leSchema = SCHEMA_BY_ID.get('separable_le');
        const slots = findSlotAssignment(leSchema, pool, poolMap, {
          fixedSlots: { separableVerb: sepWord },
          focusSet: focusSet.size > 0 ? focusSet : null
        });
        const subj =
          slots?.subject ||
          pool.find((w) => getWordPos(w) === 'pron' && hasFeature(w, 'human') && !hasFeature(w, 'interrogative')) ||
          pool.find((w) => hasFeature(w, 'human'));

        if (slots) {
          const realized = finalizeGeneratedSentence(leSchema, slots, poolMap, sepWord);
          if (realized) {
            const correctForm = `${parts.v1}了${parts.v2}`;
            const wrong1 = `了${sepWord.hanzi}`;
            const wrong2 = `${parts.v2}了${parts.v1}`;
            const wrong3 = `${parts.v1}${parts.v2}了${parts.v2}`;

            const accepted = acceptOrDefer({
              id: `seplab_le_${sepWord.hanzi}_${Date.now()}`,
              labType: 'insert_le',
              separableWord: sepWord,
              sepParts: [parts.v1, parts.v2],
              insertedElement: '了',
              promptEnglish: realized.english,
              brokenExample: `${slots.subject.hanzi}${slots.timePast.hanzi}${wrong1}。`,
              targetTokens: realized.tokens,
              targetHanzi: realized.hanzi,
              targetPinyin: realized.pinyin,
              english: realized.english,
              options: shuffleCopy([
                { id: 'sep_ok', hanzi: correctForm, isCorrect: true },
                { id: 'sep_w1', hanzi: wrong1, isCorrect: false },
                { id: 'sep_w2', hanzi: wrong2, isCorrect: false },
                { id: 'sep_w3', hanzi: wrong3, isCorrect: false }
              ]),
              explanation: `Insert aspect particle 了 directly after the verb character "${parts.v1}" inside ${sepWord.hanzi}: ${correctForm} (${realized.hanzi}).`
            });
            if (accepted) return accepted;
          }
        } else if (subj) {
          // Fallback when no past-time word (like 昨天) is unlocked yet: S + V1 + 了 + V2。
          const subjEn = realizeSubjectEnglish(subj);
          const subjText = subjEn?.text || 'Someone';
          const pastEn = realizeEnglishVerb(sepWord.enGloss || sepWord.meaning, {
            subjectType: subjEn?.subjectType || '3sg',
            tense: 'past'
          });
          const correctForm = `${parts.v1}了${parts.v2}`;
          const hanzi = `${subj.hanzi}${correctForm}。`;
          const pinyin = [subj.pinyin, parts.v1Pinyin, le.pinyin || 'le', parts.v2Pinyin]
            .filter(Boolean)
            .join(' ');
          const english = `${subjText[0].toUpperCase()}${subjText.slice(1)} ${pastEn}.`;

          const accepted = acceptOrDefer({
            id: `seplab_le_short_${sepWord.hanzi}_${Date.now()}`,
            labType: 'insert_le',
            separableWord: sepWord,
            sepParts: [parts.v1, parts.v2],
            insertedElement: '了',
            promptEnglish: english,
            brokenExample: `${subj.hanzi}了${sepWord.hanzi}。`,
            targetTokens: [
              { id: `sep_s_${subj.hanzi}`, role: 'subject', hanzi: subj.hanzi, pinyin: subj.pinyin || '', pos: getWordPos(subj), sourceWord: subj },
              { id: `sep_v1_${parts.v1}`, role: 'sep_v1', hanzi: parts.v1, pinyin: parts.v1Pinyin, pos: 'verb', sourceWord: sepWord },
              { id: 'sep_le', role: 'aspect', hanzi: '了', pinyin: le.pinyin || 'le', pos: 'particle', sourceWord: le },
              { id: `sep_v2_${parts.v2}`, role: 'sep_v2', hanzi: parts.v2, pinyin: parts.v2Pinyin, pos: 'noun', sourceWord: sepWord }
            ],
            targetHanzi: hanzi,
            targetPinyin: pinyin,
            english,
            options: shuffleCopy([
              { id: 'sep_ok', hanzi: correctForm, isCorrect: true },
              { id: 'sep_w1', hanzi: `了${sepWord.hanzi}`, isCorrect: false },
              { id: 'sep_w2', hanzi: `${parts.v2}了${parts.v1}`, isCorrect: false },
              { id: 'sep_w3', hanzi: `${parts.v1}${parts.v2}了${parts.v2}`, isCorrect: false }
            ]),
            explanation: `Insert 了 between "${parts.v1}" and "${parts.v2}" in ${sepWord.hanzi} → ${correctForm} (${hanzi}).`
          });
          if (accepted) return accepted;
        }
      }
    } catch (err) {
      console.warn('[GrammarEngine] generateSeparableVerbLabItem failed:', err);
    }
  }

  if (fallbackRecentItem) {
    recordRecentlyShownSentence(fallbackRecentItem.targetHanzi);
    return fallbackRecentItem;
  }

  return null;
}

// ============================================================================
// 7. MICRO-READING PASSAGE GENERATOR (3-SENTENCE STORY + 2 ANTI-SPOILER Qs)
// ============================================================================

function pickDistractorWords(correctWord, pool, predicate, count = 3) {
  const sameCategory = weightedShuffleWords(
    pool.filter((w) => w.hanzi !== correctWord.hanzi && predicate(w))
  );
  const generalFallback = weightedShuffleWords(
    pool.filter(
      (w) =>
        w.hanzi !== correctWord.hanzi &&
        !sameCategory.some((c) => c.hanzi === w.hanzi) &&
        ['noun', 'place', 'time', 'adj'].includes(getWordPos(w))
    )
  );
  return [...sameCategory, ...generalFallback].slice(0, count);
}

function buildComprehensionQuestionFromSentence(
  sentence,
  protagonistEn,
  pool,
  qIndex,
  protagonistWord = null
) {
  const { slots, schemaId } = sentence;
  const isFirstPerson = protagonistWord?.hanzi === '我' || protagonistEn === 'I';
  const displayProtagonist = isFirstPerson ? 'the speaker' : protagonistEn;
  const possessiveProtagonist = isFirstPerson
    ? "the speaker's"
    : `${displayProtagonist}'s`;

  if (schemaId === 'shi_identity' && slots?.noun) {
    const ans = slots.noun;
    const distractors = pickDistractorWords(ans, pool, (w) => getWordPos(w) === 'noun' && hasFeature(w, 'human'));
    if (distractors.length < 3) return null;
    return {
      id: `mr_q_${qIndex}_${schemaId}`,
      prompt: `According to the passage, who is ${displayProtagonist}?`,
      options: shuffleCopy([
        { id: `mr_opt_ok_${qIndex}`, text: realizeEnglishNoun(ans.enGloss || ans.meaning, { count: 1, indefinite: true }), hanzi: ans.hanzi, isCorrect: true },
        ...distractors.map((d, idx) => ({
          id: `mr_opt_d_${qIndex}_${idx}`,
          text: realizeEnglishNoun(d.enGloss || d.meaning, { count: 1, indefinite: true }),
          hanzi: d.hanzi,
          isCorrect: false
        }))
      ]),
      explanation: `${sentence.hanzi} (${sentence.pinyin}) — "${sentence.english}"`
    };
  }

  if (slots?.place && ['zai_location_action', 'time_place_action', 'serial_qu_place_v'].includes(schemaId)) {
    const ans = slots.place;
    const distractors = pickDistractorWords(ans, pool, (w) => getWordPos(w) === 'place' && !hasAnyFeature(w, ['interrogative', 'location']));
    if (distractors.length < 3) return null;
    return {
      id: `mr_q_${qIndex}_${schemaId}`,
      prompt: `Where does ${displayProtagonist} go or do the activity in the passage?`,
      options: shuffleCopy([
        { id: `mr_opt_ok_${qIndex}`, text: realizeEnglishNoun(ans.enGloss || ans.meaning, { count: 1 }), hanzi: ans.hanzi, isCorrect: true },
        ...distractors.map((d, idx) => ({
          id: `mr_opt_d_${qIndex}_${idx}`,
          text: realizeEnglishNoun(d.enGloss || d.meaning, { count: 1 }),
          hanzi: d.hanzi,
          isCorrect: false
        }))
      ]),
      explanation: `${sentence.hanzi} (${sentence.pinyin}) — "${sentence.english}"`
    };
  }

  if (schemaId === 'past_neg_mei' && slots?.object && slots?.verb) {
    const ans = slots.object;
    const verbBase = realizeEnglishVerb(slots.verb.enGloss || slots.verb.meaning, { subjectType: '1pl' });
    const distractors = pickDistractorWords(ans, pool, (w) => getWordPos(w) === getWordPos(ans));
    if (distractors.length < 3) return null;
    return {
      id: `mr_q_${qIndex}_${schemaId}`,
      prompt: `What did ${displayProtagonist} NOT ${verbBase} in the passage?`,
      options: shuffleCopy([
        { id: `mr_opt_ok_${qIndex}`, text: realizeEnglishNoun(ans.enGloss || ans.meaning, { count: 1 }), hanzi: ans.hanzi, isCorrect: true },
        ...distractors.map((d, idx) => ({
          id: `mr_opt_d_${qIndex}_${idx}`,
          text: realizeEnglishNoun(d.enGloss || d.meaning, { count: 1 }),
          hanzi: d.hanzi,
          isCorrect: false
        }))
      ]),
      explanation: `${sentence.hanzi} (${sentence.pinyin}) — "${sentence.english}"`
    };
  }

  if (slots?.object && slots?.verb) {
    const ans = slots.object;
    const verbBase = realizeEnglishVerb(slots.verb.enGloss || slots.verb.meaning, { subjectType: '1pl' });
    const distractors = pickDistractorWords(ans, pool, (w) => getWordPos(w) === getWordPos(ans));
    if (distractors.length < 3) return null;
    return {
      id: `mr_q_${qIndex}_${schemaId}`,
      prompt: `What does ${displayProtagonist} ${verbBase} in the passage?`,
      options: shuffleCopy([
        { id: `mr_opt_ok_${qIndex}`, text: realizeEnglishNoun(ans.enGloss || ans.meaning, { count: 1 }), hanzi: ans.hanzi, isCorrect: true },
        ...distractors.map((d, idx) => ({
          id: `mr_opt_d_${qIndex}_${idx}`,
          text: realizeEnglishNoun(d.enGloss || d.meaning, { count: 1 }),
          hanzi: d.hanzi,
          isCorrect: false
        }))
      ]),
      explanation: `${sentence.hanzi} (${sentence.pinyin}) — "${sentence.english}"`
    };
  }

  if (slots?.noun && ['you_possession', 'completed_le_obj', 'you_neg'].includes(schemaId)) {
    const ans = slots.noun;
    const distractors = pickDistractorWords(ans, pool, (w) => getWordPos(w) === 'noun');
    if (distractors.length < 3) return null;
    const prompt =
      schemaId === 'you_neg'
        ? `What does ${displayProtagonist} NOT have?`
        : schemaId === 'completed_le_obj'
        ? `Which item did ${displayProtagonist} mention in the past event?`
        : `What does ${displayProtagonist} have?`;
    return {
      id: `mr_q_${qIndex}_${schemaId}`,
      prompt,
      options: shuffleCopy([
        { id: `mr_opt_ok_${qIndex}`, text: realizeEnglishNoun(ans.enGloss || ans.meaning, { count: 1 }), hanzi: ans.hanzi, isCorrect: true },
        ...distractors.map((d, idx) => ({
          id: `mr_opt_d_${qIndex}_${idx}`,
          text: realizeEnglishNoun(d.enGloss || d.meaning, { count: 1 }),
          hanzi: d.hanzi,
          isCorrect: false
        }))
      ]),
      explanation: `${sentence.hanzi} (${sentence.pinyin}) — "${sentence.english}"`
    };
  }

  if (slots?.adj) {
    const ans = slots.adj;
    const distractors = pickDistractorWords(ans, pool, (w) => getWordPos(w) === 'adj');
    if (distractors.length < 3) return null;
    const describedTarget =
      schemaId === 'de_possessive' && slots?.noun
        ? `${possessiveProtagonist} ${realizeEnglishNoun(slots.noun.enGloss || slots.noun.meaning, { count: 1 })}`
        : displayProtagonist;
    return {
      id: `mr_q_${qIndex}_${schemaId}`,
      prompt: `How is ${describedTarget} described in the passage?`,
      options: shuffleCopy([
        { id: `mr_opt_ok_${qIndex}`, text: (ans.meaning || ans.english || '').split(/[;/]/)[0].trim(), hanzi: ans.hanzi, isCorrect: true },
        ...distractors.map((d, idx) => ({
          id: `mr_opt_d_${qIndex}_${idx}`,
          text: (d.meaning || d.english || '').split(/[;/]/)[0].trim(),
          hanzi: d.hanzi,
          isCorrect: false
        }))
      ]),
      explanation: `${sentence.hanzi} (${sentence.pinyin}) — "${sentence.english}"`
    };
  }

  return null;
}

function buildProceduralMicroReadingPassage(pool, focusWords = []) {
  const poolMap = buildUnlockedPoolMap(pool);
  const focusSet = new Set(
    (Array.isArray(focusWords) ? focusWords : [])
      .map((w) => (typeof w === 'string' ? w : w?.hanzi))
      .filter(Boolean)
  );

  const allProtagonists = pool.filter(
    (w) =>
      (getWordPos(w) === 'pron' &&
        hasFeature(w, 'human') &&
        hasFeature(w, 'singular') &&
        ['我', '他', '她'].includes(w.hanzi)) ||
      (getWordPos(w) === 'noun' &&
        hasFeature(w, 'human') &&
        ['爸爸', '妈妈', '朋友', '老师', '学生', '同学'].includes(w.hanzi))
  );
  const focusProtagonists = allProtagonists.filter((w) => focusSet.has(w.hanzi));
  const otherProtagonists = allProtagonists.filter((w) => !focusSet.has(w.hanzi));
  const protagonists =
    focusProtagonists.length > 0 && Math.random() < 0.7
      ? [...weightedShuffleWords(focusProtagonists), ...weightedShuffleWords(otherProtagonists)]
      : weightedShuffleWords(allProtagonists);
  if (protagonists.length === 0) return null;

  const beatSchemaGroups = [
    // Beat 1: Introduction / Identity / State
    ['shi_identity', 'you_possession', 'adj_hen', 'de_possessive'],
    // Beat 2: Routine / Place / Action / Desire
    ['time_place_action', 'zai_location_action', 'serial_qu_place_v', 'time_action', 'modal_xiang', 'modal_hui'],
    // Beat 3: Completed event / Experience / Wrap-up
    ['completed_le_obj', 'separable_le', 'separable_modifier', 'experiential_guo', 'past_neg_mei', 'modal_yao', 'you_neg', 'adj_hen']
  ];

  for (let pIdx = 0; pIdx < protagonists.length; pIdx++) {
    const protagonist = protagonists[pIdx];
    const protagonistInfo = realizeSubjectEnglish(protagonist);
    const sentences = [];
    const usedSchemas = new Set();
    const seenHanzi = new Set();

    for (let beat = 0; beat < beatSchemaGroups.length; beat++) {
      const schemaCandidates = shuffleCopy(beatSchemaGroups[beat]);
      let beatFallbackRecent = null;
      let pickedUnseen = false;
      for (let sIdx = 0; sIdx < schemaCandidates.length; sIdx++) {
        const sid = schemaCandidates[sIdx];
        if (usedSchemas.has(sid)) continue;
        const schema = SCHEMA_BY_ID.get(sid);
        if (!schema || !checkRequiredParticlesUnlocked(schema, poolMap)) continue;

        const hasSubjectSlot = (schema.slots || []).some((sl) => sl.role === 'subject');
        if (!hasSubjectSlot) continue;

        try {
          const slots = findSlotAssignment(schema, pool, poolMap, {
            fixedSlots: { subject: protagonist },
            focusSet: focusSet.size > 0 ? focusSet : null
          });
          if (!slots) continue;

          const realized = finalizeGeneratedSentence(schema, slots, poolMap, protagonist);
          if (!realized || seenHanzi.has(realized.hanzi)) continue;

          if (isRecentlyShownSentence(realized.hanzi)) {
            if (!beatFallbackRecent) beatFallbackRecent = { realized, sid };
            continue;
          }

          seenHanzi.add(realized.hanzi);
          usedSchemas.add(sid);
          sentences.push(realized);
          pickedUnseen = true;
          break;
        } catch (err) {
          console.warn('[GrammarEngine] Micro-reading beat failed:', sid, err);
        }
      }
      if (!pickedUnseen && beatFallbackRecent) {
        seenHanzi.add(beatFallbackRecent.realized.hanzi);
        usedSchemas.add(beatFallbackRecent.sid);
        sentences.push(beatFallbackRecent.realized);
      }
    }

    if (sentences.length < 3) continue;

    // Build 2 distinct reading comprehension questions (strictly anti-spoiler: no Pinyin in options/prompts)
    const questions = [];
    for (let i = 0; i < sentences.length && questions.length < 2; i++) {
      try {
        const q = buildComprehensionQuestionFromSentence(
          sentences[i],
          protagonistInfo.text,
          pool,
          questions.length,
          protagonist
        );
        if (q && !questions.some((prev) => prev.prompt === q.prompt)) {
          questions.push(q);
        }
      } catch (err) {
        console.warn('[GrammarEngine] Micro-reading question failed:', err);
      }
    }

    if (questions.length < 2) continue;

    sentences.forEach((s) => {
      if (s?.hanzi) recordRecentlyShownSentence(s.hanzi);
    });

    return {
      id: `passage_${protagonist.hanzi}_${Date.now()}`,
      title: `Daily Snapshot • ${protagonist.hanzi}`,
      protagonist,
      sentences,
      fullHanzi: sentences.map((s) => s.hanzi).join(''),
      fullPinyin: sentences.map((s) => s.pinyin).join(' '),
      fullEnglish: sentences.map((s) => s.english).join(' '),
      questions,
      sourceType: 'procedural'
    };
  }

  return null;
}

/**
 * Generates a coherent 3-sentence micro-reading passage centered on a single
 * topic or protagonist using ONLY `enrichedUnlockedWords`, plus 2 anti-spoiler
 * reading comprehension questions. Blends ~50% natural corpus passages and
 * ~50% procedural passages when both are available.
 * @param {any[]} [enrichedUnlockedWords]
 * @param {any} [focusWord]
 * @param {any[]} [focusWords]
 */
export function generateMicroReadingPassage(
  enrichedUnlockedWords = [],
  focusWord = null,
  focusWords = []
) {
  const pool = normalizeUnlockedPool(enrichedUnlockedWords);
  if (pool.length < 6) return null;

  const tryCorpus = () => {
    try {
      const corpusPassage = minedSentenceToMicroReadingPassage(pool, focusWord, focusWords);
      if (
        corpusPassage &&
        Array.isArray(corpusPassage.sentences) &&
        corpusPassage.sentences.length >= 3 &&
        Array.isArray(corpusPassage.questions) &&
        corpusPassage.questions.length >= 2
      ) {
        return corpusPassage;
      }
    } catch (err) {
      console.warn('[GrammarEngine] Corpus micro-reading fallback to procedural:', err);
    }
    return null;
  };

  const preferCorpus = Math.random() < 0.5;
  if (preferCorpus) {
    return tryCorpus() || buildProceduralMicroReadingPassage(pool, focusWords);
  }
  return buildProceduralMicroReadingPassage(pool, focusWords) || tryCorpus();
}

// ============================================================================
// 8. GRADUALLY SCALED i+0 PARAGRAPH CLOZE GENERATOR (短文填空)
// ============================================================================

const PARAGRAPH_CLOZE_DISCOURSE_SET = new Set([
  '因为', '所以', '虽然', '但是', '只要', '只有', '才', '就',
  '不仅', '不光', '而且', '还', '既然', '尽管', '越', '越来越',
  '还是', '或者', '既', '又', '如果', '不过', '然后', '一边', '比', '把', '被'
]);

const PARAGRAPH_CLOZE_PARTICLE_SET = new Set([
  '的', '得', '地', '了', '着', '过', '吗', '呢', '吧',
  '在', '从', '离', '向', '对', '给', '和', '跟', '都', '也', '很', '太', '真', '不', '没', '没有'
]);

const PARAGRAPH_CLOZE_DISCOURSE_SCHEMA_IDS = [
  'zhiyou_cai',
  'zhiyao_jiu',
  'ji_you_parallel',
  'jiran_jiu',
  'bujin_hai',
  'jinguan_danshi',
  'yue_a_yue_b',
  'bu_a_bu_b',
  'degree_complement_extreme',
  'directional_complement',
  'cause_yinwei_suoyi',
  'concession_suiran_danshi',
  'choice_haishi_q',
  'choice_huozhe_stmt',
  'progressive_zhengzai',
  'compare_bi',
  'compare_meiyou',
  'state_complement_de'
];

const CLOZE_CJK_CHAR_RE = /[\u4e00-\u9fff]/;
const CLOZE_PUNCT_RE = /^[，。！？、；：“”‘’《》【】（）,.!?;:'"()\s…—\-·]+$/;

function isSentenceStrictlyStudied(hanziStr = '', studiedCharSet) {
  if (!hanziStr || !studiedCharSet || studiedCharSet.size === 0) return false;
  for (let i = 0; i < hanziStr.length; i++) {
    const ch = hanziStr[i];
    if (CLOZE_CJK_CHAR_RE.test(ch) && !studiedCharSet.has(ch)) {
      return false;
    }
  }
  return true;
}

function getPosHintLabel(word, hanzi = '') {
  if (PARAGRAPH_CLOZE_DISCOURSE_SET.has(hanzi)) return 'connector';
  const pos = word ? getWordPos(word) : '';
  if (pos) return pos;
  if (PARAGRAPH_CLOZE_PARTICLE_SET.has(hanzi)) return 'particle';
  return 'word';
}

/**
 * Losslessly segments `sentence.hanzi` into token objects whose concatenated
 * `.hanzi` matches `sentence.hanzi` exactly, tagging tokens that exist in `poolMap`.
 */
function tokenizeSentenceForCloze(sentence, poolMap, maxWordLen = 4) {
  const rawHanzi = String(sentence?.hanzi || '').trim();
  if (!rawHanzi) return [];

  // Build an auxiliary lookup from pre-attached sentence tokens (preferring pool entries)
  const localTokenMap = new Map();
  if (Array.isArray(sentence?.tokens)) {
    sentence.tokens.forEach((tok) => {
      const h = typeof tok === 'string' ? tok.trim() : String(tok?.hanzi || '').trim();
      if (h && !localTokenMap.has(h)) {
        localTokenMap.set(h, poolMap.get(h) || tok?.sourceWord || null);
      }
    });
  }

  const masterLexicon = getMasterLexiconMap() || {};
  const hasMasterLexicon = Object.keys(masterLexicon).length > 0;

  const effectiveMaxLen = Math.max(
    4,
    maxWordLen,
    ...Array.from(localTokenMap.keys()).map((k) => k.length)
  );

  const tokens = [];
  let idx = 0;
  while (idx < rawHanzi.length) {
    const ch = rawHanzi[idx];

    // Group punctuation / spaces as non-blankable punctuation tokens
    if (CLOZE_PUNCT_RE.test(ch)) {
      tokens.push({ hanzi: ch, isPunct: true, isStudied: false, pos: 'punct', sourceWord: null });
      idx += 1;
      continue;
    }

    // Preserve ASCII/digit runs (e.g. "3D", "AI", "8") as non-blankable tokens
    if (/[A-Za-z0-9]/.test(ch)) {
      let end = idx + 1;
      while (end < rawHanzi.length && /[A-Za-z0-9]/.test(rawHanzi[end])) end += 1;
      const slice = rawHanzi.slice(idx, end);
      tokens.push({ hanzi: slice, isPunct: true, isStudied: false, pos: 'alnum', sourceWord: null });
      idx = end;
      continue;
    }

    // Greedy longest-match against studied poolMap first, then localTokenMap, then master lexicon
    let matched = null;
    let matchedStudied = false;
    let matchedWord = null;
    const upper = Math.min(effectiveMaxLen, rawHanzi.length - idx);

    for (let len = upper; len >= 1; len--) {
      const cand = rawHanzi.slice(idx, idx + len);
      if (poolMap.has(cand)) {
        matched = cand;
        matchedStudied = true;
        matchedWord = poolMap.get(cand);
        break;
      }
    }

    if (!matched) {
      for (let len = upper; len >= 1; len--) {
        const cand = rawHanzi.slice(idx, idx + len);
        if (localTokenMap.has(cand)) {
          matched = cand;
          matchedStudied = poolMap.has(cand);
          matchedWord = poolMap.get(cand) || localTokenMap.get(cand);
          break;
        }
      }
    }

    if (!matched && hasMasterLexicon) {
      for (let len = upper; len >= 2; len--) {
        const cand = rawHanzi.slice(idx, idx + len);
        if (Object.prototype.hasOwnProperty.call(masterLexicon, cand)) {
          matched = cand;
          matchedStudied = false;
          matchedWord = masterLexicon[cand];
          break;
        }
      }
    }

    if (matched) {
      tokens.push({
        hanzi: matched,
        isPunct: false,
        isStudied: matchedStudied,
        pos: getPosHintLabel(matchedWord, matched),
        sourceWord: matchedWord
      });
      idx += matched.length;
    } else {
      tokens.push({
        hanzi: ch,
        isPunct: false,
        isStudied: false,
        pos: 'word',
        sourceWord: null
      });
      idx += 1;
    }
  }

  return tokens;
}

function scoreBlankCandidate(token, tier, rng = Math.random, excludeBlankHanziSet = null) {
  const h = token.hanzi;
  const pos = token.pos || '';
  const isDiscourse = PARAGRAPH_CLOZE_DISCOURSE_SET.has(h);
  const isParticle = PARAGRAPH_CLOZE_PARTICLE_SET.has(h);
  const nextRand = typeof rng === 'function' ? rng : Math.random;
  let score = 5 + nextRand() * 26;

  if (tier === 3) {
    if (isDiscourse) score += 34;
    else if (['conj', 'prep', 'modal', 'classifier', 'particle', 'verb'].includes(pos)) score += 22;
    else if (isParticle) score += 20;
    else if (['adj', 'adv'].includes(pos)) score += 16;
    else if (pos === 'noun' || pos === 'place' || pos === 'time') score += 12;
  } else if (tier === 2) {
    if (['verb', 'particle', 'classifier', 'conj', 'prep', 'modal'].includes(pos)) score += 22;
    else if (isDiscourse) score += 24;
    else if (isParticle) score += 20;
    else if (['adj', 'adv'].includes(pos)) score += 16;
    else if (['noun', 'place', 'time'].includes(pos)) score += 12;
  } else {
    if (['verb', 'adj', 'noun', 'classifier', 'particle', 'time', 'place'].includes(pos)) score += 18;
    else if (isDiscourse || isParticle) score += 16;
    else if (pos === 'pron') score += 4;
  }

  // Slight preference against blanking ultra-generic pronouns when richer tokens exist
  if (['我', '你', '他', '她'].includes(h)) score -= 10;
  if (h.length >= 2) score += 3;
  if (excludeBlankHanziSet && excludeBlankHanziSet.has(h)) score -= 30;
  return score;
}

/**
 * Generates a gradually scaled, strictly i+0 Paragraph Cloze (短文填空) item,
 * or converts custom lesson dialogue/essay lines into an interactive cloze card.
 *
 * @param {any[]} [enrichedStudiedWords]
 * @param {{ customSentences?: any[] | null, title?: string, seed?: number, focusWords?: any[], excludeBlankHanziSet?: Set<string> | string[] | null }} [options]
 */
export function generateParagraphClozeItem(enrichedStudiedWords = [], options = {}) {
  try {
    const pool = normalizeUnlockedPool(enrichedStudiedWords);
    const poolMap = buildUnlockedPoolMap(pool);
    const focusWordsList = Array.isArray(options?.focusWords) ? options.focusWords : [];
    const focusSet = new Set(
      focusWordsList
        .map((w) => (typeof w === 'string' ? w : w?.hanzi))
        .filter(Boolean)
    );
    const excludeBlankHanziSet =
      options?.excludeBlankHanziSet instanceof Set
        ? options.excludeBlankHanziSet
        : Array.isArray(options?.excludeBlankHanziSet)
        ? new Set(options.excludeBlankHanziSet.filter(Boolean))
        : null;
    const customSentences = Array.isArray(options?.customSentences)
      ? options.customSentences.filter((s) => s && typeof s.hanzi === 'string' && s.hanzi.trim())
      : null;
    const isCustom = Boolean(customSentences && customSentences.length >= 2);
    const hasSeed = typeof options?.seed === 'number' && Number.isFinite(options.seed);
    const rng = hasSeed ? createMulberry32(options.seed) : Math.random;

    if (!isCustom && pool.length < 12) {
      return null;
    }

    const studiedCharSet = new Set();
    let maxWordLen = 2;
    for (let i = 0; i < pool.length; i++) {
      const h = pool[i].hanzi;
      if (h.length > maxWordLen) maxWordLen = h.length;
      for (let c = 0; c < h.length; c++) {
        if (CLOZE_CJK_CHAR_RE.test(h[c])) studiedCharSet.add(h[c]);
      }
    }

    const n = pool.length;
    const MAX_CUSTOM_LINES = 6;
    let tier = 1;
    let targetSentences = 2;
    let targetBlanks = 2;
    let distractorCount = 2;
    let activeCustomWindow = null;

    if (isCustom) {
      if (customSentences.length > MAX_CUSTOM_LINES) {
        const maxStart = customSentences.length - MAX_CUSTOM_LINES;
        const startIdx = hasSeed
          ? Math.abs(Math.floor(options.seed)) % (maxStart + 1)
          : Math.floor(rng() * (maxStart + 1));
        activeCustomWindow = customSentences.slice(startIdx, startIdx + MAX_CUSTOM_LINES);
      } else {
        activeCustomWindow = customSentences;
      }
      const lineCount = activeCustomWindow.length;
      targetSentences = lineCount;
      targetBlanks = Math.min(5, Math.max(2, lineCount >= 4 ? Math.min(5, lineCount) : lineCount));
      distractorCount = 2;
      tier = lineCount >= 4 ? 3 : lineCount === 3 ? 2 : 1;
    } else if (n >= 80) {
      tier = 3;
      targetSentences = 4;
      targetBlanks = 4;
      distractorCount = 2;
    } else if (n >= 35) {
      tier = 2;
      targetSentences = 3;
      targetBlanks = 3;
      distractorCount = 2;
    } else {
      tier = 1;
      targetSentences = n >= 20 ? 3 : 2;
      targetBlanks = 2;
      distractorCount = n >= 16 ? 2 : 1;
    }

    const candidateSentences = [];
    const seenSentenceHanzi = new Set();

    const pushCandidate = (rawSent, srcType) => {
      const h = String(rawSent?.hanzi || '').trim();
      if (!h || seenSentenceHanzi.has(h)) return;
      if (!isCustom && !isSentenceStrictlyStudied(h, studiedCharSet)) return;
      const tokens = tokenizeSentenceForCloze(rawSent, poolMap, maxWordLen);
      const blankableCount = tokens.filter((t) => !t.isPunct && (isCustom ? true : t.isStudied)).length;
      if (blankableCount === 0) return;
      seenSentenceHanzi.add(h);
      candidateSentences.push({
        hanzi: h,
        pinyin: String(rawSent?.pinyin || '').trim(),
        english: String(rawSent?.english || rawSent?.meaning || '').trim(),
        speaker: String(rawSent?.speaker || '').trim(),
        tokens,
        sourceType: srcType,
        hasFocus: focusSet.size > 0 && tokens.some((t) => focusSet.has(t.hanzi)),
        isRecent: !isCustom && !hasSeed && isRecentlyShownSentence(h),
        hasDiscourse: tokens.some((t) => t.isStudied && PARAGRAPH_CLOZE_DISCOURSE_SET.has(t.hanzi))
      });
    };

    if (isCustom) {
      activeCustomWindow.forEach((line) => pushCandidate(line, 'custom_dialogue'));
    } else {
      // 1. Mine strictly i+0 natural corpus sentences (prioritizing focusWords when supplied)
      try {
        const mined = mineCorpusSentences(pool, {
          mode: 'i0_only',
          focusHanziSet: focusSet.size > 0 ? focusSet : null,
          limit: 14
        });
        for (let i = 0; i < mined.length; i++) {
          pushCandidate(mined[i], 'corpus');
        }
      } catch (err) {
        console.warn('[GrammarEngine] ParagraphCloze corpus mining skipped:', err);
      }

      // 2. For Tier 2-3, proactively generate HSK 2-4+ discourse schemas first
      if (tier >= 2) {
        const discourseSchemas = shuffleCopyWithRng(PARAGRAPH_CLOZE_DISCOURSE_SCHEMA_IDS, rng);
        for (let i = 0; i < discourseSchemas.length && candidateSentences.length < 14; i++) {
          const schema = SCHEMA_BY_ID.get(discourseSchemas[i]);
          if (!schema || !checkRequiredParticlesUnlocked(schema, poolMap)) continue;
          const slots = findSlotAssignment(schema, pool, poolMap, {
            deterministic: hasSeed,
            focusSet: focusSet.size > 0 ? focusSet : null
          });
          if (!slots) continue;
          const realized = finalizeGeneratedSentence(schema, slots, poolMap);
          if (realized) pushCandidate(realized, 'procedural');
        }
      }

      // 3. Supplement with diverse schema-generated sentences prioritizing focusWords first
      const focusPool = pool.filter((w) => focusSet.has(w.hanzi));
      const nonFocusPool = pool.filter((w) => !focusSet.has(w.hanzi));
      const shuffledPool = hasSeed
        ? [...shuffleCopyWithRng(focusPool, rng), ...shuffleCopyWithRng(nonFocusPool, rng)]
        : [...weightedShuffleWords(focusPool), ...weightedShuffleWords(nonFocusPool)];
      const usedSchemas = [];
      for (let i = 0; i < shuffledPool.length && candidateSentences.length < 12; i++) {
        const sent = generateSentenceForWord(shuffledPool[i], pool, {
          excludeSchemaIds: usedSchemas,
          focusWords: focusWordsList
        });
        if (sent) {
          usedSchemas.push(sent.schemaId);
          pushCandidate(sent, 'procedural');
        }
      }

      // 4. Second pass allowing schema reuse (ensures small 12-18 word pools still get 2-3 sentences)
      for (let i = 0; i < shuffledPool.length && candidateSentences.length < Math.max(targetSentences + 2, 5); i++) {
        const sent = generateSentenceForWord(shuffledPool[i], pool, {
          focusWords: focusWordsList
        });
        if (sent) pushCandidate(sent, 'procedural');
      }
    }

    if (candidateSentences.length < 2) {
      return null;
    }

    // Order candidates: prioritize fresh unseen sentences containing focusWords (~70% target) while rotating via recency
    const orderGroup = (list) =>
      tier === 3
        ? [
            ...shuffleCopyWithRng(list.filter((s) => s.hasDiscourse), rng),
            ...shuffleCopyWithRng(list.filter((s) => !s.hasDiscourse), rng)
          ]
        : shuffleCopyWithRng(list, rng);

    let orderedCandidates;
    if (isCustom) {
      orderedCandidates = candidateSentences;
    } else if (focusSet.size > 0) {
      const freshFocus = orderGroup(candidateSentences.filter((s) => s.hasFocus && !s.isRecent));
      const freshOther = orderGroup(candidateSentences.filter((s) => !s.hasFocus && !s.isRecent));
      const recentFocus = orderGroup(candidateSentences.filter((s) => s.hasFocus && s.isRecent));
      const recentOther = orderGroup(candidateSentences.filter((s) => !s.hasFocus && s.isRecent));
      const focusBucket = [...freshFocus, ...recentFocus];
      const otherBucket = [...freshOther, ...recentOther];
      const focusQuota = Math.min(focusBucket.length, Math.ceil(targetSentences * 0.7));
      const primaryFocus = focusBucket.slice(0, focusQuota);
      const remainingFocus = focusBucket.slice(focusQuota);
      orderedCandidates = [...primaryFocus, ...otherBucket, ...remainingFocus];
    } else {
      const freshAll = orderGroup(candidateSentences.filter((s) => !s.isRecent));
      const recentAll = orderGroup(candidateSentences.filter((s) => s.isRecent));
      orderedCandidates = [...freshAll, ...recentAll];
    }

    // Pick initial passage sentences (2-4, or up to 6 for custom dialogues)
    const selectedSentences = orderedCandidates.slice(0, Math.min(targetSentences, orderedCandidates.length));
    if (!isCustom && !hasSeed) {
      selectedSentences.forEach((s) => {
        if (s?.hanzi) recordRecentlyShownSentence(s.hanzi);
      });
    }

    // Helper to pick unique blanks from a sentence list
    const pickBlanksForSentences = (sentList, desiredCount) => {
      const blanks = [];
      const usedAnswers = new Set();
      const blanksPerSentence = new Map();

      const buildPoolOfSlots = (allowSecondPerSentence) => {
        const slots = [];
        sentList.forEach((sent, sIdx) => {
          const currentForSent = blanksPerSentence.get(sIdx) || 0;
          if (!allowSecondPerSentence && currentForSent >= 1) return;
          if (allowSecondPerSentence && currentForSent >= 2) return;

          sent.tokens.forEach((tok, tIdx) => {
            if (tok.isPunct) return;
            if (!isCustom && (!tok.isStudied || !poolMap.has(tok.hanzi))) return;
            if (isCustom && !tok.isStudied && pool.length > 0 && !CLOZE_CJK_CHAR_RE.test(tok.hanzi)) return;
            if (usedAnswers.has(tok.hanzi)) return;
            // Avoid adjacent blanks in the same sentence
            if (blanks.some((b) => b.sentenceIdx === sIdx && Math.abs(b.tokenIdx - tIdx) <= 1)) return;

            const studiedBonus = isCustom && tok.isStudied ? 30 : 0;
            slots.push({
              sentenceIdx: sIdx,
              tokenIdx: tIdx,
              answerHanzi: tok.hanzi,
              posHint: tok.pos || 'word',
              score: scoreBlankCandidate(tok, tier, rng, excludeBlankHanziSet) + studiedBonus
            });
          });
        });
        slots.sort((a, b) => b.score - a.score);
        return slots;
      };

      // Pass 1: 1 blank per sentence
      while (blanks.length < desiredCount) {
        const slots = buildPoolOfSlots(false);
        if (slots.length === 0) break;
        const pick = slots[0];
        usedAnswers.add(pick.answerHanzi);
        blanksPerSentence.set(pick.sentenceIdx, (blanksPerSentence.get(pick.sentenceIdx) || 0) + 1);
        blanks.push(pick);
      }

      // Pass 2: allow up to 2 blanks in a sentence if we still need more blanks
      while (blanks.length < desiredCount) {
        const slots = buildPoolOfSlots(true);
        if (slots.length === 0) break;
        const pick = slots[0];
        usedAnswers.add(pick.answerHanzi);
        blanksPerSentence.set(pick.sentenceIdx, (blanksPerSentence.get(pick.sentenceIdx) || 0) + 1);
        blanks.push(pick);
      }

      // Sort blanks in natural reading order
      blanks.sort((a, b) =>
        a.sentenceIdx !== b.sentenceIdx ? a.sentenceIdx - b.sentenceIdx : a.tokenIdx - b.tokenIdx
      );

      return blanks.map((b, idx) => ({
        blankId: `blank_${idx + 1}`,
        sentenceIdx: b.sentenceIdx,
        tokenIdx: b.tokenIdx,
        answerHanzi: b.answerHanzi,
        posHint: b.posHint
      }));
    };

    let chosenBlanks = pickBlanksForSentences(selectedSentences, targetBlanks);

    // If not enough blanks yet and more candidate sentences exist, append up to limit
    const maxPassageLines = isCustom ? MAX_CUSTOM_LINES : 4;
    let extraIdx = selectedSentences.length;
    while (
      chosenBlanks.length < targetBlanks &&
      extraIdx < orderedCandidates.length &&
      selectedSentences.length < maxPassageLines
    ) {
      selectedSentences.push(orderedCandidates[extraIdx]);
      extraIdx += 1;
      chosenBlanks = pickBlanksForSentences(selectedSentences, targetBlanks);
    }

    const minBlanksRequired = tier === 3 && !isCustom ? 3 : 2;
    if (chosenBlanks.length < minBlanksRequired) {
      // Fallback: accept 2 blanks if at least 2 unique blanks exist on edge pools
      if (chosenBlanks.length < 2) return null;
    }

    const actualBlankCount = chosenBlanks.length;
    const tierLabel = isCustom
      ? `Lesson Reading • ${actualBlankCount} Blanks`
      : tier === 3
        ? `HSK 3–9 • ${actualBlankCount} Discourse Blanks`
        : tier === 2
          ? `HSK 2–3 • ${actualBlankCount} Blanks`
          : `HSK 1–2 • ${actualBlankCount} Blanks`;

    // Build Word Bank strictly from blank answers + studied distractors from `pool`
    const answerSet = new Set(chosenBlanks.map((b) => b.answerHanzi));
    const blankPosHints = new Set(chosenBlanks.map((b) => b.posHint));

    const distractorCandidates = pool.filter((w) => !answerSet.has(w.hanzi));
    const matchedPosDistractors = shuffleCopyWithRng(
      distractorCandidates.filter((w) => {
        const hint = getPosHintLabel(w, w.hanzi);
        return (
          blankPosHints.has(hint) ||
          (tier === 3 && PARAGRAPH_CLOZE_DISCOURSE_SET.has(w.hanzi))
        );
      }),
      rng
    );
    const otherDistractors = shuffleCopyWithRng(
      distractorCandidates.filter((w) => !matchedPosDistractors.some((m) => m.hanzi === w.hanzi)),
      rng
    );
    const chosenDistractors = [...matchedPosDistractors, ...otherDistractors].slice(0, distractorCount);

    const rawWordBank = [
      ...chosenBlanks.map((b, idx) => ({
        id: `wb_ans_${idx}_${b.answerHanzi}`,
        hanzi: b.answerHanzi
      })),
      ...chosenDistractors.map((d, idx) => ({
        id: `wb_dist_${idx}_${d.hanzi}`,
        hanzi: d.hanzi
      }))
    ];

    const finalSourceTypes = new Set(selectedSentences.map((s) => s.sourceType));
    const sourceType = isCustom
      ? 'custom_dialogue'
      : finalSourceTypes.size > 1
        ? 'hybrid'
        : Array.from(finalSourceTypes)[0] || 'procedural';

    return {
      id: hasSeed
        ? `pcloze_seed_${Math.floor(options.seed)}_${Math.floor(rng() * 10000)}`
        : `pcloze_${Date.now()}_${Math.floor(rng() * 10000)}`,
      title:
        options?.title ||
        (isCustom
          ? 'Lesson Dialogue Cloze • 短文填空'
          : tier === 3
            ? 'Discourse Paragraph Cloze • 短文填空'
            : 'Paragraph Cloze • 短文填空'),
      tierLabel,
      sentences: selectedSentences.map((s) => ({
        hanzi: s.hanzi,
        pinyin: s.pinyin,
        english: s.english,
        speaker: s.speaker,
        tokens: s.tokens.map((t) => ({
          hanzi: t.hanzi,
          isPunct: Boolean(t.isPunct),
          pos: t.pos || ''
        }))
      })),
      blanks: chosenBlanks,
      wordBank: shuffleCopyWithRng(rawWordBank, rng),
      sourceType
    };
  } catch (err) {
    console.warn('[GrammarEngine] generateParagraphClozeItem failed:', err);
    return null;
  }
}

