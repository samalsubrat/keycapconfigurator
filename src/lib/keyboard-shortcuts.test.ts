import { describe, expect, it } from 'vitest'
import { composeDesign } from '@/lib/layers'
import { createEditorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import { commandOf, isOwnedByControl, NUDGE_STEP_LARGE, runCommand } from './keyboard-shortcuts'

const design = loadDesignModel()
const press = (key: string, mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}) =>
  commandOf({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods })

describe('commandOf', () => {
  it('maps the editor shortcuts', () => {
    expect(press('z', { ctrlKey: true })).toEqual({ type: 'undo' })
    expect(press('Z', { metaKey: true, shiftKey: true })).toEqual({ type: 'redo' })
    expect(press('y', { ctrlKey: true })).toEqual({ type: 'redo' })
    expect(press('a', { ctrlKey: true })).toEqual({ type: 'select-all' })
    expect(press('Escape')).toEqual({ type: 'deselect' })
    expect(press('ArrowLeft')).toEqual({ type: 'nudge', dx: -1, dy: 0 })
    expect(press('ArrowDown', { shiftKey: true })).toEqual({ type: 'nudge', dx: 0, dy: NUDGE_STEP_LARGE })
  })

  it('ignores other keys and Alt combinations', () => {
    expect(press('a')).toBeNull()
    expect(press('ArrowUp', { altKey: true })).toBeNull()
    expect(press('c', { ctrlKey: true })).toBeNull()
    expect(press('ArrowUp', { ctrlKey: true })).toBeNull()
  })
})

describe('isOwnedByControl', () => {
  it('leaves keys to fields and to widgets that use arrow keys', () => {
    const input = document.createElement('input')
    const slider = document.createElement('div')
    slider.setAttribute('role', 'slider')
    const inSlider = document.createElement('span')
    slider.appendChild(inSlider)
    const button = document.createElement('button')
    expect(isOwnedByControl(input)).toBe(true)
    expect(isOwnedByControl(inSlider)).toBe(true)
    expect(isOwnedByControl(button)).toBe(false)
    expect(isOwnedByControl(null)).toBe(false)
  })
})

describe('runCommand', () => {
  it('nudges every legend and icon of the selected keys, as one undo step while repeated', () => {
    let time = 0
    const store = createEditorStore({ now: () => time })
    store.getState().select(['key-r3c12', 'key-r4c01'])   // "{ [" (two legends) and Caps Lock (icon)
    for (let i = 0; i < 3; i++) {
      expect(runCommand({ type: 'nudge', dx: 1, dy: 0 }, store, design)).toBe(true)
      time += 100
    }
    expect(runCommand({ type: 'nudge', dx: 0, dy: -10 }, store, design)).toBe(true)
    const { overrides, history } = store.getState()
    for (const id of ['svg-text-26', 'svg-text-29', 'key-r4c01-icon1']) expect(overrides[id]).toEqual({ dx: 3, dy: -10 })
    expect(history.past).toHaveLength(1)
    store.getState().undo()
    expect(store.getState().overrides).toEqual({})
  })

  it('nudges only the selected legend of a multi-legend key', () => {
    const store = createEditorStore()
    store.getState().select('svg-text-29')
    runCommand({ type: 'nudge', dx: -1, dy: 0 }, store, design)
    expect(store.getState().overrides).toEqual({ 'svg-text-29': { dx: -1 } })
  })

  it('does nothing without a selection, before the artwork loads, or on a template page', () => {
    const store = createEditorStore()
    expect(runCommand({ type: 'nudge', dx: 1, dy: 0 }, store, design)).toBe(false)
    store.getState().select('key-r4c02')
    expect(runCommand({ type: 'nudge', dx: 1, dy: 0 }, store, null)).toBe(false)
    store.getState().setActivePage('r1-r2')
    expect(runCommand({ type: 'nudge', dx: 1, dy: 0 }, store, design)).toBe(false)
    expect(runCommand({ type: 'select-all' }, store, design)).toBe(false)
    expect(store.getState().overrides).toEqual({})
  })

  it('deletes the selected layers, but never the content of a key that is selected as a whole', () => {
    const store = createEditorStore()
    expect(press('Delete')).toEqual({ type: 'delete-layers' })
    expect(press('Backspace')).toEqual({ type: 'delete-layers' })
    expect(press('Delete', { ctrlKey: true })).toBeNull()

    store.getState().select('key-r3c12')
    expect(runCommand({ type: 'delete-layers' }, store, design)).toBe(false)
    expect(store.getState().layers).toEqual({})

    store.getState().select('svg-text-29')
    store.getState().setActivePage('r3-r4')
    expect(runCommand({ type: 'delete-layers' }, store, design)).toBe(false)
    store.getState().setActivePage('design')
    expect(runCommand({ type: 'delete-layers' }, store, null)).toBe(false)
    expect(runCommand({ type: 'delete-layers' }, store, design)).toBe(true)
    expect(store.getState().layers).toEqual({ 'key-r3c12': { removed: ['svg-text-29'] } })
    expect(store.getState().selection).toEqual(['key-r3c12'])
    store.getState().undo()
    expect(store.getState().layers).toEqual({})
  })

  it('nudges an added picture with the rest of its key', () => {
    const store = createEditorStore()
    store.getState().applyPatch(draft => {
      draft.layers['key-r4c02'] = { added: [{ id: 'key-r4c02-add1', kind: 'image', ...fixturePicture(8, 8) }] }
    })
    store.getState().select('key-r4c02')
    runCommand({ type: 'nudge', dx: 0, dy: 1 }, store, composeDesign(design, store.getState().layers))
    expect(store.getState().overrides).toEqual({ 'svg-text-31': { dy: 1 }, 'key-r4c02-add1': { dy: 1 } })
  })

  it('selects every key, and deselects', () => {
    const store = createEditorStore()
    expect(runCommand({ type: 'deselect' }, store, design)).toBe(false)
    expect(runCommand({ type: 'select-all' }, store, design)).toBe(true)
    expect(store.getState().selection).toHaveLength(design.keys.length)
    expect(runCommand({ type: 'deselect' }, store, design)).toBe(true)
    expect(store.getState().selection).toEqual([])
    expect(store.getState().history.past).toHaveLength(0)
  })
})
