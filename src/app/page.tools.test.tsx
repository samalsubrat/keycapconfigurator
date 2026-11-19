import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { COLORWAYS } from '@/lib/colorways'
import { SHARE_PARAM } from '@/lib/persistence/share-link'
import { editorStore } from '@/store/editor-store'
import { readPublicFile } from '@/test/fixtures'
import Home from './page'

const state = () => editorStore.getState()
const A = 'svg-text-31'

beforeAll(() => {
  // The app fetches its SVGs from /public; serve the real files.
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const name = String(input).replace(/^\//, '')
    return new Response(readPublicFile(name), { status: 200 })
  })
})

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => new Response(readPublicFile(String(input).replace(/^\//, '')), { status: 200 }))
})

describe('print preflight', () => {
  it('flags a missing glyph as a problem, and picking it selects the legend', async () => {
    render(<Home />)
    await screen.findByTestId('design-canvas')
    const badge = () => within(screen.getByTestId('preflight')).getAllByRole('button')[0]
    await waitFor(() => expect(badge().textContent).not.toContain('Checking'), { timeout: 5000 })

    act(() => state().setOverride([A], { text: '語' }))
    await waitFor(() => expect(badge().textContent).toContain('1 print problem'), { timeout: 5000 })
    fireEvent.click(badge())
    const dialog = screen.getByRole('dialog', { name: 'Print preflight' })
    const issue = within(dialog).getByText(/has no glyph for “語”/)
    fireEvent.click(issue)
    expect(state().selection).toEqual([A])

    // Escape closes the list; fixing the text clears the problem.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Print preflight' })).toBeNull()
    act(() => state().setOverride([A], { text: undefined }))
    await waitFor(() => expect(badge().textContent).not.toContain('print problem'), { timeout: 5000 })
  })
})

describe('colorways', () => {
  it('apply a scheme in one step from the right panel, and shuffle a new one', async () => {
    render(<Home />)
    await screen.findByTestId('design-canvas')
    const panel = within(screen.getByTestId('colorways'))
    const sakura = COLORWAYS.find(c => c.id === 'sakura')
    if (!sakura) throw new Error('no Sakura')
    fireEvent.click(panel.getByRole('button', { name: 'Colorway Sakura' }))
    expect(state().theme).toMatchObject(sakura.caps)
    // The artwork draws A with the accent caps, so it takes the accent legend colour.
    expect(state().overrides[A].fill).toBe(sakura.legends.accentColor)
    expect(state().history.past).toHaveLength(1)

    fireEvent.click(panel.getByRole('button', { name: /Shuffle/ }))
    expect(state().history.past).toHaveLength(2)
    expect(state().theme.alphaColor).not.toBe(sakura.caps.alphaColor)
    act(() => state().undo())
    expect(state().theme).toMatchObject(sakura.caps)
  })
})

describe('share links', () => {
  it('copies a link to the design, which opens it again as one undo step', async () => {
    let copied = ''
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied = text } } })
    render(<Home />)
    await screen.findByTestId('design-canvas')
    act(() => {
      state().setDesignName('Shared board')
      state().setProfile('mda')
      state().setOverride([A], { text: 'Ä', fill: '#336699' })
    })
    fireEvent.click(screen.getByRole('button', { name: /Copy share link/ }))
    await waitFor(() => expect(copied).toContain(`#${SHARE_PARAM}=`))
    expect(state().notice).toMatchObject({ kind: 'info', text: expect.stringContaining('Link copied') })

    // Someone else opens the link: they get the same design.
    const { openSharedDesign } = await import('@/lib/persistence/use-shared-design')
    const { createEditorStore } = await import('@/store/editor-store')
    const { loadDesignModel } = await import('@/test/fixtures')
    const other = createEditorStore()
    expect(await openSharedDesign(copied.slice(copied.indexOf('#')), other, loadDesignModel())).toBe(true)
    expect(other.getState()).toMatchObject({ designName: 'Shared board', profile: 'mda', overrides: { [A]: { text: 'Ä', fill: '#336699' } } })
  })

  it('opens the design in the page link, then takes it out of the address bar', async () => {
    const { shareFragment } = await import('@/lib/persistence/share-link')
    const { fragment } = await shareFragment({
      name: 'From a friend',
      theme: { accentColor: '#ff0000', modifierColor: '#ffffff', alphaColor: '#ffffff', navColor: '#ffffff', fontFamily: 'Inter', fontWeight: 600 },
      overrides: { [A]: { text: 'Ä' } },
      layers: {},
      keyboard: { language: null, subLegend: null },
      profile: 'oem',
      boardPicture: null,
      fonts: [],
    })
    window.history.replaceState(null, '', `/#${fragment}`)
    render(<Home />)
    await screen.findByTestId('design-canvas')
    await waitFor(() => expect(state().designName).toBe('From a friend'))
    expect(state().profile).toBe('oem')
    expect(state().overrides[A]).toEqual({ text: 'Ä' })
    expect(state().history.past).toHaveLength(1)
    await waitFor(() => expect(window.location.hash).toBe(''))
    expect(state().notice).toMatchObject({ kind: 'info', text: expect.stringContaining('Opened the shared design “From a friend”') })
  })
})
