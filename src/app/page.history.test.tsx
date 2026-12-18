import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryVersionStorage, setVersionStorage } from '@/lib/persistence/versions'
import { editorStore } from '@/store/editor-store'
import { readPublicFile } from '@/test/fixtures'
import Home from './page'

const state = () => editorStore.getState()
const A = 'svg-text-31'

beforeAll(() => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => new Response(readPublicFile(String(input).replace(/^\//, '')), { status: 200 }))
})
beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
  setVersionStorage(memoryVersionStorage())
})

async function setup() {
  render(<Home />)
  await screen.findByTestId('design-canvas')
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Previous Versions' }))
  const menu = () => within(screen.getByRole('menu', { name: 'Previous Versions' }))
  return { openMenu, menu }
}

describe('Reset and recent versions', () => {
  it('disables Start over until the keyboard changes and again after undo', async () => {
    const { openMenu, menu } = await setup()
    openMenu()
    const startOver = () => menu().getByRole('menuitem', { name: /Start over/ })
    expect(startOver()).toHaveProperty('disabled', true)
    act(() => state().setOverride([A], { text: 'B' }))
    expect(startOver()).toHaveProperty('disabled', false)
    act(() => state().undo())
    expect(startOver()).toHaveProperty('disabled', true)
  })

  it('starts over after a confirm, keeps the old design as a version, and opens it again', async () => {
    const { openMenu, menu } = await setup()
    act(() => {
      state().setDesignName('Ocean')
      state().setOverride([A], { text: 'Ä', fill: '#336699' })
    })
    openMenu()
    expect(menu().getByText(/None yet/)).toBeDefined()
    fireEvent.click(menu().getByRole('menuitem', { name: /Start over/ }))
    // Nothing happens until it is confirmed.
    expect(state().overrides[A]).toEqual({ text: 'Ä', fill: '#336699' })
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    expect(state().overrides).toEqual({})
    expect(state().notice).toMatchObject({ text: expect.stringContaining('Started over') })

    openMenu()
    expect(menu().getByRole('menuitem', { name: /Start over/ })).toHaveProperty('disabled', true)
    await waitFor(() => expect(menu().getAllByRole('menuitem').some(i => i.textContent?.includes('Before starting over'))).toBe(true))
    const version = menu().getAllByRole('menuitem').find(i => i.textContent?.includes('Before starting over'))
    if (!version) throw new Error('no version')
    expect(version.textContent).toContain('Ocean')
    fireEvent.click(version)
    expect(state().overrides[A]).toEqual({ text: 'Ä', fill: '#336699' })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('cancels a start over, and saves this version on request', async () => {
    const { openMenu, menu } = await setup()
    act(() => state().setOverride([A], { text: 'B' }))
    openMenu()
    fireEvent.click(menu().getByRole('menuitem', { name: /Start over/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(state().overrides[A]).toEqual({ text: 'B' })
    fireEvent.click(menu().getByRole('menuitem', { name: /Save this version/ }))
    expect(state().notice).toMatchObject({ text: expect.stringContaining('Saved this version') })
    openMenu()
    await waitFor(() => expect(menu().getAllByRole('menuitem').filter(i => i.getAttribute('data-version'))).toHaveLength(1))
  })
})
