import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BOARD_PICTURE_LAYER_ID, boardBounds, placeOnBoard } from '@/lib/board-picture'
import { setPictureCodec } from '@/lib/images/load-picture'
import { AUTOSAVE_DELAY_MS, AUTOSAVE_KEY } from '@/lib/persistence/autosave'
import { serializeDesign, type SavedDesign } from '@/lib/persistence/design-file'
import { editorStore } from '@/store/editor-store'
import { fixtureCodec, fixturePicture, pngBytes } from '@/test/fixture-picture'
import { loadDesignModel, readPublicFile } from '@/test/fixtures'
import { defaultTheme } from './types'
import Home from './page'

const artwork = loadDesignModel()
const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'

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
  // The panel re-renders its sections as the selection changes, so look the section up each time.
  const panel = () => within(screen.getByTestId('board-picture'))
  const rows = () => Array.from(list.querySelectorAll('span.truncate')).map(el => el.textContent)
  const row = (name: string) => {
    const el = within(list).getByText(name).parentElement
    if (!el) throw new Error(`no layer row ${name}`)
    return el
  }
  const field = (name: string) => panel().getByLabelText<HTMLInputElement>(name)
  const commit = (name: string, value: string) => {
    fireEvent.change(field(name), { target: { value } })
    fireEvent.blur(field(name))
  }
  return { canvas, list, panel, rows, row, field, commit }
}

const pngFile = (name: string) => new File([pngBytes(2, 2).slice().buffer], name, { type: 'image/png' })

describe('the board picture', () => {
  it('is added from the right panel, covers the board, is listed in Layers and reaches the templates', async () => {
    const { canvas, panel, rows, row, field, commit } = await setup()
    expect(panel().getByText(/One picture across the whole board/)).toBeDefined()
    expect(panel().queryByRole('button', { name: 'Remove board picture' })).toBeNull()
    expect(rows()).not.toContain('Board picture · wrap.png')

    setPictureCodec(fixtureCodec({ width: 6000, height: 2000 }))
    fireEvent.change(screen.getByTestId('board-picture-upload'), { target: { files: [pngFile('wrap.png')] } })
    await waitFor(() => expect(state().boardPicture).not.toBeNull())
    const bounds = boardBounds(artwork)
    expect(state().boardPicture).toMatchObject({ name: 'wrap.png', width: 4096, opacity: 100 })
    expect(state().boardPicture?.box).toEqual(placeOnBoard({ width: 4096, height: 1365 }, bounds, 'fill'))
    expect(panel().getByText('wrap.png · 4096 × 1365 px')).toBeDefined()

    // On every key of the design page.
    expect(canvas.querySelectorAll('[data-board-picture-for]')).toHaveLength(artwork.keys.length)
    // Listed after the keycap tops; clicking it keeps the selection; its eye hides it (not an undo step).
    expect(rows().slice(0, 2)).toEqual(['Keycap tops', 'Board picture · wrap.png'])
    act(() => state().select(KEY_A))
    // Clicking its layer selects the board picture itself (to drag it on the canvas, or nudge it).
    fireEvent.click(row('Board picture · wrap.png'))
    expect(state().selection).toEqual([BOARD_PICTURE_LAYER_ID])
    fireEvent.mouseEnter(row('Board picture · wrap.png'))
    const eye = row('Board picture · wrap.png').querySelector('span.ml-auto')
    if (!eye) throw new Error('no visibility toggle')
    fireEvent.click(eye)
    expect(state().hiddenIds).toContain(BOARD_PICTURE_LAYER_ID)
    expect(canvas.querySelectorAll('[data-board-picture-for]')).toHaveLength(0)
    expect(panel().getByText('wrap.png · 4096 × 1365 px · hidden')).toBeDefined()
    fireEvent.click(eye)
    expect(canvas.querySelectorAll('[data-board-picture-for]')).toHaveLength(artwork.keys.length)
    expect(state().history.past).toHaveLength(1)

    // Placed from the panel: X/Y from the keys' top-left corner, W/H in proportion, opacity.
    commit('Board picture X', '10')
    expect(state().boardPicture?.box.x).toBeCloseTo(bounds.x + 10, 3)
    const { w, h } = state().boardPicture?.box ?? { w: 0, h: 0 }
    commit('Board picture width', String(w / 2))
    expect(state().boardPicture?.box.w).toBeCloseTo(w / 2, 2)
    expect(state().boardPicture?.box.h).toBeCloseTo(h / 2, 2)
    commit('Board picture opacity', '55')
    expect(state().boardPicture?.opacity).toBe(55)
    fireEvent.click(panel().getByRole('button', { name: 'Fit board picture' }))
    expect(state().boardPicture?.box).toEqual(placeOnBoard({ width: 4096, height: 1365 }, bounds, 'fit'))
    expect(Number(field('Board picture Y').value)).toBeCloseTo((state().boardPicture?.box.y ?? NaN) - bounds.y, 2)

    // The template page shows it in the slots.
    fireEvent.click(screen.getByRole('button', { name: 'R1-R2 Template' }))
    const sheet = await screen.findByTestId('template-canvas-R1-R2')
    expect(sheet.querySelectorAll('defs image[data-board-picture]')).toHaveLength(1)
    expect(sheet.querySelector(`[data-slot-id] [data-board-picture-for="${KEY_A}"]`)).not.toBeNull()

    // Removing it is an undo step too.
    fireEvent.click(panel().getByRole('button', { name: 'Remove board picture' }))
    expect(state().boardPicture).toBeNull()
    expect(sheet.querySelectorAll('[data-board-picture-for]')).toHaveLength(0)
    act(() => state().undo())
    expect(state().boardPicture).toMatchObject({ name: 'wrap.png', opacity: 55 })
  })

  it('is saved with the design and comes back with it', async () => {
    const picture = fixturePicture(400, 100)
    const saved: SavedDesign = {
      name: 'Wrapped',
      theme: defaultTheme,
      overrides: {},
      layers: {},
      keyboard: { language: null, subLegend: null },
      profile: 'oem',
      boardPicture: { ...picture, box: { x: 0, y: 0, w: 800, h: 200 }, opacity: 90 },
      fonts: [],
    }
    window.localStorage.setItem(AUTOSAVE_KEY, serializeDesign(saved))
    const { canvas, rows } = await setup()
    await waitFor(() => expect(state().boardPicture).toEqual(saved.boardPicture))
    expect(state().profile).toBe('oem')
    expect(screen.getByLabelText<HTMLInputElement>('Profile').value).toBe('OEM')
    expect(rows()).toContain('Board picture · photo.png')
    expect(canvas.querySelector('defs image[data-board-picture]')?.getAttribute('opacity')).toBe('0.9')
  })
})

describe('the Profile picker', () => {
  it('changes the profile as one undo step, and the autosave keeps it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await setup()
      const profile = screen.getByLabelText<HTMLInputElement>('Profile')
      expect(profile.value).toBe('Cherry')
      fireEvent.change(profile, { target: { value: 'XD' } })
      fireEvent.click(screen.getByRole('option', { name: 'XDA' }))
      expect(state().profile).toBe('xda')
      expect(state().history.past).toHaveLength(1)
      expect(screen.getByLabelText<HTMLInputElement>('Profile').value).toBe('XDA')
      act(() => { vi.advanceTimersByTime(AUTOSAVE_DELAY_MS) })
      expect(JSON.parse(window.localStorage.getItem(AUTOSAVE_KEY) ?? '{}').profile).toBe('xda')
      act(() => state().undo())
      expect(state().profile).toBe('cherry')
      expect(screen.getByLabelText<HTMLInputElement>('Profile').value).toBe('Cherry')
    } finally {
      vi.useRealTimers()
    }
  })
})
