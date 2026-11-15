import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { slotMap } from '@/lib/slot-map'
import { ADDED_ICON, ADDED_TEXT, ADDED_TEXT_SIZE, composeDesign } from '@/lib/layers'
import { editorStore, useEditorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel, loadTemplateModel } from '@/test/fixtures'
import DesignCanvas from './DesignCanvas'
import TemplateCanvas from './TemplateCanvas'

const artwork = loadDesignModel()
const state = () => editorStore.getState()

const KEY_A = 'key-r4c02'        // svg-text-31 "A", printed on R1-R2
const TEXT = `${KEY_A}-add1`
const ICON = `${KEY_A}-add2`
const PICTURE = `${KEY_A}-add3`
const picture = fixturePicture(200, 100, 'image/jpeg', 'cat.jpg')

/** The canvas as the page mounts it: on the design composed from the store's layer changes. */
function Canvas({ page }: { page: 'design' | 'template' }) {
  const layers = useEditorStore(s => s.layers)
  const design = composeDesign(artwork, layers)
  return page === 'design' ? <DesignCanvas model={design} /> : <TemplateCanvas design={design} template={loadTemplateModel('R1-R2')} />
}

function addAll() {
  act(() => state().applyPatch(draft => {
    draft.layers[KEY_A] = { added: [{ id: TEXT, kind: 'text' }, { id: ICON, kind: 'icon' }, { id: PICTURE, kind: 'image', ...picture }] }
  }))
}

function setup() {
  render(<Canvas page="design" />)
  const svg = screen.getByTestId('design-canvas')
  const content = () => {
    const el = svg.querySelector(`[data-layer="legends"] g[data-key-id="${KEY_A}"]`)
    if (!el) throw new Error('no key content')
    return el
  }
  return { svg, content }
}

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})

describe('added layers on the design canvas', () => {
  it('draws an added text as a legend of its key, sized without a stylesheet class', () => {
    const { svg } = setup()
    addAll()
    const text = svg.querySelector(`text[data-legend-id="${TEXT}"]`)
    expect(text?.textContent).toBe(ADDED_TEXT)
    expect(text).toHaveProperty('style.fontSize', `${ADDED_TEXT_SIZE}px`)
    expect(text?.closest('[data-key-id]')?.getAttribute('data-key-id')).toBe(KEY_A)

    act(() => state().setOverride([TEXT], { text: 'Hi', fontSize: 9, fill: '#ff0000' }))
    expect(text?.textContent).toBe('Hi')
    expect(text).toHaveProperty('style.fontSize', '9px')
    expect(text).toHaveProperty('style.fill', 'rgb(255, 0, 0)')
  })

  it('draws an added icon as its lucide icon, and as the icon picked for it', async () => {
    const { svg } = setup()
    addAll()
    const icon = () => svg.querySelector(`[data-icon-id="${ICON}"] [data-lucide-icon]`)
    await waitFor(() => expect(icon()?.getAttribute('data-lucide-icon')).toBe(ADDED_ICON))
    expect(icon()?.children.length).toBeGreaterThan(0)
    act(() => state().setOverride([ICON], { icon: 'heart' }))
    await waitFor(() => expect(icon()?.getAttribute('data-lucide-icon')).toBe('heart'))
  })

  it('draws a picture over its box, cropped to the outline of its key', () => {
    const { svg, content } = setup()
    addAll()
    const image = svg.querySelector(`[data-image-id="${PICTURE}"] image`)
    const key = composeDesign(artwork, state().layers).keyById.get(KEY_A)
    if (!image || !key) throw new Error('picture not drawn')
    expect(image.getAttribute('href')).toBe(picture.src)
    expect(image.getAttribute('preserveAspectRatio')).toBe('none')
    expect(Number(image.getAttribute('width'))).toBe(key.images[0].box.w)
    expect(Number(image.getAttribute('height'))).toBe(key.images[0].box.h)

    const clip = content().querySelector('clipPath')
    expect(clip?.querySelector('path')?.getAttribute('d')).toBe(key.node.attrs.d)
    expect(image.parentElement?.getAttribute('clip-path')).toBe(`url(#${clip?.id})`)

    act(() => state().setOverride([PICTURE], { dx: 3, opacity: 50, rotation: 90 }))
    expect(image.getAttribute('transform')).toContain('translate(3 0)')
    expect(image.getAttribute('transform')).toContain('rotate(90 ')
    expect(image.getAttribute('opacity')).toBe('0.5')
    // The crop stays with the key, whatever the picture does.
    expect(image.parentElement?.getAttribute('transform')).toBeNull()
  })

  it('paints the layers of a key back to front, and repaints them when reordered', () => {
    const { content } = setup()
    addAll()
    const order = () => Array.from(content().children)
      .filter(el => el.tagName !== 'clipPath')
      .map(el => el.getAttribute('data-legend-id') ?? el.getAttribute('data-icon-id') ?? el.getAttribute('data-image-id'))
    expect(order()).toEqual([PICTURE, 'svg-text-31', TEXT, ICON])
    act(() => state().applyPatch(draft => { draft.layers[KEY_A].order = ['svg-text-31', TEXT, ICON, PICTURE] }))
    expect(order()).toEqual(['svg-text-31', TEXT, ICON, PICTURE])
  })

  it('no longer draws a removed legend, and needs no crop on a key without pictures', () => {
    const { svg, content } = setup()
    expect(content().querySelector('clipPath')).toBeNull()
    act(() => state().applyPatch(draft => { draft.layers[KEY_A] = { removed: ['svg-text-31'] } }))
    expect(svg.querySelector('text[data-legend-id="svg-text-31"]')).toBeNull()
    act(() => state().undo())
    expect(svg.querySelector('text[data-legend-id="svg-text-31"]')?.textContent).toBe('A')
  })

  it('selects the key on a click, and the picture or icon itself on a double-click', () => {
    const { svg } = setup()
    addAll()
    const image = svg.querySelector(`[data-image-id="${PICTURE}"] image`)
    const icon = svg.querySelector(`[data-icon-id="${ICON}"]`)
    if (!image || !icon) throw new Error('layers not drawn')
    fireEvent.click(image)
    expect(state().selection).toEqual([KEY_A])
    fireEvent.doubleClick(image)
    expect(state().selection).toEqual([PICTURE])
    expect(svg.querySelector(`[data-outline-for="${PICTURE}"]`)).not.toBeNull()
    fireEvent.doubleClick(icon)
    expect(state().selection).toEqual([ICON])
    // No text editor opens for artwork without text.
    expect(screen.queryByLabelText('Legend text')).toBeNull()
  })

  it('edits an added text in place on a double-click', () => {
    const { svg } = setup()
    addAll()
    const text = svg.querySelector(`text[data-legend-id="${TEXT}"]`)
    if (!text) throw new Error('text not drawn')
    fireEvent.doubleClick(text)
    const input = screen.getByLabelText<HTMLInputElement>('Legend text')
    expect(input.value).toBe(ADDED_TEXT)
    fireEvent.change(input, { target: { value: 'Go' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(state().overrides[TEXT]).toEqual({ text: 'Go' })
    expect(state().selection).toEqual([TEXT])
  })

  it('hides an added layer with its layer', () => {
    const { svg } = setup()
    addAll()
    act(() => state().setHiddenIds([PICTURE, TEXT]))
    expect(svg.querySelector(`[data-image-id="${PICTURE}"]`)).toHaveProperty('style.display', 'none')
    expect(svg.querySelector(`text[data-legend-id="${TEXT}"]`)).toHaveProperty('style.display', 'none')
  })
})

describe('added layers on a template page', () => {
  it('carries a key\'s added layers into its slot, cropped by the key\'s outline moved along', () => {
    render(<Canvas page="template" />)
    addAll()
    const slotId = slotMap[KEY_A]?.slotId
    const slot = screen.getByTestId('template-canvas-R1-R2').querySelector(`[data-layer="legends"] [data-slot-id="${slotId}"]`)
    if (!slot) throw new Error('slot not rendered')
    expect(slot.querySelector(`text[data-legend-id="${TEXT}"]`)?.textContent).toBe(ADDED_TEXT)
    expect(slot.querySelector(`[data-icon-id="${ICON}"]`)).not.toBeNull()
    const image = slot.querySelector(`[data-image-id="${PICTURE}"] image`)
    expect(image?.getAttribute('href')).toBe(picture.src)
    // The clip path is inside the translated slot group, so it moves with the key's content.
    expect(slot.querySelector('clipPath')).not.toBeNull()
    expect(slot.getAttribute('transform')).toMatch(/^translate\(/)
    // Template pages show no selection outlines.
    act(() => state().select(PICTURE))
    expect(slot.querySelector('[data-outline-for]')).toBeNull()
  })
})
