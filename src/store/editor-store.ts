import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'
import {
  defaultTheme,
  type BoardPicture, type ElementOverrides, type ElementStyleOverride, type KeycapProfile, type LayerEdits, type PageId, type SVGTheme,
} from '@/app/types'
import { DEFAULT_KEYBOARD, type KeyboardSettings } from '@/lib/keyboard/apply'
import { DEFAULT_PROFILE } from '@/lib/profiles'
import { DEFAULT_HIDDEN_LAYER_IDS } from '@/lib/svg/template-model'

enablePatches()

/** The part of the state that undo/redo covers. */
export interface EditorDocument {
  theme: SVGTheme
  overrides: ElementOverrides
  /** Layers added to, removed from or reordered on keys (src/lib/layers.ts). */
  layers: LayerEdits
  /** The Language and Sub-legend settings (src/lib/keyboard/apply.ts). */
  keyboard: KeyboardSettings
  /** The keycap profile the design is for (src/lib/profiles.ts). */
  profile: KeycapProfile
  /** One picture over the whole board, or none (src/lib/board-picture.ts). */
  boardPicture: BoardPicture | null
}

interface HistoryEntry {
  patches: Patch[]
  inversePatches: Patch[]
  coalesceKey: string | null
  time: number
}

export type SelectMode = 'replace' | 'toggle' | 'add'

export interface PatchOptions {
  coalesceKey?: string
  /** Merge with the previous step of the same key regardless of the time between them. */
  gesture?: boolean
}

export interface EditorNotice {
  kind: 'info' | 'error'
  text: string
}

export interface EditorState extends EditorDocument {
  activePage: PageId
  /** Selected design element ids (key ids and layer ids). Not part of history. */
  selection: string[]
  /** Hidden layer ids. View state, not part of history. */
  hiddenIds: string[]
  /** Show each key's size in units on the design page. View state, not part of history. */
  showKeycapUnits: boolean
  /** The design's name. Saved with the design, but renaming is not an undo step. */
  designName: string
  /** A message about saving, restoring or opening a design. View state, not part of history. */
  notice: EditorNotice | null
  history: { past: HistoryEntry[]; future: HistoryEntry[] }

  setActivePage: (page: PageId) => void
  setDesignName: (name: string) => void
  setNotice: (notice: EditorNotice | null) => void
  /** Replace the document with an opened design, as one undo step. The name is replaced too. */
  importDesign: (design: EditorDocument & { name: string }) => void
  /** Start from a saved design (autosave restore): replaces the document and clears history. */
  restoreDesign: (design: EditorDocument & { name: string }) => void
  /**
   * The only way to change the document (`theme`, `overrides`, `layers`, `keyboard`, `profile`,
   * `boardPicture`). The recipe mutates a
   * draft; the change is recorded as one undo step. Edits that share a
   * `coalesceKey` and follow each other within COALESCE_WINDOW_MS merge into
   * the previous step. With `gesture`, they merge however long ago the
   * previous one was: one pointer drag is one step, pauses included.
   */
  applyPatch: (recipe: (draft: EditorDocument) => void, options?: PatchOptions) => void
  /**
   * Take back the latest step if it has this coalesce key, without making it
   * redoable (a cancelled drag). Returns false if the latest step is another.
   */
  revertStep: (coalesceKey: string) => boolean
  undo: () => void
  redo: () => void
  select: (ids: string | string[], mode?: SelectMode) => void
  clearSelection: () => void
  setHiddenIds: (ids: string[]) => void
  setShowKeycapUnits: (show: boolean) => void
  /**
   * Merge a per-element result into each element's overrides, as one
   * coalescable step (by default per set of ids).
   */
  updateOverrides: (
    ids: string[],
    update: (current: ElementStyleOverride, id: string) => ElementStyleOverride,
    options?: PatchOptions,
  ) => void
  /** Merge `override` into each element's overrides, as one coalescable step. */
  setOverride: (ids: string[], override: ElementStyleOverride) => void
  /** Merge `patch` into the theme, as one coalescable step per property set. */
  setTheme: (patch: Partial<SVGTheme>) => void
  /** Change the Language or Sub-legend setting, as one undo step. */
  setKeyboard: (patch: Partial<KeyboardSettings>) => void
  /** Change the keycap profile, as one undo step. */
  setProfile: (profile: KeycapProfile) => void
}

export const COALESCE_WINDOW_MS = 500
export const DEFAULT_DESIGN_NAME = 'Keycap Configurator'
const HISTORY_LIMIT = 200

const documentOf = (state: EditorDocument): EditorDocument => ({
  theme: state.theme,
  overrides: state.overrides,
  layers: state.layers,
  keyboard: state.keyboard,
  profile: state.profile,
  boardPicture: state.boardPicture,
})

export interface EditorStoreOptions {
  /** Clock used for coalescing; injectable for tests. */
  now?: () => number
}

export function createEditorStore(options: EditorStoreOptions = {}): StoreApi<EditorState> {
  const now = options.now ?? Date.now

  return createStore<EditorState>()((set, get) => ({
    activePage: 'design',
    theme: { ...defaultTheme },
    overrides: {},
    layers: {},
    keyboard: { ...DEFAULT_KEYBOARD },
    profile: DEFAULT_PROFILE,
    boardPicture: null,
    selection: [],
    hiddenIds: [...DEFAULT_HIDDEN_LAYER_IDS],
    showKeycapUnits: false,
    designName: DEFAULT_DESIGN_NAME,
    notice: null,
    history: { past: [], future: [] },

    setActivePage: page => set({ activePage: page }),

    setDesignName: name => set({ designName: name }),

    setNotice: notice => set({ notice }),

    importDesign: ({ name, theme, overrides, layers, keyboard, profile, boardPicture }) => {
      get().applyPatch(draft => {
        draft.theme = theme
        draft.overrides = overrides
        draft.layers = layers
        draft.keyboard = keyboard
        draft.profile = profile
        draft.boardPicture = boardPicture
      })
      set({ designName: name })
    },

    restoreDesign: ({ name, theme, overrides, layers, keyboard, profile, boardPicture }) => {
      set({ theme, overrides, layers, keyboard, profile, boardPicture, designName: name, history: { past: [], future: [] } })
    },

    applyPatch: (recipe, patchOptions) => {
      const state = get()
      const [next, patches, inversePatches] = produceWithPatches(documentOf(state), recipe)
      if (patches.length === 0) return

      const time = now()
      const coalesceKey = patchOptions?.coalesceKey ?? null
      const past = [...state.history.past]
      const last = past[past.length - 1]
      const continues = last !== undefined && coalesceKey !== null && last.coalesceKey === coalesceKey
      if (continues && (patchOptions?.gesture === true || time - last.time <= COALESCE_WINDOW_MS)) {
        past[past.length - 1] = {
          patches: [...last.patches, ...patches],
          inversePatches: [...inversePatches, ...last.inversePatches],
          coalesceKey,
          time,
        }
      } else {
        past.push({ patches, inversePatches, coalesceKey, time })
        if (past.length > HISTORY_LIMIT) past.shift()
      }
      // A new edit always invalidates whatever could have been redone.
      set({ ...next, history: { past, future: [] } })
    },

    revertStep: coalesceKey => {
      const state = get()
      const entry = state.history.past[state.history.past.length - 1]
      if (!entry || entry.coalesceKey !== coalesceKey) return false
      set({
        ...applyPatches(documentOf(state), entry.inversePatches),
        history: { past: state.history.past.slice(0, -1), future: state.history.future },
      })
      return true
    },

    undo: () => {
      const state = get()
      const entry = state.history.past[state.history.past.length - 1]
      if (!entry) return
      set({
        ...applyPatches(documentOf(state), entry.inversePatches),
        history: {
          past: state.history.past.slice(0, -1),
          // The restored entry must never absorb a later edit.
          future: [...state.history.future, { ...entry, coalesceKey: null }],
        },
      })
    },

    redo: () => {
      const state = get()
      const entry = state.history.future[state.history.future.length - 1]
      if (!entry) return
      set({
        ...applyPatches(documentOf(state), entry.patches),
        history: {
          past: [...state.history.past, { ...entry, coalesceKey: null }],
          future: state.history.future.slice(0, -1),
        },
      })
    },

    select: (ids, mode = 'replace') => {
      const list = [...new Set(typeof ids === 'string' ? [ids] : ids)]
      const current = get().selection
      if (mode === 'replace') {
        set({ selection: list })
      } else if (mode === 'add') {
        set({ selection: [...current, ...list.filter(id => !current.includes(id))] })
      } else {
        const removed = current.filter(id => !list.includes(id))
        const added = list.filter(id => !current.includes(id))
        set({ selection: [...removed, ...added] })
      }
    },

    clearSelection: () => {
      if (get().selection.length > 0) set({ selection: [] })
    },

    setHiddenIds: ids => set({ hiddenIds: [...new Set(ids)] }),

    setShowKeycapUnits: show => set({ showKeycapUnits: show }),

    updateOverrides: (ids, update, options) => {
      if (ids.length === 0) return
      get().applyPatch(
        draft => {
          for (const id of ids) {
            const current: ElementStyleOverride = draft.overrides[id] ?? {}
            const changes = Object.entries(update(current, id))
            // Skip elements the update does not actually change, so a no-op
            // (picking the value already set) records no undo step.
            if (changes.every(([name, value]) => Object.entries(current).find(([n]) => n === name)?.[1] === value)) continue
            draft.overrides[id] = { ...current, ...Object.fromEntries(changes) }
          }
        },
        { coalesceKey: `override:${[...ids].sort().join('|')}`, ...options },
      )
    },

    setOverride: (ids, override) => get().updateOverrides(ids, () => override),

    setTheme: patch => {
      get().applyPatch(
        draft => {
          draft.theme = { ...draft.theme, ...patch }
        },
        { coalesceKey: `theme:${Object.keys(patch).sort().join('|')}` },
      )
    },

    setKeyboard: patch => {
      get().applyPatch(draft => {
        draft.keyboard = { ...draft.keyboard, ...patch }
      })
    },

    setProfile: profile => {
      get().applyPatch(draft => {
        draft.profile = profile
      })
    },
  }))
}

/** The app's single editor store. */
export const editorStore = createEditorStore()

export function useEditorStore<T>(selector: (state: EditorState) => T): T {
  return useStore(editorStore, selector)
}

export const selectCanUndo = (state: EditorState): boolean => state.history.past.length > 0
export const selectCanRedo = (state: EditorState): boolean => state.history.future.length > 0
