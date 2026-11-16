import { Path, type Font } from 'opentype.js'
import { useEffect, useSyncExternalStore } from 'react'

/**
 * Text shaping for complex scripts, with HarfBuzz (the shaping engine the
 * browser itself uses).
 *
 * opentype.js draws text glyph by glyph, which is right for Latin, Cyrillic,
 * Greek, kana, Hangul and Han, but not for scripts whose glyphs change with
 * their neighbours: Indic conjuncts (क्ष), vowel signs that move before their
 * consonant (ि), Arabic joining and lam-alef, Thai, Khmer and Myanmar marks.
 * Text that needs it is shaped here instead, from the same font bytes, so the
 * measured and exported outlines match what the browser draws.
 *
 * HarfBuzz is WebAssembly, loaded on demand: `ensureShaper()` before
 * measuring or exporting such text; until then `shaperReady()` is false and
 * callers treat the text like a font that is still loading.
 *
 * The browser loads it from public/vendor/harfbuzzjs/ (a copy of the
 * harfbuzzjs package's dist files, checked by a test), not through the
 * bundler: its Emscripten loader imports Node's "module" built-in, which the
 * client bundle cannot resolve. Tests load the package itself.
 */

type HarfBuzz = typeof import('harfbuzzjs')

/** Where the browser loads HarfBuzz from (public/vendor/harfbuzzjs/index.mjs). */
export const HARFBUZZ_URL = '/vendor/harfbuzzjs/index.mjs'

const browserLoader = (): Promise<HarfBuzz> => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ HARFBUZZ_URL)
let loader: () => Promise<HarfBuzz> = browserLoader

/** Replace how HarfBuzz is loaded (tests load the npm package). Pass null for the browser's. */
export function setShaperLoader(next: (() => Promise<HarfBuzz>) | null): void {
  loader = next ?? browserLoader
}

let hb: HarfBuzz | null = null
let loading: Promise<HarfBuzz> | null = null
let failure: string | null = null
const listeners = new Set<() => void>()

/** Load HarfBuzz once. Rejects if it cannot be loaded (the error is kept for `shaperError`). */
export function ensureShaper(): Promise<void> {
  if (hb) return Promise.resolve()
  loading ??= loader()
    .then(mod => {
      hb = mod
      failure = null
      return mod
    })
    .catch((err: unknown) => {
      failure = `The text shaper could not be loaded: ${err instanceof Error ? err.message : String(err)}`
      loading = null
      throw new Error(failure)
    })
    .finally(() => { for (const listener of listeners) listener() })
  return loading.then(() => undefined)
}

export function shaperReady(): boolean {
  return hb !== null
}

export function shaperError(): string | null {
  return failure
}

/** Be told when the shaper finishes loading (or fails). */
export function onShaperChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const snapshot = (): string => (hb ? 'ready' : failure ?? 'idle')

/**
 * For components: whether the shaper is ready, loading it when `needed`.
 * Re-renders when it finishes loading or fails.
 */
export function useShaper(needed: boolean): { ready: boolean; error: string | null } {
  useSyncExternalStore(onShaperChange, snapshot, snapshot)
  useEffect(() => {
    // A failure is kept in `shaperError` and shown by the caller.
    if (needed && !hb) ensureShaper().catch(() => {})
  }, [needed])
  return { ready: hb !== null, error: failure }
}

// ── Which text needs shaping ─────────────────────────────────

/**
 * Scripts whose rendering depends on shaping, and combining marks of any
 * script. Text without these is drawn glyph by glyph as before.
 */
const COMPLEX = new RegExp([
  '\\p{M}', '\\u200C', '\\u200D',
  ...['Arabic', 'Syriac', 'Thaana', 'Nko', 'Mongolian', 'Phags_Pa', 'Hebrew',
    'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala',
    'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Khmer', 'Javanese', 'Buginese', 'Chakma', 'Tai_Le', 'Balinese', 'Sundanese',
  ].map(s => `\\p{Script=${s}}`),
].join('|'), 'u')

export function needsShaping(text: string): boolean {
  return COMPLEX.test(text)
}

// ── Shaping ──────────────────────────────────────────────────

const bytesOf = new WeakMap<Font, ArrayBuffer>()
const hbFonts = new WeakMap<Font, { font: InstanceType<HarfBuzz['Font']>; upem: number }>()

/** Keep a parsed font's file, so it can be shaped. The font store calls this for every font it loads. */
export function rememberFontBytes(font: Font, bytes: ArrayBuffer): void {
  bytesOf.set(font, bytes)
}

function hbFontFor(api: HarfBuzz, font: Font): { font: InstanceType<HarfBuzz['Font']>; upem: number } {
  const cached = hbFonts.get(font)
  if (cached) return cached
  const bytes = bytesOf.get(font)
  if (!bytes) throw new Error('This font cannot be shaped: its file is not known')
  const face = new api.Face(new api.Blob(bytes.slice(0)))
  const entry = { font: new api.Font(face), upem: face.upem }
  hbFonts.set(font, entry)
  return entry
}

/** HarfBuzz path data: absolute M, L, Q, C and Z, in font units, y up. */
function appendGlyphPath(path: Path, data: string, x: number, y: number, scale: number): void {
  const X = (v: number) => x + v * scale
  const Y = (v: number) => y - v * scale
  for (const [, op, args] of data.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = (args.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
    if (op === 'M') path.moveTo(X(n[0]), Y(n[1]))
    else if (op === 'L') path.lineTo(X(n[0]), Y(n[1]))
    else if (op === 'Q') path.quadraticCurveTo(X(n[0]), Y(n[1]), X(n[2]), Y(n[3]))
    else if (op === 'C') path.curveTo(X(n[0]), Y(n[1]), X(n[2]), Y(n[3]), X(n[4]), Y(n[5]))
    else path.close()
  }
}

export interface ShapedText {
  path: Path
  /** Advance width, in the units of `size`. */
  advance: number
}

/**
 * Shape and outline `text` with `font`, its baseline starting at (x, y),
 * y down as in SVG. `letterSpacing` (em) is added after every cluster, as the
 * browser adds it after every character it draws as one.
 */
export function shapeText(font: Font, text: string, x: number, y: number, size: number, letterSpacing = 0): ShapedText {
  if (!hb) throw new Error('The text shaper is not loaded')
  const { font: hbFont, upem } = hbFontFor(hb, font)
  const buffer = new hb.Buffer()
  buffer.addText(text)
  buffer.guessSegmentProperties()
  hb.shape(hbFont, buffer)
  const infos = buffer.getGlyphInfos()
  const positions = buffer.getGlyphPositions()
  const scale = size / upem
  const spacing = letterSpacing * size
  const path = new Path()
  let penX = 0, penY = 0
  infos.forEach((info, i) => {
    const p = positions[i]
    appendGlyphPath(path, hbFont.glyphToPath(info.codepoint), x + penX + p.xOffset * scale, y - (penY + p.yOffset) * scale, scale)
    penX += p.xAdvance * scale
    penY += p.yAdvance * scale
    const next = infos[i + 1]
    if (spacing !== 0 && (!next || next.cluster !== info.cluster)) penX += spacing
  })
  return { path, advance: penX }
}

/** Forget loaded HarfBuzz fonts (tests). The shaper itself stays loaded. */
export function resetShaping(): void {
  // WeakMaps release their entries with their fonts; nothing else is cached.
  failure = null
}
