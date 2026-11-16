import { Font, Glyph, Path } from 'opentype.js'
import { sortVariants, type FontFamilyEntry, type FontStyle } from '@/lib/fonts/catalog'
import { addFontBytes, fontStore } from '@/lib/fonts/font-store'

/**
 * Real TrueType files built in memory for tests, so nothing touches the
 * network. Every glyph is a box with known metrics (units per em 1000):
 * advance 600, ink from x 50 to 550 and from the baseline up to 700
 * (italic: up to 720, so the two styles can be told apart). Space has no ink.
 */
export const FIXTURE = { unitsPerEm: 1000, advance: 600, inkLeft: 50, inkRight: 550, capHeight: 700, italicHeight: 720 } as const

/**
 * Printable ASCII, Latin-1, the curly quotes used by FullPreview.svg's
 * legends, and what the keyboard-layout tests print: Cyrillic, kana, Hangul
 * jamo, Bopomofo and its tone marks, CJK ideographs, Japanese punctuation
 * and the dotted circle.
 */
function fixtureChars(): string[] {
  const chars: string[] = []
  const range = (from: number, to: number) => { for (let c = from; c <= to; c++) chars.push(String.fromCodePoint(c)) }
  range(0x21, 0x7e)
  range(0xa1, 0xff)
  range(0x2018, 0x201f)
  range(0x0400, 0x04ff)
  range(0x3001, 0x3002)
  range(0x300c, 0x300d)
  range(0x3041, 0x3096)
  range(0x309b, 0x309c)
  range(0x30fb, 0x30fb)
  range(0x3105, 0x312f)
  range(0x3131, 0x318e)
  for (const ch of 'ˇˋˊ˙\u25CC№手田水口廿卜山戈人心日尸木火土竹十大中重難金女月弓一') chars.push(ch)
  return chars
}

const cache = new Map<string, ArrayBuffer>()

export function buildFixtureFont(family: string, weight: number, style: FontStyle): ArrayBuffer {
  const cacheKey = `${family}|${weight}|${style}`
  const cached = cache.get(cacheKey)
  if (cached) return cached.slice(0)

  const height = style === 'italic' ? FIXTURE.italicHeight : FIXTURE.capHeight
  const box = () => {
    const p = new Path()
    p.moveTo(FIXTURE.inkLeft, 0)
    p.lineTo(FIXTURE.inkRight, 0)
    p.lineTo(FIXTURE.inkRight, height)
    p.lineTo(FIXTURE.inkLeft, height)
    p.close()
    return p
  }
  const glyphs = [
    new Glyph({ name: '.notdef', unicode: 0, advanceWidth: FIXTURE.advance, path: new Path() }),
    new Glyph({ name: 'space', unicode: 32, advanceWidth: 250, path: new Path() }),
    ...fixtureChars().map(ch => new Glyph({ name: `u${ch.codePointAt(0)}`, unicode: ch.codePointAt(0) ?? 0, advanceWidth: FIXTURE.advance, path: box() })),
  ]
  const font = new Font({
    familyName: family,
    styleName: style === 'italic' ? 'Italic' : 'Regular',
    unitsPerEm: FIXTURE.unitsPerEm,
    ascender: 800,
    descender: -200,
    glyphs,
  })
  font.tables.os2 = { ...font.tables.os2, usWeightClass: weight, fsSelection: style === 'italic' ? 1 : 64 }
  const bytes = font.toArrayBuffer()
  cache.set(cacheKey, bytes)
  return bytes.slice(0)
}

export interface FixtureFamily {
  family: string
  variants: { weight: number; style: FontStyle }[]
}

/** Families the tests treat as "Google Fonts": listed in the catalogue and already loaded. */
export const FIXTURE_FAMILIES: FixtureFamily[] = [
  {
    family: 'Inter',
    variants: [400, 500, 600, 700].flatMap(weight => [{ weight, style: 'normal' as const }, { weight, style: 'italic' as const }]),
  },
  { family: 'Georgia', variants: [{ weight: 400, style: 'normal' }, { weight: 700, style: 'normal' }, { weight: 400, style: 'italic' }] },
  { family: 'Lobster', variants: [{ weight: 400, style: 'normal' }] },
  // The script fonts the CJK layouts start in (src/lib/keyboard/layouts.ts), at the weights a 600 theme picks.
  ...['Noto Sans JP', 'Noto Sans KR', 'Noto Sans TC'].map(family => ({
    family, variants: [400, 600, 700].map(weight => ({ weight, style: 'normal' as const })),
  })),
]

/** Load the fixture fonts and list them in the catalogue, as if Google Fonts had answered. */
export function installFixtureFonts(): void {
  for (const { family, variants } of FIXTURE_FAMILIES) {
    for (const v of variants) addFontBytes(buildFixtureFont(family, v.weight, v.style), `${family}.ttf`)
  }
  const google: FontFamilyEntry[] = FIXTURE_FAMILIES.map(({ family, variants }) => ({
    family, source: 'google', category: 'Sans Serif', variants: sortVariants(variants),
  }))
  // They were registered through the upload path; present them as catalogue fonts.
  fontStore.setState({ catalogStatus: 'ready', google, uploaded: [] })
}
