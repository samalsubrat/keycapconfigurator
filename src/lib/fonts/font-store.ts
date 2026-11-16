import { useEffect } from 'react'
import { parse, type Font } from 'opentype.js'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import {
  rowToEntry, sortVariants, variantKey,
  type CatalogRow, type FontFamilyEntry, type FontStyle, type FontVariant,
} from './catalog'
import { rememberFontBytes } from './shaping'

/**
 * Fonts available to the editor: the Google Fonts catalogue plus fonts the
 * user uploads. Each variant in use is loaded once as a TrueType/OpenType
 * file; the same bytes are registered with the browser (FontFace) for display
 * and parsed with opentype.js for measuring and for export, so what is on
 * screen is what gets outlined.
 *
 * Not part of the editor's undo history.
 */

export type LoadStatus = 'loading' | 'ready' | 'error'

interface FontState {
  catalogStatus: 'idle' | 'loading' | 'ready' | 'error'
  catalogError: string | null
  google: FontFamilyEntry[]
  uploaded: FontFamilyEntry[]
  /** variantKey → load status of that variant. */
  variants: Record<string, LoadStatus>
  /** variantKey → why it failed to load. */
  errors: Record<string, string>
}

const initialState: FontState = {
  catalogStatus: 'idle',
  catalogError: null,
  google: [],
  uploaded: [],
  variants: {},
  errors: {},
}

export const fontStore = createStore<FontState>()(() => ({ ...initialState }))

export function useFontStore<T>(selector: (state: FontState) => T): T {
  return useStore(fontStore, selector)
}

const loaded = new Map<string, Font>()
const pending = new Map<string, Promise<Font>>()
let googleIndex = new Map<string, FontFamilyEntry>()

/** Fetches a URL; replaceable so tests never touch the network. `null` disables loading. */
type Fetcher = (url: string) => Promise<Response>
let fetcher: Fetcher | null = url => fetch(url)

export function setFontFetcher(next: Fetcher | null): void {
  fetcher = next
}

let catalogRequest: Promise<void> | null = null

export function resetFonts(): void {
  loaded.clear()
  pending.clear()
  googleIndex = new Map()
  catalogRequest = null
  fontStore.setState({ ...initialState }, true)
}

// ── Catalogue ───────────────────────────────────────────────

export function loadFontCatalog(): Promise<void> {
  const fetchFn = fetcher
  if (!fetchFn) return Promise.resolve()
  catalogRequest ??= (async () => {
    fontStore.setState({ catalogStatus: 'loading', catalogError: null })
    try {
      const res = await fetchFn('/api/fonts')
      if (!res.ok) throw new Error(`Font list: HTTP ${res.status}`)
      const rows: unknown = await res.json()
      if (!Array.isArray(rows)) throw new Error('Font list: unexpected response')
      const google = (rows as CatalogRow[]).map(rowToEntry)
      googleIndex = new Map(google.map(entry => [entry.family, entry]))
      fontStore.setState({ catalogStatus: 'ready', google })
    } catch (err) {
      catalogRequest = null
      fontStore.setState({ catalogStatus: 'error', catalogError: err instanceof Error ? err.message : String(err) })
    }
  })()
  return catalogRequest
}

/** Every variant known for a family (uploads and Google combined), or null if the family is unknown. */
export function familyVariants(
  family: string,
  googleList: FontFamilyEntry[] = fontStore.getState().google,
  uploadedList: FontFamilyEntry[] = fontStore.getState().uploaded,
): FontVariant[] | null {
  const uploaded = uploadedList.find(e => e.family === family)
  const google = googleList.find(e => e.family === family)
  if (!uploaded && !google) return null
  const seen = new Set<string>()
  const variants: FontVariant[] = []
  for (const v of [...(uploaded?.variants ?? []), ...(google?.variants ?? [])]) {
    const k = `${v.weight}|${v.style}`
    if (!seen.has(k)) { seen.add(k); variants.push(v) }
  }
  return sortVariants(variants)
}

// ── Loading variants ────────────────────────────────────────

export function getLoadedFont(family: string, weight: number, style: FontStyle): Font | undefined {
  return loaded.get(variantKey(family, weight, style))
}

function setStatus(key: string, status: LoadStatus, error?: string): void {
  fontStore.setState(s => ({
    variants: { ...s.variants, [key]: status },
    errors: error === undefined ? s.errors : { ...s.errors, [key]: error },
  }))
}

/** Make the browser render `family` at this weight/style from these bytes. */
function registerFace(family: string, weight: number, style: FontStyle, bytes: ArrayBuffer): void {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !('fonts' in document)) return
  const face = new FontFace(family, bytes, { weight: String(weight), style })
  document.fonts.add(face)
  face.load().catch(() => { /* the opentype parse already validated the file */ })
}

function addLoaded(family: string, weight: number, style: FontStyle, font: Font, bytes: ArrayBuffer): void {
  const key = variantKey(family, weight, style)
  loaded.set(key, font)
  // The same bytes shape complex scripts (shaping.ts).
  rememberFontBytes(font, bytes)
  registerFace(family, weight, style, bytes)
  setStatus(key, 'ready')
}

/**
 * Load one variant (from an upload already in memory, or from Google through
 * /api/fonts/file). Resolves with the parsed font; the status is also
 * recorded in the store, so callers may ignore the promise.
 */
export function ensureFont(family: string, weight: number, style: FontStyle): Promise<Font> {
  const key = variantKey(family, weight, style)
  const ready = loaded.get(key)
  if (ready) return Promise.resolve(ready)
  const inFlight = pending.get(key)
  if (inFlight) return inFlight

  const fetchFn = fetcher
  if (!fetchFn) {
    if (fontStore.getState().variants[key] !== 'error') setStatus(key, 'error', 'Font loading is disabled')
    return Promise.reject(new Error(`${family} ${weight} ${style}: font loading is disabled`))
  }
  if (fontStore.getState().catalogStatus === 'ready' && !googleIndex.has(family)) {
    const message = `${family} ${weight} ${style} is not loaded (upload it, or pick a Google font)`
    if (fontStore.getState().variants[key] !== 'error') setStatus(key, 'error', message)
    return Promise.reject(new Error(message))
  }

  const request = (async () => {
    setStatus(key, 'loading')
    try {
      const params = new URLSearchParams({ family, weight: String(weight), style })
      const res = await fetchFn(`/api/fonts/file?${params}`)
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        const detail = typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string' ? body.error : `HTTP ${res.status}`
        throw new Error(detail)
      }
      const bytes = await res.arrayBuffer()
      const font = parse(bytes)
      addLoaded(family, weight, style, font, bytes)
      return font
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setStatus(key, 'error', message)
      throw new Error(`${family} ${weight} ${style}: ${message}`)
    } finally {
      pending.delete(key)
    }
  })()
  pending.set(key, request)
  return request
}

/** Load a variant for display; failures are only recorded in the store. */
export function requestFont(family: string, weight: number, style: FontStyle): void {
  ensureFont(family, weight, style).catch(() => { /* status is in the store */ })
}

/** Triggers loading of a variant and re-renders when its status changes. */
export function useFont(family: string, weight: number, style: FontStyle): Font | undefined {
  const key = variantKey(family, weight, style)
  const status = useFontStore(s => s.variants[key])
  useEffect(() => {
    if (status === undefined) requestFont(family, weight, style)
  }, [status, family, weight, style])
  return status === 'ready' ? loaded.get(key) : undefined
}

// ── Uploads ─────────────────────────────────────────────────

export interface UploadedFont extends FontVariant {
  family: string
}

const englishName = (value: unknown): string | undefined =>
  typeof value === 'object' && value !== null && 'en' in value && typeof value.en === 'string' && value.en.trim() !== ''
    ? value.en.trim()
    : undefined

/**
 * Family name of a font: the typographic ("preferred") family when present,
 * so "Inter SemiBold" files join the "Inter" family. The opentype.js typings
 * do not declare that name, so it is read defensively.
 */
function nameOf(font: Font): string | undefined {
  const names: object = font.names
  const preferred = 'preferredFamily' in names ? englishName(names.preferredFamily) : undefined
  return preferred ?? englishName(font.names.fontFamily)
}

/**
 * Add a font from its bytes (TTF, OTF or WOFF). The family, weight and style
 * are read from the font's own tables. Variable fonts are refused: export
 * outlines a single static instance, which would not match the screen.
 */
export function addFontBytes(bytes: ArrayBuffer, fileName = 'font'): UploadedFont {
  let font: Font
  try {
    font = parse(bytes)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new Error(`${fileName}: not a TTF, OTF or WOFF font (${detail})`)
  }
  if ('fvar' in font.tables && font.tables.fvar) {
    throw new Error(`${fileName}: variable fonts are not supported; upload the static weights (for example "Family-Bold.ttf")`)
  }
  const family = nameOf(font)
  if (!family) throw new Error(`${fileName}: the font has no family name`)
  const os2 = font.tables.os2
  const weight = typeof os2?.usWeightClass === 'number' && os2.usWeightClass > 0 ? os2.usWeightClass : 400
  const italic = (typeof os2?.fsSelection === 'number' && (os2.fsSelection & 1) === 1)
    || (typeof font.tables.head?.macStyle === 'number' && (font.tables.head.macStyle & 2) === 2)
  const style: FontStyle = italic ? 'italic' : 'normal'

  addLoaded(family, weight, style, font, bytes)
  fontStore.setState(s => {
    const existing = s.uploaded.find(e => e.family === family)
    const variants = existing?.variants.some(v => v.weight === weight && v.style === style)
      ? existing.variants
      : sortVariants([...(existing?.variants ?? []), { weight, style }])
    const entry: FontFamilyEntry = { family, source: 'upload', variants }
    return { uploaded: [...s.uploaded.filter(e => e.family !== family), entry].sort((a, b) => a.family.localeCompare(b.family)) }
  })
  return { family, weight, style }
}

export async function addFontFiles(files: Iterable<File>): Promise<{ added: UploadedFont[]; errors: string[] }> {
  const added: UploadedFont[] = []
  const errors: string[] = []
  for (const file of files) {
    try {
      added.push(addFontBytes(await file.arrayBuffer(), file.name))
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }
  }
  return { added, errors }
}
