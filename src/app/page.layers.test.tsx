import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultTheme } from '@/app/types'
import { setPictureCodec } from '@/lib/images/load-picture'
import { ADDED_TEXT } from '@/lib/layers'
import { AUTOSAVE_DELAY_MS, AUTOSAVE_KEY } from '@/lib/persistence/autosave'
import { parseDesign, serializeDesign } from '@/lib/persistence/design-file'
import { editorStore } from '@/store/editor-store'
import { fixtureCodec, fixturePicture, pngBytes } from '@/test/fixture-picture'
import { loadDesignModel, readPublicFile } from '@/test/fixtures'
import Home from './page'

const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'        // svg-text-31 "A"
const KEY_BRACE = 'key-r3c12'    // svg-text-26 "{", svg-text-29 "["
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
afterEach(() => setPictureCodec(null))

async function setup() {
  render(<Home />)
  const canvas = await screen.findByTestId('design-canvas')
  const list = document.querySelector('[data-layers-scroll]')
  if (!(list instanceof HTMLElement)) throw new Error('layer list not found')
  const tools = within(screen.getByRole('toolbar', { name: 'Layer tools' }))
  const tool = (name: string) => tools.getByRole<HTMLButtonElement>('button', { name })
  const cap = (id: string) => {
    const el = canvas.querySelector(`path[data-key-id="${id}"]`)
    if (!el) throw new Error(`no cap ${id}`)
    return el
  }
  /** Names of the layer rows, top to bottom. */
  const rows = () => Array.from(list.querySelectorAll('span.truncate')).map(el => el.textContent)
  /** The row element of the n-th layer with this name. */
  const row = (name: string, n = 0) => {
    const el = within(list).getAllByText(name)[n]?.parentElement
    if (!el) throw new Error(`no layer row ${name}`)
    return el
  }
  return { canvas, list, tool, cap, rows, row }
}

describe('layer tools', () => {
  it('are available once one key is selected', async () => {
    const { tool, cap } = await setup()
    for (const name of ['Add text', 'Add icon', 'Add picture', 'Bring forward', 'Send backward', 'Delete layer']) {
      expect(tool(name).disabled, name).toBe(true)
    }
    fireEvent.click(cap(KEY_A))
    for (const name of ['Add text', 'Add icon', 'Add picture']) expect(tool(name).disabled, name).toBe(false)
    // A key is not a layer: nothing to restack or delete yet.
    for (const name of ['Bring forward', 'Send backward', 'Delete layer']) expect(tool(name).disabled, name).toBe(true)
    fireEvent.click(cap(KEY_ESC), { shiftKey: true })
    expect(tool('Add text').disabled).toBe(true)
  })

  it('adds a text to the selected key, shows it as a layer of the key, selected, and on the canvas', async () => {
    const { canvas, tool, cap, rows, row } = await setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(tool('Add text'))
    const id = `${KEY_A}-add1`
    expect(state().selection).toEqual([id])
    expect(canvas.querySelector(`text[data-legend-id="${id}"]`)?.textContent).toBe(ADDED_TEXT)
    // The key's group opens to show the new layer in front of the key's own legend.
    const names = rows()
    const at = names.indexOf(ADDED_TEXT)
    expect(names.slice(at - 1, at + 2)).toEqual(['A', ADDED_TEXT, 'A'])
    expect(row(ADDED_TEXT).className).toContain('bg-gray-200')
    expect(state().history.past).toHaveLength(1)

    // The layer is named after what it says.
    act(() => state().setOverride([id], { text: 'Hello' }))
    expect(rows()).toContain('Hello')
    expect(rows()).not.toContain(ADDED_TEXT)
  })

  it('adds an icon and a picture, the picture behind the key\'s other layers', async () => {
    setPictureCodec(fixtureCodec({ width: 120, height: 60 }))
    const { canvas, tool, cap, rows } = await setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(tool('Add icon'))
    expect(state().selection).toEqual([`${KEY_A}-add1`])
    await waitFor(() => expect(canvas.querySelector(`[data-icon-id="${KEY_A}-add1"] [data-lucide-icon="star"]`)).not.toBeNull())

    // The picture goes to the key the dialog was opened for.
    fireEvent.click(cap(KEY_A))
    fireEvent.click(tool('Add picture'))
    const file = new File([pngBytes(2, 2).slice().buffer], 'cat.png', { type: 'image/png' })
    fireEvent.change(screen.getByTestId('layer-picture-input'), { target: { files: [file] } })
    await waitFor(() => expect(state().selection).toEqual([`${KEY_A}-add2`]))
    expect(canvas.querySelector(`[data-image-id="${KEY_A}-add2"] image`)).not.toBeNull()
    const names = rows()
    const at = names.indexOf('Icon')
    expect(names.slice(at - 1, at + 3)).toEqual(['A', 'Icon', 'A', 'cat.png'])
  })

  it('restacks the selected layer, in the panel and on the canvas', async () => {
    const { canvas, tool, cap, rows, row } = await setup()
    fireEvent.click(cap(KEY_BRACE))
    fireEvent.click(row('{ ['))             // the key's group row
    fireEvent.click(row('{ [').querySelector('span.cursor-pointer') ?? row('{ ['))   // expand it
    expect(rows().slice(rows().indexOf('{ [') + 1, rows().indexOf('{ [') + 3)).toEqual(['{', '['])

    fireEvent.click(row('{'))
    expect(state().selection).toEqual(['svg-text-26'])
    expect(tool('Bring forward').disabled).toBe(true)     // already at the front
    expect(tool('Send backward').disabled).toBe(false)
    fireEvent.click(tool('Send backward'))
    expect(rows().slice(rows().indexOf('{ [') + 1, rows().indexOf('{ [') + 3)).toEqual(['[', '{'])
    const drawn = Array.from(canvas.querySelectorAll(`[data-layer="legends"] g[data-key-id="${KEY_BRACE}"] > text`))
      .map(el => el.getAttribute('data-legend-id'))
    expect(drawn).toEqual(['svg-text-26', 'svg-text-29'])
    expect(tool('Send backward').disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(rows().slice(rows().indexOf('{ [') + 1, rows().indexOf('{ [') + 3)).toEqual(['{', '['])
  })

  it('deletes the selected layer with the button or the Delete key, and undo brings it back', async () => {
    const { canvas, tool, cap, rows } = await setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(tool('Add text'))
    expect(tool('Delete layer').disabled).toBe(false)
    fireEvent.click(tool('Delete layer'))
    expect(state().layers).toEqual({})
    expect(state().selection).toEqual([KEY_A])
    expect(rows()).not.toContain(ADDED_TEXT)

    // The key's own legend can go too.
    act(() => state().select('svg-text-31'))
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(state().layers).toEqual({ [KEY_A]: { removed: ['svg-text-31'] } })
    expect(canvas.querySelector('text[data-legend-id="svg-text-31"]')).toBeNull()
    expect(rows()).toContain('Blank key (1u)')

    // With the key itself selected, Delete leaves it alone.
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(state().history.past).toHaveLength(3)

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(canvas.querySelector('text[data-legend-id="svg-text-31"]')?.textContent).toBe('A')
  })

  it('does not delete a layer while a field is being typed in', async () => {
    const { cap, tool } = await setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(tool('Add text'))
    const text = screen.getByLabelText<HTMLInputElement>('Legend text')
    fireEvent.keyDown(text, { key: 'Backspace' })
    expect(state().layers[KEY_A].added).toHaveLength(1)
  })

  it('drags a key\'s artwork on the canvas; Escape cancels the drag without deselecting', async () => {
    const { canvas, cap } = await setup()
    const press = (x: number, y: number) => {
      fireEvent.pointerDown(cap(KEY_A), { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 100 + x, clientY: 100 + y, altKey: true })
    }
    press(8, 6)
    fireEvent.pointerUp(window, { pointerId: 1 })
    fireEvent.click(cap(KEY_A))
    expect(state().selection).toEqual([KEY_A])
    expect(state().overrides['svg-text-31']).toEqual({ dx: 8, dy: 6 })
    expect(canvas.querySelector('text[data-legend-id="svg-text-31"]')?.getAttribute('transform')).toContain('translate(8 6)')
    // The right panel follows: X is the legend's left edge in the key.
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', false)

    press(50, 50)
    expect(state().overrides['svg-text-31']).toEqual({ dx: 58, dy: 56 })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(state().overrides['svg-text-31']).toEqual({ dx: 8, dy: 6 })
    expect(state().selection).toEqual([KEY_A])
    expect(state().history.past).toHaveLength(1)
    // Escape on its own still deselects.
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(state().selection).toEqual([])
  })

  it('are switched off on a template page, where the added layers still show', async () => {
    const { tool, cap } = await setup()
    fireEvent.click(cap(KEY_A))
    fireEvent.click(tool('Add text'))
    fireEvent.click(screen.getByRole('button', { name: 'R1-R2 Template' }))
    const sheet = await screen.findByTestId('template-canvas-R1-R2')
    expect(sheet.querySelector(`text[data-legend-id="${KEY_A}-add1"]`)?.textContent).toBe(ADDED_TEXT)
    for (const name of ['Add text', 'Add icon', 'Add picture', 'Delete layer']) expect(tool(name).disabled, name).toBe(true)
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(state().layers[KEY_A].added).toHaveLength(1)
  })
})

describe('saving designs with layers', () => {
  const picture = fixturePicture(64, 32, 'image/jpeg', 'cat.jpg')
  const saved = {
    name: 'Layered',
    theme: { ...defaultTheme },
    overrides: { [`${KEY_A}-add1`]: { text: 'Hi' } },
    layers: {
      [KEY_A]: {
        added: [{ id: `${KEY_A}-add1`, kind: 'text' as const }, { id: `${KEY_A}-add2`, kind: 'image' as const, ...picture }],
        removed: ['svg-text-31'],
      },
    },
    keyboard: { language: null, subLegend: null },
    profile: 'cherry' as const,
    boardPicture: null,
    fonts: [],
  }

  it('restores autosaved layers and pictures on load', async () => {
    window.localStorage.setItem(AUTOSAVE_KEY, serializeDesign(saved))
    const { canvas } = await setup()
    await waitFor(() => expect(state().designName).toBe('Layered'))
    expect(canvas.querySelector(`text[data-legend-id="${KEY_A}-add1"]`)?.textContent).toBe('Hi')
    expect(canvas.querySelector(`[data-image-id="${KEY_A}-add2"] image`)?.getAttribute('href')).toBe(picture.src)
    expect(canvas.querySelector('text[data-legend-id="svg-text-31"]')).toBeNull()
    expect(state().history.past).toHaveLength(0)
  })

  it('autosaves a layer change in a form that opens again', async () => {
    const { tool, cap } = await setup()
    vi.useFakeTimers()
    try {
      fireEvent.click(cap(KEY_A))
      fireEvent.click(tool('Add icon'))
      act(() => { vi.advanceTimersByTime(AUTOSAVE_DELAY_MS) })
    } finally {
      vi.useRealTimers()
    }
    const text = window.localStorage.getItem(AUTOSAVE_KEY) ?? ''
    const result = parseDesign(text, loadDesignModel())
    expect(result.ok && result.design.layers).toEqual({ [KEY_A]: { added: [{ id: `${KEY_A}-add1`, kind: 'icon' }] } })
  })

  it('opens a design file with layers as one undoable step', async () => {
    const { canvas } = await setup()
    const file = new File([serializeDesign(saved)], 'layered.json', { type: 'application/json' })
    fireEvent.change(screen.getByTestId('design-file-input'), { target: { files: [file] } })
    await waitFor(() => expect(state().designName).toBe('Layered'))
    expect(canvas.querySelector(`[data-image-id="${KEY_A}-add2"]`)).not.toBeNull()
    expect(state().history.past).toHaveLength(1)
    act(() => state().undo())
    expect(state().layers).toEqual({})
    expect(canvas.querySelector('text[data-legend-id="svg-text-31"]')?.textContent).toBe('A')
  })
})
