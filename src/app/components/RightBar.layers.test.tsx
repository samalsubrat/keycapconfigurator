import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setPictureCodec } from '@/lib/images/load-picture'
import { ADDED_ICON, ADDED_TEXT, addLayer, composeDesign } from '@/lib/layers'
import { centreOf } from '@/lib/svg/geometry'
import { editorStore, useEditorStore } from '@/store/editor-store'
import { fixtureCodec, fixturePicture, pngBytes } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import RightBar from './RightBar'

const artwork = loadDesignModel()
const state = () => editorStore.getState()
const design = () => composeDesign(artwork, state().layers)

const KEY_A = 'key-r4c02'        // svg-text-31 "A"; 51 × 51
const KEY_ESC = 'key-r1c01'      // svg-text-87 "Esc"
const KEY_SPACE = 'key-r6c04'    // blank

/** The panel as the page mounts it: on the design composed from the store's layer changes. */
function Panel() {
  const layers = useEditorStore(s => s.layers)
  return <RightBar design={composeDesign(artwork, layers)} />
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const selectIds = (...ids: string[]) => act(() => state().select(ids))
const commit = (name: string, value: string) => {
  fireEvent.change(field(name), { target: { value } })
  fireEvent.blur(field(name))
}
const add = (keyId: string, layer: Parameters<typeof addLayer>[3]): string => {
  let id: string | null = null
  act(() => { id = addLayer(editorStore, design(), keyId, layer) })
  if (!id) throw new Error('layer not added')
  return id
}
const pngFile = (name: string) => new File([pngBytes(2, 2).slice().buffer], name, { type: 'image/png' })
const upload = (file: File) => fireEvent.change(screen.getByTestId('picture-upload'), { target: { files: [file] } })

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
  render(<Panel />)
})
afterEach(() => setPictureCodec(null))

describe('legend text', () => {
  it('shows the text of the selected legend and changes it as one undo step', () => {
    expect(screen.queryByLabelText('Legend text')).toBeNull()
    selectIds(KEY_A)
    expect(field('Legend text').value).toBe('A')
    commit('Legend text', 'Ä')
    expect(state().overrides).toEqual({ 'svg-text-31': { text: 'Ä' } })
    expect(state().history.past).toHaveLength(1)
    expect(field('Legend text').value).toBe('Ä')
    // Typing the original text back removes the override.
    commit('Legend text', 'A')
    expect(state().overrides['svg-text-31'].text).toBeUndefined()
  })

  it('shows Mixed for different texts, and sets them all at once', () => {
    selectIds(KEY_A, KEY_ESC)
    expect(field('Legend text').value).toBe('')
    expect(field('Legend text').placeholder).toBe('Mixed')
    commit('Legend text', 'X')
    expect(state().overrides).toEqual({ 'svg-text-31': { text: 'X' }, 'svg-text-87': { text: 'X' } })
    expect(state().history.past).toHaveLength(1)
  })

  it('edits an added text layer, with the typography controls', () => {
    const id = add(KEY_SPACE, { kind: 'text' })
    expect(state().selection).toEqual([id])
    expect(field('Legend text').value).toBe(ADDED_TEXT)
    commit('Legend text', 'Space')
    fireEvent.change(screen.getByLabelText('Font size'), { target: { value: '20' } })
    expect(state().overrides[id]).toMatchObject({ text: 'Space', fontSize: 20 })
    expect(field('X position').disabled).toBe(false)
  })
})

describe('pictures', () => {
  it('adds a picture to the one selected key, selects it and shows it', async () => {
    setPictureCodec(fixtureCodec({ width: 300, height: 150 }))
    // Only for one key: nothing selected, or two keys, shows no picture controls.
    expect(screen.queryByRole('button', { name: 'Add picture' })).toBeNull()
    selectIds(KEY_A, KEY_ESC)
    expect(screen.queryByRole('button', { name: 'Add picture' })).toBeNull()
    selectIds(KEY_A)
    expect(button('Add picture').disabled).toBe(false)

    fireEvent.click(button('Add picture'))
    upload(pngFile('cat.png'))
    const id = `${KEY_A}-add1`
    await waitFor(() => expect(state().selection).toEqual([id]))
    expect(state().layers[KEY_A].added).toEqual([expect.objectContaining({ id, kind: 'image', width: 300, height: 150, name: 'cat.png' })])
    expect(state().history.past).toHaveLength(1)
    const preview = screen.getByTestId('picture-preview')
    expect(preview.querySelector('image')?.getAttribute('href')).toBe(design().imageById.get(id)?.src)
    expect(within(preview).getByText('300 × 150 px')).toBeDefined()
    expect(button('Replace picture')).toBeDefined()
  })

  it('replaces the picture of a selected picture layer, keeping its placement', async () => {
    const id = add(KEY_A, { kind: 'image', picture: fixturePicture(10, 10) })
    act(() => state().setOverride([id], { rotation: 90 }))
    setPictureCodec(fixtureCodec({ width: 40, height: 20 }))
    fireEvent.click(button('Replace picture'))
    upload(pngFile('wide.png'))
    await waitFor(() => expect(design().imageById.get(id)).toMatchObject({ width: 40, height: 20, name: 'wide.png' }))
    expect(state().layers[KEY_A].added).toHaveLength(1)
    expect(state().overrides[id]).toEqual({ rotation: 90 })
  })

  it('says why a file could not be used, and adds nothing', async () => {
    setPictureCodec(fixtureCodec({ width: 10, height: 10 }))
    selectIds(KEY_A)
    fireEvent.click(button('Add picture'))
    upload(new File(['hello'], 'notes.txt', { type: 'text/plain' }))
    await waitFor(() => expect(state().notice).toMatchObject({ kind: 'error', text: expect.stringContaining('“notes.txt” could not be added') }))
    expect(state().layers).toEqual({})
    expect(state().history.past).toHaveLength(0)
  })

  it('measures, moves, resizes and turns a picture like any artwork', () => {
    const id = add(KEY_A, { kind: 'image', picture: fixturePicture(200, 100) })
    const key = design().keyById.get(KEY_A)
    if (!key) throw new Error('no key')
    // Fitted: as wide as the key, half as tall, centred.
    expect(Number(field('X position').value)).toBeCloseTo(0, 1)
    expect(Number(field('Width').value)).toBeCloseTo(51, 1)
    expect(Number(field('Height').value)).toBeCloseTo(25.5, 1)
    expect(Number(field('Y position').value)).toBeCloseTo((key.box.h - 25.5) / 2, 1)

    commit('X position', '10')
    expect(state().overrides[id]).toEqual({ dx: 10 })
    commit('Width', '25.5')
    expect(state().overrides[id]).toMatchObject({ scaleX: 0.5, scaleY: 0.5 })
    commit('Angle', '45')
    fireEvent.click(button('Flip horizontal'))
    expect(state().overrides[id]).toMatchObject({ rotation: 45, flipX: true })
    // Typography does not apply to a picture.
    expect(screen.queryByLabelText('Font size')).toBeNull()
  })

  it('deletes the selected picture as one undo step, from the picture or from its key', () => {
    const id = add(KEY_A, { kind: 'image', picture: fixturePicture(200, 100) })
    expect(state().selection).toEqual([id])
    // A picture selected on its own shows its picture controls first.
    fireEvent.click(button('Delete picture'))
    expect(state().layers).toEqual({})
    expect(state().selection).toEqual([KEY_A])
    act(() => state().undo())
    expect(state().layers[KEY_A].added).toHaveLength(1)
    // With the key selected, its pictures can be deleted too; its legend stays.
    selectIds(KEY_A)
    fireEvent.click(button('Delete picture'))
    expect(state().layers).toEqual({})
  })

  it('fills the key with the picture, and fits it back', () => {
    const id = add(KEY_A, { kind: 'image', picture: fixturePicture(200, 100) })
    const image = design().imageById.get(id)
    const key = design().keyById.get(KEY_A)
    if (!image || !key) throw new Error('picture missing')
    act(() => state().setOverride([id], { rotation: 90, dx: 7 }))

    fireEvent.click(button('Fill'))
    const filled = state().overrides[id]
    const scale = filled.scaleX ?? 1
    expect(filled.scaleY).toBe(scale)
    // Covers the key on both axes, centred on it; the rotation is kept.
    expect(image.box.w * scale).toBeGreaterThanOrEqual(key.box.w)
    expect(image.box.h * scale).toBeGreaterThanOrEqual(key.box.h)
    expect(image.box.h * scale).toBeCloseTo(key.box.h, 1)
    expect(image.box.x + (filled.dx ?? 0) + (image.box.w * scale) / 2).toBeCloseTo(centreOf(key.box).x, 2)
    expect(image.box.y + (filled.dy ?? 0) + (image.box.h * scale) / 2).toBeCloseTo(centreOf(key.box).y, 2)
    expect(filled.rotation).toBe(90)

    fireEvent.click(button('Fit'))
    const fitted = state().overrides[id]
    expect([fitted.dx, fitted.dy, fitted.scaleX, fitted.scaleY]).toEqual([undefined, undefined, undefined, undefined])
    expect(fitted.rotation).toBe(90)
    // What Fit writes can be saved and opened again: no field is left holding a non-value.
    expect(JSON.parse(JSON.stringify(fitted))).toEqual({ rotation: 90 })
  })

  it('gives a picture the opacity but never a colour, so its overrides stay valid', () => {
    const id = add(KEY_A, { kind: 'image', picture: fixturePicture(8, 8) })
    selectIds(KEY_A)   // the legend "A" and the picture
    const fill = within(screen.getByTestId('character-fill'))
    fireEvent.change(fill.getByLabelText('Hex colour'), { target: { value: 'FF0000' } })
    expect(state().overrides['svg-text-31']).toEqual({ fill: '#ff0000' })
    expect(state().overrides[id]).toBeUndefined()
    expect(state().history.past).toHaveLength(2)

    selectIds(id)
    expect(screen.getByText('A picture keeps its own colours; only the opacity applies.')).toBeDefined()
    fireEvent.change(fill.getByLabelText('Hex colour'), { target: { value: '00FF00' } })
    expect(state().overrides[id]).toBeUndefined()
    expect(state().history.past).toHaveLength(2)
  })

  it('disables Fit and Fill without a picture in the selection', () => {
    selectIds(KEY_A)
    expect(button('Fit').disabled).toBe(true)
    expect(button('Fill').disabled).toBe(true)
  })
})

describe('added icons', () => {
  it('shows the icon an added layer starts as, changes it, and goes back to it', async () => {
    const id = add(KEY_SPACE, { kind: 'icon' })
    expect(screen.getByTestId('current-icon').textContent).toBe(ADDED_ICON)
    expect(button('Original').disabled).toBe(true)
    fireEvent.click(await screen.findByRole('button', { name: 'heart' }))
    expect(state().overrides[id]).toEqual({ icon: 'heart' })
    expect(screen.getByTestId('current-icon').textContent).toBe('heart')
    fireEvent.click(button('Original'))
    expect(state().overrides[id].icon).toBeUndefined()
    expect(screen.getByTestId('current-icon').textContent).toBe(ADDED_ICON)
  })

  it('colours and resizes an added icon', () => {
    const id = add(KEY_SPACE, { kind: 'icon' })
    expect(Number(field('Width').value)).toBe(16)
    commit('Width', '32')
    const fill = within(screen.getByTestId('character-fill'))
    fireEvent.change(fill.getByLabelText('Hex colour'), { target: { value: '0000FF' } })
    expect(state().overrides[id]).toMatchObject({ scaleX: 2, scaleY: 2, fill: '#0000ff' })
  })
})
