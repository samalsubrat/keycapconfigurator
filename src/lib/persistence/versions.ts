import type { StoreApi } from 'zustand/vanilla'
import { createStore } from 'zustand/vanilla'
import { defaultTheme } from '@/app/types'
import { addSavedFonts } from '@/lib/fonts/font-store'
import { DEFAULT_KEYBOARD } from '@/lib/keyboard/apply'
import { DEFAULT_PROFILE } from '@/lib/profiles'
import type { DesignModel } from '@/lib/svg/design-model'
import type { EditorState } from '@/store/editor-store'
import { parseDesign, savedDesignOf, serializeDesign, type SavedDesign } from './design-file'

/**
 * Starting over, and the last few versions of the design to go back to.
 *
 * A version is the whole design file (design-file.ts), recorded when the
 * person saves it (Save file, Save this version) and, so nothing is lost by
 * accident, just before starting over or opening another design over it. The
 * last MAX_VERSIONS are kept in this browser's IndexedDB (the localStorage
 * autosave has only a few megabytes, and versions carry their pictures).
 * Opening a version goes through parseDesign like any design file, as one
 * undo step.
 */

export const MAX_VERSIONS = 3

export type VersionReason = 'saved' | 'before-reset' | 'before-open'

export const REASON_LABEL: Record<VersionReason, string> = {
  saved: 'Saved',
  'before-reset': 'Before starting over',
  'before-open': 'Before opening another design',
}

export interface DesignVersion {
  id: string
  savedAt: number
  name: string
  reason: VersionReason
  /** The design file's text. */
  text: string
}

export interface VersionStorage {
  load: () => Promise<DesignVersion[]>
  save: (versions: DesignVersion[]) => Promise<void>
}

const REASONS: readonly string[] = ['saved', 'before-reset', 'before-open']

/** The stored list, keeping only well-formed entries (the text itself is checked when opened). */
function readList(value: unknown): DesignVersion[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is DesignVersion =>
    typeof v === 'object' && v !== null
    && typeof v.id === 'string' && typeof v.savedAt === 'number' && typeof v.name === 'string'
    && typeof v.text === 'string' && REASONS.includes(v.reason),
  ).slice(0, MAX_VERSIONS)
}

/** Versions in memory only: where IndexedDB is missing (tests, some private modes). */
export function memoryVersionStorage(): VersionStorage {
  let list: DesignVersion[] = []
  return {
    load: async () => list,
    save: async next => { list = next },
  }
}

const DB_NAME = 'keycap-configurator'
const STORE = 'versions'
const KEY = 'recent'

function indexedDbStorage(): VersionStorage | null {
  if (typeof indexedDB === 'undefined') return null
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE) }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'))
  })
  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = work(db.transaction(STORE, mode).objectStore(STORE))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
      })
    } finally {
      db.close()
    }
  }
  return {
    load: async () => readList(await run('readonly', store => store.get(KEY))),
    save: async versions => { await run('readwrite', store => store.put(versions, KEY)) },
  }
}

let storage: VersionStorage = indexedDbStorage() ?? memoryVersionStorage()

/** Replace where versions are kept (tests). Pass null for the browser's IndexedDB, or memory where there is none. */
export function setVersionStorage(next: VersionStorage | null): void {
  storage = next ?? indexedDbStorage() ?? memoryVersionStorage()
  versionsStore.setState({ versions: [], loaded: false })
}

/** The versions, for the UI: loaded once, then kept in step with every record. */
export const versionsStore = createStore<{ versions: DesignVersion[]; loaded: boolean }>()(() => ({ versions: [], loaded: false }))

export async function loadVersions(): Promise<DesignVersion[]> {
  try {
    const versions = readList(await storage.load())
    versionsStore.setState({ versions, loaded: true })
    return versions
  } catch {
    versionsStore.setState({ loaded: true })
    return versionsStore.getState().versions
  }
}

/** Whether a design is the one the editor starts with (nothing to keep). The name does not count. */
export function isBlankDesign(design: SavedDesign): boolean {
  const theme = design.theme
  return Object.keys(design.overrides).length === 0
    && Object.keys(design.layers).length === 0
    && design.boardPicture === null
    && design.keyboard.language === DEFAULT_KEYBOARD.language && design.keyboard.subLegend === DEFAULT_KEYBOARD.subLegend
    && design.profile === DEFAULT_PROFILE
    && (Object.keys(defaultTheme) as (keyof typeof defaultTheme)[]).every(k => theme[k] === defaultTheme[k])
}

let counter = 0

/**
 * Record the design as the newest version. A blank design is not recorded,
 * nor one the same as the newest version already kept (that one's time is
 * brought up to date instead). Returns the versions kept.
 */
export async function recordVersion(design: SavedDesign, reason: VersionReason, now: number = Date.now()): Promise<DesignVersion[]> {
  if (isBlankDesign(design)) return versionsStore.getState().versions
  const current = await loadVersions()
  const text = serializeDesign(design)
  const rest = current.filter(v => v.text !== text)
  const version: DesignVersion = { id: `${now.toString(36)}-${(counter++).toString(36)}`, savedAt: now, name: design.name, reason, text }
  const next = [version, ...rest].slice(0, MAX_VERSIONS)
  try {
    await storage.save(next)
  } catch {
    // Storage refused (full, or blocked): keep the list for this session at least.
  }
  versionsStore.setState({ versions: next, loaded: true })
  return next
}

type Store = StoreApi<EditorState>

/** Open a version over the current design, as one undo step. `artwork` is the parsed artwork. */
export function openVersion(store: Store, artwork: DesignModel, version: DesignVersion): boolean {
  const result = parseDesign(version.text, artwork)
  const { setNotice, importDesign } = store.getState()
  if (!result.ok) {
    setNotice({ kind: 'error', text: `That version could not be opened. ${result.error}` })
    return false
  }
  addSavedFonts(result.design.fonts)
  importDesign(result.design)
  setNotice({ kind: 'info', text: `Opened the version of “${result.design.name || 'your design'}” from ${new Date(version.savedAt).toLocaleString()}. Undo goes back.` })
  return true
}

/**
 * Start over: every change cleared (colours, legends, layers, pictures,
 * Language and Sub-legend, profile, board picture), as one undo step. The
 * design keeps its name. Returns false when there was nothing to clear.
 */
export function startOver(store: Store): boolean {
  const state = store.getState()
  if (isBlankDesign(savedDesignOf(state))) return false
  state.applyPatch(draft => {
    draft.theme = { ...defaultTheme }
    draft.overrides = {}
    draft.layers = {}
    draft.keyboard = { ...DEFAULT_KEYBOARD }
    draft.profile = DEFAULT_PROFILE
    draft.boardPicture = null
  })
  store.getState().clearSelection()
  store.getState().setNotice({ kind: 'info', text: 'Started over. Undo brings your design back; it is also kept in Recent versions.' })
  return true
}
