import { ALIGN_INSET } from '@/lib/legend-geometry'
import { defaultParts, keyName, type DesignKey, type DesignLegend, type DesignModel, type LegendFont, type LegendSpan } from '@/lib/svg/design-model'
import { positionOfKey } from './board'
import type { ScriptName } from '@/lib/fonts/scripts'
import { fontOfScript, layoutById, type KeyboardLayout, type KeyChars } from './layouts'

/**
 * The Language and Sub-legend settings, applied to the artwork.
 *
 * Language: the 47 character keys show the chosen layout's characters
 * instead of the artwork's US ones, in the same places. Sub-legend: every
 * character key also gets a smaller legend with the second layout's
 * characters, against its bottom-right corner. Both are derived: nothing of
 * the artwork changes, and a legend's own overrides (text, font, position,
 * colour) still apply on top. A sub-legend is a legend like any other, with
 * the id `<key id>-sub`, so it can be moved, restyled, edited or deleted.
 */

export interface KeyboardSettings {
  /** Layout id for the main legends, or null for the artwork's own (US English). */
  language: string | null
  /** Layout id for the sub-legends, or null for none. */
  subLegend: string | null
}

export const DEFAULT_KEYBOARD: KeyboardSettings = { language: null, subLegend: null }

/** Font size of a sub-legend, in SVG units (the size of the artwork's smallest legends). */
export const SUB_LEGEND_SIZE = 10

/**
 * Where a sub-legend sits, from the key's bottom-right corner: its text ends
 * `right` units in (the inset of the align buttons), and its baseline is
 * `bottom` units up. That keeps it inside the printable area the R1-R2
 * template draws on each slot, which ends 10.5 units above the key's bottom
 * edge; scripts whose marks hang below the baseline sit higher still
 * (DESCENT_EM).
 */
export const SUB_LEGEND_INSET = { right: ALIGN_INSET.x, bottom: 11 } as const

/** How far below the baseline a script's glyphs reach, in em (what the sub-legend leaves room for). */
function descentEm(script: ScriptName): number {
  if (['Latin', 'Cyrillic', 'Greek', 'Armenian', 'Cherokee', 'Runic', 'Gothic', 'Old_Italic', 'Ogham', 'Osmanya', 'Tifinagh', 'Canadian_Aboriginal', 'Ol_Chiki', 'Lisu'].includes(script)) return 0
  if (['Han', 'Hiragana', 'Katakana', 'Hangul', 'Bopomofo'].includes(script)) return 0.12
  // Indic and South-East Asian vowel signs, Arabic, Hebrew and Syriac marks below, Georgian descenders.
  return 0.3
}
/** Distance between the lines of a two-line legend, in em. */
export const LINE_GAP_EM = 1.2

export const subLegendId = (keyId: string): string => `${keyId}-sub`

/** The key of a sub-legend id, or null. */
export function keyOfSubLegend(id: string): string | null {
  const m = /^(.+)-sub$/.exec(id)
  return m && positionOfKey(m[1]) ? m[1] : null
}

// ── Characters as printed ───────────────────────────────────

const LEADING_MARK = /^[‌‍]*\p{M}/u
const DOTTED_CIRCLE = '◌'

/**
 * Accents that Latin layouts type as dead keys, stored as combining marks,
 * and the spacing characters keycaps print for them (a German key shows ´
 * and `, not a mark on a circle).
 */
const SPACING_ACCENT: Readonly<Record<string, string>> = {
  '̀': '`', '́': '´', '̂': '^', '̃': '~', '̄': '¯', '̆': '˘', '̇': '˙',
  '̈': '¨', '̊': '˚', '̋': '˝', '̌': 'ˇ', '̧': '¸', '̨': '˛',
}

/**
 * A layout value as printed on a key: trimmed; a lone dead-key accent as its
 * spacing form; any other value that starts with a combining mark (a vowel
 * sign such as ौ, a tone mark) on a dotted circle, the usual way to show a
 * mark on its own.
 */
export function printedChar(value: string): string {
  const v = value.trim()
  if (v === '') return ''
  if (Object.hasOwn(SPACING_ACCENT, v)) return SPACING_ACCENT[v]
  return LEADING_MARK.test(v) ? `${DOTTED_CIRCLE}${v}` : v
}

const isCasePair = (base: string, shift: string): boolean =>
  shift !== base && base.toLowerCase() === base && base.toUpperCase() === shift

/**
 * What a key prints for its characters, as a top line (shifted) and a bottom
 * line (unshifted). A letter whose shifted form is just its capital prints
 * the capital alone, on top, as keycaps do; a key with one character prints
 * it on the bottom line (or the top, if it is the shifted one).
 */
export function printedLines(chars: KeyChars): { top: string; bottom: string } | null {
  const base = printedChar(chars.base)
  const shift = printedChar(chars.shift)
  if (!base && !shift) return null
  if (!shift || shift === base) return { top: '', bottom: base }
  if (!base) return { top: shift, bottom: '' }
  if (isCasePair(base, shift)) return { top: shift, bottom: '' }
  return { top: shift, bottom: base }
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000

function legendFontOf(layout: KeyboardLayout): LegendFont | undefined {
  const font = fontOfScript(layout.script)
  return font ? { family: font.family, weights: font.weights } : undefined
}

// ── Main legends ─────────────────────────────────────────────

interface Line {
  legend: DesignLegend
  /** The line's y in the legend's own coordinates, and the x of its first span. */
  y: number
  x: number
}

/** The lines a key's legends draw, top to bottom (a legend's spans on one y are one line). */
function linesOf(legends: DesignLegend[]): Line[] {
  const lines: Line[] = []
  for (const legend of [...legends].sort((a, b) => a.anchor.y - b.anchor.y)) {
    const ys: { y: number; x: number }[] = []
    for (const span of legend.spans) if (!ys.some(l => l.y === span.y)) ys.push({ y: span.y, x: span.x })
    ys.sort((a, b) => a.y - b.y)
    for (const { y, x } of ys) lines.push({ legend, y, x })
  }
  return lines
}

/** A legend that prints these lines, in its own font size and coordinates. */
function withLines(legend: DesignLegend, lines: { text: string; x: number; y: number }[], font: LegendFont | undefined): DesignLegend {
  const shown = lines.filter(line => line.text !== '')
  const spans: LegendSpan[] = shown.map(line => ({ text: line.text, x: line.x, y: line.y, letterSpacing: legend.letterSpacing, flows: false }))
  return {
    ...legend,
    text: shown.map(line => line.text).join(''),
    spans,
    node: {
      tag: 'text',
      attrs: { ...legend.node.attrs },
      children: spans.map(span => ({ tag: 'tspan', attrs: { x: String(span.x), y: String(span.y) }, children: [], text: span.text })),
      text: '',
    },
    font,
  }
}

/**
 * The key's legends with the layout's characters. A key drawn with two lines
 * (shifted over unshifted, as "!" over "1") keeps its two lines; a key drawn
 * with one (a letter) prints one, or two when the layout gives the key two
 * different characters, the second below the first.
 */
function localizeKey(legends: DesignLegend[], chars: KeyChars, layout: KeyboardLayout): Map<string, DesignLegend> | null {
  const printed = printedLines(chars)
  const lines = linesOf(legends)
  if (!printed || lines.length === 0) return null
  const font = legendFontOf(layout)
  const texts = lines.length >= 2 ? [printed.top, printed.bottom] : [printed.top, printed.bottom].filter(t => t !== '')
  const byLegend = new Map<string, { text: string; x: number; y: number }[]>()
  texts.forEach((text, i) => {
    const line = lines[Math.min(i, lines.length - 1)]
    const own = byLegend.get(line.legend.id) ?? []
    // A line beyond the key's own lines goes below its last one.
    const y = i < lines.length ? line.y : line.y + (line.legend.fontSize ?? SUB_LEGEND_SIZE) * LINE_GAP_EM * (i - lines.length + 1)
    own.push({ text, x: line.x, y: r3(y) })
    byLegend.set(line.legend.id, own)
  })
  const out = new Map<string, DesignLegend>()
  for (const legend of legends) out.set(legend.id, withLines(legend, byLegend.get(legend.id) ?? [], font))
  return out
}

// ── Sub-legends ──────────────────────────────────────────────

/**
 * How a printed character is compared: without case, and with typographic
 * quotes as the plain ones (the artwork prints ” and ’ on the ' key).
 */
const comparable = (text: string): string => text.toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'")

/** Characters already printed by the key's main legends. */
function printedOn(legends: DesignLegend[]): Set<string> {
  const set = new Set<string>()
  for (const legend of legends) for (const span of legend.spans) if (span.text !== '') set.add(comparable(span.text))
  return set
}

/**
 * The sub-legend of a key: the second layout's characters that the main
 * legends do not already show, one or two lines, ending at the bottom-right
 * corner of the key (the insets the align buttons use).
 */
function subLegendFor(key: DesignKey, main: DesignLegend[], chars: KeyChars, layout: KeyboardLayout): DesignLegend | null {
  const shown = printedOn(main)
  const keep = (value: string): string => (shown.has(comparable(printedChar(value))) ? '' : value)
  const printed = printedLines({ base: keep(chars.base), shift: keep(chars.shift) })
  if (!printed) return null
  const texts = [printed.top, printed.bottom].filter(t => t !== '')
  const anchor = {
    x: r3(key.box.x + key.box.w - SUB_LEGEND_INSET.right),
    y: r3(key.box.y + key.box.h - SUB_LEGEND_INSET.bottom - descentEm(layout.script) * SUB_LEGEND_SIZE),
  }
  const gap = SUB_LEGEND_SIZE * LINE_GAP_EM
  // `+ 0` turns the last line's -0 into 0.
  const spans: LegendSpan[] = texts.map((text, i) => ({ text, x: 0, y: r3(-(texts.length - 1 - i) * gap) + 0, letterSpacing: 0, flows: false }))
  return {
    id: subLegendId(key.id),
    node: {
      tag: 'text',
      attrs: { transform: `translate(${anchor.x} ${anchor.y})` },
      children: spans.map(span => ({ tag: 'tspan', attrs: { x: '0', y: String(span.y) }, children: [], text: span.text })),
      text: '',
    },
    text: texts.join(''),
    className: '',
    fontSize: SUB_LEGEND_SIZE,
    anchor,
    origin: anchor,
    spans,
    letterSpacing: 0,
    classFill: null,
    rowGroup: key.rowGroup,
    keyId: key.id,
    font: legendFontOf(layout),
    textAnchor: 'end',
    role: 'sub',
  }
}

// ── Applying ─────────────────────────────────────────────────

function apply(artwork: DesignModel, language: KeyboardLayout | undefined, sub: KeyboardLayout | undefined): DesignModel {
  const legendById = new Map(artwork.legendById)
  const added: DesignLegend[] = []
  const keys = artwork.keys.map(key => {
    const position = positionOfKey(key.id)
    if (!position) return key
    let main = key.legendIds.flatMap(id => artwork.legendById.get(id) ?? [])
    const chars = language?.keys.get(position)
    const localized = chars && language ? localizeKey(main, chars, language) : null
    if (localized) {
      main = main.map(legend => localized.get(legend.id) ?? legend)
      for (const legend of main) legendById.set(legend.id, legend)
    }
    const subChars = sub?.keys.get(position)
    const subLegend = subChars && sub ? subLegendFor(key, main, subChars, sub) : null
    if (!localized && !subLegend) return key
    if (subLegend) {
      legendById.set(subLegend.id, subLegend)
      added.push(subLegend)
    }
    const legends = subLegend ? [...main, subLegend] : main
    const next: DesignKey = {
      ...key,
      legendIds: legends.map(legend => legend.id),
      parts: defaultParts(legends, key.icons, key.images),
    }
    next.name = keyName(next, main)
    return next
  })
  return {
    ...artwork,
    keys,
    legends: [...artwork.legends.map(legend => legendById.get(legend.id) ?? legend), ...added],
    legendById,
    keyById: new Map(keys.map(key => [key.id, key])),
  }
}

const cache = new WeakMap<DesignModel, Map<string, DesignModel>>()

/**
 * The artwork with the Language and Sub-legend settings applied. Returns the
 * artwork itself when both are off; the same settings give the same model.
 * A layout id that does not exist counts as off.
 */
export function applyKeyboard(artwork: DesignModel, settings: KeyboardSettings): DesignModel {
  const language = settings.language === null ? undefined : layoutById(settings.language)
  const sub = settings.subLegend === null ? undefined : layoutById(settings.subLegend)
  if (!language && !sub) return artwork
  const cacheKey = `${language?.id ?? ''}|${sub?.id ?? ''}`
  let byKey = cache.get(artwork)
  if (!byKey) cache.set(artwork, (byKey = new Map()))
  let model = byKey.get(cacheKey)
  if (!model) byKey.set(cacheKey, (model = apply(artwork, language, sub)))
  return model
}
