import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultTheme } from '@/app/types'
import { createEditorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import { AUTOSAVE_DELAY_MS, AUTOSAVE_KEY, UNREADABLE_KEY, restoreAutosave, startAutosave, type DesignStorage } from './autosave'
import { serializeDesign } from './design-file'

const artwork = loadDesignModel()

function memoryStorage(): DesignStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value) },
  }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('autosave', () => {
  it('saves the document a short while after the last change, once', () => {
    const store = createEditorStore()
    const storage = memoryStorage()
    const setItem = vi.spyOn(storage, 'setItem')
    const autosave = startAutosave(store, storage)

    store.getState().setOverride(['svg-text-31'], { text: 'Ä' })
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1)
    store.getState().setOverride(['svg-text-31'], { text: 'Ö' })
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1)
    expect(setItem).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(JSON.parse(storage.data.get(AUTOSAVE_KEY) ?? '{}').overrides).toEqual({ 'svg-text-31': { text: 'Ö' } })
    autosave.stop()
  })

  it('saves renames, ignores view state, and writes pending changes on flush', () => {
    const store = createEditorStore()
    const storage = memoryStorage()
    const autosave = startAutosave(store, storage)

    store.getState().select('key-r1c01')
    store.getState().setActivePage('r1-r2')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    expect(storage.data.has(AUTOSAVE_KEY)).toBe(false)

    store.getState().setDesignName('Ocean')
    autosave.flush()
    expect(JSON.parse(storage.data.get(AUTOSAVE_KEY) ?? '{}').name).toBe('Ocean')
    autosave.stop()
  })

  it('saves the keycap profile and the board picture, and brings them back', () => {
    const store = createEditorStore()
    const storage = memoryStorage()
    const autosave = startAutosave(store, storage)
    store.getState().setProfile('xda')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    expect(JSON.parse(storage.data.get(AUTOSAVE_KEY) ?? '{}')).toMatchObject({ profile: 'xda', boardPicture: null })

    const boardPicture = { ...fixturePicture(40, 20), box: { x: 0, y: 0, w: 400, h: 200 }, opacity: 75 }
    store.getState().applyPatch(draft => { draft.boardPicture = boardPicture })
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    expect(JSON.parse(storage.data.get(AUTOSAVE_KEY) ?? '{}').boardPicture).toEqual(boardPicture)
    autosave.stop()

    const next = createEditorStore()
    expect(restoreAutosave(next, storage, artwork)).toEqual({ status: 'restored', droppedIds: [] })
    expect(next.getState()).toMatchObject({ profile: 'xda', boardPicture })
  })

  it('saves layer changes, with the layers in the saved design', () => {
    const store = createEditorStore()
    const storage = memoryStorage()
    const autosave = startAutosave(store, storage)
    store.getState().applyPatch(draft => {
      draft.layers['key-r4c02'] = { added: [{ id: 'key-r4c02-add1', kind: 'icon' }], removed: ['svg-text-31'] }
    })
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    const saved = storage.data.get(AUTOSAVE_KEY) ?? ''
    expect(JSON.parse(saved).layers).toEqual({ 'key-r4c02': { added: [{ id: 'key-r4c02-add1', kind: 'icon' }], removed: ['svg-text-31'] } })
    autosave.stop()

    // And a fresh editor gets them back.
    const next = createEditorStore()
    expect(restoreAutosave(next, storage, artwork)).toEqual({ status: 'restored', droppedIds: [] })
    expect(next.getState().layers).toEqual(store.getState().layers)
  })

  it('stops saving when stopped', () => {
    const store = createEditorStore()
    const storage = memoryStorage()
    startAutosave(store, storage).stop()
    store.getState().setTheme({ accentColor: '#000000' })
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2)
    expect(storage.data.size).toBe(0)
  })

  it('reports a storage failure once, not on every edit', () => {
    const store = createEditorStore()
    const onError = vi.fn()
    const storage: DesignStorage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }
    const autosave = startAutosave(store, storage, { onError })
    store.getState().setTheme({ accentColor: '#000000' })
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    store.getState().setTheme({ accentColor: '#111111' })
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    expect(onError).toHaveBeenCalledTimes(1)
    autosave.stop()
  })
})

describe('restore', () => {
  it('does nothing when nothing was saved', () => {
    const store = createEditorStore()
    expect(restoreAutosave(store, memoryStorage(), artwork)).toEqual({ status: 'none' })
    expect(store.getState().overrides).toEqual({})
  })

  it('restores the saved design without an undo step', () => {
    const store = createEditorStore()
    const storage = memoryStorage()
    storage.data.set(AUTOSAVE_KEY, serializeDesign({
      name: 'Ocean',
      theme: { ...defaultTheme, alphaColor: '#336699' },
      overrides: { 'svg-text-31': { text: 'Ä' }, 'svg-text-9999': { text: 'gone' } },
      layers: {},
      keyboard: { language: null, subLegend: null },
      profile: 'cherry',
      boardPicture: null,
      fonts: [],
    }))
    expect(restoreAutosave(store, storage, artwork)).toEqual({ status: 'restored', droppedIds: ['svg-text-9999'] })
    const state = store.getState()
    expect(state.designName).toBe('Ocean')
    expect(state.theme.alphaColor).toBe('#336699')
    expect(state.overrides).toEqual({ 'svg-text-31': { text: 'Ä' } })
    expect(state.history.past).toHaveLength(0)
  })

  it('keeps an unreadable autosave aside instead of losing it', () => {
    const store = createEditorStore()
    const storage = memoryStorage()
    storage.data.set(AUTOSAVE_KEY, '{"format":"keycap-configurator.design","version":99}')
    const result = restoreAutosave(store, storage, artwork)
    expect(result.status).toBe('failed')
    expect(storage.data.get(UNREADABLE_KEY)).toBe('{"format":"keycap-configurator.design","version":99}')
    expect(store.getState().overrides).toEqual({})
  })

  it('reports unavailable storage', () => {
    const store = createEditorStore()
    const storage: DesignStorage = { getItem: () => { throw new Error('SecurityError') }, setItem: () => {} }
    expect(restoreAutosave(store, storage, artwork).status).toBe('failed')
  })
})
