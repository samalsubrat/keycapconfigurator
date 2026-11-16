import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fontStore } from '@/lib/fonts/font-store'
import { subLegendId } from '@/lib/keyboard/apply'
import { editorStore } from '@/store/editor-store'
import { readPublicFile } from '@/test/fixtures'
import { ARTWORK_LANGUAGE, NO_SUB_LEGEND } from './components/LayoutPicker'
import Home from './page'

const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'
const KEY_Y = 'key-r3c07'
const KANA = 'Japanese — Kana (JIS X 6002) · Hiragana'
const INSCRIPT = 'Hindi — Devanagari - INSCRIPT (Windows)'

beforeAll(() => {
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
  const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
  /** Search a picker and pick one of its options. */
  const pick = (picker: string, search: string, option: string) => {
    fireEvent.change(field(picker), { target: { value: search } })
    fireEvent.click(screen.getByRole('option', { name: option }))
  }
  const legendText = (id: string) => canvas.querySelector(`text[data-legend-id="${id}"]`)
  return { canvas, field, pick, legendText }
}

describe('Language and Sub-legend pickers', () => {
  it('start with the artwork\'s own legends and no sub-legends', async () => {
    const { field, canvas } = await setup()
    expect(field('Language').value).toBe(ARTWORK_LANGUAGE)
    expect(field('Sub-legend').value).toBe(NO_SUB_LEGEND)
    expect(canvas.querySelectorAll('text[data-legend-id$="-sub"]')).toHaveLength(0)
  })

  it('put sub-legends on the character keys, against their bottom-right corner, as one undo step', async () => {
    const { pick, legendText, field } = await setup()
    pick('Sub-legend', 'kana', KANA)
    expect(state().keyboard).toEqual({ language: null, subLegend: 'std-ja-kana' })
    expect(state().history.past).toHaveLength(1)
    const sub = legendText(subLegendId(KEY_A))
    expect(sub?.textContent).toBe('ち')
    expect(sub).toHaveProperty('style.textAnchor', 'end')
    expect(sub?.closest('[data-key-id]')?.getAttribute('data-key-id')).toBe(KEY_A)
    expect(field('Sub-legend').value).toBe(KANA)
    // The main legend is unchanged.
    expect(legendText('svg-text-31')?.textContent).toBe('A')

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(state().keyboard.subLegend).toBeNull()
    expect(legendText(subLegendId(KEY_A))).toBeNull()
  })

  it('find layouts by language and by script', async () => {
    const { field } = await setup()
    fireEvent.change(field('Sub-legend'), { target: { value: 'Devanagari' } })
    const names = screen.getAllByRole('option').map(o => o.textContent)
    expect(names).toContain(INSCRIPT)
    expect(names.some(n => n?.startsWith('Marathi'))).toBe(true)
    expect(names.some(n => n?.startsWith('Nepali'))).toBe(true)
    expect(names.every(n => n?.includes('Devanagari'))).toBe(true)
  })

  it('change the main legends to a language\'s characters, and back', async () => {
    const { pick, legendText } = await setup()
    const yLegend = () => document.querySelector(`[data-layer="legends"] g[data-key-id="${KEY_Y}"] text`)?.textContent
    expect(yLegend()).toBe('Y')
    pick('Language', 'German', 'German — Germany (ChromeOS)')
    await waitFor(() => expect(yLegend()).toBe('Z'))
    pick('Language', 'Hindi', INSCRIPT)
    expect(legendText('svg-text-31')?.textContent).toBe('ओ◌ो')
    // Drawn in the script's font.
    expect(legendText('svg-text-31')?.getAttribute('style')).toContain('Noto Sans Devanagari')
    pick('Language', 'as drawn', ARTWORK_LANGUAGE)
    expect(legendText('svg-text-31')?.textContent).toBe('A')
    expect(state().keyboard.language).toBeNull()
  })

  it('let a sub-legend be selected, moved and deleted like any layer', async () => {
    const { pick, legendText } = await setup()
    pick('Sub-legend', 'kana', KANA)
    act(() => state().select(subLegendId(KEY_A)))
    // Its font is the script's: the right panel shows it.
    expect(screen.getByLabelText<HTMLInputElement>('Font family').value).toBe('Noto Sans JP')
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('X position').disabled).toBe(false))
    const x = Number(screen.getByLabelText<HTMLInputElement>('X position').value)
    fireEvent.change(screen.getByLabelText('X position'), { target: { value: String(x - 10) } })
    fireEvent.blur(screen.getByLabelText('X position'))
    expect(state().overrides[subLegendId(KEY_A)].dx).toBeCloseTo(-10, 3)
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(legendText(subLegendId(KEY_A))).toBeNull()
    expect(state().layers[KEY_A]).toEqual({ removed: [subLegendId(KEY_A)] })
  })

  it('offer the fonts that have the selected text\'s script', async () => {
    const { pick } = await setup()
    // Catalogue entries as Google sends them, with their subsets.
    const google = fontStore.getState().google
    act(() => fontStore.setState({
      google: [
        ...google.map(e => ({ ...e, subsets: e.family.startsWith('Noto Sans JP') ? ['latin', 'japanese'] : ['latin', 'cyrillic'] })),
      ],
    }))
    pick('Sub-legend', 'kana', KANA)
    act(() => state().select(subLegendId(KEY_A)))
    expect(screen.getByTestId('font-script-filter').textContent).toContain('1 font with Hiragana')
    fireEvent.change(screen.getByLabelText('Font family'), { target: { value: 'Noto' } })
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Noto Sans JP'])
    // Close the list (an open list hides the rest of the page from assistive technology).
    fireEvent.keyDown(screen.getByLabelText('Font family'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Show all fonts' }))
    fireEvent.change(screen.getByLabelText('Font family'), { target: { value: 'Noto' } })
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(expect.arrayContaining(['Noto Sans JP', 'Noto Sans KR', 'Noto Sans TC']))
    act(() => fontStore.setState({ google }))
  })
})
