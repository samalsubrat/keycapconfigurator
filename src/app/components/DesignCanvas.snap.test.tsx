import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { BOARD_PICTURE_LAYER_ID, boardBounds, newBoardPicture } from '@/lib/board-picture'
import { ensureFont, getLoadedFont } from '@/lib/fonts/font-store'
import { legendFontSpec } from '@/lib/fonts/legend-outline'
import { commandOf, runCommand } from '@/lib/keyboard-shortcuts'
import { alignGroups, groupArtwork, measureGroups } from '@/lib/legend-geometry'
import { centreOf } from '@/lib/svg/geometry'
import { editorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import DesignCanvas from './DesignCanvas'

const artwork = loadDesignModel()
const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'
const A = 'svg-text-31'

beforeAll(async () => {
  const legend = artwork.legendById.get(A)
  if (!legend) throw new Error('no A')
  const spec = legendFontSpec(legend, undefined, defaultTheme)
  await ensureFont(spec.family, spec.weight, spec.style)
})
beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})
afterEach(() => {
  fireEvent.pointerUp(window, { pointerId: 1 })
})

/** The box of A's legend as it is now (in jsdom the canvas has no size, so one screen pixel is one unit). */
function boxOfA() {
  const key = artwork.keyById.get(KEY_A)
  const legend = artwork.legendById.get(A)
  if (!key || !legend) throw new Error('no A')
  const measured = measureGroups(groupArtwork(artwork, [legend], []), state().overrides, state().theme, getLoadedFont)
  if (!measured.ok) throw new Error('A not measured')
  return { key, metrics: measured.groups, box: measured.groups[0].box }
}

function setup() {
  render(<DesignCanvas model={artwork} />)
  const svg = screen.getByTestId('design-canvas')
  const cap = (id: string) => {
    const el = svg.querySelector(`path[data-key-id="${id}"]`)
    if (!el) throw new Error(`no cap ${id}`)
    return el
  }
  return { svg, cap }
}

const press = (target: Element) => fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
const moveTo = (dx: number, dy: number, altKey = false) =>
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 100 + dx, clientY: 100 + dy, altKey })
const release = (target: Element) => {
  fireEvent.pointerUp(window, { pointerId: 1 })
  fireEvent.click(target)
}

describe('snapping while dragging artwork', () => {
  it('snaps to the key centre exactly where Align would put it, and shows a guide while it holds', () => {
    const { svg, cap } = setup()
    const { key, metrics, box } = boxOfA()
    const toCentre = centreOf(key.box).x - centreOf(box).x
    press(cap(KEY_A))
    moveTo(toCentre + 2, 0)
    const guide = svg.querySelector('[data-snap-guide="x"]')
    expect(Number(guide?.getAttribute('x1'))).toBeCloseTo(centreOf(key.box).x, 6)
    expect(Number(guide?.getAttribute('y1'))).toBeCloseTo(key.box.y, 6)
    expect(Number(guide?.getAttribute('y2'))).toBeCloseTo(key.box.y + key.box.h, 6)
    release(cap(KEY_A))
    expect(state().overrides[A].dx).toBe(alignGroups(metrics, 'hcenter').get(A)?.dx)
    expect(svg.querySelector('[data-snap-guide]')).toBeNull()
    expect(state().history.past).toHaveLength(1)
  })

  it('snaps the left edge to the left inset, and lets go once the pointer moves on', () => {
    const { cap } = setup()
    const { metrics, box } = boxOfA()
    const toLeft = alignGroups(metrics, 'left').get(A)?.dx ?? NaN
    press(cap(KEY_A))
    moveTo(-30, 0)   // past the drag threshold first
    moveTo(toLeft - 1.5, 0)
    expect(state().overrides[A].dx).toBe(toLeft)
    moveTo(toLeft - 20, 0)
    expect(state().overrides[A].dx).toBe(Math.round((toLeft - 20) * 1000) / 1000)
    release(cap(KEY_A))
    expect(box.w).toBeGreaterThan(0)
  })

  it('does not snap while Alt is held', () => {
    const { svg, cap } = setup()
    const { key, box } = boxOfA()
    const toCentre = centreOf(key.box).x - centreOf(box).x
    press(cap(KEY_A))
    moveTo(toCentre + 2, 0, true)
    expect(svg.querySelector('[data-snap-guide]')).toBeNull()
    release(cap(KEY_A))
    expect(state().overrides[A].dx).toBe(Math.round((toCentre + 2) * 1000) / 1000)
  })
})

describe('dragging the board picture', () => {
  const select = () => act(() => {
    state().applyPatch(draft => { draft.boardPicture = newBoardPicture(fixturePicture(1200, 400), boardBounds(artwork)) })
    state().select(BOARD_PICTURE_LAYER_ID)
  })

  it('shows all of it, faint, and its outline while it is selected', () => {
    const { svg } = setup()
    select()
    expect(svg.querySelector('use[data-board-picture-ghost]')).not.toBeNull()
    expect(svg.querySelector('rect[data-board-picture-outline]')).not.toBeNull()
    act(() => state().select(KEY_A))
    expect(svg.querySelector('use[data-board-picture-ghost]')).toBeNull()
    expect(svg.querySelector('rect[data-board-picture-outline]')).toBeNull()
  })

  it('moves it from any key, as one undo step, leaving the keys and the selection alone', () => {
    const { cap } = setup()
    select()
    const start = state().boardPicture?.box
    if (!start) throw new Error('no board picture')
    const steps = state().history.past.length
    press(cap('key-r1c01'))
    moveTo(10, 4, true)
    moveTo(25, 7, true)
    release(cap('key-r1c01'))
    expect(state().boardPicture?.box).toEqual({ ...start, x: start.x + 25, y: start.y + 7 })
    expect(state().history.past).toHaveLength(steps + 1)
    expect(state().selection).toEqual([BOARD_PICTURE_LAYER_ID])
    expect(state().overrides).toEqual({})
    act(() => state().undo())
    expect(state().boardPicture?.box).toEqual(start)
  })

  it('snaps to the board edges and centre, and Escape cancels the drag', () => {
    const { svg, cap } = setup()
    select()
    const start = state().boardPicture?.box
    if (!start) throw new Error('no board picture')
    const bounds = boardBounds(artwork)
    // Fill covers the board, so its left edge is at or past the board's: move it to 2 units right of the board's left edge.
    press(cap(KEY_A))
    moveTo(40, 0)   // past the drag threshold first
    moveTo(bounds.x - start.x + 2, 0)
    expect(state().boardPicture?.box.x).toBeCloseTo(bounds.x, 3)
    expect(svg.querySelector('[data-snap-guide="x"]')).not.toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(state().boardPicture?.box).toEqual(start)
    expect(state().selection).toEqual([BOARD_PICTURE_LAYER_ID])
  })

  it('is nudged with the arrow keys and removed with Delete', () => {
    setup()
    select()
    const start = state().boardPicture?.box
    if (!start) throw new Error('no board picture')
    const run = (key: string, shiftKey = false) => runCommand(commandOf({ key, shiftKey, ctrlKey: false, metaKey: false, altKey: false }) ?? { type: 'undo' }, editorStore, artwork)
    act(() => { expect(run('ArrowRight', true)).toBe(true) })
    act(() => { expect(run('ArrowUp')).toBe(true) })
    expect(state().boardPicture?.box).toEqual({ ...start, x: start.x + 10, y: start.y - 1 })
    act(() => { expect(run('Delete')).toBe(true) })
    expect(state().boardPicture).toBeNull()
    expect(state().selection).toEqual([])
    act(() => state().undo())
    expect(state().boardPicture?.box).toEqual({ ...start, x: start.x + 10, y: start.y - 1 })
  })
})
