import { describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { fixturePicture } from '@/test/fixture-picture'
import { COALESCE_WINDOW_MS, createEditorStore } from './editor-store'

function setup() {
  let time = 1_000
  const store = createEditorStore({ now: () => time })
  return {
    store,
    get: () => store.getState(),
    advance: (ms: number) => { time += ms },
  }
}

describe('editor store history', () => {
  it('undoes and redoes override edits', () => {
    const { get, advance } = setup()
    get().setOverride(['svg-text-0'], { fill: '#ff0000' })
    advance(COALESCE_WINDOW_MS + 1)
    get().setOverride(['svg-text-0'], { fontSize: 20 })
    expect(get().overrides['svg-text-0']).toEqual({ fill: '#ff0000', fontSize: 20 })
    expect(get().history.past).toHaveLength(2)

    get().undo()
    expect(get().overrides['svg-text-0']).toEqual({ fill: '#ff0000' })
    get().undo()
    expect(get().overrides).toEqual({})
    expect(get().history.past).toHaveLength(0)

    get().redo()
    expect(get().overrides['svg-text-0']).toEqual({ fill: '#ff0000' })
    get().redo()
    expect(get().overrides['svg-text-0']).toEqual({ fill: '#ff0000', fontSize: 20 })
    expect(get().history.future).toHaveLength(0)
  })

  it('undoes and redoes theme edits', () => {
    const { get } = setup()
    get().setTheme({ accentColor: '#112233' })
    expect(get().theme.accentColor).toBe('#112233')
    get().undo()
    expect(get().theme).toEqual(defaultTheme)
    get().redo()
    expect(get().theme.accentColor).toBe('#112233')
  })

  it('does nothing when there is nothing to undo or redo', () => {
    const { get } = setup()
    get().undo()
    get().redo()
    expect(get().overrides).toEqual({})
    expect(get().theme).toEqual(defaultTheme)
  })

  it('records no step for an edit that changes nothing', () => {
    const { get } = setup()
    get().applyPatch(() => {})
    get().setOverride([], { fill: '#000000' })
    expect(get().history.past).toHaveLength(0)
  })

  it('coalesces rapid edits to the same element into one step', () => {
    const { get, advance } = setup()
    for (const fill of ['#110000', '#220000', '#330000', '#440000']) {
      get().setOverride(['svg-text-5'], { fill })
      advance(COALESCE_WINDOW_MS - 1)
    }
    expect(get().history.past).toHaveLength(1)
    expect(get().overrides['svg-text-5']).toEqual({ fill: '#440000' })

    get().undo()
    expect(get().overrides).toEqual({})
    get().redo()
    expect(get().overrides['svg-text-5']).toEqual({ fill: '#440000' })
  })

  it('starts a new step after a pause', () => {
    const { get, advance } = setup()
    get().setOverride(['svg-text-5'], { fill: '#110000' })
    advance(COALESCE_WINDOW_MS + 1)
    get().setOverride(['svg-text-5'], { fill: '#220000' })
    expect(get().history.past).toHaveLength(2)
    get().undo()
    expect(get().overrides['svg-text-5']).toEqual({ fill: '#110000' })
  })

  it('does not coalesce edits to different elements', () => {
    const { get } = setup()
    get().setOverride(['svg-text-1'], { fill: '#110000' })
    get().setOverride(['svg-text-2'], { fill: '#220000' })
    expect(get().history.past).toHaveLength(2)
  })

  it('does not coalesce a new edit into a step that was just redone', () => {
    const { get } = setup()
    get().setOverride(['svg-text-1'], { fill: '#110000' })
    get().undo()
    get().redo()
    get().setOverride(['svg-text-1'], { fill: '#220000' })
    expect(get().history.past).toHaveLength(2)
    get().undo()
    expect(get().overrides['svg-text-1']).toEqual({ fill: '#110000' })
  })

  it('clears the redo stack after a new edit', () => {
    const { get, advance } = setup()
    get().setOverride(['svg-text-1'], { fill: '#110000' })
    advance(COALESCE_WINDOW_MS + 1)
    get().setOverride(['svg-text-1'], { fill: '#220000' })
    get().undo()
    expect(get().history.future).toHaveLength(1)

    advance(COALESCE_WINDOW_MS + 1)
    get().setOverride(['svg-text-2'], { fontSize: 12 })
    expect(get().history.future).toHaveLength(0)
    get().redo()
    expect(get().overrides).toEqual({ 'svg-text-1': { fill: '#110000' }, 'svg-text-2': { fontSize: 12 } })
  })

  it('keeps a gesture one step however long it takes, and separate from the next gesture', () => {
    const { get, advance } = setup()
    const drag = (step: string, dx: number) => get().updateOverrides(['svg-text-0'], () => ({ dx }), { coalesceKey: step, gesture: true })
    drag('drag:1', 1)
    advance(COALESCE_WINDOW_MS * 10)
    drag('drag:1', 2)
    advance(COALESCE_WINDOW_MS * 10)
    drag('drag:1', 3)
    expect(get().history.past).toHaveLength(1)
    drag('drag:2', 9)
    expect(get().history.past).toHaveLength(2)
    get().undo()
    expect(get().overrides['svg-text-0']).toEqual({ dx: 3 })
    get().undo()
    expect(get().overrides).toEqual({})
    get().redo()
    expect(get().overrides['svg-text-0']).toEqual({ dx: 3 })
  })

  it('takes back a cancelled gesture without leaving anything to redo', () => {
    const { get } = setup()
    get().setOverride(['svg-text-0'], { fill: '#ff0000' })
    get().updateOverrides(['svg-text-0'], () => ({ dx: 5 }), { coalesceKey: 'drag:7', gesture: true })
    expect(get().revertStep('drag:8')).toBe(false)
    expect(get().revertStep('drag:7')).toBe(true)
    expect(get().overrides['svg-text-0']).toEqual({ fill: '#ff0000' })
    expect(get().history.past).toHaveLength(1)
    expect(get().history.future).toHaveLength(0)
    // Only the latest step can be taken back this way.
    expect(get().revertStep('drag:7')).toBe(false)
  })

  it('applies one edit to several elements as a single step', () => {
    const { get } = setup()
    get().setOverride(['svg-text-1', 'svg-text-2'], { fontWeight: 700 })
    expect(get().history.past).toHaveLength(1)
    get().undo()
    expect(get().overrides).toEqual({})
  })
})

describe('editor store selection', () => {
  it('replaces, toggles and adds', () => {
    const { get } = setup()
    get().select('a')
    expect(get().selection).toEqual(['a'])
    get().select('b', 'toggle')
    expect(get().selection).toEqual(['a', 'b'])
    get().select('a', 'toggle')
    expect(get().selection).toEqual(['b'])
    get().select(['b', 'c'], 'add')
    expect(get().selection).toEqual(['b', 'c'])
    get().select(['x', 'x', 'y'])
    expect(get().selection).toEqual(['x', 'y'])
    get().clearSelection()
    expect(get().selection).toEqual([])
  })

  it('keeps selection out of history', () => {
    const { get } = setup()
    get().select('a')
    expect(get().history.past).toHaveLength(0)
    get().setOverride(['a'], { fill: '#110000' })
    get().select('b')
    get().undo()
    expect(get().selection).toEqual(['b'])
    expect(get().overrides).toEqual({})
  })

  it('keeps the active page and hidden layers out of history', () => {
    const { get } = setup()
    get().setActivePage('r1-r2')
    get().setHiddenIds(['fn-row', 'fn-row'])
    expect(get().activePage).toBe('r1-r2')
    expect(get().hiddenIds).toEqual(['fn-row'])
    expect(get().history.past).toHaveLength(0)
  })
})

describe('editor store design documents', () => {
  const opened = {
    name: 'Ocean',
    theme: { ...defaultTheme, accentColor: '#1188aa' },
    overrides: { 'svg-text-31': { text: 'Ä' } },
    layers: {},
    keyboard: { language: null, subLegend: null },
    profile: 'cherry' as const,
    boardPicture: null,
  }

  it('opens a design as one undo step, keeping the name across undo', () => {
    const store = createEditorStore()
    store.getState().setOverride(['svg-text-87'], { fill: '#ff0000' })
    store.getState().importDesign(opened)
    let state = store.getState()
    expect(state.designName).toBe('Ocean')
    expect(state.theme.accentColor).toBe('#1188aa')
    expect(state.overrides).toEqual(opened.overrides)
    expect(state.history.past).toHaveLength(2)

    state.undo()
    state = store.getState()
    expect(state.overrides).toEqual({ 'svg-text-87': { fill: '#ff0000' } })
    expect(state.theme).toEqual(defaultTheme)
    // Renaming is never an undo step, so the name stays.
    expect(state.designName).toBe('Ocean')
  })

  it('restores a design with a fresh history', () => {
    const store = createEditorStore()
    store.getState().setOverride(['svg-text-87'], { fill: '#ff0000' })
    store.getState().restoreDesign(opened)
    const state = store.getState()
    expect(state.overrides).toEqual(opened.overrides)
    expect(state.history).toEqual({ past: [], future: [] })
  })

  it('undoes and redoes layer changes together with the overrides made in the same step', () => {
    const store = createEditorStore()
    store.getState().applyPatch(draft => {
      draft.layers['key-r4c02'] = { added: [{ id: 'key-r4c02-add1', kind: 'text' }] }
      draft.overrides['key-r4c02-add1'] = { text: 'Hi' }
    })
    expect(store.getState().history.past).toHaveLength(1)
    store.getState().undo()
    expect(store.getState().layers).toEqual({})
    expect(store.getState().overrides).toEqual({})
    store.getState().redo()
    expect(store.getState().layers).toEqual({ 'key-r4c02': { added: [{ id: 'key-r4c02-add1', kind: 'text' }] } })
    expect(store.getState().overrides).toEqual({ 'key-r4c02-add1': { text: 'Hi' } })
  })

  it('changes the keycap profile as one undo step', () => {
    const store = createEditorStore()
    expect(store.getState().profile).toBe('cherry')
    store.getState().setProfile('dsa')
    expect(store.getState().profile).toBe('dsa')
    expect(store.getState().history.past).toHaveLength(1)
    store.getState().undo()
    expect(store.getState().profile).toBe('cherry')
    store.getState().redo()
    expect(store.getState().profile).toBe('dsa')
  })

  it('opens and restores the profile and the board picture with the design', () => {
    const store = createEditorStore()
    const boardPicture = { ...fixturePicture(40, 20), box: { x: 0, y: 0, w: 400, h: 200 }, opacity: 50 }
    store.getState().importDesign({ ...opened, profile: 'mda', boardPicture })
    expect(store.getState()).toMatchObject({ profile: 'mda', boardPicture })
    store.getState().undo()
    expect(store.getState()).toMatchObject({ profile: 'cherry', boardPicture: null })
    store.getState().restoreDesign({ ...opened, profile: 'oem', boardPicture })
    expect(store.getState()).toMatchObject({ profile: 'oem', boardPicture })
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('replaces and restores the layers of an opened design', () => {
    const store = createEditorStore()
    const layers = { 'key-r3c12': { removed: ['svg-text-26'] } }
    store.getState().importDesign({ ...opened, layers })
    expect(store.getState().layers).toEqual(layers)
    store.getState().undo()
    expect(store.getState().layers).toEqual({})
    store.getState().restoreDesign({ ...opened, layers })
    expect(store.getState().layers).toEqual(layers)
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('keeps the name and notices out of history', () => {
    const store = createEditorStore()
    store.getState().setDesignName('Board')
    store.getState().setNotice({ kind: 'info', text: 'hi' })
    expect(store.getState().history.past).toHaveLength(0)
  })
})
