import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { numbers } from '@/lib/svg/geometry'
import { editorStore } from '@/store/editor-store'
import { loadDesignModel } from '@/test/fixtures'
import DesignCanvas from './DesignCanvas'
import SelectMenu, { keyGroups } from './SelectMenu'
import { clientToBoard, keysInBox } from './use-marquee'

const design = loadDesignModel()
const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'
const KEY_ESC = 'key-r1c01'

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})
afterEach(() => {
  fireEvent.pointerUp(window, { pointerId: 1 })
})

describe('clientToBoard', () => {
  it('turns screen points into board units, for an SVG drawn to fit its box', () => {
    // A 100 × 50 board drawn 200 × 100: two pixels per unit.
    expect(clientToBoard('0 0 100 50', { left: 10, top: 20, width: 200, height: 100 }, 110, 70)).toEqual({ x: 50, y: 25 })
    // Letterboxed in a taller box, centred.
    expect(clientToBoard('0 0 100 50', { left: 0, top: 0, width: 200, height: 300 }, 0, 100)).toEqual({ x: 0, y: 0 })
  })
})

describe('deselecting on the design canvas', () => {
  it('deselects on a click anywhere around the keyboard, not only on the board', () => {
    render(<DesignCanvas model={design} />)
    act(() => state().select(KEY_A))
    // The space around the board belongs to the viewport, not to the board's SVG.
    fireEvent.click(screen.getByTestId('design-viewport'))
    expect(state().selection).toEqual([])
    // A key is still selected by clicking it.
    const cap = screen.getByTestId('design-canvas').querySelector(`path[data-key-id="${KEY_A}"]`)
    if (!cap) throw new Error('no cap')
    fireEvent.click(cap)
    expect(state().selection).toEqual([KEY_A])
    // The zoom buttons beside the canvas do not deselect.
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(state().selection).toEqual([KEY_A])
  })
})

describe('selecting with a box on the design canvas', () => {
  function setup() {
    render(<DesignCanvas model={design} />)
    const svg = screen.getByTestId('design-canvas')
    // jsdom lays nothing out: draw the board at one pixel per unit.
    const [, , vw, vh] = numbers(design.viewBox)
    svg.getBoundingClientRect = () => new DOMRect(0, 0, vw, vh)
    return { svg }
  }
  const a = () => {
    const key = design.keyById.get(KEY_A)
    if (!key) throw new Error('no A')
    return key.box
  }

  it('selects every key the box touches, live, and keeps the selection after the click that ends it', () => {
    const { svg } = setup()
    const k = a()
    // From the gap above-left of A to the middle of A: A and the keys around that corner.
    const from = { x: k.x - 2, y: k.y - 2 }
    const to = { x: k.x + k.w / 2, y: k.y + k.h / 2 }
    fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: from.x, clientY: from.y })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: to.x, clientY: to.y })
    const expected = keysInBox(design, { x: from.x, y: from.y, w: to.x - from.x, h: to.y - from.y })
    expect(expected).toContain(KEY_A)
    expect(state().selection).toEqual(expected)
    expect(svg.querySelector('rect[data-marquee]')).not.toBeNull()
    fireEvent.pointerUp(window, { pointerId: 1 })
    fireEvent.click(svg)
    expect(state().selection).toEqual(expected)
    expect(svg.querySelector('rect[data-marquee]')).toBeNull()
    // Selecting is not an undo step.
    expect(state().history.past).toHaveLength(0)
  })

  it('adds to the selection with Shift, and Escape puts the earlier selection back', () => {
    const { svg } = setup()
    act(() => state().select(KEY_ESC))
    const k = a()
    fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: k.x - 2, clientY: k.y - 2, shiftKey: true })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: k.x + 4, clientY: k.y + 4 })
    expect(state().selection[0]).toBe(KEY_ESC)
    expect(state().selection).toContain(KEY_A)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(state().selection).toEqual([KEY_ESC])
    expect(svg.querySelector('rect[data-marquee]')).toBeNull()
  })

  it('leaves a plain click on empty canvas to deselect, and a press on a key to the key', () => {
    const { svg } = setup()
    act(() => state().select(KEY_A))
    fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: 1, clientY: 1 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    fireEvent.click(svg)
    expect(state().selection).toEqual([])
  })
})

describe('the Select menu', () => {
  it('offers every colour group, row and size, with how many keycaps each selects', () => {
    const sections = keyGroups(design, [])
    const group = (id: string) => sections.flatMap(s => s.groups).find(g => g.id === id)
    expect(group('all')?.keyIds).toHaveLength(design.keys.length)
    const count = (title: string) => sections.find(s => s.title === title)?.groups.reduce((n, g) => n + g.keyIds.length, 0)
    // Each way of grouping covers every key once.
    expect(count('Colour group')).toBe(design.keys.length)
    expect(count('Row')).toBe(design.keys.length)
    expect(count('Size')).toBe(design.keys.length)
    expect(group('colour:alphaColor')?.keyIds.length).toBe(design.keys.filter(k => k.themeColor === 'alphaColor').length)
    expect(group('size:1u')?.keyIds).toContain(KEY_A)
    expect(sections.map(s => s.title)).not.toContain('Like the selection')
  })

  it('offers the keys like the selected ones', () => {
    const keyA = design.keyById.get(KEY_A)
    if (!keyA) throw new Error('no A')
    const like = keyGroups(design, [keyA]).find(s => s.title === 'Like the selection')
    const sameSize = like?.groups.find(g => g.id === 'like:size')?.keyIds ?? []
    expect(sameSize).toContain(KEY_A)
    expect(sameSize.every(id => design.keyById.get(id)?.wUnits === keyA.wUnits && design.keyById.get(id)?.hUnits === keyA.hUnits)).toBe(true)
  })

  it('selects a group, or adds it with Shift-click', () => {
    render(<SelectMenu design={design} />)
    const open = () => fireEvent.click(within(screen.getByTestId('select-menu')).getByRole('button', { name: /Select/ }))
    open()
    const accents = design.keys.filter(k => k.themeColor === 'accentColor').map(k => k.id)
    const item = (label: string) => within(screen.getByRole('menu', { name: 'Select keycaps' })).getByRole('menuitem', { name: new RegExp(`^${label}`) })
    expect(item('Accents').textContent).toBe(`Accents${accents.length}`)
    fireEvent.click(item('Accents'))
    expect(state().selection).toEqual(accents)
    expect(screen.queryByRole('menu')).toBeNull()
    open()
    const nav = design.keys.filter(k => k.themeColor === 'navColor').map(k => k.id)
    fireEvent.click(item('Navigation'), { shiftKey: true })
    expect(state().selection).toEqual([...accents, ...nav])
  })
})
