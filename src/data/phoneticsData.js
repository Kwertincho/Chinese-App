// ============================================================================
// MANDARIN PHONETICS & IPA STUDIO DATA (21 INITIALS, 36 FINALS, ALLOPHONES & SANDBOX)
// Wired to PINYIN_TONE_HANZI_MAP & resolveSyllableToneHanzi for authentic 4-tone Hanzi TTS
// ============================================================================

import {
  PINYIN_TONE_HANZI_MAP,
  MANDARIN_PHONOTACTIC_TABLE,
  isValidMandarinSyllable,
  registerCourseWordsForPhonetics,
  findHanziInCourseWords,
  applyToneMarkToPinyin,
  resolveSyllableToneHanzi,
  UNIQUE_MANDARIN_SYLLABLE_COUNT,
  QUIZ_ATTESTED_4_TONE_SYLLABLES
} from './pinyinToneHanziMap.ts';
import { UNIT_1_WORDS } from './curriculumData.js';

// Seed course words fallback with built-in curriculum
registerCourseWordsForPhonetics(UNIT_1_WORDS);

export {
  PINYIN_TONE_HANZI_MAP,
  MANDARIN_PHONOTACTIC_TABLE,
  isValidMandarinSyllable,
  registerCourseWordsForPhonetics,
  findHanziInCourseWords,
  applyToneMarkToPinyin,
  resolveSyllableToneHanzi,
  UNIQUE_MANDARIN_SYLLABLE_COUNT,
  QUIZ_ATTESTED_4_TONE_SYLLABLES
};

export const MANDARIN_INITIAL_GROUPS = [
  {
    id: 'bilabial',
    groupTitle: 'Bilabial (双唇音)',
    placeDescription: 'Both lips pressed together, then released.',
    initials: [
      {
        pinyin: 'b',
        ipa: '[p]',
        manner: 'Unaspirated Voiceless Stop',
        aspiration: 'Unaspirated (0 VOT)',
        callOut: 'Like "p" in English "spin" (no puff of air).',
        repInitial: 'b',
        repFinal: 'a',
        repPinyin: 'bā',
        repHanzi: '八',
        repIpa: '[pä˥]',
        repMeaning: 'eight'
      },
      {
        pinyin: 'p',
        ipa: '[pʰ]',
        manner: 'Aspirated Voiceless Stop',
        aspiration: 'Strongly Aspirated',
        callOut: 'Like "p" in English "pin" with a strong puff of air [ʰ].',
        repInitial: 'p',
        repFinal: 'o',
        repPinyin: 'pō',
        repHanzi: '坡',
        repIpa: '[pʰu̯ɔ˥]',
        repMeaning: 'slope / grandmother / impossible / break'
      },
      {
        pinyin: 'm',
        ipa: '[m]',
        manner: 'Bilabial Nasal',
        aspiration: 'Voiced Nasal',
        callOut: 'Same as English "m" in "mother".',
        repInitial: 'm',
        repFinal: 'a',
        repPinyin: 'mā',
        repHanzi: '妈',
        repIpa: '[mä˥]',
        repMeaning: 'mother'
      }
    ]
  },
  {
    id: 'labiodental',
    groupTitle: 'Labiodental (唇齿音)',
    placeDescription: 'Upper teeth lightly touching the lower lip.',
    initials: [
      {
        pinyin: 'f',
        ipa: '[f]',
        manner: 'Voiceless Fricative',
        aspiration: 'Fricative',
        callOut: 'Same as English "f" in "fast". Combines with u, a, o (never e).',
        repInitial: 'f',
        repFinal: 'a',
        repPinyin: 'fā',
        repHanzi: '发',
        repIpa: '[fä˥]',
        repMeaning: 'to send / emit'
      }
    ]
  },
  {
    id: 'alveolar',
    groupTitle: 'Alveolar & Dental Sibilant (舌尖音)',
    placeDescription: 'Tongue tip against the upper alveolar ridge or back of upper teeth.',
    initials: [
      {
        pinyin: 'd',
        ipa: '[t]',
        manner: 'Unaspirated Alveolar Stop',
        aspiration: 'Unaspirated (0 VOT)',
        callOut: 'Like "t" in English "stop" (unaspirated, crisp release).',
        repInitial: 'd',
        repFinal: 'a',
        repPinyin: 'dā',
        repHanzi: '搭',
        repIpa: '[tä˥]',
        repMeaning: 'build / answer / hit / big'
      },
      {
        pinyin: 't',
        ipa: '[tʰ]',
        manner: 'Aspirated Alveolar Stop',
        aspiration: 'Strongly Aspirated',
        callOut: 'Like "t" in English "top" with a strong puff of air [ʰ].',
        repInitial: 't',
        repFinal: 'i',
        repPinyin: 'tī',
        repHanzi: '踢',
        repIpa: '[tʰi˥]',
        repMeaning: 'kick / topic / body / replace'
      },
      {
        pinyin: 'n',
        ipa: '[n]',
        manner: 'Alveolar Nasal',
        aspiration: 'Voiced Nasal',
        callOut: 'Like "n" in "nine". Can take both u (nù) and ü (nǚ).',
        repInitial: 'n',
        repFinal: 'i',
        repPinyin: 'nī',
        repHanzi: '妮',
        repIpa: '[ni˥]',
        repMeaning: 'girl / mud / you / contrary'
      },
      {
        pinyin: 'l',
        ipa: '[l]',
        manner: 'Alveolar Lateral Approximant',
        aspiration: 'Voiced Lateral',
        callOut: 'Light "l" as in "leaf" with tongue tip on ridge. Can take u and ü.',
        repInitial: 'l',
        repFinal: 'a',
        repPinyin: 'lā',
        repHanzi: '拉',
        repIpa: '[lä˥]',
        repMeaning: 'to pull'
      },
      {
        pinyin: 'z',
        ipa: '[ts]',
        manner: 'Unaspirated Dental Affricate',
        aspiration: 'Unaspirated',
        callOut: 'Like "ds" in "kids" or "ts" in "cats" without aspiration.',
        repInitial: 'z',
        repFinal: 'uo',
        repPinyin: 'zuó',
        repHanzi: '昨',
        repIpa: '[tsu̯ɔ˧˥]',
        repMeaning: 'do / yesterday / left / sit'
      },
      {
        pinyin: 'c',
        ipa: '[tsʰ]',
        manner: 'Aspirated Dental Affricate',
        aspiration: 'Strongly Aspirated',
        callOut: 'Like "ts" in "tsunami" with a strong burst of air [ʰ].',
        repInitial: 'c',
        repFinal: 'i',
        repPinyin: 'cī',
        repHanzi: '疵',
        repIpa: '[tsʰɹ̩˥]',
        repMeaning: 'flaw / word / this / sequence'
      },
      {
        pinyin: 's',
        ipa: '[s]',
        manner: 'Voiceless Dental Fricative',
        aspiration: 'Fricative',
        callOut: 'Crisp "s" as in "sun" with tongue tip near upper teeth.',
        repInitial: 's',
        repFinal: 'ui',
        repPinyin: 'suī',
        repHanzi: '虽',
        repIpa: '[su̯ei̯˥]',
        repMeaning: 'although / follow / marrow / year'
      }
    ]
  },
  {
    id: 'retroflex',
    groupTitle: 'Retroflex (翘舌音 / 舌尖后音)',
    placeDescription: 'Tongue tip curled back toward the hard palate (post-alveolar).',
    initials: [
      {
        pinyin: 'zh',
        ipa: '[tʂ]',
        manner: 'Unaspirated Retroflex Affricate',
        aspiration: 'Unaspirated',
        callOut: 'Curl tongue tip slightly back; unaspirated like "j" in "jerk" with no voice.',
        repInitial: 'zh',
        repFinal: 'i',
        repPinyin: 'zhī',
        repHanzi: '知',
        repIpa: '[tʂʐ̩˥]',
        repMeaning: 'to know / straight / paper / ambition'
      },
      {
        pinyin: 'ch',
        ipa: '[tʂʰ]',
        manner: 'Aspirated Retroflex Affricate',
        aspiration: 'Strongly Aspirated',
        callOut: 'Tongue tip curled back with a strong puff of air [ʰ], like "ch" in "church".',
        repInitial: 'ch',
        repFinal: 'i',
        repPinyin: 'chī',
        repHanzi: '吃',
        repIpa: '[tʂʰʐ̩˥]',
        repMeaning: 'to eat / pool / ruler / wing'
      },
      {
        pinyin: 'sh',
        ipa: '[ʂ]',
        manner: 'Voiceless Retroflex Fricative',
        aspiration: 'Fricative',
        callOut: 'Tongue curled back, producing a deeper "sh" sound than English "ship".',
        repInitial: 'sh',
        repFinal: 'i',
        repPinyin: 'shī',
        repHanzi: '诗',
        repIpa: '[ʂʐ̩˥]',
        repMeaning: 'poem / ten / history / be'
      },
      {
        pinyin: 'r',
        ipa: '[ʐ~ɻ]',
        manner: 'Voiced Retroflex Approximant / Fricative',
        aspiration: 'Voiced',
        callOut: 'Tongue curled back like "r" in American "run" with slight buzz [ʐ]. Lips unrounded!',
        repInitial: 'r',
        repFinal: 'ang',
        repPinyin: 'rāng',
        repHanzi: '嚷',
        repIpa: '[ʐɑŋ˥]',
        repMeaning: 'shout / pulp / soil / let'
      }
    ]
  },
  {
    id: 'alveolopalatal',
    groupTitle: 'Alveolopalatal (舌面音)',
    placeDescription: 'Tongue blade raised flat against the hard palate; tip tucked behind lower teeth. ONLY combines with i and ü!',
    initials: [
      {
        pinyin: 'j',
        ipa: '[tɕ]',
        manner: 'Unaspirated Palatal Affricate',
        aspiration: 'Unaspirated',
        callOut: 'Tongue tip down behind lower teeth; middle of tongue high like "jee" (unaspirated).',
        repInitial: 'j',
        repFinal: 'i',
        repPinyin: 'jī',
        repHanzi: '机',
        repIpa: '[tɕi˥]',
        repMeaning: 'machine / urgent / how many / record'
      },
      {
        pinyin: 'q',
        ipa: '[tɕʰ]',
        manner: 'Aspirated Palatal Affricate',
        aspiration: 'Strongly Aspirated',
        callOut: 'Same flat palatal tongue position as "j", but with a sharp puff of air [ʰ] ("chee").',
        repInitial: 'q',
        repFinal: 'i',
        repPinyin: 'qī',
        repHanzi: '七',
        repIpa: '[tɕʰi˥]',
        repMeaning: 'seven / neat / rise / air'
      },
      {
        pinyin: 'x',
        ipa: '[ɕ]',
        manner: 'Voiceless Palatal Fricative',
        aspiration: 'Fricative',
        callOut: 'Hissing palatal "sh" made with tongue tip tucked behind lower teeth ("shee").',
        repInitial: 'x',
        repFinal: 'i',
        repPinyin: 'xī',
        repHanzi: '西',
        repIpa: '[ɕi˥]',
        repMeaning: 'west / practice / wash / thin'
      }
    ]
  },
  {
    id: 'velar',
    groupTitle: 'Velar (舌根音)',
    placeDescription: 'Back of the tongue raised against the soft palate (velum).',
    initials: [
      {
        pinyin: 'g',
        ipa: '[k]',
        manner: 'Unaspirated Velar Stop',
        aspiration: 'Unaspirated (0 VOT)',
        callOut: 'Like "k" in English "sky" (unaspirated, voiceless).',
        repInitial: 'g',
        repFinal: 'e',
        repPinyin: 'gē',
        repHanzi: '哥',
        repIpa: '[kɤ˥]',
        repMeaning: 'older brother / grid / Ge / classifier'
      },
      {
        pinyin: 'k',
        ipa: '[kʰ]',
        manner: 'Aspirated Velar Stop',
        aspiration: 'Strongly Aspirated',
        callOut: 'Like "k" in English "kite" with a strong puff of air [ʰ].',
        repInitial: 'k',
        repFinal: 'e',
        repPinyin: 'kē',
        repHanzi: '科',
        repIpa: '[kʰɤ˥]',
        repMeaning: 'science / cough / can / lesson'
      },
      {
        pinyin: 'h',
        ipa: '[x]',
        manner: 'Voiceless Velar Fricative',
        aspiration: 'Velar Fricative',
        callOut: 'Slight rasp at the back of the throat [x] (stronger than English "h", softer than Bach).',
        repInitial: 'h',
        repFinal: 'uo',
        repPinyin: 'huō',
        repHanzi: '豁',
        repIpa: '[xu̯ɔ˥]',
        repMeaning: 'open / live / fire / or'
      }
    ]
  }
];

export const MANDARIN_ALLOPHONE_SPOTLIGHTS = [
  {
    id: 'allophone_e',
    letter: 'e',
    title: 'The 4 Contextual Sounds of Pinyin "e"',
    summary: 'Pinyin "e" changes its vowel height and backness dramatically depending on neighboring sounds:',
    variants: [
      {
        context: 'Open Syllable (e)',
        ipa: '[ɤ]',
        desc: 'Close-mid back unrounded vowel (smile while saying a back "uh/oh").',
        examples: [
          { pinyin: 'gē', hanzi: '哥', ipa: '[kɤ˥]', meaning: 'brother' },
          { pinyin: 'hē', hanzi: '喝', ipa: '[xɤ˥]', meaning: 'drink' },
          { pinyin: 'zhè', hanzi: '这', ipa: '[tʂɤ˥˩]', meaning: 'this' }
        ]
      },
      {
        context: 'Before Nasal (-en / -eng)',
        ipa: '[ə]',
        desc: 'Relaxed mid-central schwa, like "e" in English "taken".',
        examples: [
          { pinyin: 'gēn', hanzi: '跟', ipa: '[kən˥]', meaning: 'with' },
          { pinyin: 'shēng', hanzi: '生', ipa: '[ʂəŋ˥]', meaning: 'born' },
          { pinyin: 'rén', hanzi: '人', ipa: '[ʐən˧˥]', meaning: 'person' }
        ]
      },
      {
        context: 'After Palatal Medial (-ie / -üe)',
        ipa: '[ɛ]',
        desc: 'Open-mid front vowel, like "e" in English "yes" or "bet".',
        examples: [
          { pinyin: 'jiě', hanzi: '姐', ipa: '[tɕi̯ɛ˨˩˦]', meaning: 'older sister' },
          { pinyin: 'xué', hanzi: '学', ipa: '[ɕy̯ɛ˧˥]', meaning: 'study' },
          { pinyin: 'yuè', hanzi: '月', ipa: '[ɥɛ˥˩]', meaning: 'moon / month' }
        ]
      },
      {
        context: 'Neutral Tone Suffix (le / de / ne)',
        ipa: '[ə]',
        desc: 'Short, unstressed central schwa.',
        examples: [
          { pinyin: 'le', hanzi: '了', ipa: '[lə]', meaning: 'aspect particle' },
          { pinyin: 'de', hanzi: '的', ipa: '[tə]', meaning: 'possessive' }
        ]
      }
    ]
  },
  {
    id: 'allophone_a',
    letter: 'a',
    title: 'The 4 Contextual Allophones of Pinyin "a"',
    summary: 'Pinyin "a" shifts forward or backward depending on the coda (-n vs. -ng) and medial (i-/ü-):',
    variants: [
      {
        context: 'Open Syllable (a / ia / ua)',
        ipa: '[ä]',
        desc: 'Open central unrounded vowel ("ah").',
        examples: [
          { pinyin: 'mā', hanzi: '妈', ipa: '[mä˥]', meaning: 'mother' },
          { pinyin: 'jiā', hanzi: '家', ipa: '[tɕi̯ä˥]', meaning: 'home' }
        ]
      },
      {
        context: 'Front Coda (-an / -ai / -uan)',
        ipa: '[a]',
        desc: 'Open front unrounded vowel pulled toward the front teeth.',
        examples: [
          { pinyin: 'kàn', hanzi: '看', ipa: '[kʰan˥˩]', meaning: 'look' },
          { pinyin: 'bái', hanzi: '白', ipa: '[pai̯˧˥]', meaning: 'white' }
        ]
      },
      {
        context: 'Palatal Raised (-ian / -üan)',
        ipa: '[ɛ]',
        desc: 'Sandwiched between [i]/[y] and [-n], "a" raises to [ɛ] (sounds like "yen").',
        examples: [
          { pinyin: 'tiān', hanzi: '天', ipa: '[tʰi̯ɛn˥]', meaning: 'sky / day' },
          { pinyin: 'jiàn', hanzi: '见', ipa: '[tɕi̯ɛn˥˩]', meaning: 'see' },
          { pinyin: 'quán', hanzi: '全', ipa: '[tɕʰy̯ɛn˧˥]', meaning: 'whole' }
        ]
      },
      {
        context: 'Back Coda (-ang / -ao / -uang)',
        ipa: '[ɑ]',
        desc: 'Deep open back vowel like "a" in "father".',
        examples: [
          { pinyin: 'bāng', hanzi: '帮', ipa: '[pɑŋ˥]', meaning: 'help' },
          { pinyin: 'hǎo', hanzi: '好', ipa: '[xɑu̯˨˩˦]', meaning: 'good' }
        ]
      }
    ]
  },
  {
    id: 'allophone_i',
    letter: 'i',
    title: 'High Front [i] vs. Apical Buzzing Vowels [z̩] & [ʐ̩]',
    summary: 'Pinyin "i" represents three completely different sounds depending on the preceding consonant:',
    variants: [
      {
        context: 'Standard Palatal / Labial / Alveolar (b, p, m, d, t, n, l, j, q, x)',
        ipa: '[i]',
        desc: 'True high front vowel like "ee" in "see".',
        examples: [
          { pinyin: 'bǐ', hanzi: '比', ipa: '[pi˨˩˦]', meaning: 'compare' },
          { pinyin: 'nǐ', hanzi: '你', ipa: '[ni˨˩˦]', meaning: 'you' },
          { pinyin: 'qī', hanzi: '七', ipa: '[tɕʰi˥]', meaning: 'seven' }
        ]
      },
      {
        context: 'After Dental Sibilants (z, c, s)',
        ipa: '[z̩] / [ɹ̩]',
        desc: 'Dental apical vowel — hold the tongue position of z/c/s and buzz the vocal cords (NEVER say "zee").',
        examples: [
          { pinyin: 'zì', hanzi: '字', ipa: '[tsɹ̩˥˩]', meaning: 'character' },
          { pinyin: 'cì', hanzi: '次', ipa: '[tsʰɹ̩˥˩]', meaning: 'time' },
          { pinyin: 'sì', hanzi: '四', ipa: '[sɹ̩˥˩]', meaning: 'four' }
        ]
      },
      {
        context: 'After Retroflexes (zh, ch, sh, r)',
        ipa: '[ʐ̩] / [ɻ̩]',
        desc: 'Retroflex apical vowel — keep the tongue curled back from zh/ch/sh/r and voice a syllabic buzz.',
        examples: [
          { pinyin: 'zhī', hanzi: '知', ipa: '[tʂʐ̩˥]', meaning: 'know' },
          { pinyin: 'chī', hanzi: '吃', ipa: '[tʂʰʐ̩˥]', meaning: 'eat' },
          { pinyin: 'shì', hanzi: '是', ipa: '[ʂʐ̩˥˩]', meaning: 'is / be' },
          { pinyin: 'rì', hanzi: '日', ipa: '[ʐ̩˥˩]', meaning: 'day / sun' }
        ]
      }
    ]
  },
  {
    id: 'allophone_u_v',
    letter: 'u / ü',
    title: 'Back Rounded [u] vs. Front Rounded [y] (Spelling Rule)',
    summary: 'How to pronounce ü [y] and recognize when Pinyin hides the umlaut dots:',
    variants: [
      {
        context: 'Back Rounded Vowel (u)',
        ipa: '[u]',
        desc: 'Back of tongue raised + rounded lips ("oo" in "food").',
        examples: [
          { pinyin: 'shū', hanzi: '书', ipa: '[ʂu˥]', meaning: 'book' },
          { pinyin: 'lù', hanzi: '路', ipa: '[lu˥˩]', meaning: 'road' }
        ]
      },
      {
        context: 'Front Rounded Vowel (ü after n, l)',
        ipa: '[y]',
        desc: 'Say [i] ("ee") with your tongue high in front, then tightly round your lips. Dots kept in nǚ and lǜ.',
        examples: [
          { pinyin: 'nǚ', hanzi: '女', ipa: '[ny˨˩˦]', meaning: 'female' },
          { pinyin: 'lǜ', hanzi: '绿', ipa: '[ly˥˩]', meaning: 'green' }
        ]
      },
      {
        context: 'Hidden Umlaut after j, q, x, y (ju, qu, xu, yu)',
        ipa: '[y]',
        desc: 'Because j, q, x, y can NEVER take [u], Pinyin drops the two dots on ü — so ju, qu, xu, yu are ALWAYS pronounced [y]!',
        examples: [
          { pinyin: 'qù', hanzi: '去', ipa: '[tɕʰy˥˩]', meaning: 'to go' },
          { pinyin: 'xué', hanzi: '学', ipa: '[ɕy̯ɛ˧˥]', meaning: 'to study' },
          { pinyin: 'yú', hanzi: '鱼', ipa: '[y˧˥]', meaning: 'fish' }
        ]
      }
    ]
  }
];

export const MANDARIN_FINAL_GROUPS = [
  {
    id: 'simple',
    groupTitle: 'Simple Finals (单韵母 — Monophthongs)',
    description: 'Single pure vowel nuclei (plus the retroflex -er syllable).',
    finals: [
      {
        pinyin: 'a',
        ipa: '[ä]',
        note: 'Open central vowel. Wide mouth opening.',
        repInitial: 'm',
        repFinal: 'a',
        repPinyin: 'mā',
        repHanzi: '妈',
        repIpa: '[mä˥]',
        repMeaning: 'mother'
      },
      {
        pinyin: 'o',
        ipa: '[u̯ɔ]',
        note: 'After bilabials (b, p, m, f), has an automatic labial glide [u̯ɔ] (bō, pō, mō, fō).',
        repInitial: 'b',
        repFinal: 'o',
        repPinyin: 'bō',
        repHanzi: '波',
        repIpa: '[pu̯ɔ˥]',
        repMeaning: 'wave'
      },
      {
        pinyin: 'e',
        ipa: '[ɤ] / [ə] / [ɛ]',
        note: 'Unrounded mid-back [ɤ] in open syllables (gē, hē).',
        repInitial: 'g',
        repFinal: 'e',
        repPinyin: 'gē',
        repHanzi: '哥',
        repIpa: '[kɤ˥]',
        repMeaning: 'older brother'
      },
      {
        pinyin: 'i',
        ipa: '[i] / [z̩] / [ʐ̩]',
        note: 'High front [i] after b/p/m/d/t/n/l/j/q/x; apical buzz after z/c/s & zh/ch/sh/r.',
        repInitial: 'b',
        repFinal: 'i',
        repPinyin: 'bī',
        repHanzi: '逼',
        repIpa: '[pi˥]',
        repMeaning: 'force / nose / compare / must'
      },
      {
        pinyin: 'u',
        ipa: '[u]',
        note: 'High back rounded vowel ("oo"). Standalone written as wu.',
        repInitial: 'd',
        repFinal: 'u',
        repPinyin: 'dū',
        repHanzi: '督',
        repIpa: '[tu˥]',
        repMeaning: 'supervise / read / block / degree'
      },
      {
        pinyin: 'ü',
        ipa: '[y]',
        note: 'High front rounded vowel ([i] tongue + [u] lips). Written "u" after j, q, x, y.',
        repInitial: '∅',
        repFinal: 'ü',
        repPinyin: 'yū',
        repHanzi: '迂',
        repIpa: '[y˥]',
        repMeaning: 'winding / fish / rain / jade'
      },
      {
        pinyin: 'er',
        ipa: '[ɑɻ]',
        note: 'Standalone retroflex vowel syllable (儿 ér, 耳 ěr, 二 èr).',
        repInitial: '∅',
        repFinal: 'er',
        repPinyin: 'èr',
        repHanzi: '二',
        repIpa: '[ɑɻ˥˩]',
        repMeaning: 'son / ear / two'
      }
    ]
  },
  {
    id: 'compound',
    groupTitle: 'Compound Finals (复韵母 — Diphthongs)',
    description: 'Smooth vowel glides from a primary nucleus toward a high target (-i or -u/-o).',
    finals: [
      {
        pinyin: 'ai',
        ipa: '[ai̯]',
        note: 'Front [a] gliding toward [i], like "eye".',
        repInitial: 'b',
        repFinal: 'ai',
        repPinyin: 'bāi',
        repHanzi: '掰',
        repIpa: '[pai̯˥]',
        repMeaning: 'break / white / hundred / bow'
      },
      {
        pinyin: 'ei',
        ipa: '[ei̯]',
        note: 'Close-mid [e] gliding to [i], like "ay" in "day".',
        repInitial: 'f',
        repFinal: 'ei',
        repPinyin: 'fēi',
        repHanzi: '飞',
        repIpa: '[fei̯˥]',
        repMeaning: 'fly / fat / bandit / fee'
      },
      {
        pinyin: 'ao',
        ipa: '[ɑu̯]',
        note: 'Back [ɑ] gliding to rounded [u̯], like "ow" in "now".',
        repInitial: 'b',
        repFinal: 'ao',
        repPinyin: 'bāo',
        repHanzi: '包',
        repIpa: '[pɑu̯˥]',
        repMeaning: 'bag / hail / full / report'
      },
      {
        pinyin: 'ou',
        ipa: '[ou̯]',
        note: 'Mid-back [o] gliding to [u̯], like "oh" in "go".',
        repInitial: 'zh',
        repFinal: 'ou',
        repPinyin: 'zhōu',
        repHanzi: '周',
        repIpa: '[tʂou̯˥]',
        repMeaning: 'week / axle / elbow / day'
      }
    ]
  },
  {
    id: 'front_nasal',
    groupTitle: 'Front Nasal Finals (-n 前鼻韵母)',
    description: 'Ends with alveolar nasal [-n] (tongue tip touches behind upper teeth).',
    finals: [
      {
        pinyin: 'an',
        ipa: '[an]',
        note: 'Front [a] + alveolar [-n], as in fān / fàn (翻 / 饭).',
        repInitial: 'f',
        repFinal: 'an',
        repPinyin: 'fān',
        repHanzi: '翻',
        repIpa: '[fan˥]',
        repMeaning: 'turn / vexed / reverse / meal'
      },
      {
        pinyin: 'en',
        ipa: '[ən]',
        note: 'Central schwa [ə] + alveolar [-n], like "taken".',
        repInitial: 'f',
        repFinal: 'en',
        repPinyin: 'fēn',
        repHanzi: '分',
        repIpa: '[fən˥]',
        repMeaning: 'divide / tomb / powder / share'
      },
      {
        pinyin: 'in',
        ipa: '[in]',
        note: 'High front [i] + alveolar [-n], like "keen".',
        repInitial: 'p',
        repFinal: 'in',
        repPinyin: 'pīn',
        repHanzi: '拼',
        repIpa: '[pʰin˥]',
        repMeaning: 'spell / poor / item / hire'
      },
      {
        pinyin: 'ün',
        ipa: '[yn]',
        note: 'Front rounded [y] + [-n]. Written as "un" after j, q, x, y (jūn, qún, yún).',
        repInitial: '∅',
        repFinal: 'ün',
        repPinyin: 'yūn',
        repHanzi: '晕',
        repIpa: '[yn˥]',
        repMeaning: 'dizzy / cloud / allow / luck'
      }
    ]
  },
  {
    id: 'back_nasal',
    groupTitle: 'Back Nasal Finals (-ng 后鼻韵母)',
    description: 'Ends with velar nasal [-ŋ] (back of tongue raised, mouth stays slightly open).',
    finals: [
      {
        pinyin: 'ang',
        ipa: '[ɑŋ]',
        note: 'Deep back [ɑ] + velar [-ŋ]. More open and resonant than -an.',
        repInitial: 'f',
        repFinal: 'ang',
        repPinyin: 'fāng',
        repHanzi: '方',
        repIpa: '[fɑŋ˥]',
        repMeaning: 'square / room / visit / put'
      },
      {
        pinyin: 'eng',
        ipa: '[əŋ]',
        note: 'Central schwa [ə] + velar [-ŋ]. After b, p, m, f often labialized.',
        repInitial: 'f',
        repFinal: 'eng',
        repPinyin: 'fēng',
        repHanzi: '风',
        repIpa: '[fəŋ˥]',
        repMeaning: 'wind / meet / satire / offer'
      },
      {
        pinyin: 'ing',
        ipa: '[iŋ]',
        note: 'High front [i] + velar [-ŋ] (sometimes with a tiny schwa transition [iəŋ]).',
        repInitial: 'q',
        repFinal: 'ing',
        repPinyin: 'qīng',
        repHanzi: '轻',
        repIpa: '[tɕʰiŋ˥]',
        repMeaning: 'light / feeling / please / celebrate'
      },
      {
        pinyin: 'ong',
        ipa: '[ʊŋ]',
        note: 'Rounded back [ʊ] + velar [-ŋ] (dōng, tōng, zhōng, gōng).',
        repInitial: 't',
        repFinal: 'ong',
        repPinyin: 'tōng',
        repHanzi: '通',
        repIpa: '[tʰʊŋ˥]',
        repMeaning: 'through / same / unite / pain'
      }
    ]
  },
  {
    id: 'medials',
    groupTitle: 'Medial i- / u- / ü- Finals (介音韵母)',
    description: 'Starts with a high glide [i̯], [u̯], or [y̯] before the main vowel and coda.',
    finals: [
      {
        pinyin: 'ia',
        ipa: '[i̯ä]',
        note: 'Palatal glide [i̯] + open [ä] (jiā, xià; standalone written ya).',
        repInitial: 'j',
        repFinal: 'ia',
        repPinyin: 'jiā',
        repHanzi: '家',
        repIpa: '[tɕi̯ä˥]',
        repMeaning: 'home / clip / false / price'
      },
      {
        pinyin: 'ie',
        ipa: '[i̯ɛ]',
        note: 'Palatal glide [i̯] + front [ɛ] (jiě, xiè; standalone written ye).',
        repInitial: 'j',
        repFinal: 'ie',
        repPinyin: 'jiē',
        repHanzi: '接',
        repIpa: '[tɕi̯ɛ˥]',
        repMeaning: 'receive / festival / sister / borrow'
      },
      {
        pinyin: 'iao',
        ipa: '[i̯ɑu̯]',
        note: 'Palatal glide [i̯] + [ɑu̯] (xiǎo, jiào; standalone written yao).',
        repInitial: 'j',
        repFinal: 'iao',
        repPinyin: 'jiāo',
        repHanzi: '教',
        repIpa: '[tɕi̯ɑu̯˥]',
        repMeaning: 'teach / chew / foot / call'
      },
      {
        pinyin: 'iu (iou)',
        ipa: '[i̯ou̯]',
        note: 'Spelled "iu" after consonants, pronounced [i̯ou̯] (liù, jiǔ).',
        repInitial: 'l',
        repFinal: 'iu',
        repPinyin: 'liū',
        repHanzi: '溜',
        repIpa: '[li̯ou̯˥]',
        repMeaning: 'slide / flow / willow / six'
      },
      {
        pinyin: 'ian',
        ipa: '[i̯ɛn]',
        note: 'Vowel "a" raises to [ɛ] between [i̯] and [-n] (tiān, qián, jiàn, miàn).',
        repInitial: 'q',
        repFinal: 'ian',
        repPinyin: 'qiān',
        repHanzi: '千',
        repIpa: '[tɕʰi̯ɛn˥]',
        repMeaning: 'thousand / money / shallow / owe'
      },
      {
        pinyin: 'iang',
        ipa: '[i̯ɑŋ]',
        note: 'Palatal glide [i̯] + back [ɑŋ] (xiǎng, liǎng).',
        repInitial: 'x',
        repFinal: 'iang',
        repPinyin: 'xiāng',
        repHanzi: '香',
        repIpa: '[ɕi̯ɑŋ˥]',
        repMeaning: 'fragrant / detail / think / toward'
      },
      {
        pinyin: 'iong',
        ipa: '[i̯ʊŋ]',
        note: 'Palatal-labial glide + velar [-ŋ] (xióng, qióng; standalone yong).',
        repInitial: '∅',
        repFinal: 'iong',
        repPinyin: 'yōng',
        repHanzi: '拥',
        repIpa: '[i̯ʊŋ˥]',
        repMeaning: 'embrace / murmur / forever / use'
      },
      {
        pinyin: 'ua',
        ipa: '[u̯ä]',
        note: 'Labial glide [u̯] + [ä] (huā, guā; standalone wa).',
        repInitial: '∅',
        repFinal: 'ua',
        repPinyin: 'wā',
        repHanzi: '蛙',
        repIpa: '[u̯ä˥]',
        repMeaning: 'frog / doll / tile / sock'
      },
      {
        pinyin: 'uo',
        ipa: '[u̯ɔ]',
        note: 'Labial glide [u̯] + [ɔ] (guó, shuō, duō; standalone wo).',
        repInitial: 'g',
        repFinal: 'uo',
        repPinyin: 'guō',
        repHanzi: '锅',
        repIpa: '[ku̯ɔ˥]',
        repMeaning: 'pot / country / fruit / pass'
      },
      {
        pinyin: 'uai',
        ipa: '[u̯ai̯]',
        note: 'Labial glide [u̯] + [ai̯] (kuài, guāi; standalone wai).',
        repInitial: 'ch',
        repFinal: 'uai',
        repPinyin: 'chuāi',
        repHanzi: '搋',
        repIpa: '[tʂʰu̯ai̯˥]',
        repMeaning: 'knead / fat / tuck / kick'
      },
      {
        pinyin: 'ui (uei)',
        ipa: '[u̯ei̯]',
        note: 'Spelled "ui" after consonants, pronounced [u̯ei̯] (shuǐ, duì, huí).',
        repInitial: 'h',
        repFinal: 'ui',
        repPinyin: 'huī',
        repHanzi: '灰',
        repIpa: '[xu̯ei̯˥]',
        repMeaning: 'ash / return / destroy / meet'
      },
      {
        pinyin: 'uan',
        ipa: '[u̯an]',
        note: 'Labial glide [u̯] + front [an] (guān, huān; standalone wan).',
        repInitial: 'h',
        repFinal: 'uan',
        repPinyin: 'huān',
        repHanzi: '欢',
        repIpa: '[xu̯an˥]',
        repMeaning: 'joyous / return / slow / change'
      },
      {
        pinyin: 'un (uen)',
        ipa: '[u̯ən]',
        note: 'Spelled "un" after d/t/n/l/g/k/h/z/c/s/zh/ch/sh/r, pronounced [u̯ən] (wèn, chūn).',
        repInitial: '∅',
        repFinal: 'un',
        repPinyin: 'wēn',
        repHanzi: '温',
        repIpa: '[u̯ən˥]',
        repMeaning: 'warm / text / kiss / ask'
      },
      {
        pinyin: 'uang',
        ipa: '[u̯ɑŋ]',
        note: 'Labial glide [u̯] + back [ɑŋ] (chuáng, huáng; standalone wang).',
        repInitial: 'h',
        repFinal: 'uang',
        repPinyin: 'huāng',
        repHanzi: '荒',
        repIpa: '[xu̯ɑŋ˥]',
        repMeaning: 'barren / yellow / lie / shake'
      },
      {
        pinyin: 'ueng',
        ipa: '[u̯əŋ]',
        note: 'Labial glide [u̯] + velar nasal [-əŋ]; only occurs as standalone wēng (翁).',
        repInitial: '∅',
        repFinal: 'ueng',
        repPinyin: 'wēng',
        repHanzi: '翁',
        repIpa: '[u̯əŋ˥]',
        repMeaning: 'old man / lush / urn'
      },
      {
        pinyin: 'üe',
        ipa: '[y̯ɛ]',
        note: 'Front rounded glide [y̯] + [ɛ]. Written "ue" after j, q, x, y (xué, yuè) and "üe" after n, l (lüè).',
        repInitial: 'x',
        repFinal: 'üe',
        repPinyin: 'xuē',
        repHanzi: '靴',
        repIpa: '[ɕy̯ɛ˥]',
        repMeaning: 'boots / study / snow / blood'
      },
      {
        pinyin: 'üan',
        ipa: '[y̯ɛn]',
        note: 'Front rounded glide [y̯] + raised [ɛn]. Written "uan" after j, q, x, y (yuǎn, quán, xuǎn).',
        repInitial: 'q',
        repFinal: 'üan',
        repPinyin: 'quān',
        repHanzi: '圈',
        repIpa: '[tɕʰy̯ɛn˥]',
        repMeaning: 'circle / whole / dog / advise'
      }
    ]
  }
];

export const SANDBOX_INITIALS = [
  { id: '∅', label: '∅ (Zero)', ipa: '' },
  { id: 'b', label: 'b', ipa: 'p' },
  { id: 'p', label: 'p', ipa: 'pʰ' },
  { id: 'm', label: 'm', ipa: 'm' },
  { id: 'f', label: 'f', ipa: 'f' },
  { id: 'd', label: 'd', ipa: 't' },
  { id: 't', label: 't', ipa: 'tʰ' },
  { id: 'n', label: 'n', ipa: 'n' },
  { id: 'l', label: 'l', ipa: 'l' },
  { id: 'g', label: 'g', ipa: 'k' },
  { id: 'k', label: 'k', ipa: 'kʰ' },
  { id: 'h', label: 'h', ipa: 'x' },
  { id: 'j', label: 'j', ipa: 'tɕ' },
  { id: 'q', label: 'q', ipa: 'tɕʰ' },
  { id: 'x', label: 'x', ipa: 'ɕ' },
  { id: 'zh', label: 'zh', ipa: 'tʂ' },
  { id: 'ch', label: 'ch', ipa: 'tʂʰ' },
  { id: 'sh', label: 'sh', ipa: 'ʂ' },
  { id: 'r', label: 'r', ipa: 'ʐ' },
  { id: 'z', label: 'z', ipa: 'ts' },
  { id: 'c', label: 'c', ipa: 'tsʰ' },
  { id: 's', label: 's', ipa: 's' }
];

export const SANDBOX_FINALS = [
  'a', 'o', 'e', 'i', 'u', 'ü', 'er',
  'ai', 'ei', 'ao', 'ou',
  'an', 'en', 'ang', 'eng', 'ong',
  'ia', 'ie', 'iao', 'iu', 'ian', 'in', 'iang', 'ing', 'iong',
  'ua', 'uo', 'uai', 'ui', 'uan', 'un', 'uang', 'ueng',
  'üe', 'üan', 'ün'
];

/**
 * Look up the exact Simplified Chinese character for a syllable and tone.
 * NEVER falls back to "ba" (八/拔/把/爸); returns "" if no attested Hanzi exists.
 */
export function getSampleHanziForTone(syllableBase, toneNumber = 1) {
  const res = resolveSyllableToneHanzi(syllableBase, '', toneNumber);
  return res.hanzi || '';
}

/**
 * Evaluate whether an Initial + Final combination is phonotactically valid in Standard Mandarin
 * using isValidMandarinSyllable and resolveSyllableToneHanzi, and return its orthographic Pinyin
 * spelling, IPA transcription, phonotactic rule note, and 4 tones (including true tone gaps).
 */
export function combineInitialAndFinal(initialId, rawFinal, courseWords) {
  const init = initialId === '∅' ? '' : initialId;
  const fin = String(rawFinal || '').replace(/\s*\(.*\)/, '').trim();
  const isPairValid = isValidMandarinSyllable(initialId, fin);
  const baseCheck = resolveSyllableToneHanzi(initialId, fin, 1, courseWords);

  if (!isPairValid || !baseCheck.isPhonotacticallyValid) {
    let reason = `Invalid Mandarin Combination: Initial "${init || '∅'}" does not combine with final "-${fin}" in Standard Mandarin.`;
    if (fin === 'er' && init !== '') {
      reason = 'Phonotactic Constraint: Retroflex "er" [ɑɻ] (儿/耳/二) is a standalone syllable and never takes an initial consonant. Select "∅ (Zero)" + "-er"!';
    } else if (['z', 'c', 's'].includes(init) && ['ua', 'uai', 'uang', 'ueng'].includes(fin)) {
      reason = `Phonotactic Constraint: Dental sibilants (z, c, s) NEVER combine with "-${fin}" ("${init}${fin}" does not exist in Mandarin; only retroflex zh/ch/sh or velar g/k/h take "-${fin}").`;
    } else if (['j', 'q', 'x'].includes(init)) {
      reason = `Phonotactic Constraint: Palatals (j, q, x) ONLY combine with high front vowels (i- and ü-). They never combine with "-${fin}".`;
    } else if (fin.startsWith('ü') && !['', 'n', 'l', 'j', 'q', 'x'].includes(init)) {
      reason = `Phonotactic Constraint: Front rounded "-${fin}" [y] only combines with Alveolopalatals (j, q, x), Alveolar liquids/nasals (n, l), or Zero Initial (yu-).`;
    } else if (['b', 'p', 'm', 'f'].includes(init) && (fin === 'e' || (fin.startsWith('u') && fin !== 'u'))) {
      reason = `Phonotactic Constraint: Labials (b, p, m, f) never combine with "-${fin}" in Standard Mandarin (they use "-o" or pure "-u" instead).`;
    } else if (['d', 't', 'n', 'l'].includes(init) && ['ua', 'uai', 'uang'].includes(fin)) {
      reason = `Phonotactic Constraint: Alveolars (${init}) never combine with labial-velar glide "-${fin}" in Standard Mandarin.`;
    } else if (['g', 'k', 'h', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's'].includes(init) && fin.startsWith('i') && fin !== 'i') {
      reason = `Phonotactic Constraint: "${init}" never combines with palatal medial i- finals ("-${fin}").`;
    }
    const disabledTones = [1, 2, 3, 4].map((tNum, idx) => ({
      tone: tNum,
      chaoNumber: ['55', '35', '214', '51'][idx],
      chaoContourLabel: [
        '1st (55 High Flat)',
        '2nd (35 Rising)',
        '3rd (214 Dipping)',
        '4th (51 Falling)'
      ][idx],
      pinyin: `${init || '∅'}+${fin}`,
      hanzi: '',
      isToneGap: true,
      isInvalid: true,
      meaning: 'Invalid Mandarin Combination',
      ipa: '—'
    }));

    return {
      isValid: false,
      orthographicBase: `${init || '∅'} + -${fin}`,
      ipaBase: '—',
      phonotacticRule: reason,
      tones: disabledTones
    };
  }

  let spellingNote = 'Standard Mandarin syllable combination.';
  if (!init) {
    spellingNote = 'Zero initial (∅): Pinyin uses y- or w- orthographically when a high vowel starts a syllable with no initial consonant.';
  } else if (['j', 'q', 'x'].includes(init) && fin.startsWith('ü')) {
    spellingNote = `Pinyin Orthography Rule: After ${init} (j, q, x), the umlaut dots on "${fin}" are omitted in writing ("${baseCheck.orthographicBase}"), but the vowel is STILL pronounced front-rounded [y]!`;
  } else if (['n', 'l'].includes(init) && fin.startsWith('ü')) {
    spellingNote = `Pinyin Orthography Rule: After "${init}", the two dots on "ü" are preserved (${baseCheck.orthographicBase}) to distinguish [y] from back rounded [u].`;
  }

  const initObj = SANDBOX_INITIALS.find((item) => item.id === (init || '∅'));
  const initIpa = initObj?.ipa || '';

  const finalIpaLookup = {
    a: 'ä',
    o: 'u̯ɔ',
    e: 'ɤ',
    er: 'ɑɻ',
    i: ['z', 'c', 's'].includes(init)
      ? 'ɹ̩'
      : ['zh', 'ch', 'sh', 'r'].includes(init)
      ? 'ʐ̩'
      : 'i',
    u: 'u',
    ü: 'y',
    ai: 'ai̯',
    ei: 'ei̯',
    ao: 'ɑu̯',
    ou: 'ou̯',
    an: 'an',
    en: 'ən',
    ang: 'ɑŋ',
    eng: 'əŋ',
    ong: 'ʊŋ',
    ia: 'i̯ä',
    ie: 'i̯ɛ',
    iao: 'i̯ɑu̯',
    iu: 'i̯ou̯',
    ian: 'i̯ɛn',
    in: 'in',
    iang: 'i̯ɑŋ',
    ing: 'iŋ',
    iong: 'i̯ʊŋ',
    ua: 'u̯ä',
    uo: 'u̯ɔ',
    uai: 'u̯ai̯',
    ui: 'u̯ei̯',
    uan: 'u̯an',
    un: 'u̯ən',
    uang: 'u̯ɑŋ',
    ueng: 'u̯əŋ',
    üe: 'y̯ɛ',
    üan: 'y̯ɛn',
    ün: 'yn'
  };

  const finIpa = finalIpaLookup[fin] || fin;
  const ipaBase = `[${initIpa}${finIpa}]`;
  const chaoLetters = ['˥', '˧˥', '˨˩˦', '˥˩'];

  const tones = [1, 2, 3, 4].map((tNum, idx) => {
    const resolved = resolveSyllableToneHanzi(initialId, fin, tNum, courseWords);
    return {
      tone: tNum,
      chaoNumber: ['55', '35', '214', '51'][idx],
      chaoContourLabel: [
        '1st (55 High Flat)',
        '2nd (35 Rising)',
        '3rd (214 Dipping)',
        '4th (51 Falling)'
      ][idx],
      pinyin: resolved.syllableDisplay,
      hanzi: resolved.hanzi,
      isToneGap: resolved.isToneGap,
      isInvalid: false,
      meaning: resolved.isToneGap
        ? 'Tone Gap in Mandarin'
        : `Character: ${resolved.hanzi}`,
      ipa: `[${initIpa}${finIpa}${chaoLetters[idx]}]`
    };
  });

  return {
    isValid: true,
    orthographicBase: baseCheck.orthographicBase,
    syllableKey: baseCheck.syllableKey,
    ipaBase,
    phonotacticRule: spellingNote,
    tones
  };
}

// ============================================================================
// STRUCTURED MANDARIN PHONOLOGY, TONE SANDHI, NEUTRAL TONE, ERHUA & ORTHOGRAPHY
// ============================================================================
export const PHONOLOGY_RULE_CATEGORIES = [
  { id: 'all', label: 'All', chineseTag: '全部' },
  { id: 'sandhi', label: 'Sandhi', chineseTag: '变调' },
  { id: 'neutral_tone', label: 'Neutral', chineseTag: '轻声' },
  { id: 'erhua', label: 'Erhua', chineseTag: '儿化' },
  { id: 'orthography', label: 'Spelling', chineseTag: '拼写' }
];

export const MANDARIN_PHONOLOGY_RULES = [
  // ==========================================================================
  // CATEGORY 1: TONE SANDHI (变调 — Mandatory Dynamic Tone Changes)
  // ==========================================================================
  {
    id: 'sandhi_33',
    category: 'sandhi',
    title: 'Double 3rd Tone (3 + 3 → 2 + 3)',
    chineseTag: '变调',
    formula: 'T3 /˨˩˦/ + T3 /˨˩˦/ → [˧˥] + [˨˩˦]  (Tone 2 + Tone 3)',
    summary:
      'Whenever two 3rd-tone syllables occur back-to-back in a phrase, the first automatically rises into a 2nd tone.',
    details: [
      'Pinyin dictionaries still write both citation 3rd tones (nǐ hǎo), but native speakers ALWAYS pronounce the first syllable as Tone 2 (ní hǎo).',
      'In a 3-syllable chain of 3rd tones, prosodic grouping governs which syllables flip: [1 + 2] structures like 我 + 很好 become 3 + 2 + 3 (wǒ hén hǎo) or 2 + 2 + 3 in fast speech, while [2 + 1] structures like 展览 + 馆 flip the first two (2 + 2 + 3).',
      'Acoustically, the raised 3rd tone merges closely with lexical Tone 2 [˧˥], though the following Tone 3 keeps its low dipping valley.'
    ],
    examples: [
      {
        hanzi: '你好',
        citationPinyin: 'nǐ hǎo',
        spokenPinyin: 'ní hǎo',
        ipa: '[ni˧˥ xɑu̯˨˩˦]',
        meaning: 'hello',
        note: '3 + 3 → 2 + 3'
      },
      {
        hanzi: '可以',
        citationPinyin: 'kěyǐ',
        spokenPinyin: 'kéyǐ',
        ipa: '[kʰɤ˧˥ i˨˩˦]',
        meaning: 'can / may',
        note: '3 + 3 → 2 + 3'
      },
      {
        hanzi: '手表',
        citationPinyin: 'shǒubiǎo',
        spokenPinyin: 'shóubiǎo',
        ipa: '[ʂou̯˧˥ pi̯ɑu̯˨˩˦]',
        meaning: 'wristwatch',
        note: '3 + 3 → 2 + 3'
      },
      {
        hanzi: '我很好',
        citationPinyin: 'wǒ hěn hǎo',
        spokenPinyin: 'wǒ hén hǎo',
        ipa: '[u̯ɔ˨˩ xən˧˥ xɑu̯˨˩˦]',
        meaning: "I'm very well",
        note: 'Grouped 我 + 很好 → half-3 + 2 + 3'
      }
    ]
  },
  {
    id: 'sandhi_half3',
    category: 'sandhi',
    title: 'Half-Third Tone (半三声)',
    chineseTag: '变调',
    formula: 'T3 /˨˩˦/ + (T1 / T2 / T4 / Neutral) → [˨˩] Low Dip Only',
    summary:
      'Before any tone other than another 3rd tone, Tone 3 drops its final rise and stays purely low and creaky [21].',
    details: [
      'In real Mandarin speech, the full dipping contour [214] is actually rare—it only surfaces in isolation or at the very end of an utterance.',
      'Before Tone 1, Tone 2, Tone 4, or Neutral tone, stay low [21] and jump straight into the next syllable; adding the textbook tail-rise makes Tone 3 sound like Tone 2.',
      'Think of Tone 3 primarily as the "low tone" rather than a "down-up" roller coaster.'
    ],
    examples: [
      {
        hanzi: '北京',
        citationPinyin: 'Běijīng',
        spokenPinyin: 'Běi[21]jīng',
        ipa: '[pei̯˨˩ tɕiŋ˥]',
        meaning: 'Beijing',
        note: '3 + 1 → [21] + [55]'
      },
      {
        hanzi: '老师',
        citationPinyin: 'lǎoshī',
        spokenPinyin: 'lǎo[21]shī',
        ipa: '[lɑu̯˨˩ ʂʐ̩˥]',
        meaning: 'teacher',
        note: '3 + 1 → [21] + [55]'
      },
      {
        hanzi: '旅游',
        citationPinyin: 'lǚyóu',
        spokenPinyin: 'lǚ[21]yóu',
        ipa: '[ly˨˩ i̯ou̯˧˥]',
        meaning: 'travel',
        note: '3 + 2 → [21] + [35]'
      },
      {
        hanzi: '米饭',
        citationPinyin: 'mǐfàn',
        spokenPinyin: 'mǐ[21]fàn',
        ipa: '[mi˨˩ fan˥˩]',
        meaning: 'cooked rice',
        note: '3 + 4 → [21] + [51]'
      }
    ]
  },
  {
    id: 'sandhi_bu',
    category: 'sandhi',
    title: '不 (bù) Tone Sandhi & Neutral 不',
    chineseTag: '变调',
    formula: '不 + T4 → bú (T2)  |  不 + T1/2/3 → bù (T4)  |  V不C / A不A → bu (T5)',
    summary:
      'The negation word 不 flips from Tone 4 to rising Tone 2 before another Tone 4, and weakens to a neutral tone inside potential complements and A-not-A questions.',
    details: [
      'Before a 4th tone: 不 rises to Tone 2 (bú), as in 不是 (búshì) and 不客气 (bú kèqi).',
      'Before Tone 1, Tone 2, or Tone 3 (or at the end of a phrase): 不 keeps its citation Tone 4 (bù), as in 不高, 不忙, 不好.',
      'Inside potential complements (V + 不 + Complement) and A-not-A questions (是不是), 不 becomes unstressed neutral tone (bu) and does NOT trigger Tone 2 sandhi.'
    ],
    examples: [
      {
        hanzi: '不是',
        citationPinyin: 'bù shì',
        spokenPinyin: 'bú shì',
        ipa: '[pu˧˥ ʂʐ̩˥˩]',
        meaning: 'is not',
        note: 'Before T4 → bú'
      },
      {
        hanzi: '不客气',
        citationPinyin: 'bù kèqi',
        spokenPinyin: 'bú kèqi',
        ipa: '[pu˧˥ kʰɤ˥˩ tɕʰi˩]',
        meaning: "you're welcome",
        note: 'Before T4 → bú'
      },
      {
        hanzi: '不对',
        citationPinyin: 'bù duì',
        spokenPinyin: 'bú duì',
        ipa: '[pu˧˥ tu̯ei̯˥˩]',
        meaning: 'incorrect',
        note: 'Before T4 → bú'
      },
      {
        hanzi: '不好',
        citationPinyin: 'bù hǎo',
        spokenPinyin: 'bù hǎo',
        ipa: '[pu˥˩ xɑu̯˨˩˦]',
        meaning: 'not good',
        note: 'Before T3 → stays bù'
      },
      {
        hanzi: '不忙',
        citationPinyin: 'bù máng',
        spokenPinyin: 'bù máng',
        ipa: '[pu˥˩ mɑŋ˧˥]',
        meaning: 'not busy',
        note: 'Before T2 → stays bù'
      },
      {
        hanzi: '不高',
        citationPinyin: 'bù gāo',
        spokenPinyin: 'bù gāo',
        ipa: '[pu˥˩ kɑu̯˥]',
        meaning: 'not tall',
        note: 'Before T1 → stays bù'
      },
      {
        hanzi: '对不起',
        citationPinyin: 'duìbuqǐ',
        spokenPinyin: 'duìbuqǐ',
        ipa: '[tu̯ei̯˥˩ pu˩ tɕʰi˨˩˦]',
        meaning: 'sorry',
        note: 'Potential infix → neutral bu'
      },
      {
        hanzi: '看不懂',
        citationPinyin: 'kànbudǒng',
        spokenPinyin: 'kànbudǒng',
        ipa: '[kʰan˥˩ pu˩ tʊŋ˨˩˦]',
        meaning: "can't understand (reading)",
        note: 'Potential infix → neutral bu'
      },
      {
        hanzi: '是不是',
        citationPinyin: 'shìbushì',
        spokenPinyin: 'shìbushì',
        ipa: '[ʂʐ̩˥˩ pu˩ ʂʐ̩˥˩]',
        meaning: 'is it or not?',
        note: 'A-not-A question → neutral bu'
      }
    ]
  },
  {
    id: 'sandhi_yi',
    category: 'sandhi',
    title: '一 (yī) Tone Sandhi & Exceptions',
    chineseTag: '变调',
    formula: '一 + T4 → yí (T2)  |  一 + T1/2/3 → yì (T4)  |  Ordinal/Date → yī (T1)',
    summary:
      'The number 一 shifts to Tone 2 before Tone 4, shifts to Tone 4 before Tones 1/2/3, and stays citation Tone 1 in counting, ordinals, and dates.',
    details: [
      'Before a 4th tone (or a neutral tone derived from Tone 4 like 个 gè): 一 becomes Tone 2 (yí), e.g., 一样 (yíyàng), 一个 (yígè), 一半 (yíbàn).',
      'Before Tone 1, Tone 2, or Tone 3: 一 becomes falling Tone 4 (yì), e.g., 一天 (yìtiān), 一年 (yìnián), 一起 (yìqǐ).',
      'Exceptions keeping citation Tone 1 (yī): counting aloud (一二三), ordinal 第一 (dì-yī), calendar dates/months (一月, 一号), and end-of-phrase position. In phone or room numbers, Mainland speakers also often say yāo to avoid confusion with 七 (qī).'
    ],
    examples: [
      {
        hanzi: '一样',
        citationPinyin: 'yīyàng',
        spokenPinyin: 'yíyàng',
        ipa: '[i˧˥ i̯ɑŋ˥˩]',
        meaning: 'the same',
        note: 'Before T4 → yí'
      },
      {
        hanzi: '一个',
        citationPinyin: 'yī gè',
        spokenPinyin: 'yí ge',
        ipa: '[i˧˥ kɤ˧]',
        meaning: 'one (item)',
        note: 'Before T4 个 → yí'
      },
      {
        hanzi: '一半',
        citationPinyin: 'yībàn',
        spokenPinyin: 'yíbàn',
        ipa: '[i˧˥ pan˥˩]',
        meaning: 'one half',
        note: 'Before T4 → yí'
      },
      {
        hanzi: '一天',
        citationPinyin: 'yītiān',
        spokenPinyin: 'yìtiān',
        ipa: '[i˥˩ tʰi̯ɛn˥]',
        meaning: 'one day',
        note: 'Before T1 → yì'
      },
      {
        hanzi: '一年',
        citationPinyin: 'yīnián',
        spokenPinyin: 'yìnián',
        ipa: '[i˥˩ ni̯ɛn˧˥]',
        meaning: 'one year',
        note: 'Before T2 → yì'
      },
      {
        hanzi: '一起',
        citationPinyin: 'yīqǐ',
        spokenPinyin: 'yìqǐ',
        ipa: '[i˥˩ tɕʰi˨˩˦]',
        meaning: 'together',
        note: 'Before T3 → yì'
      },
      {
        hanzi: '第一',
        citationPinyin: 'dì-yī',
        spokenPinyin: 'dì-yī',
        ipa: '[ti˥˩ i˥]',
        meaning: 'first (ordinal)',
        note: 'Ordinal → stays yī'
      },
      {
        hanzi: '一月',
        citationPinyin: 'yīyuè',
        spokenPinyin: 'yīyuè',
        ipa: '[i˥ y̯ɛ˥˩]',
        meaning: 'January',
        note: 'Month name → stays yī'
      },
      {
        hanzi: '一号',
        citationPinyin: 'yīhào',
        spokenPinyin: 'yīhào',
        ipa: '[i˥ xɑu̯˥˩]',
        meaning: '1st of the month / No. 1',
        note: 'Date/label → stays yī'
      },
      {
        hanzi: '一二三',
        citationPinyin: 'yī èr sān',
        spokenPinyin: 'yī èr sān',
        ipa: '[i˥ ɑɻ˥˩ san˥]',
        meaning: 'one, two, three',
        note: 'Counting → stays yī'
      }
    ]
  },

  // ==========================================================================
  // CATEGORY 2: NEUTRAL TONE (轻声 — Acoustic Realization & Triggers)
  // ==========================================================================
  {
    id: 'neutral_pitch',
    category: 'neutral_tone',
    title: 'Neutral Tone Pitch Targets',
    chineseTag: '轻声',
    formula: 'T1+T0 → [˨] (2)  |  T2+T0 → [˧] (3)  |  T3+T0 → [˦] (4)  |  T4+T0 → [˩] (1)',
    summary:
      'A neutral-tone syllable is short and unstressed, and its exact pitch height is determined by the tone immediately before it.',
    details: [
      'After Tone 1 [55]: drops sharply to a mid-low dot [˨] (2) — 妈妈 (māma), 桌子 (zhuōzi).',
      'After Tone 2 [35]: lands gently in the middle [˧] (3) — 朋友 (péngyou), 什么 (shénme).',
      'After Tone 3 [21]: bounces up to a mid-high dot [˦] (4) after the low half-third — 姐姐 (jiějie), 喜欢 (xǐhuan).',
      'After Tone 4 [51]: finishes very low at the bottom [˩] (1) — 谢谢 (xièxie), 爸爸 (bàba).'
    ],
    examples: [
      {
        hanzi: '妈妈',
        citationPinyin: 'māma',
        spokenPinyin: 'mā·ma[2]',
        ipa: '[ma˥ ma˨]',
        meaning: 'mom',
        note: 'After T1 → mid-low [2]'
      },
      {
        hanzi: '桌子',
        citationPinyin: 'zhuōzi',
        spokenPinyin: 'zhuō·zi[2]',
        ipa: '[ʈʂu̯ɔ˥ tsz̩˨]',
        meaning: 'table / desk',
        note: 'After T1 → mid-low [2]'
      },
      {
        hanzi: '朋友',
        citationPinyin: 'péngyou',
        spokenPinyin: 'péng·you[3]',
        ipa: '[pʰəŋ˧˥ i̯ou̯˧]',
        meaning: 'friend',
        note: 'After T2 → mid [3]'
      },
      {
        hanzi: '什么',
        citationPinyin: 'shénme',
        spokenPinyin: 'shén·me[3]',
        ipa: '[ʂən˧˥ mɤ˧]',
        meaning: 'what',
        note: 'After T2 → mid [3]'
      },
      {
        hanzi: '姐姐',
        citationPinyin: 'jiějie',
        spokenPinyin: 'jiě[21]·jie[4]',
        ipa: '[tɕi̯ɛ˨˩ tɕi̯ɛ˦]',
        meaning: 'older sister',
        note: 'After T3 → mid-high [4]'
      },
      {
        hanzi: '喜欢',
        citationPinyin: 'xǐhuan',
        spokenPinyin: 'xǐ[21]·huan[4]',
        ipa: '[ɕi˨˩ xu̯an˦]',
        meaning: 'to like',
        note: 'After T3 → mid-high [4]'
      },
      {
        hanzi: '谢谢',
        citationPinyin: 'xièxie',
        spokenPinyin: 'xiè·xie[1]',
        ipa: '[ɕi̯ɛ˥˩ ɕi̯ɛ˩]',
        meaning: 'thank you',
        note: 'After T4 → very low [1]'
      },
      {
        hanzi: '爸爸',
        citationPinyin: 'bàba',
        spokenPinyin: 'bà·ba[1]',
        ipa: '[pa˥˩ pa˩]',
        meaning: 'dad',
        note: 'After T4 → very low [1]'
      }
    ]
  },
  {
    id: 'neutral_grammar',
    category: 'neutral_tone',
    title: 'Where Neutral Tone Appears',
    chineseTag: '轻声',
    formula: 'Particles (的/吗/了) • Reduplications (看看) • Suffixes (子/们/边) • Infixes (不/得)',
    summary:
      'Beyond lexical vocabulary, Mandarin systematically assigns neutral tone to four major grammatical categories.',
    details: [
      'Structural, aspect, and modal particles: 的 (de), 地 (de), 得 (de), 了 (le), 着 (zhe), 过 (guo), 吗 (ma), 呢 (ne), 吧 (ba).',
      'Kinship and verb reduplications: the second syllable de-stresses in 妈妈 (māma), 谢谢 (xièxie), and casual action verbs like 看看 (kànkan) or 试试 (shìshi).',
      'Noun, plural, and location suffixes: 子 (zi in 桌子), 们 (men in 我们), and positional 边/面/里 (前边 qiánbian).',
      'Potential complement infixes: unstressed 不 (bu) and 得 (de) sandwiched between verb and result (对不起, 看得懂).'
    ],
    examples: [
      {
        hanzi: '好的',
        citationPinyin: 'hǎode',
        spokenPinyin: 'hǎo[21]·de[4]',
        ipa: '[xɑu̯˨˩ tɤ˦]',
        meaning: 'okay / sure',
        note: 'Structural particle 的'
      },
      {
        hanzi: '我们',
        citationPinyin: 'wǒmen',
        spokenPinyin: 'wǒ[21]·men[4]',
        ipa: '[u̯ɔ˨˩ mən˦]',
        meaning: 'we / us',
        note: 'Plural suffix 们'
      },
      {
        hanzi: '前边',
        citationPinyin: 'qiánbian',
        spokenPinyin: 'qián·bian[3]',
        ipa: '[tɕʰi̯ɛn˧˥ pi̯ɛn˧]',
        meaning: 'in front',
        note: 'Location suffix 边'
      },
      {
        hanzi: '看看',
        citationPinyin: 'kànkan',
        spokenPinyin: 'kàn·kan[1]',
        ipa: '[kʰan˥˩ kʰan˩]',
        meaning: 'have a quick look',
        note: 'Verb reduplication'
      }
    ]
  },

  // ==========================================================================
  // CATEGORY 3: ERHUA (儿化 — Retroflex Suffixation)
  // ==========================================================================
  {
    id: 'erhua_rules',
    category: 'erhua',
    title: 'Erhua Retroflex Fusion (儿化音)',
    chineseTag: '儿化',
    formula: 'Syllable + 儿 → Single R-Colored Syllable [Vɻ]  (never two separate beats)',
    summary:
      'Trailing 儿 fuses into the preceding syllable’s vowel with a curled tongue tip rather than adding an extra syllable.',
    details: [
      'Open & back vowels (-a, -e, -o, -u, -ao, -ou) take direct r-coloring: 哪儿 (nǎr), 这儿 (zhèr), 花儿 (huār).',
      'Front endings -i and -n drop cleanly before the retroflex [ɻ]: 一点儿 (yìdiǎnr → [ti̯ɑɻ]), 男孩儿 (nánháir → [xɑɻ]), 玩儿 (wánr → [u̯ɑɻ]), 一会儿 (yíhuìr → [xu̯əɻ]).',
      'Velar -ng drops the [ŋ] closure while nasalizing the r-colored vowel [Ṽ˞]: 空儿 (kòngr → [kʰʊ̃˞˥˩]).',
      'Apical and high-front vowels (-i after z/c/s/zh/ch/sh/r, plus -i/-ü) insert a central schwa [əɻ]: 事儿 (shìr → [ʂəɻ˥˩]), 词儿 (cír → [tsʰəɻ˧˥]).'
    ],
    examples: [
      {
        hanzi: '哪儿',
        citationPinyin: 'nǎ + ér',
        spokenPinyin: 'nǎr',
        ipa: '[nɑɻ˨˩˦]',
        meaning: 'where',
        note: 'Open -a → direct [ɑɻ]'
      },
      {
        hanzi: '这儿',
        citationPinyin: 'zhè + ér',
        spokenPinyin: 'zhèr',
        ipa: '[ʈʂɤɻ˥˩]',
        meaning: 'here',
        note: 'Open -e → direct [ɤɻ]'
      },
      {
        hanzi: '花儿',
        citationPinyin: 'huā + ér',
        spokenPinyin: 'huār',
        ipa: '[xu̯ɑɻ˥]',
        meaning: 'flower',
        note: 'Open -ua → direct [u̯ɑɻ]'
      },
      {
        hanzi: '一点儿',
        citationPinyin: 'yī diǎn + ér',
        spokenPinyin: 'yìdiǎnr',
        ipa: '[i˥˩ ti̯ɑɻ˨˩˦]',
        meaning: 'a little bit',
        note: '-n drops before [ɻ]'
      },
      {
        hanzi: '男孩儿',
        citationPinyin: 'nánhái + ér',
        spokenPinyin: 'nánháir',
        ipa: '[nan˧˥ xɑɻ˧˥]',
        meaning: 'boy',
        note: '-i drops before [ɻ]'
      },
      {
        hanzi: '玩儿',
        citationPinyin: 'wán + ér',
        spokenPinyin: 'wánr',
        ipa: '[u̯ɑɻ˧˥]',
        meaning: 'to play / hang out',
        note: '-n drops before [ɻ]'
      },
      {
        hanzi: '一会儿',
        citationPinyin: 'yī huì + ér',
        spokenPinyin: 'yíhuìr',
        ipa: '[i˧˥ xu̯əɻ˥˩]',
        meaning: 'a moment',
        note: 'ui → [u̯əɻ] + 一→yí'
      },
      {
        hanzi: '空儿',
        citationPinyin: 'kòng + ér',
        spokenPinyin: 'kòngr',
        ipa: '[kʰʊ̃˞˥˩]',
        meaning: 'free time',
        note: '-ng nasalizes [ʊ̃˞]'
      },
      {
        hanzi: '事儿',
        citationPinyin: 'shì + ér',
        spokenPinyin: 'shìr',
        ipa: '[ʂəɻ˥˩]',
        meaning: 'matter / affair',
        note: 'Apical -i → [əɻ]'
      },
      {
        hanzi: '词儿',
        citationPinyin: 'cí + ér',
        spokenPinyin: 'cír',
        ipa: '[tsʰəɻ˧˥]',
        meaning: 'word / phrase',
        note: 'Apical -i → [əɻ]'
      }
    ]
  },

  // ==========================================================================
  // CATEGORY 4: PINYIN ORTHOGRAPHY (拼写规则)
  // ==========================================================================
  {
    id: 'ortho_abbreviations',
    category: 'orthography',
    title: 'Hidden Medial Vowels & j/q/x/y + ü',
    chineseTag: '拼写',
    formula: 'iu=[i̯ou̯] • ui=[u̯ei̯] • un=[u̯ən]  |  j/q/x/y + u = [y] (ü)',
    summary:
      'Pinyin shortens three common diphthongs in spelling and omits the umlaut dots on ü after j, q, x, and y—even though the full vowel is still pronounced.',
    details: [
      'Three abbreviated finals still retain their hidden middle vowel in speech: iu is actually iou (六 liù), ui is uei (水 shuǐ), and un is uen (春 chūn; spelled wen with zero initial as in 问 wèn).',
      'Because j, q, x, and y can NEVER combine with back-rounded [u], Pinyin drops the two dots on ü after them: 去 (qù), 学 (xué), and 鱼 (yú) are all pronounced with rounded front [y].',
      'Only n and l contrast [u] and [y], so the dots MUST stay on 女 (nǚ) and 绿 (lǜ) to distinguish them from 努 (nǔ) and 路 (lù).'
    ],
    examples: [
      {
        hanzi: '六',
        citationPinyin: 'liù',
        spokenPinyin: 'liòu',
        ipa: '[li̯ou̯˥˩]',
        meaning: 'six',
        note: 'iu = hidden -o- [i̯ou̯]'
      },
      {
        hanzi: '水',
        citationPinyin: 'shuǐ',
        spokenPinyin: 'shuěi',
        ipa: '[ʂu̯ei̯˨˩˦]',
        meaning: 'water',
        note: 'ui = hidden -e- [u̯ei̯]'
      },
      {
        hanzi: '春',
        citationPinyin: 'chūn',
        spokenPinyin: 'chuēn',
        ipa: '[ʈʂʰu̯ən˥]',
        meaning: 'spring',
        note: 'un = hidden -e- [u̯ən]'
      },
      {
        hanzi: '问',
        citationPinyin: 'wèn',
        spokenPinyin: 'wèn',
        ipa: '[u̯ən˥˩]',
        meaning: 'to ask',
        note: 'Zero-initial uen → wen'
      },
      {
        hanzi: '去',
        citationPinyin: 'qù',
        spokenPinyin: 'qǜ',
        ipa: '[tɕʰy˥˩]',
        meaning: 'to go',
        note: 'q + u is always [y]'
      },
      {
        hanzi: '学',
        citationPinyin: 'xué',
        spokenPinyin: 'xüé',
        ipa: '[ɕy̯ɛ˧˥]',
        meaning: 'to study',
        note: 'x + ue is always [y̯ɛ]'
      },
      {
        hanzi: '鱼',
        citationPinyin: 'yú',
        spokenPinyin: 'yǘ',
        ipa: '[y˧˥]',
        meaning: 'fish',
        note: 'y + u is always [y]'
      },
      {
        hanzi: '女',
        citationPinyin: 'nǚ',
        spokenPinyin: 'nǚ',
        ipa: '[ny˨˩˦]',
        meaning: 'female / woman',
        note: 'Dots required after n'
      },
      {
        hanzi: '绿',
        citationPinyin: 'lǜ',
        spokenPinyin: 'lǜ',
        ipa: '[ly˥˩]',
        meaning: 'green',
        note: 'Dots required after l'
      }
    ]
  },
  {
    id: 'ortho_apostrophe_tonemark',
    category: 'orthography',
    title: 'Syllable Apostrophe & Tone Mark Placement',
    chineseTag: '拼写',
    formula: "a > o > e > (i / u / ü)  |  iu → ù, ui → ì  |  Vowel-initial boundary → '",
    summary:
      'Use an apostrophe before a/o/e syllables to prevent false merges, and place tone diacritics strictly by vowel openness.',
    details: [
      "Apostrophe rule ('): Insert an apostrophe whenever a second syllable starts with a, o, or e inside a joined word—otherwise 西安 (Xī'ān, two syllables) looks identical to 先 (xiān, one syllable).",
      'Tone mark hierarchy (a > o > e > i/u/ü): Always mark a first; if no a, mark o or e.',
      'i + u tie-breaker: In iu and ui, the tone mark ALWAYS goes on the SECOND vowel (liù, shuǐ), matching the underlying nuclear vowel of iou and uei.'
    ],
    examples: [
      {
        hanzi: '西安',
        citationPinyin: "Xī'ān",
        spokenPinyin: "Xī'ān",
        ipa: '[ɕi˥ an˥]',
        meaning: "Xi'an (2 syllables)",
        note: "Apostrophe splits Xī + ān"
      },
      {
        hanzi: '先',
        citationPinyin: 'xiān',
        spokenPinyin: 'xiān',
        ipa: '[ɕi̯ɛn˥]',
        meaning: 'first (1 syllable)',
        note: 'Contrast with 西安'
      },
      {
        hanzi: '女儿',
        citationPinyin: "nǚ'ér",
        spokenPinyin: "nǚ'ér",
        ipa: '[ny˨˩ ɑɻ˧˥]',
        meaning: 'daughter',
        note: "Apostrophe before ér"
      },
      {
        hanzi: '六',
        citationPinyin: 'liù',
        spokenPinyin: 'liù',
        ipa: '[li̯ou̯˥˩]',
        meaning: 'six',
        note: 'iu → mark 2nd vowel (ù)'
      },
      {
        hanzi: '水',
        citationPinyin: 'shuǐ',
        spokenPinyin: 'shuǐ',
        ipa: '[ʂu̯ei̯˨˩˦]',
        meaning: 'water',
        note: 'ui → mark 2nd vowel (ǐ)'
      }
    ]
  }
];

// ============================================================================
// EMBEDDED PRACTICE DATASETS (100% ATTESTED HANZI FOR ACCURATE ZH-CN TTS)
// ============================================================================

export const INITIAL_MINIMAL_PAIR_SETS = [
  // Aspiration contrasts (b/p, d/t, g/k)
  {
    id: 'imp_bp_ba',
    contrastLabel: 'Aspiration: b vs. p vs. m',
    tip: 'b [p] is unaspirated (no puff of air); p [pʰ] releases a crisp burst of breath; m [m] hums through the nose.',
    choices: [
      { pinyin: 'bā', hanzi: '八', ipa: '[pä˥]', initial: 'b' },
      { pinyin: 'pā', hanzi: '趴', ipa: '[pʰä˥]', initial: 'p' },
      { pinyin: 'mā', hanzi: '妈', ipa: '[mä˥]', initial: 'm' }
    ]
  },
  {
    id: 'imp_bp_bai',
    contrastLabel: 'Aspiration: b vs. p vs. m',
    tip: 'Hold a finger near your lips: pái (排) shoots a strong puff of air, while bái (白) stays crisp and unaspirated.',
    choices: [
      { pinyin: 'bái', hanzi: '白', ipa: '[pai̯˧˥]', initial: 'b' },
      { pinyin: 'pái', hanzi: '排', ipa: '[pʰai̯˧˥]', initial: 'p' },
      { pinyin: 'mái', hanzi: '埋', ipa: '[mai̯˧˥]', initial: 'm' }
    ]
  },
  {
    id: 'imp_dt_da',
    contrastLabel: 'Aspiration: d vs. t vs. l',
    tip: 'd [t] is a crisp unaspirated stop; t [tʰ] adds strong aspiration; l [l] lets air flow smoothly around the tongue.',
    choices: [
      { pinyin: 'dā', hanzi: '搭', ipa: '[tä˥]', initial: 'd' },
      { pinyin: 'tā', hanzi: '他', ipa: '[tʰä˥]', initial: 't' },
      { pinyin: 'lā', hanzi: '拉', ipa: '[lä˥]', initial: 'l' }
    ]
  },
  {
    id: 'imp_dt_da4',
    contrastLabel: 'Aspiration: d vs. t vs. n',
    tip: 'dà (大) has no air puff, tà (踏) explodes with aspiration, and nà (那) resonates nasally.',
    choices: [
      { pinyin: 'dà', hanzi: '大', ipa: '[tä˥˩]', initial: 'd' },
      { pinyin: 'tà', hanzi: '踏', ipa: '[tʰä˥˩]', initial: 't' },
      { pinyin: 'nà', hanzi: '那', ipa: '[nä˥˩]', initial: 'n' }
    ]
  },
  {
    id: 'imp_gk_ge',
    contrastLabel: 'Aspiration: g vs. k vs. h',
    tip: 'g [k] is unaspirated; k [kʰ] has a sharp velar air burst; h [x] is a continuous raspy velar fricative.',
    choices: [
      { pinyin: 'gē', hanzi: '哥', ipa: '[kɤ˥]', initial: 'g' },
      { pinyin: 'kē', hanzi: '科', ipa: '[kʰɤ˥]', initial: 'k' },
      { pinyin: 'hē', hanzi: '喝', ipa: '[xɤ˥]', initial: 'h' }
    ]
  },
  {
    id: 'imp_gk_ge4',
    contrastLabel: 'Aspiration: g vs. k vs. h',
    tip: 'Listen to the onset before the falling -è vowel: unaspirated gè (个), aspirated kè (课), or fricative hè (贺).',
    choices: [
      { pinyin: 'gè', hanzi: '个', ipa: '[kɤ˥˩]', initial: 'g' },
      { pinyin: 'kè', hanzi: '课', ipa: '[kʰɤ˥˩]', initial: 'k' },
      { pinyin: 'hè', hanzi: '贺', ipa: '[xɤ˥˩]', initial: 'h' }
    ]
  },

  // Dental vs. Retroflex contrasts (z/zh, c/ch, s/sh)
  {
    id: 'imp_zzhc_zao',
    contrastLabel: 'Dental vs. Retroflex: z vs. zh vs. c',
    tip: 'z [ts] touches behind the front teeth; zh [ʈʂ] curls the tongue tip back; c [tsʰ] adds a sharp puff of air.',
    choices: [
      { pinyin: 'zāo', hanzi: '糟', ipa: '[tsɑu̯˥]', initial: 'z' },
      { pinyin: 'zhāo', hanzi: '招', ipa: '[ʈʂɑu̯˥]', initial: 'zh' },
      { pinyin: 'cāo', hanzi: '操', ipa: '[tsʰɑu̯˥]', initial: 'c' }
    ]
  },
  {
    id: 'imp_zzhj_zi4',
    contrastLabel: 'Dental vs. Retroflex vs. Palatal: z / zh / j',
    tip: 'zì [tsz̩] buzzes at the teeth, zhì [ʈʂʐ̩] curls back darkly, while jì [tɕi] uses a bright high [i] vowel.',
    choices: [
      { pinyin: 'zì', hanzi: '字', ipa: '[tsz̩˥˩]', initial: 'z' },
      { pinyin: 'zhì', hanzi: '志', ipa: '[ʈʂʐ̩˥˩]', initial: 'zh' },
      { pinyin: 'jì', hanzi: '记', ipa: '[tɕi˥˩]', initial: 'j' }
    ]
  },
  {
    id: 'imp_sshx_si4',
    contrastLabel: 'Dental vs. Retroflex vs. Palatal: s / sh / x',
    tip: 'sì [sz̩] hisses sharply at the front teeth, shì [ʂʐ̩] has a darker curled-back resonance, and xì [ɕi] has a bright palatal smile.',
    choices: [
      { pinyin: 'sì', hanzi: '四', ipa: '[sz̩˥˩]', initial: 's' },
      { pinyin: 'shì', hanzi: '是', ipa: '[ʂʐ̩˥˩]', initial: 'sh' },
      { pinyin: 'xì', hanzi: '细', ipa: '[ɕi˥˩]', initial: 'x' }
    ]
  },
  {
    id: 'imp_sshx_san',
    contrastLabel: 'Dental vs. Retroflex vs. Aspirated Affricate: s / sh / c',
    tip: 'All three share the exact same -ān [an˥] final! sān (三) is a crisp dental fricative [s], shān (山) curls the tongue tip back [ʂ], and cān (餐) adds a sharp aspirated burst [tsʰ].',
    choices: [
      { pinyin: 'sān', hanzi: '三', ipa: '[san˥]', initial: 's' },
      { pinyin: 'shān', hanzi: '山', ipa: '[ʂan˥]', initial: 'sh' },
      { pinyin: 'cān', hanzi: '餐', ipa: '[tsʰan˥]', initial: 'c' }
    ]
  },
  {
    id: 'imp_cchq_ci4',
    contrastLabel: 'Aspirated Affricates: c vs. ch vs. q',
    tip: 'All three are aspirated! cì [tsʰz̩] bursts at the teeth, chì [ʈʂʰʐ̩] curls back, and qì [tɕʰi] bursts off the hard palate with bright [i].',
    choices: [
      { pinyin: 'cì', hanzi: '次', ipa: '[tsʰz̩˥˩]', initial: 'c' },
      { pinyin: 'chì', hanzi: '翅', ipa: '[ʈʂʰʐ̩˥˩]', initial: 'ch' },
      { pinyin: 'qì', hanzi: '气', ipa: '[tɕʰi˥˩]', initial: 'q' }
    ]
  },
  {
    id: 'imp_cchq_ci2',
    contrastLabel: 'Aspirated Affricates: c vs. ch vs. q',
    tip: 'Compare the vowel color as well as the consonant: cí [z̩] buzzes forward, chí [ʐ̩] curls back, and qí [i] rings high and clear.',
    choices: [
      { pinyin: 'cí', hanzi: '词', ipa: '[tsʰz̩˧˥]', initial: 'c' },
      { pinyin: 'chí', hanzi: '池', ipa: '[ʈʂʰʐ̩˧˥]', initial: 'ch' },
      { pinyin: 'qí', hanzi: '齐', ipa: '[tɕʰi˧˥]', initial: 'q' }
    ]
  },

  // Palatal vs. Retroflex vs. Dental contrasts (with u/ü and i)
  {
    id: 'imp_zzhj_zu',
    contrastLabel: 'Palatal vs. Retroflex vs. Dental: z / zh / j',
    tip: 'zū and zhū take back vowel [u], whereas jū secretly carries front rounded [y] (ü)!',
    choices: [
      { pinyin: 'zū', hanzi: '租', ipa: '[tsu˥]', initial: 'z' },
      { pinyin: 'zhū', hanzi: '猪', ipa: '[ʈʂu˥]', initial: 'zh' },
      { pinyin: 'jū', hanzi: '居', ipa: '[tɕy˥]', initial: 'j' }
    ]
  },
  {
    id: 'imp_cchq_cu',
    contrastLabel: 'Palatal vs. Retroflex vs. Dental: c / ch / q',
    tip: 'cū [tsʰu] and chū [ʈʂʰu] end in back [u]; qū [tɕʰy] pairs palatal q with front rounded [y].',
    choices: [
      { pinyin: 'cū', hanzi: '粗', ipa: '[tsʰu˥]', initial: 'c' },
      { pinyin: 'chū', hanzi: '出', ipa: '[ʈʂʰu˥]', initial: 'ch' },
      { pinyin: 'qū', hanzi: '区', ipa: '[tɕʰy˥]', initial: 'q' }
    ]
  },
  {
    id: 'imp_sshx_su',
    contrastLabel: 'Palatal vs. Retroflex vs. Dental: s / sh / x',
    tip: 'Notice the lip-and-tongue clue: sū and shū use back [u], while xū [ɕy] fronts the tongue into [y].',
    choices: [
      { pinyin: 'sū', hanzi: '苏', ipa: '[su˥]', initial: 's' },
      { pinyin: 'shū', hanzi: '书', ipa: '[ʂu˥]', initial: 'sh' },
      { pinyin: 'xū', hanzi: '需', ipa: '[ɕy˥]', initial: 'x' }
    ]
  },
  {
    id: 'imp_jzhz_ji1',
    contrastLabel: 'Palatal vs. Retroflex vs. Dental: j / zh / z',
    tip: 'jī [tɕi] has a pure high [i], zhī [ʈʂʐ̩] curls back with retroflex vowel [ʐ̩], and zī [tsz̩] buzzes right behind the teeth.',
    choices: [
      { pinyin: 'jī', hanzi: '机', ipa: '[tɕi˥]', initial: 'j' },
      { pinyin: 'zhī', hanzi: '知', ipa: '[ʈʂʐ̩˥]', initial: 'zh' },
      { pinyin: 'zī', hanzi: '资', ipa: '[tsz̩˥]', initial: 'z' }
    ]
  },
  {
    id: 'imp_qchc_qi1',
    contrastLabel: 'Palatal vs. Retroflex vs. Dental: q / ch / c',
    tip: 'qī (七) is bright palatal [tɕʰi], chī (吃) is deep retroflex [ʈʂʰʐ̩], and cī (疵) is sharp dental [tsʰz̩].',
    choices: [
      { pinyin: 'qī', hanzi: '七', ipa: '[tɕʰi˥]', initial: 'q' },
      { pinyin: 'chī', hanzi: '吃', ipa: '[ʈʂʰʐ̩˥]', initial: 'ch' },
      { pinyin: 'cī', hanzi: '疵', ipa: '[tsʰz̩˥]', initial: 'c' }
    ]
  },
  {
    id: 'imp_xshs_xi1',
    contrastLabel: 'Palatal vs. Retroflex vs. Dental: x / sh / s',
    tip: 'xī (西) spreads the tongue forward for [ɕi], shī (诗) curls back for [ʂʐ̩], and sī (思) hisses at the teeth for [sz̩].',
    choices: [
      { pinyin: 'xī', hanzi: '西', ipa: '[ɕi˥]', initial: 'x' },
      { pinyin: 'shī', hanzi: '诗', ipa: '[ʂʐ̩˥]', initial: 'sh' },
      { pinyin: 'sī', hanzi: '思', ipa: '[sz̩˥]', initial: 's' }
    ]
  }
];

export const FINAL_AND_ALLOPHONE_DRILL_SETS = [
  // Ear Discrimination: -n vs. -ng
  {
    id: 'fad_ear_fan_fang',
    kind: 'ear',
    contrastLabel: 'Nasal Coda: -n vs. -ng',
    prompt: 'Listen carefully — does this syllable end in front alveolar -n or back velar -ng?',
    targetHanzi: '方',
    targetPinyin: 'fāng',
    tip: 'fāng [fɑŋ] pulls the vowel back to open dark [ɑ] and resonates in the soft palate, while fān [fan] stays bright and forward.',
    choices: [
      { id: 'fan', label: 'fān', subLabel: '[fan˥]', hanzi: '翻', isCorrect: false },
      { id: 'fang', label: 'fāng', subLabel: '[fɑŋ˥]', hanzi: '方', isCorrect: true }
    ]
  },
  {
    id: 'fad_ear_shen_sheng',
    kind: 'ear',
    contrastLabel: 'Nasal Coda: -n vs. -ng',
    prompt: 'Listen carefully — does this syllable end in -en [ən] or -eng [əŋ]?',
    targetHanzi: '身',
    targetPinyin: 'shēn',
    tip: 'shēn [ʂən] closes at the front tongue tip (-n); shēng [ʂəŋ] resonates deep at the back of the throat (-ng).',
    choices: [
      { id: 'shen', label: 'shēn', subLabel: '[ʂən˥]', hanzi: '身', isCorrect: true },
      { id: 'sheng', label: 'shēng', subLabel: '[ʂəŋ˥]', hanzi: '生', isCorrect: false }
    ]
  },
  {
    id: 'fad_ear_jin_jing',
    kind: 'ear',
    contrastLabel: 'Nasal Coda: -in vs. -ing',
    prompt: 'Listen carefully — distinguish front -in [in] from resonant back -ing [iŋ]:',
    targetHanzi: '京',
    targetPinyin: 'jīng',
    tip: 'jīng [tɕiŋ] has a fuller, hollow velar ring at the end, whereas jīn [tɕin] snaps closed cleanly behind the front teeth.',
    choices: [
      { id: 'jin', label: 'jīn', subLabel: '[tɕin˥]', hanzi: '今', isCorrect: false },
      { id: 'jing', label: 'jīng', subLabel: '[tɕiŋ˥]', hanzi: '京', isCorrect: true }
    ]
  },
  {
    id: 'fad_ear_ban_bang',
    kind: 'ear',
    contrastLabel: 'Nasal Coda: -an vs. -ang',
    prompt: 'Listen to the vowel quality + nasal ending — is it bān or bāng?',
    targetHanzi: '班',
    targetPinyin: 'bān',
    tip: 'Before -n, the vowel is fronted [a] (bān [pan]); before -ng, it shifts deeper to back [ɑ] (bāng [pɑŋ]).',
    choices: [
      { id: 'ban', label: 'bān', subLabel: '[pan˥]', hanzi: '班', isCorrect: true },
      { id: 'bang', label: 'bāng', subLabel: '[pɑŋ˥]', hanzi: '帮', isCorrect: false }
    ]
  },
  {
    id: 'fad_ear_qin_qing',
    kind: 'ear',
    contrastLabel: 'Nasal Coda: -in vs. -ing',
    prompt: 'Listen carefully — is the spoken syllable qīn or qīng?',
    targetHanzi: '轻',
    targetPinyin: 'qīng',
    tip: 'qīng [tɕʰiŋ] ends with the back of the tongue raising to the velum (-ng), giving a deeper nasal ring than qīn [tɕʰin].',
    choices: [
      { id: 'qin', label: 'qīn', subLabel: '[tɕʰin˥]', hanzi: '亲', isCorrect: false },
      { id: 'qing', label: 'qīng', subLabel: '[tɕʰiŋ˥]', hanzi: '轻', isCorrect: true }
    ]
  },

  // Ear Discrimination: u vs. ü
  {
    id: 'fad_ear_lu_lv',
    kind: 'ear',
    contrastLabel: 'Lip Rounding: u [u] vs. ü [y]',
    prompt: 'Listen closely — back vowel -u [u] or front rounded -ü [y]?',
    targetHanzi: '绿',
    targetPinyin: 'lǜ',
    tip: 'lǜ [ly˥˩] keeps the tongue high and forward (like "ee") with tightly rounded lips; lù [lu˥˩] pulls the tongue back.',
    choices: [
      { id: 'lu', label: 'lù', subLabel: '[lu˥˩]', hanzi: '路', isCorrect: false },
      { id: 'lv', label: 'lǜ', subLabel: '[ly˥˩]', hanzi: '绿', isCorrect: true }
    ]
  },
  {
    id: 'fad_ear_nu_nv',
    kind: 'ear',
    contrastLabel: 'Lip Rounding: u [u] vs. ü [y]',
    prompt: 'Listen closely — distinguish nǔ [nu] from nǚ [ny]:',
    targetHanzi: '女',
    targetPinyin: 'nǚ',
    tip: 'nǚ [ny˨˩˦] has a bright, high front resonance inside rounded lips, contrasting sharply with darker back nǔ [nu˨˩˦].',
    choices: [
      { id: 'nu', label: 'nǔ', subLabel: '[nu˨˩˦]', hanzi: '努', isCorrect: false },
      { id: 'nv', label: 'nǚ', subLabel: '[ny˨˩˦]', hanzi: '女', isCorrect: true }
    ]
  },
  {
    id: 'fad_ear_wu_yu2',
    kind: 'ear',
    contrastLabel: 'Zero-Initial Rounding: wu [u] vs. yu [y]',
    prompt: 'Listen carefully — is this wú (back [u]) or yú (front rounded [y])?',
    targetHanzi: '无',
    targetPinyin: 'wú',
    tip: 'wú [u˧˥] is a pure back rounded vowel, whereas yú [y˧˥] holds the tongue forward in [i] position with rounded lips.',
    choices: [
      { id: 'wu', label: 'wú', subLabel: '[u˧˥]', hanzi: '无', isCorrect: true },
      { id: 'yu', label: 'yú', subLabel: '[y˧˥]', hanzi: '鱼', isCorrect: false }
    ]
  },
  {
    id: 'fad_ear_wu_yu3',
    kind: 'ear',
    contrastLabel: 'Zero-Initial Rounding: wu [u] vs. yu [y]',
    prompt: 'Listen carefully — is this wǔ [u˨˩˦] or yǔ [y˨˩˦]?',
    targetHanzi: '雨',
    targetPinyin: 'yǔ',
    tip: 'Remember Pinyin drops the two dots after y: yǔ (雨) is always front rounded [y], contrasting with back wǔ (五).',
    choices: [
      { id: 'wu3', label: 'wǔ', subLabel: '[u˨˩˦]', hanzi: '五', isCorrect: false },
      { id: 'yu3', label: 'yǔ', subLabel: '[y˨˩˦]', hanzi: '雨', isCorrect: true }
    ]
  },

  // Ear Discrimination: Apical vs. Palatal -i
  {
    id: 'fad_ear_apical_palatal_i',
    kind: 'ear',
    contrastLabel: 'Three Faces of -i: [i] vs. [ʐ̩] vs. [z̩]',
    prompt: 'Listen carefully — which syllable did you hear?',
    targetHanzi: '诗',
    targetPinyin: 'shī',
    tip: 'After sh, -i is retroflex apical [ʐ̩] (shī 诗); after s it is dental apical [z̩] (sī 思); only after x is it true vowel [i] (xī 西).',
    choices: [
      { id: 'xi', label: 'xī', subLabel: '[ɕi˥]', hanzi: '西', isCorrect: false },
      { id: 'shi', label: 'shī', subLabel: '[ʂʐ̩˥]', hanzi: '诗', isCorrect: true },
      { id: 'si', label: 'sī', subLabel: '[sz̩˥]', hanzi: '思', isCorrect: false }
    ]
  },

  // Contextual Allophone IPA Checks (no audio spoiler needed before answering)
  {
    id: 'fad_allo_e_he',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Letter "e"',
    prompt: 'Which IPA vowel sound does "e" have in hē (喝)?',
    targetHanzi: '喝',
    targetPinyin: 'hē',
    tip: 'In an open syllable with no glide or nasal coda, Mandarin "e" is close-mid back unrounded [ɤ] — never English "eh".',
    choices: [
      { id: 'gamma', label: '[ɤ]', subLabel: 'Close-mid back unrounded', isCorrect: true },
      { id: 'schwa', label: '[ə]', subLabel: 'Mid central schwa', isCorrect: false },
      { id: 'eps', label: '[ɛ]', subLabel: 'Open-mid front', isCorrect: false },
      { id: 'e_close', label: '[e]', subLabel: 'Close-mid front (as in ei)', isCorrect: false }
    ]
  },
  {
    id: 'fad_allo_e_gen',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Letter "e"',
    prompt: 'Which IPA vowel sound does "e" have in gēn (跟)?',
    targetHanzi: '跟',
    targetPinyin: 'gēn',
    tip: 'Before nasal codas -n or -ng (and in neutral-tone syllables), "e" relaxes to central schwa [ə]: gēn [kən˥].',
    choices: [
      { id: 'schwa', label: '[ə]', subLabel: 'Mid central schwa', isCorrect: true },
      { id: 'gamma', label: '[ɤ]', subLabel: 'Back unrounded (as in hē)', isCorrect: false },
      { id: 'eps', label: '[ɛ]', subLabel: 'Open-mid front (as in jiě)', isCorrect: false },
      { id: 'back_a', label: '[ɑ]', subLabel: 'Open back vowel', isCorrect: false }
    ]
  },
  {
    id: 'fad_allo_e_jie',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Letter "e"',
    prompt: 'Which IPA vowel sound does "e" have in jiě (姐)?',
    targetHanzi: '姐',
    targetPinyin: 'jiě',
    tip: 'Immediately after the front glides i- or ü- (ie, üe), "e" fronts to open-mid [ɛ] (like "eh"): jiě [tɕi̯ɛ˨˩˦].',
    choices: [
      { id: 'eps', label: '[ɛ]', subLabel: 'Open-mid front ("eh")', isCorrect: true },
      { id: 'gamma', label: '[ɤ]', subLabel: 'Back unrounded (as in hē)', isCorrect: false },
      { id: 'schwa', label: '[ə]', subLabel: 'Central schwa (as in gēn)', isCorrect: false },
      { id: 'front_a', label: '[a]', subLabel: 'Open front vowel', isCorrect: false }
    ]
  },
  {
    id: 'fad_allo_a_tian',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Letter "a"',
    prompt: 'Which IPA vowel sound does "a" have in tiān (天)?',
    targetHanzi: '天',
    targetPinyin: 'tiān',
    tip: 'Sandwiched between palatal glide i/ü and alveolar -n (ian, üan), "a" raises all the way to [ɛ]: tiān [tʰi̯ɛn˥] (rhymes with "yen").',
    choices: [
      { id: 'eps', label: '[ɛ]', subLabel: 'Raised front [ɛ] (ian/üan)', isCorrect: true },
      { id: 'back_a', label: '[ɑ]', subLabel: 'Open back (ang/ao)', isCorrect: false },
      { id: 'central_a', label: '[ä]', subLabel: 'Open central (open -a)', isCorrect: false },
      { id: 'schwa', label: '[ə]', subLabel: 'Central schwa', isCorrect: false }
    ]
  },
  {
    id: 'fad_allo_a_bang',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Letter "a"',
    prompt: 'Which IPA vowel sound does "a" have in bāng (帮)?',
    targetHanzi: '帮',
    targetPinyin: 'bāng',
    tip: 'Before back endings -ng or -o (ang, ao), "a" retracts to dark open back [ɑ]: bāng [pɑŋ˥].',
    choices: [
      { id: 'back_a', label: '[ɑ]', subLabel: 'Dark open back (ang/ao)', isCorrect: true },
      { id: 'eps', label: '[ɛ]', subLabel: 'Raised front (ian/üan)', isCorrect: false },
      { id: 'front_a', label: '[a]', subLabel: 'Fronted [a] (an/ai)', isCorrect: false },
      { id: 'open_o', label: '[ɔ]', subLabel: 'Open-mid rounded', isCorrect: false }
    ]
  },
  {
    id: 'fad_allo_u_qu',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Hidden ü',
    prompt: 'Which IPA vowel sound does "u" represent in qù (去)?',
    targetHanzi: '去',
    targetPinyin: 'qù',
    tip: 'j, q, x, and y never combine with back [u], so Pinyin omits the dots on ü — qù is strictly front rounded [tɕʰy˥˩].',
    choices: [
      { id: 'y_front', label: '[y]', subLabel: 'Close front rounded (ü)', isCorrect: true },
      { id: 'u_back', label: '[u]', subLabel: 'Close back rounded', isCorrect: false },
      { id: 'u_lax', label: '[ʊ]', subLabel: 'Near-close back (as in ong)', isCorrect: false },
      { id: 'i_front', label: '[i]', subLabel: 'Close front unrounded', isCorrect: false }
    ]
  },
  {
    id: 'fad_allo_i_zi',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Apical "i"',
    prompt: 'Which IPA sound does "-i" represent in zì (字)?',
    targetHanzi: '字',
    targetPinyin: 'zì',
    tip: 'After dental z, c, s, "-i" is NOT [i] — it is a syllabic dental buzz [z̩] formed right behind the upper teeth.',
    choices: [
      { id: 'apical_z', label: '[z̩]', subLabel: 'Dental syllabic buzz (z/c/s)', isCorrect: true },
      { id: 'apical_r', label: '[ʐ̩]', subLabel: 'Retroflex syllabic (zh/ch/sh/r)', isCorrect: false },
      { id: 'palatal_i', label: '[i]', subLabel: 'High front vowel ("ee")', isCorrect: false },
      { id: 'front_y', label: '[y]', subLabel: 'Front rounded (ü)', isCorrect: false }
    ]
  },
  {
    id: 'fad_allo_i_shi',
    kind: 'allophone',
    contrastLabel: 'Allophone Shift: Apical "i"',
    prompt: 'Which IPA sound does "-i" represent in shì (是)?',
    targetHanzi: '是',
    targetPinyin: 'shì',
    tip: 'After retroflex zh, ch, sh, r, "-i" is a curled-back syllabic retroflex vowel [ʐ̩], never high front [i].',
    choices: [
      { id: 'apical_r', label: '[ʐ̩]', subLabel: 'Retroflex syllabic (zh/ch/sh/r)', isCorrect: true },
      { id: 'apical_z', label: '[z̩]', subLabel: 'Dental syllabic (z/c/s)', isCorrect: false },
      { id: 'palatal_i', label: '[i]', subLabel: 'High front vowel ("ee")', isCorrect: false },
      { id: 'schwa', label: '[ə]', subLabel: 'Mid central schwa', isCorrect: false }
    ]
  }
];

export const PHONOLOGY_RULES_QUIZ_ITEMS = [
  // Category 1: Tone Sandhi (10 items)
  {
    id: 'prq_sandhi_nihao',
    category: 'sandhi',
    prompt: 'How is 你好 (citation: nǐ hǎo) actually pronounced in natural Mandarin?',
    hanzi: '你好',
    citationPinyin: 'nǐ hǎo',
    audioText: '你好',
    options: [
      { id: 'a', label: 'ní hǎo (Tone 2 + Tone 3)', isCorrect: true },
      { id: 'b', label: 'nǐ háo (Tone 3 + Tone 2)', isCorrect: false },
      { id: 'c', label: 'nǐ hǎo (Full 3rd + Full 3rd)', isCorrect: false },
      { id: 'd', label: 'nì hǎo (Tone 4 + Tone 3)', isCorrect: false }
    ],
    explanation: 'Double 3rd-Tone Sandhi (3 + 3 → 2 + 3): the first 3rd tone automatically rises to Tone 2 (ní hǎo).'
  },
  {
    id: 'prq_sandhi_keyi',
    category: 'sandhi',
    prompt: 'Apply tone sandhi to 可以 (citation: kěyǐ). Which spoken pattern is correct?',
    hanzi: '可以',
    citationPinyin: 'kěyǐ',
    audioText: '可以',
    options: [
      { id: 'a', label: 'kéyǐ (Tone 2 + Tone 3)', isCorrect: true },
      { id: 'b', label: 'kěyí (Tone 3 + Tone 2)', isCorrect: false },
      { id: 'c', label: 'kèyǐ (Tone 4 + Tone 3)', isCorrect: false },
      { id: 'd', label: 'kēyǐ (Tone 1 + Tone 3)', isCorrect: false }
    ],
    explanation: 'Because kě (T3) is immediately followed by yǐ (T3), kě rises into Tone 2: kéyǐ [kʰɤ˧˥ i˨˩˦].'
  },
  {
    id: 'prq_sandhi_laoshi',
    category: 'sandhi',
    prompt: 'How is the first syllable lǎo pronounced in 老师 (lǎoshī)?',
    hanzi: '老师',
    citationPinyin: 'lǎoshī',
    audioText: '老师',
    options: [
      { id: 'a', label: 'Half-third low dip [21] without rising at the end', isCorrect: true },
      { id: 'b', label: 'Full rising Tone 2 [35] (láoshī)', isCorrect: false },
      { id: 'c', label: 'Full dipping [214] with a strong upward tail', isCorrect: false },
      { id: 'd', label: 'Short unstressed neutral tone', isCorrect: false }
    ],
    explanation: 'Half-Third Tone (半三声): before Tone 1, 2, 4, or Neutral, Tone 3 drops its tail rise and stays low [21].'
  },
  {
    id: 'prq_sandhi_bushi',
    category: 'sandhi',
    prompt: 'What tone does 不 take in 不是 (citation: bù shì)?',
    hanzi: '不是',
    citationPinyin: 'bù shì',
    audioText: '不是',
    options: [
      { id: 'a', label: 'bú shì (Tone 2 before Tone 4)', isCorrect: true },
      { id: 'b', label: 'bù shì (stays Tone 4)', isCorrect: false },
      { id: 'c', label: 'bū shì (Tone 1)', isCorrect: false },
      { id: 'd', label: 'bu shì (neutral tone)', isCorrect: false }
    ],
    explanation: 'Before another Tone 4 syllable, 不 flips from Tone 4 to rising Tone 2: bú shì.'
  },
  {
    id: 'prq_sandhi_buhao',
    category: 'sandhi',
    prompt: 'What tone does 不 keep in 不好 (citation: bù hǎo)?',
    hanzi: '不好',
    citationPinyin: 'bù hǎo',
    audioText: '不好',
    options: [
      { id: 'a', label: 'bù hǎo (stays Tone 4 before Tone 3)', isCorrect: true },
      { id: 'b', label: 'bú hǎo (changes to Tone 2)', isCorrect: false },
      { id: 'c', label: 'bǔ hǎo (changes to Tone 3)', isCorrect: false },
      { id: 'd', label: 'bu hǎo (always neutral)', isCorrect: false }
    ],
    explanation: '不 only flips to Tone 2 before Tone 4; before Tones 1, 2, or 3 it stays falling Tone 4 (bù hǎo).'
  },
  {
    id: 'prq_sandhi_duibuqi',
    category: 'sandhi',
    prompt: 'How is 不 pronounced inside the potential complement 对不起 (duìbuqǐ)?',
    hanzi: '对不起',
    citationPinyin: 'duìbuqǐ',
    audioText: '对不起',
    options: [
      { id: 'a', label: 'Unstressed neutral tone (bu)', isCorrect: true },
      { id: 'b', label: 'Rising Tone 2 (bú)', isCorrect: false },
      { id: 'c', label: 'Falling Tone 4 (bù)', isCorrect: false },
      { id: 'd', label: 'Dipping Tone 3 (bǔ)', isCorrect: false }
    ],
    explanation: 'Inside potential complements (V + 不 + C) and A-not-A questions (是不是), 不 weakens to a neutral tone.'
  },
  {
    id: 'prq_sandhi_yiyang',
    category: 'sandhi',
    prompt: 'How is 一 pronounced in 一样 (citation: yīyàng)?',
    hanzi: '一样',
    citationPinyin: 'yīyàng',
    audioText: '一样',
    options: [
      { id: 'a', label: 'yíyàng (Tone 2 before Tone 4)', isCorrect: true },
      { id: 'b', label: 'yìyàng (Tone 4 before Tone 4)', isCorrect: false },
      { id: 'c', label: 'yīyàng (stays Tone 1)', isCorrect: false },
      { id: 'd', label: 'yǐyàng (Tone 3)', isCorrect: false }
    ],
    explanation: 'Before a 4th tone (yàng), 一 shifts to rising Tone 2: yíyàng.'
  },
  {
    id: 'prq_sandhi_yitian',
    category: 'sandhi',
    prompt: 'How is 一 pronounced in 一天 (citation: yītiān)?',
    hanzi: '一天',
    citationPinyin: 'yītiān',
    audioText: '一天',
    options: [
      { id: 'a', label: 'yìtiān (Tone 4 before Tone 1)', isCorrect: true },
      { id: 'b', label: 'yítiān (Tone 2 before Tone 1)', isCorrect: false },
      { id: 'c', label: 'yītiān (stays Tone 1)', isCorrect: false },
      { id: 'd', label: 'yitiān (neutral tone)', isCorrect: false }
    ],
    explanation: 'Before Tone 1, Tone 2, or Tone 3, 一 shifts to falling Tone 4: yìtiān.'
  },
  {
    id: 'prq_sandhi_diyi',
    category: 'sandhi',
    prompt: 'What tone does 一 have in the ordinal 第一 (dì-yī, "first")?',
    hanzi: '第一',
    citationPinyin: 'dì-yī',
    audioText: '第一',
    options: [
      { id: 'a', label: 'Stays Tone 1 (yī) — ordinal exception', isCorrect: true },
      { id: 'b', label: 'Tone 2 (yí) after Tone 4 第', isCorrect: false },
      { id: 'c', label: 'Tone 4 (yì)', isCorrect: false },
      { id: 'd', label: 'Neutral tone (yi)', isCorrect: false }
    ],
    explanation: '一 does NOT undergo sandhi in ordinals (第一), counting (一二三), or at the end of a phrase — it stays Tone 1 (yī).'
  },
  {
    id: 'prq_sandhi_yiyue',
    category: 'sandhi',
    prompt: 'What tone does 一 keep in the month name 一月 (yīyuè, "January")?',
    hanzi: '一月',
    citationPinyin: 'yīyuè',
    audioText: '一月',
    options: [
      { id: 'a', label: 'Stays Tone 1 (yīyuè) — calendar exception', isCorrect: true },
      { id: 'b', label: 'Tone 2 (yíyuè) before Tone 4 月', isCorrect: false },
      { id: 'c', label: 'Tone 4 (yìyuè)', isCorrect: false },
      { id: 'd', label: 'Neutral tone (yiyuè)', isCorrect: false }
    ],
    explanation: 'Calendar month and day numbers (一月, 一号) are treated like ordinals, so 一 keeps its citation Tone 1 (yī).'
  },

  // Category 2: Neutral Tone Pitch Targets (4 items)
  {
    id: 'prq_neutral_mama',
    category: 'neutral_tone',
    prompt: 'In 妈妈 (māma), what pitch height does the neutral second syllable take after Tone 1?',
    hanzi: '妈妈',
    citationPinyin: 'māma',
    audioText: '妈妈',
    options: [
      { id: 'a', label: 'Mid-low [2] — drops below high Tone 1', isCorrect: true },
      { id: 'b', label: 'High [5] — stays flat at the top', isCorrect: false },
      { id: 'c', label: 'Mid-high [4] — bounces up', isCorrect: false },
      { id: 'd', label: 'Bottom [1] — lowest pitch possible', isCorrect: false }
    ],
    explanation: 'After high flat Tone 1 [55], a neutral syllable drops cleanly to mid-low [2]: [ma˥ ma˨].'
  },
  {
    id: 'prq_neutral_pengyou',
    category: 'neutral_tone',
    prompt: 'In 朋友 (péngyou), where does the neutral syllable you land after rising Tone 2?',
    hanzi: '朋友',
    citationPinyin: 'péngyou',
    audioText: '朋友',
    options: [
      { id: 'a', label: 'Mid [3] — settles comfortably in the middle', isCorrect: true },
      { id: 'b', label: 'Very low [1] — drops to the floor', isCorrect: false },
      { id: 'c', label: 'High [5] — keeps rising higher', isCorrect: false },
      { id: 'd', label: 'Full dipping [214]', isCorrect: false }
    ],
    explanation: 'After rising Tone 2 [35], a neutral syllable lands at a relaxed mid pitch [3]: [pʰəŋ˧˥ i̯ou̯˧].'
  },
  {
    id: 'prq_neutral_xihuan',
    category: 'neutral_tone',
    prompt: 'In 喜欢 (xǐhuan), what pitch height does the neutral syllable take after Tone 3?',
    hanzi: '喜欢',
    citationPinyin: 'xǐhuan',
    audioText: '喜欢',
    options: [
      { id: 'a', label: 'Mid-high [4] — bounces up after low half-third [21]', isCorrect: true },
      { id: 'b', label: 'Very low [1] — stays at the bottom', isCorrect: false },
      { id: 'c', label: 'Mid-low [2] — drops slightly', isCorrect: false },
      { id: 'd', label: 'Falling [51]', isCorrect: false }
    ],
    explanation: 'After a low half-third [21], Mandarin neutral tone bounces UP to mid-high [4]: [ɕi˨˩ xu̯an˦].'
  },
  {
    id: 'prq_neutral_xiexie',
    category: 'neutral_tone',
    prompt: 'In 谢谢 (xièxie), what pitch height does the neutral syllable take after falling Tone 4?',
    hanzi: '谢谢',
    citationPinyin: 'xièxie',
    audioText: '谢谢',
    options: [
      { id: 'a', label: 'Very low [1] — finishes softly at the bottom', isCorrect: true },
      { id: 'b', label: 'Mid-high [4] — bounces back up', isCorrect: false },
      { id: 'c', label: 'Mid [3] — resets to neutral center', isCorrect: false },
      { id: 'd', label: 'High flat [55]', isCorrect: false }
    ],
    explanation: 'After falling Tone 4 [51], a neutral syllable continues down to the very bottom [1]: [ɕi̯ɛ˥˩ ɕi̯ɛ˩].'
  },

  // Category 3: Erhua (2 items)
  {
    id: 'prq_erhua_yidianr',
    category: 'erhua',
    prompt: 'When 儿 fuses onto 点 in 一点儿 (yìdiǎnr), what happens to the final "-n" coda?',
    hanzi: '一点儿',
    citationPinyin: 'yī diǎn + ér',
    audioText: '一点儿',
    options: [
      { id: 'a', label: 'The -n drops cleanly and the vowel r-colors into one syllable [ti̯ɑɻ]', isCorrect: true },
      { id: 'b', label: 'It stays two separate beats: diǎn + ér', isCorrect: false },
      { id: 'c', label: 'The -n turns into velar -ng before [ɻ]', isCorrect: false },
      { id: 'd', label: 'The tone of 点 disappears completely', isCorrect: false }
    ],
    explanation: 'In Erhua fusion, front codas -i and -n drop cleanly before retroflex [ɻ], producing a single r-colored syllable yìdiǎnr.'
  },
  {
    id: 'prq_erhua_shir',
    category: 'erhua',
    prompt: 'What happens to the apical vowel in 事儿 (shìr) when 儿 attaches?',
    hanzi: '事儿',
    citationPinyin: 'shì + ér',
    audioText: '事儿',
    options: [
      { id: 'a', label: 'It inserts a central schwa and fuses into one syllable [ʂəɻ˥˩]', isCorrect: true },
      { id: 'b', label: 'It adds a full second syllable ér', isCorrect: false },
      { id: 'c', label: 'It turns into high front [iɻ]', isCorrect: false },
      { id: 'd', label: 'It nasalizes the vowel [ʂə̃˞]', isCorrect: false }
    ],
    explanation: 'Apical vowels (after z/c/s/zh/ch/sh/r) cannot take direct r-coloring, so they replace with central [əɻ]: shìr [ʂəɻ˥˩].'
  },

  // Category 4: Pinyin Orthography (3 items)
  {
    id: 'prq_ortho_qu',
    category: 'orthography',
    prompt: 'Why is 去 spelled "qù" without two dots, and how is its vowel pronounced?',
    hanzi: '去',
    citationPinyin: 'qù',
    audioText: '去',
    options: [
      { id: 'a', label: 'q never pairs with back [u], so the dots drop while the vowel stays front rounded [y]', isCorrect: true },
      { id: 'b', label: 'It is pronounced with back vowel [u] just like "kù"', isCorrect: false },
      { id: 'c', label: 'Tone 4 removes umlaut dots in all Pinyin words', isCorrect: false },
      { id: 'd', label: 'It is pronounced like English "oo" with spread lips', isCorrect: false }
    ],
    explanation: 'After j, q, x, and y, back [u] never occurs, so Pinyin drops the dots on ü — qù is strictly [tɕʰy˥˩].'
  },
  {
    id: 'prq_ortho_xian',
    category: 'orthography',
    prompt: 'Which Pinyin spelling correctly distinguishes the city 西安 from the single syllable 先?',
    hanzi: '西安',
    citationPinyin: "Xī'ān",
    audioText: '西安',
    options: [
      { id: 'a', label: "Xī'ān — uses an apostrophe before vowel-initial ān", isCorrect: true },
      { id: 'b', label: 'Xīān — no separator is needed between vowels', isCorrect: false },
      { id: 'c', label: 'Xī-yān — insert a "y" glide between syllables', isCorrect: false },
      { id: 'd', label: 'Xiān — identical spelling to 先', isCorrect: false }
    ],
    explanation: "Insert an apostrophe (') whenever a joined second syllable starts with a, o, or e so 西安 (Xī'ān) never merges into 先 (xiān)."
  },
  {
    id: 'prq_ortho_liu',
    category: 'orthography',
    prompt: 'In 六 (liù), which hidden vowel is abbreviated and where does the tone mark go?',
    hanzi: '六',
    citationPinyin: 'liù',
    audioText: '六',
    options: [
      { id: 'a', label: 'Abbreviates i+ou [i̯ou̯], and the tone mark goes on the second vowel (ù)', isCorrect: true },
      { id: 'b', label: 'Abbreviates i+au, and the tone mark goes on the first vowel (ì)', isCorrect: false },
      { id: 'c', label: 'No hidden vowel exists; mark the louder vowel (ì)', isCorrect: false },
      { id: 'd', label: 'Abbreviates i+eu, and both vowels receive tone marks', isCorrect: false }
    ],
    explanation: 'In the abbreviated finals iu (iou) and ui (uei), the tone mark ALWAYS goes on the second vowel: liù, shuǐ.'
  }
];


