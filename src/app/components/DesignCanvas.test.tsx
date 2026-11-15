import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { editorStore } from '@/store/editor-store'
import { loadDesignModel } from '@/test/fixtures'
import DesignCanvas from './DesignCanvas'

const model = loadDesignModel()
const state = () => editorStore.getState()

// Keys used below (ids are derived from geometry; see docs/recon/svg-audit.md):
const KEY_A = 'key-r4c02'        // one legend: svg-text-31 "A"
const KEY_ESC = 'key-r1c01'      // one legend: svg-text-87 "Esc"
const KEY_BRACE = 'key-r3c12'    // two legends: svg-text-26 "{", svg-text-29 "["
const KEY_CAPS = 'key-r4c01'     // icon only

function setup() {
  const view = render(<DesignCanvas model={model} />)
  const svg = screen.getByTestId('design-canvas')
  const cap = (id: string) => {
    const el = svg.querySelector(`path[data-key-id="${id}"]`)
    if (!el) throw new Error(`no cap for ${id}`)
    return el
  }
  const legend = (id: string) => {
    const el = svg.querySelector(`text[data-legend-id="${id}"]`)
    if (!el) throw new Error(`no legend ${id}`)
    return el
  }
  return { ...view, svg, cap, legend }
}

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})

describe('DesignCanvas rendering', () => {
  it('renders every key and legend from the parsed tree', () => {
    const { svg } = setup()
    expect(svg.querySelectorAll('path[data-key-id]')).toHaveLength(104)
    expect(svg.querySelectorAll('text[data-legend-id]')).toHaveLength(98)
    expect(svg.getAttribute('viewBox')).toBe(model.viewBox)
  })

  it('namespaces the classes of the inline SVG', () => {
    const { svg, cap, legend } = setup()
    expect(cap(KEY_A).getAttribute('class')).toBe('fp_cls-1')
    expect(legend('svg-text-31').getAttribute('class')).toBe('fp_cls-11')
    const css = svg.querySelector('style')?.textContent ?? ''
    expect(css).toContain('.fp_cls-1')
    expect(css).not.toMatch(/\.cls-\d/)
  })

  it('keeps the original legend markup until the text is overridden', () => {
    const { legend } = setup()
    // "Scroll" is kerned with three tspans in the file.
    const scroll = legend('svg-text-93')
    expect(scroll.querySelectorAll('tspan')).toHaveLength(3)
    expect(scroll.textContent).toBe('Scroll')
  })

  it('lets the pieces of a kerned word follow each other instead of sitting at fixed x positions', () => {
    const { legend } = setup()
    // At the file's x positions, any other font or size leaves gaps ("Sc roll").
    const pieces = Array.from(legend('svg-text-93').querySelectorAll('tspan'))
    expect(pieces.map(t => t.getAttribute('x'))).toEqual(['0', null, null])
    expect(pieces.map(t => t.getAttribute('y'))).toEqual(['0', null, null])
    // The kerning class of the middle piece is kept.
    expect(pieces[1].getAttribute('class')).toMatch(/^fp_cls-\d+$/)
  })

  it('applies overrides and theme to the keys they belong to', () => {
    const { cap, legend } = setup()
    act(() => {
      state().setOverride(['svg-text-31'], { fill: '#ff0000', fontSize: 20, text: 'Ä' })
      state().setOverride([KEY_ESC], { fill: '#123456' })
      state().setTheme({ accentColor: '#abcdef' })
    })
    // (jsdom reports inline colours in rgb() form.)
    const a = legend('svg-text-31')
    expect(a.textContent).toBe('Ä')
    expect(a).toHaveProperty('style.fill', 'rgb(255, 0, 0)')
    expect(a).toHaveProperty('style.fontSize', '20px')
    // Esc has its own colour; A is an accent key and follows the theme.
    expect(cap(KEY_ESC)).toHaveProperty('style.fill', 'rgb(18, 52, 86)')
    expect(cap(KEY_A)).toHaveProperty('style.fill', 'rgb(171, 205, 239)')
  })

  it('moves, rotates and flips a legend about the centre of its key', () => {
    const { legend } = setup()
    act(() => state().setOverride(['svg-text-31'], { dx: 2, dy: -3, rotation: 90, flipX: true }))
    const key = model.keyById.get(KEY_A)
    if (!key) throw new Error('missing key')
    const cx = Math.round((key.box.x + key.box.w / 2) * 1000) / 1000
    const cy = Math.round((key.box.y + key.box.h / 2) * 1000) / 1000
    expect(legend('svg-text-31').getAttribute('transform')).toBe(
      `translate(2 -3) rotate(90 ${cx} ${cy}) translate(${cx} ${cy}) scale(-1 1) translate(${-cx} ${-cy}) ${model.legendById.get('svg-text-31')?.node.attrs.transform}`,
    )
  })

  it('shows each key size in units when keycap units are on', () => {
    const { svg } = setup()
    expect(svg.querySelector('[data-layer="keycap-units"]')).toBeNull()
    act(() => state().setShowKeycapUnits(true))
    const label = (id: string) => svg.querySelector(`[data-units-for="${id}"]`)?.textContent
    expect(svg.querySelectorAll('[data-units-for]')).toHaveLength(104)
    expect(label(KEY_A)).toBe('1u')
    expect(label(KEY_CAPS)).toBe('1.75u')
    expect(label('key-r6c04')).toBe('6.25u')
    expect(label('key-r3c21')).toBe('1 × 2u')
    expect(state().history.past).toHaveLength(0)
  })

  it('draws icons with their own id, and applies colour, size and position overrides', () => {
    const { svg } = setup()
    const icon = model.keyById.get(KEY_CAPS)?.icons[0]
    if (!icon) throw new Error('no Caps Lock icon')
    const g = () => svg.querySelector(`[data-icon-id="${icon.id}"]`)
    expect(icon.id).toBe('key-r4c01-icon1')
    expect(svg.querySelectorAll('[data-icon-id]')).toHaveLength(13)
    expect(g()?.getAttribute('transform')).toBeNull()

    act(() => state().setOverride([icon.id], { fill: '#00aa00', dx: 2, scaleX: 2, scaleY: 2, opacity: 50 }))
    const o = { x: Math.round(icon.box.x * 1000) / 1000, y: Math.round(icon.box.y * 1000) / 1000 }
    expect(g()?.getAttribute('transform')).toBe(`translate(2 0) translate(${o.x} ${o.y}) scale(2 2) translate(${-o.x} ${-o.y})`)
    expect(g()).toHaveProperty('style.fillOpacity', '0.5')
    for (const shape of Array.from(g()?.querySelectorAll('path, rect') ?? [])) {
      expect(shape).toHaveProperty('style.fill', 'rgb(0, 170, 0)')
    }
  })

  it('replaces an icon with a lucide icon, coloured and outlined like the original', async () => {
    const { svg } = setup()
    const icon = model.keyById.get(KEY_CAPS)?.icons[0]
    if (!icon) throw new Error('no Caps Lock icon')
    const g = () => svg.querySelector(`[data-icon-id="${icon.id}"]`)
    /** Shapes of the file's artwork: not lucide's, not the selection outline. */
    const fileShapes = () => Array.from(g()?.querySelectorAll('path, rect') ?? [])
      .filter(el => !el.closest('[data-lucide-icon]') && !el.hasAttribute('data-outline-for'))
    const originalShapes = fileShapes().length
    expect(originalShapes).toBeGreaterThan(0)

    act(() => {
      state().setOverride([icon.id], { icon: 'arrow-big-up', fill: '#00aa00', opacity: 40 })
      state().select(icon.id)
    })
    const lucide = await waitFor(() => {
      const el = g()?.querySelector('[data-lucide-icon="arrow-big-up"]')
      if (!el) throw new Error('replacement not drawn yet')
      return el
    })
    // The file's artwork is gone; lucide's strokes take the icon colour.
    expect(fileShapes()).toHaveLength(0)
    expect(lucide.getAttribute('stroke')).toBe('currentColor')
    expect(lucide.getAttribute('fill')).toBe('none')
    expect(lucide).toHaveProperty('style.color', 'rgb(0, 170, 0)')
    expect(g()).toHaveProperty('style.opacity', '0.4')
    // The selection outline follows the replacement's square.
    const side = Math.max(icon.box.w, icon.box.h)
    expect(Number(svg.querySelector(`[data-outline-for="${icon.id}"]`)?.getAttribute('width'))).toBeCloseTo(side + 4, 3)

    act(() => state().undo())
    expect(g()?.querySelector('[data-lucide-icon]')).toBeNull()
    expect(fileShapes()).toHaveLength(originalShapes)
  })

  it('hides the legends of a hidden layer', () => {
    const { legend, svg } = setup()
    act(() => state().setHiddenIds(['svg-text-26', KEY_A]))
    expect(legend('svg-text-26')).toHaveProperty('style.display', 'none')
    expect(legend('svg-text-29')).toHaveProperty('style.display', '')
    expect(svg.querySelector(`g[data-key-id="${KEY_A}"]`)).toHaveProperty('style.display', 'none')
  })
})

describe('DesignCanvas selection', () => {
  it('selects a key on click and outlines it', () => {
    const { svg, cap } = setup()
    fireEvent.click(cap(KEY_A))
    expect(state().selection).toEqual([KEY_A])
    expect(svg.querySelectorAll('[data-selected-key]')).toHaveLength(1)
    expect(svg.querySelector(`[data-selected-key="${KEY_A}"]`)).not.toBeNull()
  })

  it('selects the key when its legend is clicked', () => {
    const { legend } = setup()
    fireEvent.click(legend('svg-text-87'))
    expect(state().selection).toEqual([KEY_ESC])
  })

  it('replaces the selection on a plain click', () => {
    const { cap } = setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(cap(KEY_ESC))
    expect(state().selection).toEqual([KEY_ESC])
  })

  it('adds and removes keys with shift-click', () => {
    const { svg, cap } = setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(cap(KEY_ESC), { shiftKey: true })
    expect(state().selection).toEqual([KEY_A, KEY_ESC])
    expect(svg.querySelectorAll('[data-selected-key]')).toHaveLength(2)

    fireEvent.click(cap(KEY_A), { shiftKey: true })
    expect(state().selection).toEqual([KEY_ESC])
  })

  it('deselects on a click on empty canvas', () => {
    const { svg, cap } = setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(svg)
    expect(state().selection).toEqual([])
    expect(svg.querySelectorAll('[data-selected-key]')).toHaveLength(0)
  })

  it('does not record selection changes in history', () => {
    const { cap } = setup()
    fireEvent.click(cap(KEY_A))
    expect(state().history.past).toHaveLength(0)
  })
})

describe('DesignCanvas legend editing', () => {
  it('edits a legend on double-click and commits with Enter, as one undoable step', () => {
    const { legend } = setup()
    fireEvent.doubleClick(legend('svg-text-31'))
    const input = screen.getByLabelText('Legend text')
    expect(input).toHaveProperty('value', 'A')

    fireEvent.change(input, { target: { value: 'Ä' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.queryByLabelText('Legend text')).toBeNull()
    expect(state().overrides['svg-text-31']).toEqual({ text: 'Ä' })
    expect(legend('svg-text-31').textContent).toBe('Ä')
    expect(state().history.past).toHaveLength(1)

    act(() => state().undo())
    expect(legend('svg-text-31').textContent).toBe('A')
  })

  it('edits the only legend of a key when the cap is double-clicked', () => {
    const { cap } = setup()
    fireEvent.doubleClick(cap(KEY_ESC))
    expect(screen.getByLabelText('Legend text')).toHaveProperty('value', 'Esc')
  })

  it('narrows the selection to the legend being edited on a multi-legend key', () => {
    const { legend } = setup()
    fireEvent.doubleClick(legend('svg-text-29'))
    expect(state().selection).toEqual(['svg-text-29'])
    expect(screen.getByLabelText('Legend text')).toHaveProperty('value', '[')
  })

  it('does not open an editor on a cap with several legends or none', () => {
    const { cap } = setup()
    fireEvent.doubleClick(cap(KEY_BRACE))
    expect(screen.queryByLabelText('Legend text')).toBeNull()
    fireEvent.doubleClick(cap(KEY_CAPS))
    expect(screen.queryByLabelText('Legend text')).toBeNull()
  })

  it('cancels with Escape and records nothing', () => {
    const { legend } = setup()
    fireEvent.doubleClick(legend('svg-text-31'))
    const input = screen.getByLabelText('Legend text')
    fireEvent.change(input, { target: { value: 'changed' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(state().overrides).toEqual({})
    expect(state().history.past).toHaveLength(0)
    expect(legend('svg-text-31').textContent).toBe('A')
  })

  it('commits on blur, and records nothing when the text is unchanged', () => {
    const { legend } = setup()
    fireEvent.doubleClick(legend('svg-text-31'))
    fireEvent.blur(screen.getByLabelText('Legend text'))
    expect(state().history.past).toHaveLength(0)

    fireEvent.doubleClick(legend('svg-text-31'))
    const input = screen.getByLabelText('Legend text')
    fireEvent.change(input, { target: { value: 'B' } })
    fireEvent.blur(input)
    expect(state().overrides['svg-text-31']).toEqual({ text: 'B' })
  })

  it('removes the text override when the original text is typed back', () => {
    const { legend } = setup()
    act(() => state().setOverride(['svg-text-93'], { text: 'Lock' }))
    fireEvent.doubleClick(legend('svg-text-93'))
    const input = screen.getByLabelText('Legend text')
    fireEvent.change(input, { target: { value: 'Scroll' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(state().overrides['svg-text-93']?.text).toBeUndefined()
    expect(legend('svg-text-93').querySelectorAll('tspan')).toHaveLength(3)
  })
})
