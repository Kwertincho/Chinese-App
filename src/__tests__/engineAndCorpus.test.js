import { describe, it, expect, afterEach } from 'vitest';
import {
  mineCorpusSentences,
  annotateCorpusReadiness,
  minedSentenceToTranslationItem,
  STARTER_BILINGUAL_CORPUS
} from '../engine/corpusMiner.js';
import { gradeMandarinProduction } from '../engine/translationGrader.js';
import {
  getPreferredPolyphoneEntry,
  normalizeDialoguesPayload,
  loadStaticLinguisticData,
  getLessonDialogues,
  getLinguisticDataStatus,
  getLexiconEntry,
  resetLinguisticDataForTesting
} from '../engine/linguisticDataLoader.js';
import { enrichWordEntry } from '../engine/lexiconEnricher.js';
import {
  getActiveGrammarSchemas,
  generateSentenceForWord,
  generateParagraphClozeItem,
  scoreCandidateWord,
  generateGenerativeBatch
} from '../engine/grammarEngine.js';
import { buildParticleContrastLabItem } from '../components/Phase4GenerativeCards.jsx';
import { toTraditionalHanzi } from '../utils/mandarinHelpers.js';

describe('corpusMiner i+0 strictness', () => {
  it('never classifies a sentence containing any unstudied CJK character as i+0 even when discoveredWords.length >= 10', () => {
    const discoveredWords = [
      { hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
      { hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
      { hanzi: '他', pinyin: 'tā', meaning: 'he' },
      { hanzi: '是', pinyin: 'shì', meaning: 'to be' },
      { hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
      { hanzi: '很', pinyin: 'hěn', meaning: 'very' },
      { hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
      { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
      { hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
      { hanzi: '中国', pinyin: 'zhōngguó', meaning: 'China' },
      { hanzi: '人', pinyin: 'rén', meaning: 'person' },
      { hanzi: '喝', pinyin: 'hē', meaning: 'to drink' }
    ];
    expect(discoveredWords.length).toBeGreaterThanOrEqual(10);

    const allowedCjkChars = new Set();
    discoveredWords.forEach((w) => {
      Array.from(w.hanzi).forEach((ch) => {
        if (/[\u4e00-\u9fff]/.test(ch)) allowedCjkChars.add(ch);
      });
    });

    const minedI0 = mineCorpusSentences(discoveredWords, { mode: 'i0_only', limit: 50 });
    minedI0.forEach((sent) => {
      expect(sent.inputLevel).toBe('i+0');
      const sentCjkChars = Array.from(String(sent.hanzi || '')).filter((ch) =>
        /[\u4e00-\u9fff]/.test(ch)
      );
      sentCjkChars.forEach((ch) => {
        expect(allowedCjkChars.has(ch)).toBe(true);
      });
    });

    const annotated = annotateCorpusReadiness(discoveredWords);
    const sentencesWithUnstudiedChar = annotated.filter((sent) => {
      const sentCjkChars = Array.from(String(sent.hanzi || '')).filter((ch) =>
        /[\u4e00-\u9fff]/.test(ch)
      );
      return sentCjkChars.some((ch) => !allowedCjkChars.has(ch));
    });
    expect(STARTER_BILINGUAL_CORPUS.length).toBeGreaterThan(0);
    expect(sentencesWithUnstudiedChar.length).toBeGreaterThan(0);
    sentencesWithUnstudiedChar.forEach((sent) => {
      expect(sent.inputLevel).not.toBe('i+0');
    });
  });
});

describe('translationGrader tone sandhi symmetry & particle diagnostics', () => {
  it('accepts citation tone symmetrically when target stores pre-sandhied tone (bu4dan4 for búdàn)', () => {
    const result = gradeMandarinProduction(
      'bu4dan4',
      {
        hanzi: '不但',
        pinyin: 'búdàn',
        english: 'not only'
      },
      { inputMode: 'pinyin', requireTones: true }
    );
    expect(result.isCorrect).toBe(true);
  });

  it('detects 的 vs 得 confusion in state_complement_de diagnostics', () => {
    const item = {
      schemaId: 'state_complement_de',
      hanzi: '他说得很好。',
      pinyin: 'tā shuō de hěn hǎo',
      english: 'He speaks very well.',
      tokens: [
        { hanzi: '他', pinyin: 'tā', role: 'subject' },
        { hanzi: '说', pinyin: 'shuō', role: 'verb' },
        { hanzi: '得', pinyin: 'de', role: 'particle' },
        { hanzi: '很', pinyin: 'hěn', role: 'adverb' },
        { hanzi: '好', pinyin: 'hǎo', role: 'adjective' }
      ]
    };

    const result = gradeMandarinProduction('他说的很好', item, { inputMode: 'hanzi' });
    expect(result.isCorrect).toBe(false);
    expect(result.errorCategory).toBe('particle_confusion');
    expect(result.diagnostic).toContain('得');
  });

  it('detects 或者 vs 还是 confusion in choice questions and declarative statements', () => {
    const questionItem = {
      schemaId: 'choice_haishi_q',
      hanzi: '你喝茶还是喝水？',
      pinyin: 'nǐ hē chá háishi hē shuǐ?',
      english: 'Do you drink tea or water?',
      tokens: [
        { hanzi: '你', pinyin: 'nǐ', role: 'subject' },
        { hanzi: '喝', pinyin: 'hē', role: 'verb' },
        { hanzi: '茶', pinyin: 'chá', role: 'object' },
        { hanzi: '还是', pinyin: 'háishi', role: 'conjunction' },
        { hanzi: '喝', pinyin: 'hē', role: 'verb' },
        { hanzi: '水', pinyin: 'shuǐ', role: 'object' }
      ]
    };
    const qRes = gradeMandarinProduction('你喝茶或者喝水', questionItem, { inputMode: 'hanzi' });
    expect(qRes.isCorrect).toBe(false);
    expect(qRes.errorCategory).toBe('particle_confusion');
    expect(qRes.diagnostic).toContain('还是');

    const stmtItem = {
      schemaId: 'choice_huozhe_stmt',
      hanzi: '我喝茶或者喝水。',
      pinyin: 'wǒ hē chá huòzhě hē shuǐ.',
      english: 'I drink tea or water.',
      tokens: [
        { hanzi: '我', pinyin: 'wǒ', role: 'subject' },
        { hanzi: '喝', pinyin: 'hē', role: 'verb' },
        { hanzi: '茶', pinyin: 'chá', role: 'object' },
        { hanzi: '或者', pinyin: 'huòzhě', role: 'conjunction' },
        { hanzi: '喝', pinyin: 'hē', role: 'verb' },
        { hanzi: '水', pinyin: 'shuǐ', role: 'object' }
      ]
    };
    const sRes = gradeMandarinProduction('我喝茶还是喝水', stmtItem, { inputMode: 'hanzi' });
    expect(sRes.isCorrect).toBe(false);
    expect(sRes.errorCategory).toBe('particle_confusion');
    expect(sRes.diagnostic).toContain('或者');
  });
});

describe('lexiconEnricher, polyphone prioritization & Traditional Chinese', () => {
  it('prioritizes everyday HSK 1–4 polyphone readings (便宜 -> piányi, 地道 -> dìdao, 更 -> gèng)', () => {
    const pianyi = getPreferredPolyphoneEntry('便宜');
    expect(pianyi?.pinyin).toBe('piányi');
    expect(pianyi?.altReadings?.some((r) => r.pinyin === 'biànyí')).toBe(true);

    const didao = getPreferredPolyphoneEntry('地道');
    expect(didao?.pinyin).toBe('dìdao');
    expect(didao?.altReadings?.some((r) => r.pinyin === 'dìdào')).toBe(true);

    const geng = getPreferredPolyphoneEntry('更');
    expect(geng?.pinyin).toBe('gèng');
    expect(geng?.altReadings?.some((r) => r.pinyin === 'gēng')).toBe(true);

    const enrichedGeng = enrichWordEntry({ hanzi: '更', pinyin: 'gèng', meaning: 'more' });
    expect(enrichedGeng.hanzi).toBe('更');
    expect(enrichedGeng.pinyin).toBe('gèng');
  });

  it('synchronizes polyphone pinyinNum with preferred pinyin (便宜 -> pian2 yi5, 更 -> geng4)', async () => {
    const pianyi = getPreferredPolyphoneEntry('便宜');
    expect(pianyi?.pinyin).toBe('piányi');
    expect(pianyi?.pinyinNum).toBe('pian2 yi5');

    const geng = getPreferredPolyphoneEntry('更');
    expect(geng?.pinyin).toBe('gèng');
    expect(geng?.pinyinNum).toBe('geng4');

    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url) => {
        if (String(url).includes('hsk_lexicon.json')) {
          return {
            ok: true,
            headers: { get: () => 'application/json' },
            text: async () =>
              JSON.stringify({
                便宜: { pinyin: 'biànyí', pinyinNum: 'bian4 yi2', meaning: 'convenient' },
                更: { pinyin: 'gēng', pinyinNum: 'geng1', meaning: 'to change' }
              })
          };
        }
        return { ok: false, status: 404, headers: { get: () => 'text/plain' }, text: async () => 'Not Found' };
      };

      await loadStaticLinguisticData({ forceRefresh: true });
      const lexPianyi = getLexiconEntry('便宜');
      const lexGeng = getLexiconEntry('更');
      expect(lexPianyi?.pinyin).toBe('piányi');
      expect(lexPianyi?.pinyinNum).toBe('pian2 yi5');
      expect(lexGeng?.pinyin).toBe('gèng');
      expect(lexGeng?.pinyinNum).toBe('geng4');
    } finally {
      globalThis.fetch = originalFetch;
      resetLinguisticDataForTesting();
    }
  });

  it('converts simplified 汉语 to traditional 漢語', () => {
    expect(toTraditionalHanzi('汉语')).toBe('漢語');
  });
});

describe('HSK 2–4+ discourse grammar schema gating & diagnostic hints', () => {
  const hsk1BaseWords = [
    { hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
    { hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
    { hanzi: '他', pinyin: 'tā', meaning: 'he' },
    { hanzi: '她', pinyin: 'tā', meaning: 'she' },
    { hanzi: '是', pinyin: 'shì', meaning: 'to be' },
    { hanzi: '很', pinyin: 'hěn', meaning: 'very' },
    { hanzi: '不', pinyin: 'bù', meaning: 'not' },
    { hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
    { hanzi: '忙', pinyin: 'máng', meaning: 'busy' },
    { hanzi: '冷', pinyin: 'lěng', meaning: 'cold' },
    { hanzi: '热', pinyin: 'rè', meaning: 'hot' },
    { hanzi: '大', pinyin: 'dà', meaning: 'big' },
    { hanzi: '小', pinyin: 'xiǎo', meaning: 'small' },
    { hanzi: '贵', pinyin: 'guì', meaning: 'expensive' },
    { hanzi: '便宜', pinyin: 'piányi', meaning: 'cheap' },
    { hanzi: '好吃', pinyin: 'hǎochī', meaning: 'delicious' },
    { hanzi: '高兴', pinyin: 'gāoxìng', meaning: 'happy' },
    { hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
    { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
    { hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
    { hanzi: '学习', pinyin: 'xuéxí', meaning: 'to study' },
    { hanzi: '汉语', pinyin: 'hànyǔ', meaning: 'Chinese' },
    { hanzi: '中文', pinyin: 'zhōngwén', meaning: 'Chinese' },
    { hanzi: '吃', pinyin: 'chī', meaning: 'to eat' },
    { hanzi: '喝', pinyin: 'hē', meaning: 'to drink' },
    { hanzi: '茶', pinyin: 'chá', meaning: 'tea' },
    { hanzi: '水', pinyin: 'shuǐ', meaning: 'water' },
    { hanzi: '米饭', pinyin: 'mǐfàn', meaning: 'rice' },
    { hanzi: '看', pinyin: 'kàn', meaning: 'to read/watch' },
    { hanzi: '书', pinyin: 'shū', meaning: 'book' },
    { hanzi: '去', pinyin: 'qù', meaning: 'to go' },
    { hanzi: '学校', pinyin: 'xuéxiào', meaning: 'school' },
    { hanzi: '能', pinyin: 'néng', meaning: 'can' },
    { hanzi: '喜欢', pinyin: 'xǐhuan', meaning: 'to like' },
    { hanzi: '天气', pinyin: 'tiānqì', meaning: 'weather' },
    { hanzi: '今天', pinyin: 'jīntiān', meaning: 'today' }
  ].map((w) => enrichWordEntry(w));

  it('keeps zhiyou_cai, jinguan_danshi, and ji_you_parallel locked on HSK 1-only vocabulary and unlocks them once their connectors are studied', () => {
    const hsk1ActiveIds = new Set(getActiveGrammarSchemas(hsk1BaseWords).map((s) => s.id));
    expect(hsk1ActiveIds.has('zhiyou_cai')).toBe(false);
    expect(hsk1ActiveIds.has('jinguan_danshi')).toBe(false);
    expect(hsk1ActiveIds.has('ji_you_parallel')).toBe(false);
    expect(generateSentenceForWord(null, hsk1BaseWords, { schemaId: 'zhiyou_cai' })).toBeNull();
    expect(generateSentenceForWord(null, hsk1BaseWords, { schemaId: 'jinguan_danshi' })).toBeNull();
    expect(generateSentenceForWord(null, hsk1BaseWords, { schemaId: 'ji_you_parallel' })).toBeNull();

    const hsk4Connectors = [
      { hanzi: '只有', pinyin: 'zhǐyǒu', meaning: 'only if' },
      { hanzi: '才', pinyin: 'cái', meaning: 'only then' },
      { hanzi: '尽管', pinyin: 'jǐnguǎn', meaning: 'even though' },
      { hanzi: '但是', pinyin: 'dànshì', meaning: 'but' },
      { hanzi: '既', pinyin: 'jì', meaning: 'both' },
      { hanzi: '又', pinyin: 'yòu', meaning: 'and also' }
    ].map((w) => enrichWordEntry(w));

    const expandedPool = [...hsk1BaseWords, ...hsk4Connectors];
    const expandedActiveIds = new Set(getActiveGrammarSchemas(expandedPool).map((s) => s.id));
    expect(expandedActiveIds.has('zhiyou_cai')).toBe(true);
    expect(expandedActiveIds.has('jinguan_danshi')).toBe(true);
    expect(expandedActiveIds.has('ji_you_parallel')).toBe(true);

    const sZhiyou = generateSentenceForWord(null, expandedPool, { schemaId: 'zhiyou_cai' });
    const sJinguan = generateSentenceForWord(null, expandedPool, { schemaId: 'jinguan_danshi' });
    const sJiYou = generateSentenceForWord(null, expandedPool, { schemaId: 'ji_you_parallel' });
    expect(sZhiyou?.hanzi).toContain('只有');
    expect(sZhiyou?.hanzi).toContain('才');
    expect(sJinguan?.hanzi).toContain('尽管');
    expect(sJinguan?.hanzi).toContain('但是');
    expect(sJiYou?.hanzi).toContain('既');
    expect(sJiYou?.hanzi).toContain('又');
  });

  it('emits targeted diagnostic hints for 只有…才 vs 只要…就 and 尽管…但是 vs 因为…所以', () => {
    const zhiyouItem = {
      schemaId: 'zhiyou_cai',
      hanzi: '只有学习汉语，才能去学校。',
      pinyin: 'zhǐyǒu xuéxí hànyǔ, cái néng qù xuéxiào.',
      english: 'Only if you study Chinese can you go to school.'
    };
    const res1 = gradeMandarinProduction('只要学习汉语就能去学校', zhiyouItem, { inputMode: 'hanzi' });
    expect(res1.isCorrect).toBe(false);
    expect(res1.errorCategory).toBe('particle_confusion');
    expect(res1.diagnostic).toContain('只有');

    const jinguanItem = {
      schemaId: 'jinguan_danshi',
      hanzi: '尽管今天很冷，但是我很高兴。',
      pinyin: 'jǐnguǎn jīntiān hěn lěng, dànshì wǒ hěn gāoxìng.',
      english: 'Even though today is very cold, I am very happy.'
    };
    const res2 = gradeMandarinProduction('因为今天很冷所以我很高兴', jinguanItem, { inputMode: 'hanzi' });
    expect(res2.isCorrect).toBe(false);
    expect(res2.errorCategory).toBe('particle_confusion');
    expect(res2.diagnostic).toContain('尽管');
  });
});

describe('generateParagraphClozeItem gradual scaling & strict i+0 gating', () => {
  const buildWordPool = (entries) => entries.map((w) => enrichWordEntry(w));

  const small11Words = buildWordPool([
    { hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
    { hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
    { hanzi: '他', pinyin: 'tā', meaning: 'he' },
    { hanzi: '是', pinyin: 'shì', meaning: 'to be' },
    { hanzi: '很', pinyin: 'hěn', meaning: 'very' },
    { hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
    { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
    { hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
    { hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
    { hanzi: '不', pinyin: 'bù', meaning: 'not' },
    { hanzi: '忙', pinyin: 'máng', meaning: 'busy' }
  ]);

  const tier1Words15 = buildWordPool([
    { hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
    { hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
    { hanzi: '他', pinyin: 'tā', meaning: 'he' },
    { hanzi: '她', pinyin: 'tā', meaning: 'she' },
    { hanzi: '是', pinyin: 'shì', meaning: 'to be' },
    { hanzi: '很', pinyin: 'hěn', meaning: 'very' },
    { hanzi: '不', pinyin: 'bù', meaning: 'not' },
    { hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
    { hanzi: '忙', pinyin: 'máng', meaning: 'busy' },
    { hanzi: '高兴', pinyin: 'gāoxìng', meaning: 'happy' },
    { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
    { hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
    { hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
    { hanzi: '喝', pinyin: 'hē', meaning: 'to drink' },
    { hanzi: '茶', pinyin: 'chá', meaning: 'tea' }
  ]);

  const large85Words = buildWordPool([
    { hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
    { hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
    { hanzi: '他', pinyin: 'tā', meaning: 'he' },
    { hanzi: '她', pinyin: 'tā', meaning: 'she' },
    { hanzi: '我们', pinyin: 'wǒmen', meaning: 'we' },
    { hanzi: '他们', pinyin: 'tāmen', meaning: 'they' },
    { hanzi: '是', pinyin: 'shì', meaning: 'to be' },
    { hanzi: '有', pinyin: 'yǒu', meaning: 'to have' },
    { hanzi: '没有', pinyin: 'méiyǒu', meaning: 'not have' },
    { hanzi: '没', pinyin: 'méi', meaning: 'not' },
    { hanzi: '不', pinyin: 'bù', meaning: 'not' },
    { hanzi: '很', pinyin: 'hěn', meaning: 'very' },
    { hanzi: '太', pinyin: 'tài', meaning: 'too' },
    { hanzi: '都', pinyin: 'dōu', meaning: 'all' },
    { hanzi: '也', pinyin: 'yě', meaning: 'also' },
    { hanzi: '在', pinyin: 'zài', meaning: 'at/in' },
    { hanzi: '了', pinyin: 'le', meaning: 'completed' },
    { hanzi: '的', pinyin: 'de', meaning: 'possessive' },
    { hanzi: '得', pinyin: 'de', meaning: 'complement' },
    { hanzi: '吗', pinyin: 'ma', meaning: 'question' },
    { hanzi: '吧', pinyin: 'ba', meaning: 'suggestion' },
    { hanzi: '呢', pinyin: 'ne', meaning: 'and ...?' },
    { hanzi: '个', pinyin: 'gè', meaning: 'classifier' },
    { hanzi: '本', pinyin: 'běn', meaning: 'classifier for books' },
    { hanzi: '杯', pinyin: 'bēi', meaning: 'cup' },
    { hanzi: '一', pinyin: 'yī', meaning: 'one' },
    { hanzi: '两', pinyin: 'liǎng', meaning: 'two' },
    { hanzi: '三', pinyin: 'sān', meaning: 'three' },
    { hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
    { hanzi: '忙', pinyin: 'máng', meaning: 'busy' },
    { hanzi: '累', pinyin: 'lèi', meaning: 'tired' },
    { hanzi: '冷', pinyin: 'lěng', meaning: 'cold' },
    { hanzi: '热', pinyin: 'rè', meaning: 'hot' },
    { hanzi: '大', pinyin: 'dà', meaning: 'big' },
    { hanzi: '小', pinyin: 'xiǎo', meaning: 'small' },
    { hanzi: '高', pinyin: 'gāo', meaning: 'tall' },
    { hanzi: '矮', pinyin: 'ǎi', meaning: 'short' },
    { hanzi: '贵', pinyin: 'guì', meaning: 'expensive' },
    { hanzi: '便宜', pinyin: 'piányi', meaning: 'cheap' },
    { hanzi: '好吃', pinyin: 'hǎochī', meaning: 'delicious' },
    { hanzi: '高兴', pinyin: 'gāoxìng', meaning: 'happy' },
    { hanzi: '快乐', pinyin: 'kuàilè', meaning: 'joyful' },
    { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
    { hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' },
    { hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
    { hanzi: '同学', pinyin: 'tóngxué', meaning: 'classmate' },
    { hanzi: '爸爸', pinyin: 'bàba', meaning: 'dad' },
    { hanzi: '妈妈', pinyin: 'māma', meaning: 'mom' },
    { hanzi: '学校', pinyin: 'xuéxiào', meaning: 'school' },
    { hanzi: '家', pinyin: 'jiā', meaning: 'home' },
    { hanzi: '医院', pinyin: 'yīyuàn', meaning: 'hospital' },
    { hanzi: '饭店', pinyin: 'fàndiàn', meaning: 'restaurant' },
    { hanzi: '商店', pinyin: 'shāngdiàn', meaning: 'shop' },
    { hanzi: '今天', pinyin: 'jīntiān', meaning: 'today' },
    { hanzi: '昨天', pinyin: 'zuótiān', meaning: 'yesterday' },
    { hanzi: '明天', pinyin: 'míngtiān', meaning: 'tomorrow' },
    { hanzi: '天气', pinyin: 'tiānqì', meaning: 'weather' },
    { hanzi: '汉语', pinyin: 'hànyǔ', meaning: 'Chinese' },
    { hanzi: '中文', pinyin: 'zhōngwén', meaning: 'Chinese' },
    { hanzi: '书', pinyin: 'shū', meaning: 'book' },
    { hanzi: '茶', pinyin: 'chá', meaning: 'tea' },
    { hanzi: '水', pinyin: 'shuǐ', meaning: 'water' },
    { hanzi: '米饭', pinyin: 'mǐfàn', meaning: 'rice' },
    { hanzi: '苹果', pinyin: 'píngguǒ', meaning: 'apple' },
    { hanzi: '咖啡', pinyin: 'kāfēi', meaning: 'coffee' },
    { hanzi: '吃', pinyin: 'chī', meaning: 'to eat' },
    { hanzi: '喝', pinyin: 'hē', meaning: 'to drink' },
    { hanzi: '看', pinyin: 'kàn', meaning: 'to read/watch' },
    { hanzi: '买', pinyin: 'mǎi', meaning: 'to buy' },
    { hanzi: '去', pinyin: 'qù', meaning: 'to go' },
    { hanzi: '说', pinyin: 'shuō', meaning: 'to speak' },
    { hanzi: '写', pinyin: 'xiě', meaning: 'to write' },
    { hanzi: '学习', pinyin: 'xuéxí', meaning: 'to study' },
    { hanzi: '工作', pinyin: 'gōngzuò', meaning: 'to work' },
    { hanzi: '喜欢', pinyin: 'xǐhuan', meaning: 'to like' },
    { hanzi: '想', pinyin: 'xiǎng', meaning: 'to want' },
    { hanzi: '能', pinyin: 'néng', meaning: 'can' },
    { hanzi: '会', pinyin: 'huì', meaning: 'know how to' },
    { hanzi: '因为', pinyin: 'yīnwèi', meaning: 'because' },
    { hanzi: '所以', pinyin: 'suǒyǐ', meaning: 'so' },
    { hanzi: '虽然', pinyin: 'suīrán', meaning: 'although' },
    { hanzi: '但是', pinyin: 'dànshì', meaning: 'but' },
    { hanzi: '只有', pinyin: 'zhǐyǒu', meaning: 'only if' },
    { hanzi: '才', pinyin: 'cái', meaning: 'only then' },
    { hanzi: '只要', pinyin: 'zhǐyào', meaning: 'as long as' },
    { hanzi: '就', pinyin: 'jiù', meaning: 'then' },
    { hanzi: '既', pinyin: 'jì', meaning: 'both' },
    { hanzi: '又', pinyin: 'yòu', meaning: 'and also' },
    { hanzi: '尽管', pinyin: 'jǐnguǎn', meaning: 'even though' },
    { hanzi: '不仅', pinyin: 'bùjǐn', meaning: 'not only' },
    { hanzi: '而且', pinyin: 'érqiě', meaning: 'moreover' },
    { hanzi: '越', pinyin: 'yuè', meaning: 'more and more' }
  ]);

  it('returns null when studied words count is below 12', () => {
    expect(small11Words.length).toBe(11);
    expect(generateParagraphClozeItem(small11Words)).toBeNull();
  });

  it('produces 2 blanks for 15 studied words and never leaks unstudied tokens into blanks or wordBank', () => {
    expect(tier1Words15.length).toBe(15);
    const studiedSet = new Set(tier1Words15.map((w) => w.hanzi));
    const item = generateParagraphClozeItem(tier1Words15);
    expect(item).not.toBeNull();
    expect(item.blanks.length).toBe(2);
    expect(item.sentences.length).toBeGreaterThanOrEqual(2);
    item.blanks.forEach((b) => {
      expect(studiedSet.has(b.answerHanzi)).toBe(true);
    });
    item.wordBank.forEach((tile) => {
      expect(studiedSet.has(tile.hanzi)).toBe(true);
    });
    item.sentences.forEach((s) => {
      expect(s.tokens.map((t) => t.hanzi).join('')).toBe(s.hanzi);
    });
  });

  it('scales up to 3–4 blanks for 80+ studied words and keeps all blanks and wordBank items strictly studied', () => {
    expect(large85Words.length).toBeGreaterThanOrEqual(80);
    const studiedSet = new Set(large85Words.map((w) => w.hanzi));
    const item = generateParagraphClozeItem(large85Words);
    expect(item).not.toBeNull();
    expect(item.blanks.length).toBeGreaterThanOrEqual(3);
    expect(item.blanks.length).toBeLessThanOrEqual(4);
    expect(item.tierLabel).toContain('4 Discourse Blanks');
    item.blanks.forEach((b) => {
      expect(studiedSet.has(b.answerHanzi)).toBe(true);
    });
    item.wordBank.forEach((tile) => {
      expect(studiedSet.has(tile.hanzi)).toBe(true);
    });
    item.sentences.forEach((s) => {
      expect(s.tokens.map((t) => t.hanzi).join('')).toBe(s.hanzi);
    });
  });

  it('is deterministic when given an explicit seed and includes cause_yinwei_suoyi / concession_suiran_danshi discourse sentences', () => {
    const first = generateParagraphClozeItem(large85Words, { seed: 42 });
    const second = generateParagraphClozeItem(large85Words, { seed: 42 });
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first.sentences.map((s) => s.hanzi)).toEqual(second.sentences.map((s) => s.hanzi));
    expect(first.blanks.map((b) => b.answerHanzi)).toEqual(second.blanks.map((b) => b.answerHanzi));
    expect(first.wordBank.map((t) => t.hanzi)).toEqual(second.wordBank.map((t) => t.hanzi));

    // Verify cause_yinwei_suoyi (因为…所以) and concession_suiran_danshi (虽然…但是) are actively generated
    let sawYinweiSuoyi = false;
    let sawSuiranDanshi = false;
    for (let seed = 1; seed <= 25; seed++) {
      const passage = generateParagraphClozeItem(large85Words, { seed });
      (passage?.sentences || []).forEach((s) => {
        const h = String(s?.hanzi || '');
        if (h.includes('因为') && h.includes('所以')) sawYinweiSuoyi = true;
        if (h.includes('虽然') && h.includes('但是')) sawSuiranDanshi = true;
      });
      if (sawYinweiSuoyi && sawSuiranDanshi) break;
    }
    expect(sawYinweiSuoyi).toBe(true);
    expect(sawSuiranDanshi).toBe(true);
  });
});

describe('strict i+0 distractor gating (corpus translation & particle contrast)', () => {
  it('minedSentenceToTranslationItem never leaks unstudied distractor tokens', () => {
    const studiedPool = [
      { hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
      { hanzi: '喝', pinyin: 'hē', meaning: 'to drink' },
      { hanzi: '茶', pinyin: 'chá', meaning: 'tea' },
      { hanzi: '不', pinyin: 'bù', meaning: 'not' },
      { hanzi: '很', pinyin: 'hěn', meaning: 'very' }
    ].map((w) => enrichWordEntry(w));
    const studiedSet = new Set(studiedPool.map((w) => w.hanzi));

    const minedSentence = {
      id: 'c_test_1',
      hanzi: '我喝茶。',
      pinyin: 'wǒ hē chá.',
      english: 'I drink tea.',
      tokens: ['我', '喝', '茶'],
      inputLevel: 'i+0'
    };

    const item = minedSentenceToTranslationItem(minedSentence, studiedPool);
    expect(item).not.toBeNull();
    expect(Array.isArray(item.distractorTokens)).toBe(true);
    item.distractorTokens.forEach((tok) => {
      expect(studiedSet.has(tok)).toBe(true);
    });
    expect(item.distractorTokens).not.toContain('没');
    expect(item.distractorTokens).not.toContain('了');
    expect(item.distractorTokens).not.toContain('在');
  });

  it('buildParticleContrastLabItem never leaks unstudied distractors and requires >= 2 studied distractors', () => {
    const sentenceItem = {
      schemaId: 'state_complement_de',
      hanzi: '他说得很好。',
      pinyin: 'tā shuō de hěn hǎo.',
      english: 'He speaks very well.',
      tokens: [
        { hanzi: '他', pinyin: 'tā', role: 'subject' },
        { hanzi: '说', pinyin: 'shuō', role: 'verb' },
        { hanzi: '得', pinyin: 'de', role: 'particle' },
        { hanzi: '很', pinyin: 'hěn', role: 'adverb' },
        { hanzi: '好', pinyin: 'hǎo', role: 'adjective' }
      ]
    };

    // Only 1 studied distractor ('的') -> must return null instead of leaking unstudied '地'/'了'
    const narrowPool = [
      { hanzi: '他', pinyin: 'tā', meaning: 'he' },
      { hanzi: '说', pinyin: 'shuō', meaning: 'to speak' },
      { hanzi: '得', pinyin: 'de', meaning: 'complement particle' },
      { hanzi: '很', pinyin: 'hěn', meaning: 'very' },
      { hanzi: '好', pinyin: 'hǎo', meaning: 'good' },
      { hanzi: '的', pinyin: 'de', meaning: 'possessive particle' }
    ].map((w) => enrichWordEntry(w));
    expect(buildParticleContrastLabItem(sentenceItem, narrowPool)).toBeNull();

    // Add second studied distractor ('地') -> succeeds with strictly studied options
    const expandedPool = [
      ...narrowPool,
      enrichWordEntry({ hanzi: '地', pinyin: 'de', meaning: 'adverbial particle' })
    ];
    const studiedSet = new Set(expandedPool.map((w) => w.hanzi));
    const labItem = buildParticleContrastLabItem(sentenceItem, expandedPool);
    expect(labItem).not.toBeNull();
    expect(labItem.options.length).toBeGreaterThanOrEqual(3);
    labItem.options.forEach((opt) => {
      expect(studiedSet.has(opt.hanzi)).toBe(true);
    });
  });
});

describe('standalone hsk_dialogues.json loader & graceful 404 handling', () => {
  afterEach(() => {
    resetLinguisticDataForTesting();
  });
  it('normalizes both wrapped { version, dialoguesByLesson } and flat { [lessonId]: [...] } formats', () => {
    const wrapped = normalizeDialoguesPayload({
      version: '1.0',
      dialoguesByLesson: {
        hsk1_l1: [{ title: 'Greetings', turns: [{ speaker: 'A', hanzi: '你好！' }] }]
      }
    });
    expect(wrapped.version).toBe('1.0');
    expect(wrapped.dialoguesByLesson.hsk1_l1).toHaveLength(1);

    const flat = normalizeDialoguesPayload({
      version: '1.1',
      hsk2_l3: [{ type: 'essay', title: 'My Day', paragraphs: [{ hanzi: '我今天很忙。' }] }]
    });
    expect(flat.dialoguesByLesson.hsk2_l3).toHaveLength(1);
    expect(flat.dialoguesByLesson.version).toBeUndefined();
  });

  it('loads hsk_dialogues.json in parallel and handles 404 gracefully without blocking other datasets', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url) => {
        const href = String(url);
        if (href.includes('hsk_lexicon.json')) {
          return {
            ok: true,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({ 你好: { pinyin: 'nǐhǎo', meaning: 'hello' } })
          };
        }
        if (href.includes('hsk_dialogues.json')) {
          return {
            ok: true,
            headers: { get: () => 'application/json' },
            text: async () =>
              JSON.stringify({
                version: '1.0',
                dialoguesByLesson: {
                  lesson_demo_1: [
                    {
                      title: 'At the Cafe',
                      turns: [
                        { speaker: 'A', hanzi: '你喝茶还是喝水？', pinyin: 'nǐ hē chá háishi hē shuǐ?', english: 'Tea or water?' }
                      ]
                    }
                  ]
                }
              })
          };
        }
        return { ok: false, status: 404, headers: { get: () => 'text/plain' }, text: async () => 'Not Found' };
      };

      const status = await loadStaticLinguisticData({ forceRefresh: true });
      expect(status.lexiconCount).toBeGreaterThanOrEqual(1);
      expect(status.dialoguesLessonCount).toBe(1);
      expect(getLessonDialogues('lesson_demo_1')).toHaveLength(1);
      expect(getLessonDialogues('missing_lesson_id')).toEqual([]);

      // Simulate 404 for hsk_dialogues.json while lexicon still loads cleanly
      globalThis.fetch = async (url) => {
        const href = String(url);
        if (href.includes('hsk_lexicon.json')) {
          return {
            ok: true,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({ 茶: { pinyin: 'chá', meaning: 'tea' } })
          };
        }
        return { ok: false, status: 404, headers: { get: () => 'text/plain' }, text: async () => 'Not Found' };
      };

      const statusAfter404 = await loadStaticLinguisticData({ forceRefresh: true });
      expect(statusAfter404.loaded).toBe(true);
      expect(statusAfter404.lexiconCount).toBeGreaterThanOrEqual(1);
      expect(getLinguisticDataStatus().dialoguesLessonCount).toBeGreaterThanOrEqual(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('active-lesson focusWords balance & Paragraph Cloze blank rotation', () => {
  it('surfaces standard and niche active-lesson words alongside core words in scoreCandidateWord and generateGenerativeBatch', () => {
    const coreFocused = {
      ...enrichWordEntry({ hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' }),
      priorityWeight: 1.5,
      priorityTier: 'core'
    };
    const standardFocused = {
      ...enrichWordEntry({ hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' }),
      priorityWeight: 1.0,
      priorityTier: 'standard'
    };
    const nicheFocused = {
      ...enrichWordEntry({ hanzi: '苹果', pinyin: 'píngguǒ', meaning: 'apple' }),
      priorityWeight: 0.35,
      priorityTier: 'niche'
    };
    const unfocusedCore = {
      ...enrichWordEntry({ hanzi: '学生', pinyin: 'xuésheng', meaning: 'student' }),
      priorityWeight: 1.5,
      priorityTier: 'core'
    };

    const focusSet = new Set([coreFocused.hanzi, standardFocused.hanzi, nicheFocused.hanzi]);

    let standardBeatsUnfocusedCore = 0;
    let nicheBeatsUnfocusedCore = 0;
    let standardBeatsFocusedCore = 0;
    let nicheBeatsFocusedCore = 0;
    for (let i = 0; i < 120; i++) {
      const sCoreF = scoreCandidateWord(coreFocused, { focusSet });
      const sStdF = scoreCandidateWord(standardFocused, { focusSet });
      const sNicheF = scoreCandidateWord(nicheFocused, { focusSet });
      const sCoreU = scoreCandidateWord(unfocusedCore, { focusSet });
      if (sStdF > sCoreU) standardBeatsUnfocusedCore++;
      if (sNicheF > sCoreU) nicheBeatsUnfocusedCore++;
      if (sStdF > sCoreF) standardBeatsFocusedCore++;
      if (sNicheF > sCoreF) nicheBeatsFocusedCore++;
    }

    // Active-lesson standard/niche words should regularly outrank unfocused core words
    expect(standardBeatsUnfocusedCore).toBeGreaterThan(70);
    expect(nicheBeatsUnfocusedCore).toBeGreaterThan(55);
    // Within the active lesson, standard & niche words must also surface alongside core words (not 0%)
    expect(standardBeatsFocusedCore).toBeGreaterThan(25);
    expect(nicheBeatsFocusedCore).toBeGreaterThan(10);

    // End-to-end generative batch check with core + standard + niche words in active lesson
    const studiedPool = [
      { hanzi: '我', pinyin: 'wǒ', meaning: 'I', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '你', pinyin: 'nǐ', meaning: 'you', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '他', pinyin: 'tā', meaning: 'he', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '是', pinyin: 'shì', meaning: 'to be', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '很', pinyin: 'hěn', meaning: 'very', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '吃', pinyin: 'chī', meaning: 'to eat', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '喝', pinyin: 'hē', meaning: 'to drink', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '买', pinyin: 'mǎi', meaning: 'to buy', priorityWeight: 1.0, priorityTier: 'standard' },
      { hanzi: '看', pinyin: 'kàn', meaning: 'to read/watch', priorityWeight: 1.0, priorityTier: 'standard' },
      { hanzi: '茶', pinyin: 'chá', meaning: 'tea', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '水', pinyin: 'shuǐ', meaning: 'water', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '米饭', pinyin: 'mǐfàn', meaning: 'rice', priorityWeight: 1.0, priorityTier: 'standard' },
      { hanzi: '苹果', pinyin: 'píngguǒ', meaning: 'apple', priorityWeight: 0.35, priorityTier: 'niche' },
      { hanzi: '咖啡', pinyin: 'kāfēi', meaning: 'coffee', priorityWeight: 0.35, priorityTier: 'niche' },
      { hanzi: '书', pinyin: 'shū', meaning: 'book', priorityWeight: 1.0, priorityTier: 'standard' },
      { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend', priorityWeight: 1.0, priorityTier: 'standard' },
      { hanzi: '学生', pinyin: 'xuésheng', meaning: 'student', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '好', pinyin: 'hǎo', meaning: 'good', priorityWeight: 1.5, priorityTier: 'core' },
      { hanzi: '贵', pinyin: 'guì', meaning: 'expensive', priorityWeight: 0.35, priorityTier: 'niche' },
      { hanzi: '便宜', pinyin: 'piányi', meaning: 'cheap', priorityWeight: 0.35, priorityTier: 'niche' }
    ].map((w) => ({
      ...enrichWordEntry(w),
      priorityWeight: w.priorityWeight,
      priorityTier: w.priorityTier
    }));

    const activeFocusWords = studiedPool.filter((w) =>
      ['老师', '朋友', '买', '米饭', '苹果', '咖啡', '贵', '便宜'].includes(w.hanzi)
    );
    const nonCoreFocusHanzi = new Set(['朋友', '买', '米饭', '苹果', '咖啡', '贵', '便宜']);

    let generatedTotal = 0;
    let sentencesWithNonCoreActive = 0;
    for (let round = 0; round < 4; round++) {
      const batch = generateGenerativeBatch(studiedPool, {
        count: 6,
        focusWords: activeFocusWords,
        mode: 'translation_prod'
      });
      batch.forEach((item) => {
        generatedTotal++;
        const tokHanzi = (item.tokens || []).map((t) => t.hanzi);
        if (tokHanzi.some((h) => nonCoreFocusHanzi.has(h))) {
          sentencesWithNonCoreActive++;
        }
      });
    }

    expect(generatedTotal).toBeGreaterThanOrEqual(8);
    expect(sentencesWithNonCoreActive).toBeGreaterThan(0);
  });

  it('rotates selected blanks in generateParagraphClozeItem across different seeds and excludeBlankHanziSet', () => {
    const dialoguePool = [
      { hanzi: '我', pinyin: 'wǒ', meaning: 'I' },
      { hanzi: '你', pinyin: 'nǐ', meaning: 'you' },
      { hanzi: '今天', pinyin: 'jīntiān', meaning: 'today' },
      { hanzi: '明天', pinyin: 'míngtiān', meaning: 'tomorrow' },
      { hanzi: '去', pinyin: 'qù', meaning: 'to go' },
      { hanzi: '学校', pinyin: 'xuéxiào', meaning: 'school' },
      { hanzi: '学习', pinyin: 'xuéxí', meaning: 'to study' },
      { hanzi: '汉语', pinyin: 'hànyǔ', meaning: 'Chinese' },
      { hanzi: '喝', pinyin: 'hē', meaning: 'to drink' },
      { hanzi: '茶', pinyin: 'chá', meaning: 'tea' },
      { hanzi: '买', pinyin: 'mǎi', meaning: 'to buy' },
      { hanzi: '苹果', pinyin: 'píngguǒ', meaning: 'apple' },
      { hanzi: '朋友', pinyin: 'péngyou', meaning: 'friend' },
      { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'teacher' },
      { hanzi: '很', pinyin: 'hěn', meaning: 'very' },
      { hanzi: '高兴', pinyin: 'gāoxìng', meaning: 'happy' }
    ].map((w) => enrichWordEntry(w));

    const customSentences = [
      { hanzi: '今天我去学校学习汉语。', pinyin: 'jīntiān wǒ qù xuéxiào xuéxí hànyǔ.', english: 'Today I go to school to study Chinese.' },
      { hanzi: '老师和朋友都很高兴。', pinyin: 'lǎoshī hé péngyou dōu hěn gāoxìng.', english: 'The teacher and friends are all very happy.' },
      { hanzi: '明天我去买苹果喝茶。', pinyin: 'míngtiān wǒ qù mǎi píngguǒ hē chá.', english: 'Tomorrow I will go buy apples and drink tea.' }
    ];

    const distinctBlankSignatures = new Set();
    let firstItem = null;
    for (let seed = 0; seed < 8; seed++) {
      const item = generateParagraphClozeItem(dialoguePool, {
        customSentences,
        seed
      });
      expect(item).not.toBeNull();
      if (seed === 0) firstItem = item;
      const sig = item.blanks.map((b) => `${b.sentenceIdx}:${b.tokenIdx}:${b.answerHanzi}`).join('|');
      distinctBlankSignatures.add(sig);
    }

    // Multiple seeds on the same dialogue must produce varied blank positions/words
    expect(distinctBlankSignatures.size).toBeGreaterThanOrEqual(2);

    // Passing excludeBlankHanziSet from seed 0 should shift away from those exact blanks
    const prevBlanks = new Set(firstItem.blanks.map((b) => b.answerHanzi));
    const rotated = generateParagraphClozeItem(dialoguePool, {
      customSentences,
      seed: 1,
      excludeBlankHanziSet: prevBlanks
    });
    expect(rotated).not.toBeNull();
    const firstSig = firstItem.blanks.map((b) => b.answerHanzi).sort().join(',');
    const rotatedSig = rotated.blanks.map((b) => b.answerHanzi).sort().join(',');
    expect(rotatedSig).not.toBe(firstSig);
  });
});



