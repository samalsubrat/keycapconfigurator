/**
 * Writing systems: which script a piece of text is in, and which Google
 * Fonts subset covers it. Shared by the keyboard-layout generator, the
 * keyboard layouts and the font picker.
 */

/** Scripts the keyboard layouts use (Unicode script property names). */
export const SCRIPTS = [
  'Latin', 'Cyrillic', 'Greek', 'Armenian', 'Georgian', 'Hebrew', 'Arabic', 'Syriac', 'Thaana', 'Nko',
  'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala',
  'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Khmer', 'Mongolian', 'Phags_Pa', 'Tai_Le', 'Ol_Chiki', 'Chakma',
  'Ethiopic', 'Cherokee', 'Canadian_Aboriginal', 'Ogham', 'Runic', 'Gothic', 'Old_Italic', 'Tifinagh',
  'Osmanya', 'Buginese', 'Javanese', 'Lisu', 'Hangul', 'Hiragana', 'Katakana', 'Han', 'Bopomofo',
] as const

export type ScriptName = (typeof SCRIPTS)[number]

const PATTERNS: ReadonlyArray<[ScriptName, RegExp]> = SCRIPTS.map(s => [s, new RegExp(`\\p{Script=${s}}`, 'u')])

/** The script of one character, if it is one of SCRIPTS (digits, punctuation and marks have none). */
export function scriptOfChar(ch: string): ScriptName | null {
  for (const [script, pattern] of PATTERNS) if (pattern.test(ch)) return script
  return null
}

/** The scripts used in a text, in order of first appearance. */
export function scriptsOf(text: string): ScriptName[] {
  const found: ScriptName[] = []
  for (const ch of text) {
    const script = scriptOfChar(ch)
    if (script && !found.includes(script)) found.push(script)
  }
  return found
}

/** Google Fonts subset of a script, where it is not simply the lower-case name with dashes. */
const SUBSET_OF: Partial<Record<ScriptName, string>> = {
  Hiragana: 'japanese', Katakana: 'japanese', Hangul: 'korean', Han: 'chinese-traditional', Bopomofo: 'chinese-traditional',
}

/** The Google Fonts subset that covers a script ("Devanagari" → "devanagari"). */
export function subsetOfScript(script: ScriptName): string {
  return SUBSET_OF[script] ?? script.toLowerCase().replace(/_/g, '-')
}

/**
 * Scripts drawn with the editor's theme font (Inter covers them, like the
 * artwork's own legends); every other script gets a font of its own.
 */
export const THEME_SCRIPTS: ReadonlySet<ScriptName> = new Set<ScriptName>(['Latin', 'Cyrillic', 'Greek'])
