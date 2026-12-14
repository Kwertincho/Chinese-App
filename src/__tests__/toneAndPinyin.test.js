import { describe, it, expect } from 'vitest';
import {
  segmentMandarinPinyin,
  deriveWordTonePattern,
  buildToneSandhiOptions,
  parsePinyinToBaseAndToneList,
  isPhonologicallyEquivalentPinyin,
  validateDictationInput,
  buildToneChoiceOptions,
  computeSpeechSimilarity,
  extractDisyllabicTonePairWords
} from '../utils/mandarinHelpers.js';
import { resolveSyllableToneHanzi } from '../data/pinyinToneHanziMap.ts';

describe('deriveWordTonePattern & tone sandhi rules', () => {
  it('applies 3+3 tone sandhi to 你好 (nǐ hǎo -> spoken [2, 3])', () => {
    const pattern = deriveWordTonePattern({
      hanzi: '你好',
      pinyin: 'nǐ hǎo',
      pinyinNum: 'ni3 hao3'
    });
    expect(pattern.citationTones).toEqual([3, 3]);
    expect(pattern.spokenTones).toEqual([2, 3]);
    expect(pattern.isSandhi).toBe(true);
  });

  it('preserves neutral 不 before Tone 4 in 对不起, 是不是, and 看不见', () => {
    const duibuqi = deriveWordTonePattern({
      hanzi: '对不起',
      pinyin: 'duìbuqǐ',
      pinyinNum: 'dui4bu5qi3'
    });
    expect(duibuqi.tones).toEqual([4, 5, 3]);
    expect(duibuqi.spokenTones).toEqual([4, 5, 3]);
    expect(duibuqi.isSandhi).toBe(false);

    const shibushi = deriveWordTonePattern({
      hanzi: '是不是',
      pinyin: 'shìbushì',
      pinyinNum: 'shi4bu5shi4'
    });
    expect(shibushi.tones).toEqual([4, 5, 4]);
    expect(shibushi.spokenTones).toEqual([4, 5, 4]);
    expect(shibushi.isSandhi).toBe(false);

    const kanbujian = deriveWordTonePattern({
      hanzi: '看不见',
      pinyin: 'kànbujiàn',
      pinyinNum: 'kan4bu5jian4'
    });
    expect(kanbujian.tones).toEqual([4, 5, 4]);
    expect(kanbujian.spokenTones).toEqual([4, 5, 4]);
    expect(kanbujian.isSandhi).toBe(false);
  });

  it('applies 不 sandhi before Tone 4 (不是) and handles pre-sandhied 不但 without duplicate options', () => {
    const bushi = deriveWordTonePattern({
      hanzi: '不是',
      pinyin: 'bùshì',
      pinyinNum: 'bu4shi4'
    });
    expect(bushi.citationTones).toEqual([4, 4]);
    expect(bushi.spokenTones).toEqual([2, 4]);
    expect(bushi.isSandhi).toBe(true);

    const budanWord = {
      hanzi: '不但',
      pinyin: 'búdàn',
      pinyinNum: 'bu2dan4',
      meaning: 'not only'
    };
    const budan = deriveWordTonePattern(budanWord);
    expect(budan.citationTones).toEqual([4, 4]);
    expect(budan.spokenTones).toEqual([2, 4]);
    expect(budan.isSandhi).toBe(true);

    const opts = buildToneSandhiOptions(budanWord, 0);
    const labels = opts.choices.map((o) => o.label);
    // All labels strictly unique and no bare spoken-tone duplicate ("2nd + 4th")
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).not.toContain('2nd + 4th');
    expect(labels).toContain('4th + 4th');
  });

  it('applies 一 sandhi (一样 -> [2, 4], 一天 -> [4, 1]) and exempts 第一, 一月, 一号', () => {
    const yiyang = deriveWordTonePattern({
      hanzi: '一样',
      pinyin: 'yīyàng',
      pinyinNum: 'yi1yang4'
    });
    expect(yiyang.citationTones).toEqual([1, 4]);
    expect(yiyang.spokenTones).toEqual([2, 4]);
    expect(yiyang.isSandhi).toBe(true);

    const yitian = deriveWordTonePattern({
      hanzi: '一天',
      pinyin: 'yītiān',
      pinyinNum: 'yi1tian1'
    });
    expect(yitian.citationTones).toEqual([1, 1]);
    expect(yitian.spokenTones).toEqual([4, 1]);
    expect(yitian.isSandhi).toBe(true);

    const diyi = deriveWordTonePattern({
      hanzi: '第一',
      pinyin: 'dìyī',
      pinyinNum: 'di4yi1'
    });
    expect(diyi.spokenTones).toEqual([4, 1]);
    expect(diyi.isSandhi).toBe(false);

    const yiyue = deriveWordTonePattern({
      hanzi: '一月',
      pinyin: 'yīyuè',
      pinyinNum: 'yi1yue4'
    });
    expect(yiyue.spokenTones).toEqual([1, 4]);
    expect(yiyue.isSandhi).toBe(false);

    const yihao = deriveWordTonePattern({
      hanzi: '一号',
      pinyin: 'yīhào',
      pinyinNum: 'yi1hao4'
    });
    expect(yihao.spokenTones).toEqual([1, 4]);
    expect(yihao.isSandhi).toBe(false);
  });

  it('collapses spaced erhua ("yi1 dian3 r5") for 一点儿 into 2 syllables', () => {
    const segs = segmentMandarinPinyin('yi1 dian3 r5');
    expect(segs).toHaveLength(2);

    const pattern = deriveWordTonePattern({
      hanzi: '一点儿',
      pinyin: 'yi1 dian3 r5',
      pinyinNum: 'yi1 dian3 r5'
    });
    expect(pattern.tones).toEqual([1, 3]);
    expect(pattern.spokenTones).toEqual([4, 3]);
    expect(pattern.isSandhi).toBe(true);
  });

  it('strips alphanumeric prefixes (3D打印机, AI眼镜, T恤) without shifting CJK tones', () => {
    const printer = deriveWordTonePattern({
      hanzi: '3D打印机',
      pinyin: '3D dǎyìnjī',
      pinyinNum: '3D da3yin4ji1'
    });
    expect(printer.tones).toEqual([3, 4, 1]);
    expect(printer.spokenTones).toEqual([3, 4, 1]);

    const glasses = deriveWordTonePattern({
      hanzi: 'AI眼镜',
      pinyin: 'AI yǎnjìng',
      pinyinNum: 'AI yan3jing4'
    });
    expect(glasses.tones).toEqual([3, 4]);
    expect(glasses.spokenTones).toEqual([3, 4]);

    const tshirt = deriveWordTonePattern({
      hanzi: 'T恤',
      pinyin: 'T xù',
      pinyinNum: 'T xu4'
    });
    expect(tshirt.tones).toEqual([4]);
    expect(tshirt.spokenTones).toEqual([4]);
  });

  it('parses mixed diacritic + numeric pinyinNum ("bùrú shuo1" -> [4, 2, 1])', () => {
    const pattern = deriveWordTonePattern({
      hanzi: '不如说',
      pinyin: '',
      pinyinNum: 'bùrú shuo1'
    });
    expect(pattern.tones).toEqual([4, 2, 1]);
    expect(pattern.spokenTones).toEqual([4, 2, 1]);
  });

  it('prioritizes display pinyin over discrepant pinyinNum (熟悉 shúxi vs shu2xi1 -> [2, 5])', () => {
    const pattern = deriveWordTonePattern({
      hanzi: '熟悉',
      pinyin: 'shúxi',
      pinyinNum: 'shu2xi1'
    });
    expect(pattern.tones).toEqual([2, 5]);
    expect(pattern.spokenTones).toEqual([2, 5]);
  });
});

describe('isPhonologicallyEquivalentPinyin & dictation validation', () => {
  it('rejects omitted tone on non-neutral final syllables (再见, 中国)', () => {
    const zaijianUser = parsePinyinToBaseAndToneList('zai4 jian');
    const zaijianTarget = parsePinyinToBaseAndToneList('zai4 jian4');
    expect(isPhonologicallyEquivalentPinyin(zaijianUser, zaijianTarget, ['再', '见'])).toBe(false);

    const zhongguoUser = parsePinyinToBaseAndToneList('zhong1 guo');
    const zhongguoTarget = parsePinyinToBaseAndToneList('zhong1 guo2');
    expect(isPhonologicallyEquivalentPinyin(zhongguoUser, zhongguoTarget, ['中', '国'])).toBe(false);

    const zaijianCheck = validateDictationInput(
      'zai4 jian',
      {
        hanzi: '再见',
        pinyin: 'zàijiàn',
        pinyinNum: 'zai4 jian4',
        meaning: 'goodbye'
      },
      'pinyin',
      0,
      { requireTones: true }
    );
    expect(zaijianCheck.isValid).toBe(false);
  });

  it('accepts toneless Pinyin by default (requireTones: false) and rejects wrong base spelling', () => {
    const nihao = { hanzi: '你好', pinyin: 'nǐ hǎo', pinyinNum: 'ni3 hao3', meaning: 'hello' };
    const zaijian = { hanzi: '再见', pinyin: 'zàijiàn', pinyinNum: 'zai4 jian4', meaning: 'goodbye' };
    const lv = { hanzi: '绿', pinyin: 'lǜ', pinyinNum: 'lv4', meaning: 'green' };
    const aiGlasses = { hanzi: 'AI眼镜', pinyin: 'AI yǎnjìng', pinyinNum: 'AI yan3 jing4', meaning: 'AI glasses' };

    expect(validateDictationInput('ni hao', nihao).isValid).toBe(true);
    expect(validateDictationInput('zai jian', zaijian).isValid).toBe(true);
    expect(validateDictationInput('lv', lv).isValid).toBe(true);
    expect(validateDictationInput('AI yanjing', aiGlasses).isValid).toBe(true);
    expect(validateDictationInput('yanjing', aiGlasses).isValid).toBe(true);

    expect(validateDictationInput('ni hoa', nihao).isValid).toBe(false);
    expect(validateDictationInput('zai chan', zaijian).isValid).toBe(false);
  });

  it('accepts reduplicated neutral final syllable (xie4 xie for 谢谢)', () => {
    const userSyls = parsePinyinToBaseAndToneList('xie4 xie');
    const targetSyls = parsePinyinToBaseAndToneList('xie4 xie4');
    expect(isPhonologicallyEquivalentPinyin(userSyls, targetSyls, ['谢', '谢'])).toBe(true);

    const check = validateDictationInput('xie4 xie', {
      hanzi: '谢谢',
      pinyin: 'xièxie',
      pinyinNum: 'xie4 xie5',
      meaning: 'thanks'
    });
    expect(check.isValid).toBe(true);
  });

  it('enforces context-aware 不 sandhi: bu2 hao3 fails for 不好, bu2 shi4 passes for 不是', () => {
    const buhaoUser = parsePinyinToBaseAndToneList('bu2 hao3');
    const buhaoTarget = parsePinyinToBaseAndToneList('bu4 hao3');
    expect(isPhonologicallyEquivalentPinyin(buhaoUser, buhaoTarget, ['不', '好'])).toBe(false);

    const bushiUser = parsePinyinToBaseAndToneList('bu2 shi4');
    const bushiTarget = parsePinyinToBaseAndToneList('bu4 shi4');
    expect(isPhonologicallyEquivalentPinyin(bushiUser, bushiTarget, ['不', '是'])).toBe(true);
  });

  it('validates dictation input cleanly for hybrid alphanumeric words (AI眼镜, 3D打印机)', () => {
    const aiGlassesWord = {
      hanzi: 'AI眼镜',
      pinyin: 'AI yǎnjìng',
      pinyinNum: 'AI yan3 jing4',
      meaning: 'AI glasses'
    };
    expect(validateDictationInput('AI yan3 jing4', aiGlassesWord).isValid).toBe(true);
    expect(validateDictationInput('yan3 jing4', aiGlassesWord).isValid).toBe(true);
    expect(validateDictationInput('AI眼镜', aiGlassesWord).isValid).toBe(true);

    const printerWord = {
      hanzi: '3D打印机',
      pinyin: '3D dǎyìnjī',
      pinyinNum: '3D da3 yin4 ji1',
      meaning: '3D printer'
    };
    expect(validateDictationInput('3D da3 yin4 ji1', printerWord).isValid).toBe(true);
    expect(validateDictationInput('da3 yin4 ji1', printerWord).isValid).toBe(true);
    expect(validateDictationInput('3D打印机', printerWord).isValid).toBe(true);
  });
});

describe('computeSpeechSimilarity', () => {
  const xuesheng = {
    hanzi: '学生',
    pinyin: 'xuésheng',
    pinyinNum: 'xue2 sheng5',
    meaning: 'student',
    homophones: []
  };

  it('scores < 50 for partial single-char mismatch (学校, 高) and >= 80 for exact match (学生)', () => {
    expect(computeSpeechSimilarity('学校', xuesheng).score).toBeLessThan(50);
    expect(computeSpeechSimilarity('高', xuesheng).score).toBeLessThan(50);
    expect(computeSpeechSimilarity('学生', xuesheng).score).toBeGreaterThanOrEqual(80);
  });
});

describe('extractDisyllabicTonePairWords', () => {
  it('excludes hybrid entries (T恤, AA制) and pure acronyms (APP) while keeping valid 2-char CJK words', () => {
    const pool = [
      { hanzi: 'T恤', pinyin: 'T xù', pinyinNum: 'T xu4', meaning: 'T-shirt' },
      { hanzi: 'AA制', pinyin: 'AA zhì', pinyinNum: 'AA zhi4', meaning: 'going Dutch' },
      { hanzi: 'APP', pinyin: 'APP', pinyinNum: 'APP', meaning: 'mobile app' },
      { hanzi: '你好', pinyin: 'nǐ hǎo', pinyinNum: 'ni3 hao3', meaning: 'hello' },
      { hanzi: '中国', pinyin: 'zhōngguó', pinyinNum: 'zhong1 guo2', meaning: 'China' },
      { hanzi: '谢谢', pinyin: 'xièxie', pinyinNum: 'xie4 xie5', meaning: 'thanks' }
    ];

    const extracted = extractDisyllabicTonePairWords(pool);
    const hanziList = extracted.map((e) => e.word.hanzi);

    expect(hanziList).not.toContain('T恤');
    expect(hanziList).not.toContain('AA制');
    expect(hanziList).not.toContain('APP');
    expect(hanziList).toEqual(['你好', '中国', '谢谢']);
  });
});

describe('resolveSyllableToneHanzi phonotactic & diacritic resolution', () => {
  it('resolves dei3 -> 得, zhei4 -> 这, and pre-marked gē (empty final) -> 哥', () => {
    expect(resolveSyllableToneHanzi('d', 'ei', 3).hanzi).toBe('得');
    expect(resolveSyllableToneHanzi('zh', 'ei', 4).hanzi).toBe('这');
    expect(resolveSyllableToneHanzi('gē', '', 1).hanzi).toBe('哥');
  });
});

describe('buildToneChoiceOptions (Spoken Tones & Active Sandhi)', () => {
  it('renders real spoken sandhi as correct and includes dictionary citation form as citation distractor', () => {
    const cases = [
      {
        word: { hanzi: '你好', pinyin: 'nǐ hǎo', pinyinNum: 'ni3 hao3', meaning: 'hello' },
        expectedSpoken: 'ní hǎo',
        expectedCitation: 'nǐ hǎo'
      },
      {
        word: { hanzi: '不是', pinyin: 'bùshì', pinyinNum: 'bu4 shi4', meaning: 'is not' },
        expectedSpoken: 'búshì',
        expectedCitation: 'bùshì'
      },
      {
        word: { hanzi: '一样', pinyin: 'yīyàng', pinyinNum: 'yi1 yang4', meaning: 'the same' },
        expectedSpoken: 'yíyàng',
        expectedCitation: 'yīyàng'
      },
      {
        word: { hanzi: '一天', pinyin: 'yītiān', pinyinNum: 'yi1 tian1', meaning: 'one day' },
        expectedSpoken: 'yìtiān',
        expectedCitation: 'yītiān'
      }
    ];

    for (const { word, expectedSpoken, expectedCitation } of cases) {
      const data = buildToneChoiceOptions(word);
      expect(data).not.toBeNull();
      expect(data.isSandhi).toBe(true);
      expect(data.options).toHaveLength(4);
      expect(new Set(data.options.map((o) => o.label)).size).toBe(4);

      const correct = data.options.find((o) => o.isCorrect);
      expect(correct?.label).toBe(expectedSpoken);

      const citation = data.options.find((o) => o.isCitationDistractor);
      expect(citation?.label).toBe(expectedCitation);
      expect(citation?.isCorrect).toBe(false);
    }
  });

  it('includes an over-applied sandhi distractor for non-sandhi 不/一 exception words', () => {
    const exceptions = [
      {
        word: { hanzi: '不好', pinyin: 'bù hǎo', pinyinNum: 'bu4 hao3', meaning: 'not good' },
        expectedCorrect: 'bù hǎo',
        expectedOverapplied: 'bú hǎo'
      },
      {
        word: { hanzi: '一月', pinyin: 'yīyuè', pinyinNum: 'yi1 yue4', meaning: 'January' },
        expectedCorrect: 'yīyuè',
        expectedOverapplied: 'yíyuè'
      },
      {
        word: { hanzi: '对不起', pinyin: 'duìbuqǐ', pinyinNum: 'dui4 bu5 qi3', meaning: 'sorry' },
        expectedCorrect: 'duìbuqǐ',
        expectedOverapplied: 'duìbúqǐ'
      }
    ];

    for (const { word, expectedCorrect, expectedOverapplied } of exceptions) {
      const data = buildToneChoiceOptions(word);
      expect(data).not.toBeNull();
      expect(data.isSandhi).toBe(false);
      expect(data.options).toHaveLength(4);
      expect(new Set(data.options.map((o) => o.label)).size).toBe(4);

      const correct = data.options.find((o) => o.isCorrect);
      expect(correct?.label).toBe(expectedCorrect);

      const overapplied = data.options.find((o) => o.isOverappliedSandhi);
      expect(overapplied?.label).toBe(expectedOverapplied);
      expect(overapplied?.isCorrect).toBe(false);
      expect(typeof overapplied?.exceptionHint).toBe('string');
      expect(overapplied.exceptionHint.length).toBeGreaterThan(0);
    }
  });

  it('handles single-syllable, neutral-tone, hybrid alphanumeric words, and skips pure ASCII acronyms', () => {
    const single = buildToneChoiceOptions({ hanzi: '水', pinyin: 'shuǐ', pinyinNum: 'shui3', meaning: 'water' });
    expect(single).not.toBeNull();
    expect(single.options).toHaveLength(4);
    expect(new Set(single.options.map((o) => o.label)).size).toBe(4);
    expect(single.options.find((o) => o.isCorrect)?.label).toBe('shuǐ');

    const neutral = buildToneChoiceOptions({ hanzi: '谢谢', pinyin: 'xièxie', pinyinNum: 'xie4 xie5', meaning: 'thanks' });
    expect(neutral).not.toBeNull();
    expect(neutral.options).toHaveLength(4);
    expect(new Set(neutral.options.map((o) => o.label)).size).toBe(4);
    expect(neutral.options.find((o) => o.isCorrect)?.label).toBe('xièxie');

    const hybrid = buildToneChoiceOptions({ hanzi: 'AI眼镜', pinyin: 'AI yǎnjìng', pinyinNum: 'AI yan3 jing4', meaning: 'AI glasses' });
    expect(hybrid).not.toBeNull();
    expect(hybrid.options).toHaveLength(4);
    expect(new Set(hybrid.options.map((o) => o.label)).size).toBe(4);
    expect(hybrid.options.find((o) => o.isCorrect)?.label).toBe('AI yǎnjìng');

    const acronym = buildToneChoiceOptions({ hanzi: 'APP', pinyin: 'APP', pinyinNum: 'APP', meaning: 'mobile app' });
    expect(acronym).toBeNull();
  });
});
