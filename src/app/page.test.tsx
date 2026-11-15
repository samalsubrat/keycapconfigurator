import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { slotMap } from '@/lib/slot-map'
import { editorStore } from '@/store/editor-store'
import { readPublicFile } from '@/test/fixtures'
import Home from './page'

const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'
const KEY_ESC = 'key-r1c01'

beforeAll(() => {
  // The app fetches its SVGs from /public; serve the real files.
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const name = String(input).replace(/^\//, '')
    return new Response(readPublicFile(name), { status: 200 })
  })
})

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})

async function setup() {
  render(<Home />)
  const canvas = await screen.findByTestId('design-canvas')
  const layersPanel = screen.getByText('Layers').closest('[data-layers-container]')
  if (!(layersPanel instanceof HTMLElement)) throw new Error('layers panel not found')
  const layers = within(layersPanel)
  /** The row element of a layer, found by its visible name. */
  const row = (name: string) => {
    const el = layers.getByText(name).parentElement
    if (!el) throw new Error(`no layer row ${name}`)
    return el
  }
  const cap = (id: string) => {
    const el = canvas.querySelector(`path[data-key-id="${id}"]`)
    if (!el) throw new Error(`no cap ${id}`)
    return el
  }
  return { canvas, layers, row, cap }
}

describe('Layers panel and canvas selection', () => {
  it('lists the design rows in order, collapsed', async () => {
    const { layers } = await setup()
    for (const name of [
      'R4 Keycaps (Function)', 'R4 Keycaps (Number)', 'R3 Keycaps (QWERTY)',
      'R2 Keycaps (Caps)', 'R1 Keycaps (Shift)', 'R1 Keycaps (Bottom)',
    ]) expect(layers.getByText(name)).toBeDefined()
    expect(layers.queryByText('Esc')).toBeNull()
  })

  it('reveals and highlights the layer of a key selected on the canvas', async () => {
    const { layers, row, cap } = await setup()
    fireEvent.click(cap(KEY_ESC))
    expect(layers.getByText('Esc')).toBeDefined()
    expect(row('Esc').className).toContain('bg-gray-200')
    expect(row('F1').className).not.toContain('bg-gray-200')
  })

  it('selects on the canvas when a layer is clicked', async () => {
    const { canvas, row, cap } = await setup()
    fireEvent.click(cap(KEY_ESC))           // expands the function row
    fireEvent.click(row('F1'))
    expect(state().selection).toEqual(['key-r1c02'])
    expect(canvas.querySelector('[data-selected-key="key-r1c02"]')).not.toBeNull()
    expect(canvas.querySelector(`[data-selected-key="${KEY_ESC}"]`)).toBeNull()
  })

  it('adds layers with ctrl-click and selects a whole row from its group', async () => {
    const { canvas, row, cap } = await setup()
    fireEvent.click(cap(KEY_ESC))
    fireEvent.click(row('F2'), { ctrlKey: true })
    expect(state().selection).toEqual([KEY_ESC, 'key-r1c03'])

    fireEvent.click(row('R4 Keycaps (Function)'))
    expect(state().selection).toHaveLength(16)
    expect(canvas.querySelectorAll('[data-selected-key]')).toHaveLength(16)
  })

  it('selects a single legend of a multi-legend key from its layer', async () => {
    const { layers, row, cap } = await setup()
    fireEvent.click(cap('key-r3c12'))        // "{ [" key
    expect(row('{ [').className).toContain('bg-gray-200')
    // Expand the key group, then pick the "[" legend.
    const chevron = row('{ [').querySelector('span')
    if (!chevron) throw new Error('no chevron')
    fireEvent.click(chevron)
    fireEvent.click(layers.getByText('['))
    expect(state().selection).toEqual(['svg-text-29'])
  })

  it('clears the selection from the canvas and the panel together', async () => {
    const { canvas, layers, cap } = await setup()
    fireEvent.click(cap(KEY_ESC))
    fireEvent.click(canvas)
    expect(state().selection).toEqual([])
    expect(layers.getByText('Esc').parentElement?.className).not.toContain('bg-gray-200')
  })

  it('hides a layer from the panel', async () => {
    const { canvas, row, cap } = await setup()
    fireEvent.click(cap(KEY_ESC))
    fireEvent.mouseEnter(row('Esc'))
    const eye = row('Esc').querySelector('span.ml-auto')
    if (!eye) throw new Error('no visibility toggle')
    fireEvent.click(eye)
    expect(state().hiddenIds).toEqual(['R1-R2:group:Layer_10', KEY_ESC])
    expect(canvas.querySelector(`g[data-key-id="${KEY_ESC}"]`)).toHaveProperty('style.display', 'none')
  })
})

describe('Pages', () => {
  it('switches pages without losing selection or edits, and scopes the layers to the page', async () => {
    const { cap, layers } = await setup()
    fireEvent.click(cap(KEY_A))
    act(() => state().setOverride(['svg-text-31'], { text: 'Ä' }))

    fireEvent.click(screen.getByText('R1-R2 Template'))
    expect(state().activePage).toBe('r1-r2')
    const sheet = screen.getByTestId('template-canvas-R1-R2')
    expect(screen.queryByTestId('design-canvas')).toBeNull()
    // Template layers replace the design layers…
    expect(layers.getByText('Slots')).toBeDefined()
    expect(layers.getByText('Registration marks')).toBeDefined()
    expect(layers.getByText('Base art')).toBeDefined()
    expect(layers.queryByText('R2 Keycaps (Caps)')).toBeNull()
    // …collapsed on arrival…
    expect(layers.queryByText('R2 · b1c1')).toBeNull()
    // …the selected key's slot is highlighted on the sheet and, once Slots is opened, in the panel…
    const slotId = slotMap[KEY_A].slotId
    expect(sheet.querySelector(`[data-highlighted-slot="${slotId}"]`)).not.toBeNull()
    const chevron = layers.getByText('Slots').parentElement?.querySelector('span')
    if (!chevron) throw new Error('no chevron')
    fireEvent.click(chevron)
    expect(layers.getByText('R2 · b1c1').parentElement?.className).toContain('bg-gray-200')
    // …and the edit made on the design page is there.
    expect(sheet.querySelector(`[data-slot-id="${slotId}"] text`)?.textContent).toBe('Ä')

    fireEvent.click(screen.getByText('Design'))
    expect(state().selection).toEqual([KEY_A])
    expect(screen.getByTestId('design-canvas').querySelector('text[data-legend-id="svg-text-31"]')?.textContent).toBe('Ä')
  })

  it('starts every page with its layer groups collapsed', async () => {
    const { layers, cap } = await setup()
    fireEvent.click(cap(KEY_ESC))
    expect(layers.getByText('Esc')).toBeDefined()           // revealed on the page it was selected on

    fireEvent.click(screen.getByText('R3-R4 Template'))
    expect(layers.queryByText('R4 · b1c1')).toBeNull()      // the selected key's slot is not revealed
    const slots = layers.getByText('Slots').parentElement?.querySelector('span')
    if (!slots) throw new Error('no chevron')
    fireEvent.click(slots)
    expect(layers.getByText('R4 · b1c1')).toBeDefined()

    fireEvent.click(screen.getByText('Design'))
    expect(layers.queryByText('Esc')).toBeNull()
    expect(layers.queryByText('F1')).toBeNull()

    fireEvent.click(screen.getByText('R3-R4 Template'))
    expect(layers.queryByText('R4 · b1c1')).toBeNull()      // and collapsed again on the way back
  })

  it('selects the design key of a slot picked in the template layers', async () => {
    const { layers } = await setup()
    fireEvent.click(screen.getByText('R3-R4 Template'))
    const slots = layers.getByText('Slots').parentElement?.querySelector('span')
    if (!slots) throw new Error('no chevron')
    fireEvent.click(slots)
    fireEvent.click(layers.getByText('R4 · b1c1'))
    expect(state().selection).toEqual([KEY_ESC])
    // A layer that is not a slot leaves the selection alone.
    fireEvent.click(layers.getByText('Registration marks'))
    expect(state().selection).toEqual([KEY_ESC])
  })
})

describe('Undo and redo controls', () => {
  it('enables the buttons with history and steps through it', async () => {
    await setup()
    const undo = screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' })
    const redo = screen.getByRole<HTMLButtonElement>('button', { name: 'Redo' })
    expect(undo.disabled).toBe(true)
    expect(redo.disabled).toBe(true)

    act(() => state().setOverride(['svg-text-31'], { text: 'Ä' }))
    expect(undo.disabled).toBe(false)
    fireEvent.click(undo)
    expect(state().overrides).toEqual({})
    expect(redo.disabled).toBe(false)
    fireEvent.click(redo)
    expect(state().overrides['svg-text-31']).toEqual({ text: 'Ä' })
  })

  it('responds to Ctrl+Z and Ctrl+Shift+Z, but not while typing in a field', async () => {
    await setup()
    act(() => state().setOverride(['svg-text-31'], { text: 'Ä' }))
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(state().overrides).toEqual({})
    fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true })
    expect(state().overrides['svg-text-31']).toEqual({ text: 'Ä' })

    fireEvent.keyDown(screen.getByPlaceholderText('Enter name'), { key: 'z', ctrlKey: true })
    expect(state().overrides['svg-text-31']).toEqual({ text: 'Ä' })
  })
})
