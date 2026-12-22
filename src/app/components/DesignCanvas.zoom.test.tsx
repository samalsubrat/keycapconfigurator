import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editorStore } from '@/store/editor-store'
import { loadDesignModel } from '@/test/fixtures'
import DesignCanvas from './DesignCanvas'
import { clampView, FIT_VIEW, MAX_ZOOM, zoomAt, type ViewSizes } from './use-canvas-zoom'

const model = loadDesignModel()
const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'

/** A 1000 × 600 viewport holding a 1000 × 300 board, centred (the layout at 100 %). */
const SIZES: ViewSizes = { viewportWidth: 1000, viewportHeight: 600, contentWidth: 1000, contentHeight: 300 }

describe('zoom maths', () => {
  it('keeps the board point under the pointer where it is', () => {
    const view = zoomAt(FIT_VIEW, 2, { x: 250, y: 300 }, SIZES)
    expect(view.scale).toBe(2)
    // Content x under the pointer: 250 at 100 %; at 200 % it must still be drawn at 250.
    expect(view.x + 250 * 2).toBeCloseTo(250, 6)
    // The board (300 tall) is 600 tall at 200 %: it fills the viewport exactly, top at 0.
    expect((SIZES.viewportHeight - SIZES.contentHeight) / 2 + view.y).toBeCloseTo(0, 6)
  })

  it('stays between fit and the largest zoom', () => {
    expect(zoomAt(FIT_VIEW, 0.5, { x: 0, y: 0 }, SIZES)).toEqual(FIT_VIEW)
    expect(zoomAt(FIT_VIEW, 100, { x: 0, y: 0 }, SIZES).scale).toBe(MAX_ZOOM)
  })

  it('never pans the board away from the middle of the view', () => {
    const top = (y: number) => (SIZES.viewportHeight - SIZES.contentHeight) / 2 + y
    // At 300 %: 3000 wide, 900 tall. Its left edge may go from 500 (the middle) to -2500 (its right edge at the middle).
    expect(clampView({ scale: 3, x: 900, y: 0 }, SIZES).x).toBe(500)
    expect(clampView({ scale: 3, x: -9000, y: 0 }, SIZES).x).toBe(-2500)
    expect(top(clampView({ scale: 3, x: 0, y: -5000 }, SIZES).y)).toBe(300 - 900)
    expect(top(clampView({ scale: 3, x: 0, y: 5000 }, SIZES).y)).toBe(300)
    // Anywhere in between is kept.
    expect(top(clampView({ scale: 1.5, x: 0, y: 20 }, SIZES).y)).toBe(170)
    // At fit it is where it is laid out.
    expect(clampView({ scale: 1, x: 40, y: 40 }, SIZES)).toEqual(FIT_VIEW)
  })

  it('keeps the zoomed point under the pointer all the way in, wherever it is on the board', () => {
    let view = FIT_VIEW
    const point = { x: 900, y: 440 }   // near the bottom-right of the board (content 900, 290)
    for (let i = 0; i < 20; i++) {
      view = zoomAt(view, 1.2, point, SIZES)
      expect(view.x + 900 * view.scale).toBeCloseTo(900, 6)
      expect((SIZES.viewportHeight - SIZES.contentHeight) / 2 + view.y + 290 * view.scale).toBeCloseTo(440, 6)
    }
    expect(view.scale).toBe(MAX_ZOOM)
  })

  it('keeps a point near the bottom under the pointer while the board still fits', () => {
    // The board's bottom row is at y 440 on screen (content y 290); zoom 1.25 there.
    const view = zoomAt(FIT_VIEW, 1.25, { x: 500, y: 440 }, SIZES)
    expect((SIZES.viewportHeight - SIZES.contentHeight) / 2 + view.y + 290 * 1.25).toBeCloseTo(440, 6)
  })
})

describe('zooming the design canvas', () => {
  beforeEach(() => {
    editorStore.setState(editorStore.getInitialState(), true)
  })
  afterEach(() => {
    fireEvent.keyUp(window, { code: 'Space', key: ' ' })
  })

  function setup() {
    render(<DesignCanvas model={model} />)
    const viewport = screen.getByTestId('design-viewport')
    const content = viewport.firstElementChild
    if (!(content instanceof HTMLElement)) throw new Error('no content')
    // jsdom lays nothing out: give the viewport and the board their sizes.
    Object.defineProperty(viewport, 'clientWidth', { value: SIZES.viewportWidth })
    Object.defineProperty(viewport, 'clientHeight', { value: SIZES.viewportHeight })
    Object.defineProperty(content, 'offsetWidth', { value: SIZES.contentWidth })
    Object.defineProperty(content, 'offsetHeight', { value: SIZES.contentHeight })
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, SIZES.viewportWidth, SIZES.viewportHeight)
    const scale = () => Number(content.getAttribute('data-zoom'))
    const cap = (id: string) => {
      const el = screen.getByTestId('design-canvas').querySelector(`path[data-key-id="${id}"]`)
      if (!el) throw new Error(`no cap ${id}`)
      return el
    }
    return { viewport, content, scale, cap }
  }

  it('zooms in with the wheel around the pointer, and out back to fit', () => {
    const { viewport, content, scale } = setup()
    expect(scale()).toBe(1)
    const wheel = new WheelEvent('wheel', { deltaY: -300, clientX: 250, clientY: 300, bubbles: true, cancelable: true })
    act(() => { viewport.dispatchEvent(wheel) })
    // The page does not scroll; the canvas zooms.
    expect(wheel.defaultPrevented).toBe(true)
    expect(scale()).toBeCloseTo(Math.exp(0.6), 6)
    expect(Number(/scale\(([\d.]+)\)/.exec(content.style.transform)?.[1])).toBeCloseTo(scale(), 4)
    expect(screen.getByRole('button', { name: 'Fit to view' }).textContent).toBe(`${Math.round(scale() * 100)}%`)
    act(() => { viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 5000, clientX: 250, clientY: 300, bubbles: true, cancelable: true })) })
    expect(scale()).toBe(1)
    // Back where it is laid out (jsdom writes translate(0px, 0px) as translate(0px)).
    expect(content.style.transform).toMatch(/^translate\(0px(, 0px)?\) scale\(1\)$/)
    // Zoom is view state: nothing in the document changed.
    expect(state().history.past).toHaveLength(0)
  })

  it('zooms with the buttons, and fits again', () => {
    const { scale } = setup()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(scale()).toBeCloseTo(1.5625, 6)
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(scale()).toBe(1)
  })

  it('zooms at the clicked point without editing and switches between tools', () => {
    const { content, cap, scale } = setup()
    const zoom = screen.getByRole('button', { name: 'Zoom' })
    const pan = screen.getByRole('button', { name: 'Pan' })
    const key = cap(KEY_A)
    const point = { clientX: 200, clientY: 400 }
    fireEvent.click(zoom)
    fireEvent.click(key, point)
    expect(content.style.transform).toBe('translate(-50px, -62.5px) scale(1.25)')
    fireEvent.click(key, { ...point, altKey: true })
    expect(scale()).toBe(1)
    expect(state().selection).toEqual([])
    expect(state().history.past).toHaveLength(0)
    fireEvent.click(key, point)
    fireEvent.click(pan)
    expect(zoom.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(zoom)
    expect(pan.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(zoom.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(key)
    expect(state().selection).toEqual([KEY_A])
  })

  it('pans across keys without editing and exits Pan at fit', () => {
    const { content, cap } = setup()
    const pan = screen.getByRole<HTMLButtonElement>('button', { name: 'Pan' })
    expect(pan.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(pan)
    expect(pan.getAttribute('aria-pressed')).toBe('true')
    const key = cap(KEY_A)
    fireEvent.pointerDown(key, { pointerId: 1, button: 0, clientX: 400, clientY: 300 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 300, clientY: 320 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    fireEvent.click(key)
    expect(content.style.transform).toBe('translate(-225px, -17.5px) scale(1.25)')
    expect(state().selection).toEqual([])
    expect(state().history.past).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(pan.getAttribute('aria-pressed')).toBe('false')
    expect(pan.disabled).toBe(true)
  })

  it('scrolls horizontally in both directions without changing zoom', () => {
    const { viewport, content } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const before = content.style.transform
    fireEvent.wheel(viewport, { deltaX: 80, deltaY: 2 })
    expect(content.style.transform).toBe('translate(-205px, -37.5px) scale(1.25)')
    fireEvent.wheel(viewport, { deltaX: -80 })
    expect(content.style.transform).toBe(before)
  })

  it('draws a selection box, not a pan, when empty canvas is dragged with the left button', () => {
    const { viewport, content, scale } = setup()
    act(() => state().select(KEY_A))
    act(() => { viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -500, clientX: 500, clientY: 300, bubbles: true, cancelable: true })) })
    expect(scale()).toBeGreaterThan(2)
    const before = content.style.transform
    const svg = screen.getByTestId('design-canvas')
    fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: 500, clientY: 300 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 450, clientY: 280, altKey: true })
    fireEvent.pointerUp(window, { pointerId: 1 })
    fireEvent.click(svg)
    // The view stays put with Pan off.
    expect(content.style.transform).toBe(before)
    // A click on empty canvas without moving still deselects.
    fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: 500, clientY: 300 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    fireEvent.click(svg)
    expect(state().selection).toEqual([])
  })

  it('pans instead of moving artwork with Space held or the middle button', () => {
    const { content, cap } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    for (const press of [{ space: true, button: 0 }, { space: false, button: 1 }]) {
      if (press.space) fireEvent.keyDown(window, { code: 'Space', key: ' ' })
      const before = content.style.transform
      fireEvent.pointerDown(cap(KEY_A), { pointerId: 2, button: press.button, clientX: 400, clientY: 300 })
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 300, clientY: 300, altKey: true })
      fireEvent.pointerUp(window, { pointerId: 2 })
      fireEvent.keyUp(window, { code: 'Space', key: ' ' })
      expect(content.style.transform, JSON.stringify(press)).not.toBe(before)
      expect(state().overrides).toEqual({})
    }
  })

  it('still moves artwork when a key is dragged while zoomed, by the distance on the board', () => {
    const { cap } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const svg = screen.getByTestId('design-canvas')
    const [, , vw, vh] = model.viewBox.split(/\s+/).map(Number)
    // The board drawn twice its size: two pixels are one unit.
    svg.getBoundingClientRect = () => new DOMRect(0, 0, vw * 2, vh * 2)
    fireEvent.pointerDown(cap(KEY_A), { pointerId: 3, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 120, clientY: 110, altKey: true })
    fireEvent.pointerUp(window, { pointerId: 3 })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 10, dy: 5 })
  })

  it('leaves Space to a field being typed in', () => {
    setup()
    const input = document.createElement('input')
    document.body.appendChild(input)
    const space = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true })
    input.dispatchEvent(space)
    expect(space.defaultPrevented).toBe(false)
    input.remove()
  })
})
