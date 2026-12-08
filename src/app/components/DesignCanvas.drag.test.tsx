import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composeDesign } from '@/lib/layers'
import { numbers } from '@/lib/svg/geometry'
import { COALESCE_WINDOW_MS, editorStore, useEditorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import DesignCanvas from './DesignCanvas'
import { DRAG_THRESHOLD_PX, unitsPerPixel } from './use-layer-drag'

const artwork = loadDesignModel()
const state = () => editorStore.getState()

const KEY_A = 'key-r4c02'        // svg-text-31 "A"
const KEY_ESC = 'key-r1c01'      // svg-text-87 "Esc"
const KEY_BRACE = 'key-r3c12'    // svg-text-26 "{", svg-text-29 "["
const KEY_CAPS = 'key-r4c01'     // key-r4c01-icon1
const KEY_SPACE = 'key-r6c04'    // blank
const PICTURE = `${KEY_A}-add1`

function Canvas() {
  const layers = useEditorStore(s => s.layers)
  return <DesignCanvas model={composeDesign(artwork, layers)} />
}

function setup() {
  render(<Canvas />)
  const svg = screen.getByTestId('design-canvas')
  const cap = (id: string) => {
    const el = svg.querySelector(`path[data-key-id="${id}"]`)
    if (!el) throw new Error(`no cap ${id}`)
    return el
  }
  const legend = (id: string) => {
    const el = svg.querySelector(`text[data-legend-id="${id}"]`)
    if (!el) throw new Error(`no legend ${id}`)
    return el
  }
  return { svg, cap, legend }
}

/** Press at (100, 100) on `target`, move by each offset in turn, and optionally release. Alt is held (no snapping) unless `altKey` is false. */
function drag(target: Element, moves: [number, number][], options: { release?: boolean; shiftKey?: boolean; altKey?: boolean } = {}) {
  fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: 100, clientY: 100, altKey: true })
  for (const [x, y] of moves) {
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 100 + x, clientY: 100 + y, shiftKey: options.shiftKey ?? false, altKey: options.altKey ?? true })
  }
  if (options.release ?? true) {
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 100, clientY: 100, altKey: true })
    // A browser follows the release with a click on the element under the pointer.
    fireEvent.click(target)
  }
}

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})
afterEach(() => {
  // End a press a test left open.
  fireEvent.pointerUp(window, { pointerId: 1 })
  vi.useRealTimers()
})

describe('dragging artwork on the design canvas', () => {
  it('selects the key under the pointer and moves its artwork by the distance dragged', () => {
    const { legend } = setup()
    drag(legend('svg-text-31'), [[4, 0], [12, -7]])
    expect(state().selection).toEqual([KEY_A])
    expect(state().overrides).toEqual({ 'svg-text-31': { dx: 12, dy: -7 } })
    expect(legend('svg-text-31').getAttribute('transform')).toContain('translate(12 -7)')
  })

  it('starts from where the artwork already is', () => {
    const { cap } = setup()
    act(() => state().setOverride(['svg-text-31'], { dx: 5, dy: 5, rotation: 90 }))
    drag(cap(KEY_A), [[10, 2]])
    expect(state().overrides['svg-text-31']).toEqual({ dx: 15, dy: 7, rotation: 90 })
  })

  it('moves every layer of the key together, from the cap as well as from a legend', () => {
    const { cap } = setup()
    drag(cap(KEY_BRACE), [[-6, 3]])
    expect(state().overrides).toEqual({ 'svg-text-26': { dx: -6, dy: 3 }, 'svg-text-29': { dx: -6, dy: 3 } })
    drag(cap(KEY_CAPS), [[4, 2]])
    expect(state().overrides[`${KEY_CAPS}-icon1`]).toEqual({ dx: 4, dy: 2 })
    expect(state().selection).toEqual([KEY_CAPS])
  })

  it('is one undo step however long the drag takes, and leaves the selection to the drag', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const { legend } = setup()
    const target = legend('svg-text-31')
    fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: 100, clientY: 100, altKey: true })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 110, clientY: 100, altKey: true })
    vi.advanceTimersByTime(COALESCE_WINDOW_MS * 6)
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 120, clientY: 100, altKey: true })
    vi.advanceTimersByTime(COALESCE_WINDOW_MS * 6)
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 130, clientY: 105, altKey: true })
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 130, clientY: 105 })
    fireEvent.click(target, { shiftKey: true })   // would toggle the key off, were it a click
    expect(state().history.past).toHaveLength(1)
    expect(state().selection).toEqual([KEY_A])
    expect(state().overrides['svg-text-31']).toEqual({ dx: 30, dy: 5 })
    act(() => state().undo())
    expect(state().overrides).toEqual({})

    // A second drag is its own step, and later clicks select again.
    vi.advanceTimersByTime(10)
    drag(target, [[5, 5]])
    expect(state().history.past).toHaveLength(1)
    vi.advanceTimersByTime(10)
    fireEvent.click(target, { shiftKey: true })
    expect(state().selection).toEqual([])
  })

  it('stays a click below the drag threshold', () => {
    const { cap } = setup()
    drag(cap(KEY_A), [[DRAG_THRESHOLD_PX - 1, 0]])
    expect(state().selection).toEqual([KEY_A])
    expect(state().overrides).toEqual({})
    expect(state().history.past).toHaveLength(0)
  })

  it('moves the whole selection when the drag starts on one of several selected keys', () => {
    const { cap } = setup()
    act(() => state().select([KEY_A, KEY_ESC]))
    drag(cap(KEY_ESC), [[3, 4]])
    expect(state().overrides).toEqual({ 'svg-text-31': { dx: 3, dy: 4 }, 'svg-text-87': { dx: 3, dy: 4 } })
    expect(state().selection).toEqual([KEY_A, KEY_ESC])
    expect(state().history.past).toHaveLength(1)
  })

  it('moves only the selected layer of a key, whatever part of the key is grabbed', () => {
    const { cap, svg } = setup()
    act(() => state().applyPatch(draft => {
      draft.layers[KEY_A] = { added: [{ id: PICTURE, kind: 'image', ...fixturePicture(8, 8) }] }
    }))
    act(() => state().select(PICTURE))
    drag(cap(KEY_A), [[9, 1]])
    expect(state().overrides).toEqual({ [PICTURE]: { dx: 9, dy: 1 } })
    expect(state().selection).toEqual([PICTURE])
    expect(svg.querySelector(`[data-image-id="${PICTURE}"] image`)?.getAttribute('transform')).toBe('translate(9 1)')

    // One legend of a two-legend key.
    act(() => state().select('svg-text-29'))
    drag(cap(KEY_BRACE), [[0, -5]])
    expect(state().overrides['svg-text-29']).toEqual({ dx: 0, dy: -5 })
    expect(state().overrides['svg-text-26']).toBeUndefined()
  })

  it('keeps the move on one axis while Shift is held', () => {
    const { cap } = setup()
    drag(cap(KEY_A), [[20, 6]], { shiftKey: true })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 20, dy: 0 })
    drag(cap(KEY_ESC), [[-2, 15]], { shiftKey: true })
    expect(state().overrides['svg-text-87']).toEqual({ dx: 0, dy: 15 })
  })

  it('cancels with Escape: the artwork goes back, nothing is recorded, the selection stays', () => {
    const { cap } = setup()
    act(() => state().setOverride(['svg-text-31'], { dx: 1 }))
    drag(cap(KEY_A), [[30, 30]], { release: false })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 31, dy: 30 })
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    const pageListener = vi.fn()
    window.addEventListener('keydown', pageListener)
    act(() => { window.dispatchEvent(escape) })
    window.removeEventListener('keydown', pageListener)
    expect(state().overrides['svg-text-31']).toEqual({ dx: 1 })
    expect(state().history.past).toHaveLength(1)
    expect(state().history.future).toHaveLength(0)
    expect(state().selection).toEqual([KEY_A])
    // The key press went no further (the page would deselect on Escape).
    expect(pageListener).not.toHaveBeenCalled()
    expect(escape.defaultPrevented).toBe(true)
    // The pointer is released from the drag: moving it does nothing more.
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 400, clientY: 400, altKey: true })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 1 })
  })

  it('converts screen pixels to artwork units by the size the canvas is drawn at', () => {
    const { svg, cap } = setup()
    const [, , vw, vh] = numbers(artwork.viewBox)
    // Drawn at half size: one pixel is two units.
    svg.getBoundingClientRect = () => new DOMRect(0, 0, vw / 2, vh / 2)
    drag(cap(KEY_A), [[10, -4]])
    expect(state().overrides['svg-text-31']).toEqual({ dx: 20, dy: -8 })

    expect(unitsPerPixel('0 0 1000 500', { width: 500, height: 250 })).toBe(2)
    expect(unitsPerPixel('0 0 1000 500', { width: 2000, height: 1000 })).toBe(0.5)
    // Letterboxed: the tighter direction sets the scale.
    expect(unitsPerPixel('0 0 1000 500', { width: 1000, height: 1000 })).toBe(1)
    expect(unitsPerPixel('0 0 1000 500', { width: 0, height: 0 })).toBe(1)
  })

  it('rounds positions to a thousandth of a unit', () => {
    const { svg, cap } = setup()
    const [, , vw, vh] = numbers(artwork.viewBox)
    svg.getBoundingClientRect = () => new DOMRect(0, 0, vw * 3, vh * 3)
    drag(cap(KEY_A), [[10, 5]])
    expect(state().overrides['svg-text-31']).toEqual({ dx: 3.333, dy: 1.667 })
  })

  it('ignores other mouse buttons, empty canvas and keys without artwork', () => {
    const { svg, cap } = setup()
    fireEvent.pointerDown(cap(KEY_A), { pointerId: 1, button: 2, clientX: 100, clientY: 100, altKey: true })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 150, clientY: 150, altKey: true })
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(state().overrides).toEqual({})
    expect(state().selection).toEqual([])

    // Empty canvas draws a selection box (use-marquee.ts): it moves no artwork.
    drag(svg, [[40, 40]])
    expect(state().overrides).toEqual({})
    act(() => state().clearSelection())

    // Dragging a blank key selects it; there is nothing to move.
    drag(cap(KEY_SPACE), [[40, 40]])
    expect(state().selection).toEqual([KEY_SPACE])
    expect(state().overrides).toEqual({})
    expect(state().history.past).toHaveLength(0)
  })

  it('follows only the pointer that pressed', () => {
    const { cap } = setup()
    fireEvent.pointerDown(cap(KEY_A), { pointerId: 1, button: 0, clientX: 100, clientY: 100, altKey: true })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 300, clientY: 300, altKey: true })
    expect(state().overrides).toEqual({})
    fireEvent.pointerUp(window, { pointerId: 2 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 108, clientY: 100, altKey: true })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 8, dy: 0 })
  })
})
