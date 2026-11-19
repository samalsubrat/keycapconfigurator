import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { BOARD_PICTURE_LAYER_ID, boardBounds, newBoardPicture } from '@/lib/board-picture'
import { slotMap } from '@/lib/slot-map'
import { placeOnTemplate } from '@/lib/svg/template-placement'
import { editorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel, loadTemplateModel } from '@/test/fixtures'
import DesignCanvas from './DesignCanvas'
import TemplateCanvas from './TemplateCanvas'

const artwork = loadDesignModel()
const template = loadTemplateModel('R1-R2')
const state = () => editorStore.getState()
const KEY_A = 'key-r4c02'

const setPicture = (picture = newBoardPicture(fixturePicture(1200, 400), boardBounds(artwork))) => {
  act(() => state().applyPatch(draft => { draft.boardPicture = picture }))
  return picture
}

/** The picture each key's content shows: the <use> of the canvas's one board picture, and the clip it is cropped by. */
function slices(svg: Element) {
  const def = svg.querySelector('defs image[data-board-picture]')
  const uses = [...svg.querySelectorAll('[data-board-picture-for]')].map(holder => {
    const keyId = holder.getAttribute('data-board-picture-for') ?? ''
    const clipId = /^url\(#(.+)\)$/.exec(holder.getAttribute('clip-path') ?? '')?.[1]
    const clip = [...svg.querySelectorAll('clipPath')].find(c => c.id === clipId)
    return { keyId, href: holder.querySelector('use')?.getAttribute('href'), clipFor: clip?.getAttribute('data-key-clip') }
  })
  return { def, uses }
}

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})

describe('the board picture on the design page', () => {
  it('shows nothing until there is one', () => {
    render(<DesignCanvas model={artwork} />)
    const { def, uses } = slices(screen.getByTestId('design-canvas'))
    expect(def).toBeNull()
    expect(uses).toEqual([])
  })

  it('holds the picture once and shows it on every key, cropped to that key, behind its layers', () => {
    render(<DesignCanvas model={artwork} />)
    const picture = setPicture()
    const svg = screen.getByTestId('design-canvas')
    const { def, uses } = slices(svg)
    expect(svg.querySelectorAll('image[data-board-picture]')).toHaveLength(1)
    expect(def?.getAttribute('href')).toBe(picture.src)
    expect(def?.getAttribute('preserveAspectRatio')).toBe('none')
    expect(Number(def?.getAttribute('width'))).toBeCloseTo(picture.box.w, 3)
    expect(def?.hasAttribute('opacity')).toBe(false)
    expect(uses).toHaveLength(artwork.keys.length)
    for (const use of uses) {
      expect(use.href).toBe(`#${def?.id}`)
      expect(use.clipFor).toBe(use.keyId)
    }
    // At the back of the key's content, under the legend.
    const content = svg.querySelector(`[data-layer="legends"] g[data-key-id="${KEY_A}"]`)
    const order = [...(content?.children ?? [])].map(el => el.getAttribute('data-board-picture-for') ?? el.getAttribute('data-legend-id') ?? el.tagName)
    expect(order.indexOf(KEY_A)).toBeLessThan(order.indexOf('svg-text-31'))
  })

  it('follows its opacity, shows only on the keys it reaches, and hides with its layer', () => {
    render(<DesignCanvas model={artwork} />)
    const keyA = artwork.keyById.get(KEY_A)
    if (!keyA) throw new Error('no A key')
    setPicture({ ...fixturePicture(100, 100), box: { ...keyA.box }, opacity: 40 })
    const svg = screen.getByTestId('design-canvas')
    expect(slices(svg).def?.getAttribute('opacity')).toBe('0.4')
    expect(slices(svg).uses.map(u => u.keyId)).toEqual([KEY_A])

    act(() => state().setHiddenIds([BOARD_PICTURE_LAYER_ID]))
    expect(slices(svg).uses).toEqual([])
    act(() => state().setHiddenIds([]))
    expect(slices(svg).uses).toHaveLength(1)

    act(() => state().undo())
    expect(slices(svg)).toEqual({ def: null, uses: [] })
  })
})

describe('the board picture on a template page', () => {
  it('carries each key part of the picture into its slot', () => {
    render(<TemplateCanvas design={artwork} template={template} />)
    setPicture()
    const svg = screen.getByTestId('template-canvas-R1-R2')
    const { def, uses } = slices(svg)
    expect(def).not.toBeNull()
    const placements = placeOnTemplate(artwork, template, slotMap)
    expect(uses.map(u => u.keyId).sort()).toEqual(placements.map(p => p.key.id).sort())
    for (const placement of placements) {
      const holder = svg.querySelector(`[data-board-picture-for="${placement.key.id}"]`)
      // Inside the key's content, which the slot's transform moves into place.
      expect(holder?.closest('[data-slot-id]')?.getAttribute('transform')).toBe(placement.transform)
      expect(holder?.querySelector('use')?.getAttribute('href')).toBe(`#${def?.id}`)
    }
  })
})
