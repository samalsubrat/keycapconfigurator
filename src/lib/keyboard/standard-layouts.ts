import type { ScriptName } from '@/lib/fonts/scripts'

/**
 * Keyboard layouts that are national or de-facto standards but are not in
 * the CLDR keyboard data: kana, Hangul and the two Chinese input layouts
 * printed on keycaps. Entered by hand from the published standards; each
 * value is [unshifted, shifted], by ISO 9995 key position (D13 is the ANSI
 * backslash key, which is JIS C12).
 *
 * Keys a layout gives no character to are left out: as the main language
 * they keep the artwork's own legend, as a sub-legend they print nothing.
 */

export interface StandardLayout {
  id: string
  locale: string
  language: string
  name: string
  script: ScriptName
  keys: Readonly<Record<string, readonly [string, string]>>
}

const letters = (row: string, positions: string[]): Record<string, readonly [string, string]> =>
  Object.fromEntries([...row].map((ch, i) => [positions[i], [ch, ''] as const]))

const D = ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11', 'D12', 'D13']
const C = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10', 'C11']
const B = ['B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10']
const E = ['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10', 'E11', 'E12']

export const STANDARD_LAYOUTS: readonly StandardLayout[] = [
  {
    // JIS X 6002. The JIS-only keys ¥ (ー, E13) and \ (ろ, B11) have no place on this board.
    id: 'std-ja-kana',
    locale: 'ja',
    language: 'Japanese',
    name: 'Kana (JIS X 6002)',
    script: 'Hiragana',
    keys: {
      E01: ['ぬ', ''], E02: ['ふ', ''], E03: ['あ', 'ぁ'], E04: ['う', 'ぅ'], E05: ['え', 'ぇ'], E06: ['お', 'ぉ'],
      E07: ['や', 'ゃ'], E08: ['ゆ', 'ゅ'], E09: ['よ', 'ょ'], E10: ['わ', 'を'], E11: ['ほ', ''], E12: ['へ', ''],
      D01: ['た', ''], D02: ['て', ''], D03: ['い', 'ぃ'], D04: ['す', ''], D05: ['か', ''], D06: ['ん', ''],
      D07: ['な', ''], D08: ['に', ''], D09: ['ら', ''], D10: ['せ', ''], D11: ['゛', ''], D12: ['゜', '「'], D13: ['む', '」'],
      C01: ['ち', ''], C02: ['と', ''], C03: ['し', ''], C04: ['は', ''], C05: ['き', ''], C06: ['く', ''],
      C07: ['ま', ''], C08: ['の', ''], C09: ['り', ''], C10: ['れ', ''], C11: ['け', ''],
      B01: ['つ', 'っ'], B02: ['さ', ''], B03: ['そ', ''], B04: ['ひ', ''], B05: ['こ', ''], B06: ['み', ''],
      B07: ['も', ''], B08: ['ね', '、'], B09: ['る', '。'], B10: ['め', '・'],
    },
  },
  {
    // KS X 5002 (Dubeolsik). Shift gives the tense consonants and the two extra vowels.
    id: 'std-ko-dubeolsik',
    locale: 'ko',
    language: 'Korean',
    name: 'Dubeolsik (KS X 5002)',
    script: 'Hangul',
    keys: {
      D01: ['ㅂ', 'ㅃ'], D02: ['ㅈ', 'ㅉ'], D03: ['ㄷ', 'ㄸ'], D04: ['ㄱ', 'ㄲ'], D05: ['ㅅ', 'ㅆ'],
      D06: ['ㅛ', ''], D07: ['ㅕ', ''], D08: ['ㅑ', ''], D09: ['ㅐ', 'ㅒ'], D10: ['ㅔ', 'ㅖ'],
      ...letters('ㅁㄴㅇㄹㅎㅗㅓㅏㅣ', C),
      ...letters('ㅋㅌㅊㅍㅠㅜㅡ', B),
    },
  },
  {
    // The standard (Dai-E) Zhuyin layout used in Taiwan, with the tone marks.
    id: 'std-zh-zhuyin',
    locale: 'zh-Hant',
    language: 'Chinese (Traditional)',
    name: 'Zhuyin (standard)',
    script: 'Bopomofo',
    keys: {
      ...letters('ㄅㄉˇˋㄓˊ˙ㄚㄞㄢㄦ', E),
      ...letters('ㄆㄊㄍㄐㄔㄗㄧㄛㄟㄣ', D),
      ...letters('ㄇㄋㄎㄑㄕㄘㄨㄜㄠㄤ', C),
      ...letters('ㄈㄌㄏㄒㄖㄙㄩㄝㄡㄥ', B),
    },
  },
  {
    // Cangjie radicals, one per letter key.
    id: 'std-zh-cangjie',
    locale: 'zh-Hant',
    language: 'Chinese (Traditional)',
    name: 'Cangjie',
    script: 'Han',
    keys: {
      ...letters('手田水口廿卜山戈人心', D),
      ...letters('日尸木火土竹十大中', C),
      ...letters('重難金女月弓一', B),
    },
  },
]
