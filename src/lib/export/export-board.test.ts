import { afterEach, describe, expect, it } from 'vitest'
import { defaultTheme, type BoardPicture } from '@/app/types'
import { boardBounds, boardPictureSlices, newBoardPicture, type BoardPictureSlice } from '@/lib/board-picture'
import { getLoadedFont } from '@/lib/fonts/font-store'
import { getLoadedIcon } from '@/lib/icons/lucide'
import { setPictureCodec } from '@/lib/images/load-picture'
import { slotMap } from '@/lib/slot-map'
import { placeOnTemplate } from '@/lib/svg/template-placement'
import { SHEETS } from '@/lib/svg/template-model'
import { descendants, parseSvg } from '@/lib/svg/tree'
import { fixtureCodec, fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel, loadTemplateModel, readPublicFile } from '@/test/fixtures'
import { clipIdOf, exportTemplateSvg, keysExported, LEGENDS_GROUP_ID, type ExportInput } from './export-template'

const artwork = loadDesignModel()
const template = loadTemplateModel('R1-R2')
const KEY_A = 'key-r4c02'
const r3 = (n: number) => String(Math.round(n * 1000) / 1000)

function input(hidden: string[] = [], boardSlices?: ReadonlyMap<string, BoardPictureSlice>): ExportInput {
  return {
    source: readPublicFile(SHEETS['R1-R2'].file),
    template,
    design: artwork,
    slotMap,
    overrides: {},
    theme: defaultTheme,
    hiddenIds: new Set(hidden),
    fontOf: getLoadedFont,
    iconOf: getLoadedIcon,
    boardSlices,
  }
}

async function slicesOf(picture: BoardPicture, hidden: string[] = []) {
  setPictureCodec(fixtureCodec({ width: picture.width, height: picture.height }))
  return boardPictureSlices(picture, keysExported(input(hidden)))
}

afterEach(() => setPictureCodec(null))

describe('the board picture in the export', () => {
  it('gives every key on the sheet its own piece, cropped to its outline, behind its legends', async () => {
    const picture = { ...newBoardPicture(fixturePicture(1200, 400), boardBounds(artwork)), opacity: 70 }
    const slices = await slicesOf(picture)
    const keysOnSheet = placeOnTemplate(artwork, template, slotMap).map(p => p.key)
    expect([...slices.keys()].sort()).toEqual(keysOnSheet.map(k => k.id).sort())

    const svg = exportTemplateSvg(input([], slices))
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
    expect(svg).toContain(`<g id="${LEGENDS_GROUP_ID}" data-name="Legends" xmlns:xlink="http://www.w3.org/1999/xlink">`)

    const legends = parseSvg(svg).children.find(c => c.attrs.id === LEGENDS_GROUP_ID)
    for (const key of keysOnSheet) {
      const group = legends?.children.find(c => c.attrs.id === key.id)
      if (!group) throw new Error(`${key.id} not exported`)
      const slice = slices.get(key.id)
      // The key's clip comes first, then its piece of the board picture, then its own layers.
      expect(group.children[0].tag).toBe('clipPath')
      expect(group.children[0].attrs.id).toBe(clipIdOf(key))
      expect(group.children[0].children[0].attrs.d).toBe(key.node.attrs.d)
      const holder = group.children[1]
      expect(holder.attrs['clip-path']).toBe(`url(#${clipIdOf(key)})`)
      expect(holder.children[0]).toMatchObject({
        tag: 'image',
        attrs: {
          id: `${key.id}-board`,
          x: r3(slice?.box.x ?? NaN), y: r3(slice?.box.y ?? NaN), width: r3(slice?.box.w ?? NaN), height: r3(slice?.box.h ?? NaN),
          preserveAspectRatio: 'none',
          opacity: '0.7',
          'xlink:href': slice?.src,
        },
      })
    }
    // "A" keeps its legend, outlined, in front of the picture.
    const groupA = legends?.children.find(c => c.attrs.id === KEY_A)
    expect(groupA?.children.slice(2).some(c => c.tag === 'path' && c.attrs.id === 'svg-text-31')).toBe(true)
  })

  it('changes nothing outside the Legends group, and nothing at all without a board picture', async () => {
    const plain = exportTemplateSvg(input())
    expect(exportTemplateSvg(input([], new Map()))).toBe(plain)
    const slices = await slicesOf(newBoardPicture(fixturePicture(600, 200), boardBounds(artwork)))
    const withPicture = exportTemplateSvg(input([], slices))
    const head = (svg: string) => svg.slice(0, svg.indexOf(`<g id="${LEGENDS_GROUP_ID}"`))
    expect(head(withPicture)).toBe(head(plain))
    expect(withPicture.slice(withPicture.lastIndexOf('</svg>'))).toBe(plain.slice(plain.lastIndexOf('</svg>')))
  })

  it('leaves hidden keys and keys the picture does not reach without a piece', async () => {
    const keyA = artwork.keyById.get(KEY_A)
    const keyS = artwork.keyById.get('key-r4c03')
    if (!keyA || !keyS) throw new Error('no A or S key')
    // Over A and S only; S is hidden.
    const picture = { ...fixturePicture(200, 100), box: { x: keyA.box.x, y: keyA.box.y, w: keyS.box.x + keyS.box.w - keyA.box.x, h: keyA.box.h }, opacity: 100 }
    const slices = await slicesOf(picture, ['key-r4c03'])
    expect([...slices.keys()]).toEqual([KEY_A])
    const svg = exportTemplateSvg(input(['key-r4c03'], slices))
    const images = descendants(parseSvg(svg)).filter(n => n.tag === 'image').map(n => n.attrs.id)
    expect(images).toContain(`${KEY_A}-board`)
    expect(images.every(id => [...slices.keys()].map(k => `${k}-board`).includes(id ?? ''))).toBe(true)
    // Fully opaque: no opacity attribute.
    expect(descendants(parseSvg(svg)).find(n => n.attrs.id === `${KEY_A}-board`)?.attrs.opacity).toBeUndefined()
  })
})
