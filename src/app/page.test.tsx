import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultTheme } from '@/app/types'
import { AUTOSAVE_DELAY_MS, AUTOSAVE_KEY } from '@/lib/persistence/autosave'
import { serializeDesign } from '@/lib/persistence/design-file'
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

  it('scrolls the layer list on its own, keeping Pages outside it', async () => {
    const { layers } = await setup()
    const list = document.querySelector('[data-layers-scroll]')
    if (!(list instanceof HTMLElement)) throw new Error('no layer list')
    expect(list.className).toContain('overflow-y-auto')
    expect(list.className).toContain('min-h-0')
    expect(within(list).getByText('R4 Keycaps (Function)')).toBeDefined()
    expect(list.contains(screen.getByText('Pages'))).toBe(false)
    expect(layers.getByText('Layers').closest('[data-layers-scroll]')).toBeNull()
  })

  it('draws each keycap\'s top face, and shows or hides them all with their layer', async () => {
    const { canvas, layers, row, cap } = await setup()
    const group = canvas.querySelector('[data-layer="key-tops"]')
    expect(group?.getAttribute('pointer-events')).toBe('none')
    expect(group?.querySelectorAll('rect[data-key-top]')).toHaveLength(104)
    const a = canvas.querySelector(`rect[data-key-top="${KEY_A}"]`)
    expect(Number(a?.getAttribute('width'))).toBeCloseTo(36, 0)
    expect(Number(a?.getAttribute('rx'))).toBeCloseTo(4.8, 1)
    // Painted above the legends (only the selection outlines are higher).
    const paintOrder = Array.from(canvas.querySelectorAll(':scope > g[data-layer]')).map(g => g.getAttribute('data-layer'))
    expect(paintOrder.indexOf('key-tops')).toBeGreaterThan(paintOrder.indexOf('legends'))
    expect(paintOrder.indexOf('key-tops')).toBe(paintOrder.indexOf('selection') - 1)
    // The layer is listed first, above the rows.
    const names = Array.from(document.querySelectorAll('[data-layers-scroll] span.truncate')).map(s => s.textContent)
    expect(names[0]).toBe('Keycap tops')

    // Clicking the layer keeps the selection; its eye hides and shows the tops (view state, not an undo step).
    fireEvent.click(cap(KEY_A))
    fireEvent.click(row('Keycap tops'))
    expect(state().selection).toEqual([KEY_A])
    fireEvent.mouseEnter(row('Keycap tops'))
    const eye = row('Keycap tops').querySelector('span.ml-auto')
    if (!eye) throw new Error('no visibility toggle')
    fireEvent.click(eye)
    expect(state().hiddenIds).toContain('design:key-tops')
    expect(group).toHaveProperty('style.display', 'none')
    expect(state().history.past).toHaveLength(0)
    fireEvent.click(eye)
    expect(group).toHaveProperty('style.display', '')
    expect(layers.getByText('Keycap tops')).toBeDefined()
  })

  it('outlines the tops dark on light caps and light on dark ones', async () => {
    const { canvas } = await setup()
    const top = () => canvas.querySelector(`rect[data-key-top="${KEY_A}"]`)
    expect(top()?.getAttribute('stroke')).toBe('#000000')
    act(() => state().setOverride([KEY_A], { fill: '#202020' }))
    expect(top()?.getAttribute('stroke')).toBe('#ffffff')
  })

  it('hides a layer from the panel', async () => {
    const { canvas, row, cap } = await setup()
    fireEvent.click(cap(KEY_ESC))
    fireEvent.mouseEnter(row('Esc'))
    const eye = row('Esc').querySelector('span.ml-auto')
    if (!eye) throw new Error('no visibility toggle')
    fireEvent.click(eye)
    // A key is a group of its layers, so its legend is hidden with it.
    expect(state().hiddenIds).toEqual(['R1-R2:group:Layer_10', KEY_ESC, 'svg-text-87'])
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

describe('Keyboard shortcuts', () => {
  it('nudges the selected key artwork with the arrow keys, Shift for ten units', async () => {
    const { cap } = await setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    fireEvent.keyDown(window, { key: 'ArrowUp', shiftKey: true })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 1, dy: -10 })
    // Typing in a field moves its caret, not the legend.
    fireEvent.keyDown(screen.getByPlaceholderText('Enter name'), { key: 'ArrowLeft' })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 1, dy: -10 })
  })

  it('selects every key with Ctrl+A and deselects with Escape', async () => {
    const { canvas } = await setup()
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true })
    expect(state().selection).toHaveLength(104)
    expect(canvas.querySelectorAll('[data-selected-key]')).toHaveLength(104)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(state().selection).toEqual([])
  })
})

describe('Saving designs', () => {
  const saved = {
    name: 'Ocean',
    theme: { ...defaultTheme, accentColor: '#1188aa' },
    overrides: { 'svg-text-31': { text: 'Ä' } },
    layers: {},
    keyboard: { language: null, subLegend: null },
    profile: 'cherry' as const,
    boardPicture: null,
    fonts: [],
  }

  it('restores the autosaved design on load', async () => {
    window.localStorage.setItem(AUTOSAVE_KEY, serializeDesign(saved))
    const { canvas } = await setup()
    await waitFor(() => expect(state().designName).toBe('Ocean'))
    expect(canvas.querySelector('text[data-legend-id="svg-text-31"]')?.textContent).toBe('Ä')
    expect(screen.getByLabelText<HTMLInputElement>('Design name').value).toBe('Ocean')
    expect(state().history.past).toHaveLength(0)
  })

  it('autosaves edits made in the editor', async () => {
    await setup()
    vi.useFakeTimers()
    try {
      act(() => state().setOverride(['svg-text-31'], { text: 'Ö' }))
      act(() => { vi.advanceTimersByTime(AUTOSAVE_DELAY_MS) })
    } finally {
      vi.useRealTimers()
    }
    expect(JSON.parse(window.localStorage.getItem(AUTOSAVE_KEY) ?? '{}').overrides).toEqual({ 'svg-text-31': { text: 'Ö' } })
  })

  it('shows why an autosave could not be restored', async () => {
    window.localStorage.setItem(AUTOSAVE_KEY, 'not json')
    await setup()
    expect((await screen.findByRole('alert')).textContent).toContain('could not be restored')
  })

  it('opens a design file as one undoable step', async () => {
    await setup()
    const input = screen.getByTestId('design-file-input')
    const file = new File([serializeDesign(saved)], 'ocean.json', { type: 'application/json' })
    fireEvent.change(input, { target: { files: [file] } })
    expect((await screen.findByRole('status')).textContent).toContain('Opened “Ocean”')
    expect(state().overrides).toEqual(saved.overrides)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(state().overrides).toEqual({})
  })

  it('refuses a file that is not a design and changes nothing', async () => {
    await setup()
    const file = new File(['{"hello":1}'], 'other.json', { type: 'application/json' })
    fireEvent.change(screen.getByTestId('design-file-input'), { target: { files: [file] } })
    expect((await screen.findByRole('alert')).textContent).toContain('not a keycap design')
    expect(state().overrides).toEqual({})
    expect(state().history.past).toHaveLength(0)
  })

  it('downloads the design as a JSON file named after it', async () => {
    await setup()
    let blob: Blob | undefined
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    URL.createObjectURL = (b: Blob) => { blob = b; return 'blob:design' }
    URL.revokeObjectURL = () => {}
    const clicks: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this.download) })
    try {
      act(() => state().setDesignName('My Board'))
      act(() => state().setOverride(['svg-text-31'], { text: 'Ä' }))
      fireEvent.click(screen.getByRole('button', { name: /Save file/ }))
      expect(clicks).toEqual(['my-board.json'])
      const text = await blob?.text()
      expect(JSON.parse(text ?? '{}')).toMatchObject({ name: 'My Board', overrides: { 'svg-text-31': { text: 'Ä' } } })
    } finally {
      click.mockRestore()
      URL.createObjectURL = original.create
      URL.revokeObjectURL = original.revoke
    }
  })
})
