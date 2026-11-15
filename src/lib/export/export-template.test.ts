import { describe, expect, it } from 'vitest'
import { defaultTheme, type ElementOverrides } from '@/app/types'
import { getLoadedFont } from '@/lib/fonts/font-store'
import { slotMap } from '@/lib/slot-map'
import { elementBox, centreOf, contains, grow, type Box } from '@/lib/svg/geometry'
import { placeOnTemplate } from '@/lib/svg/template-placement'
import { SHEETS, type SheetId } from '@/lib/svg/template-model'
import { descendants, findById, parseSvg, type SvgNode } from '@/lib/svg/tree'
import { loadDesignModel, loadTemplateModel, readPublicFile } from '@/test/fixtures'
import { ExportError, exportTemplateSvg, fontsNeeded, LEGENDS_GROUP_ID, removeGroup, type ExportInput } from './export-template'

const design = loadDesignModel()

function input(sheet: SheetId, overrides: ElementOverrides = {}, hidden: string[] = []): ExportInput {
  return {
    source: readPublicFile(SHEETS[sheet].file),
    template: loadTemplateModel(sheet),
    design,
    slotMap,
    overrides,
    theme: defaultTheme,
    hiddenIds: new Set(hidden),
    fontOf: getLoadedFont,
  }
}

/** The output, parsed, split into the template part and the added Legends group. */
function exported(sheet: SheetId, overrides: ElementOverrides = {}, hidden: string[] = []) {
  const svg = exportTemplateSvg(input(sheet, overrides, hidden))
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  const root = parseSvg(svg)
  const legends = root.children.find(c => c.attrs.id === LEGENDS_GROUP_ID)
  if (!legends) throw new Error('no Legends group')
  return { svg, root, legends, rest: { ...root, children: root.children.filter(c => c !== legends) } }
}

/** The original template, minus the sheet's sample legend (which export removes). */
function original(sheet: SheetId): SvgNode {
  const root = parseSvg(readPublicFile(SHEETS[sheet].file))
  const sample = SHEETS[sheet].sample
  return { ...root, children: root.children.filter(c => !sample || c.attrs.id !== sample) }
}

describe.each(['R1-R2', 'R3-R4'] as const)('golden master: %s exported with no overrides', sheet => {
  // Built in the tests (not at collection time), after the fixture fonts are installed.
  const result = () => exported(sheet)

  it('keeps every template element: same tags, ids, attributes, path data and text, in order', () => {
    const { rest } = result()
    const before = original(sheet)
    expect(rest.attrs).toEqual(before.attrs)
    expect(rest.children).toEqual(before.children)
  })

  it('keeps every element id and bounding box', () => {
    const boxes = (node: SvgNode) => descendants(node).map(el => ({ tag: el.tag, id: el.attrs.id, box: elementBox(el) }))
    expect(boxes(result().rest)).toEqual(boxes(original(sheet)))
  })

  it('keeps the registration marks exactly', () => {
    const holes = SHEETS[sheet].holes
    expect(findById(result().root, holes)).toEqual(findById(parseSvg(readPublicFile(SHEETS[sheet].file)), holes))
  })

  it('adds exactly one group, at the end, and changes the file text nowhere else', () => {
    const source = readPublicFile(SHEETS[sheet].file)
    const sample = SHEETS[sheet].sample
    const base = sample ? removeGroup(source, sample) : source
    const svg = exportTemplateSvg(input(sheet))
    const close = base.lastIndexOf('</svg>')
    expect(svg.startsWith(base.slice(0, close))).toBe(true)
    expect(svg.endsWith(base.slice(close))).toBe(true)
    expect(result().root.children.at(-1)?.attrs.id).toBe(LEGENDS_GROUP_ID)
  })
})

describe('sample legend', () => {
  it('removes only the R1-R2 sample "A" group, and nothing from R3-R4', () => {
    const r12 = exportTemplateSvg(input('R1-R2'))
    expect(r12).not.toContain('id="Layer_10"')
    expect(r12).not.toContain('<text')
    expect(removeGroup(readPublicFile('R1-R2.svg'), 'Layer_10').length).toBeLessThan(readPublicFile('R1-R2.svg').length)
    expect(SHEETS['R3-R4'].sample).toBeUndefined()
  })

  it('fails loudly if the group to remove is not in the file', () => {
    expect(() => removeGroup('<svg><g id="A"></g></svg>', 'B')).toThrow('no group #B')
    expect(removeGroup('<svg>\n  <g id="A"><g><path/></g></g>\n  <g id="B"/>\n</svg>', 'A')).toBe('<svg>\n  <g id="B"/>\n</svg>')
  })
})

describe('legends in the export', () => {
  const legendsOf = () => exported('R1-R2').legends

  it('outlines every legend: paths only, no live text, no design classes', () => {
    const all = descendants(legendsOf())
    expect(all.filter(n => n.tag === 'text' || n.tag === 'tspan')).toEqual([])
    expect(all.filter(n => n.attrs.class !== undefined)).toEqual([])
    const placed = placeOnTemplate(design, loadTemplateModel('R1-R2'), slotMap)
    const legendCount = placed.reduce((n, p) => n + p.key.legendIds.length, 0)
    expect(all.filter(n => n.tag === 'path' && n.attrs.id?.startsWith('svg-text-'))).toHaveLength(legendCount)
  })

  it('puts each key in a group named after it, carried into its slot', () => {
    const placed = placeOnTemplate(design, loadTemplateModel('R1-R2'), slotMap)
    const withContent = placed.filter(p => p.key.legendIds.length + p.key.icons.length > 0)
    const keyGroups = legendsOf().children
    expect(keyGroups.map(g => g.attrs.id)).toEqual(withContent.map(p => p.key.id))
    for (const p of withContent) {
      const g = keyGroups.find(k => k.attrs.id === p.key.id)
      expect(g?.attrs.transform).toBe(`translate(${Math.round(p.dx * 1000) / 1000} ${Math.round(p.dy * 1000) / 1000})`)
    }
  })

  it('copies icons as shapes with their design styles written inline', () => {
    // Caps Lock (key-r4c01) is an icon-only key printed on R1-R2.
    const caps = legendsOf().children.find(g => g.attrs.id === 'key-r4c01')
    const key = design.keyById.get('key-r4c01')
    if (!caps || !key) throw new Error('Caps Lock missing')
    expect(caps.children).toHaveLength(key.icons.length)
    for (const [i, icon] of key.icons.entries()) {
      const out = caps.children[i]
      expect(out.tag).toBe(icon.node.tag)
      expect(out.attrs.d).toBe(icon.node.attrs.d)
      expect(out.attrs.class).toBeUndefined()
      // From FullPreview.svg's stylesheet: .cls-1 … .cls-7 { stroke-width: 0px }.
      expect(out.attrs['stroke-width']).toBe('0')
    }
  })

  it('writes the same inline styles for every icon shape that shared a class', () => {
    const shapes = descendants(legendsOf()).filter(n => (n.tag === 'path' || n.tag === 'rect') && !n.attrs.id?.startsWith('svg-text-'))
    expect(shapes.length).toBeGreaterThan(0)
    for (const s of shapes) expect(s.attrs.class).toBeUndefined()
  })
})

/** Box of an exported legend path in sheet coordinates (key translate + its own transform). */
function placedBox(legends: SvgNode, legendId: string): Box {
  for (const keyGroup of legends.children) {
    const path = keyGroup.children.find(c => c.attrs.id === legendId)
    if (!path) continue
    const box = elementBox({ tag: 'g', attrs: { transform: keyGroup.attrs.transform ?? '' }, children: [path], text: '' })
    if (!box) throw new Error(`${legendId} has no geometry`)
    return box
  }
  throw new Error(`${legendId} not exported`)
}

describe('legend placement', () => {
  it('puts the expected legend in the expected slot', () => {
    const { legends } = exported('R1-R2', { 'svg-text-31': { text: 'Ä', fill: '#ff0000' } })
    const slot = loadTemplateModel('R1-R2').slotById.get(slotMap['key-r4c02'].slotId)
    if (!slot) throw new Error('no slot for A')
    const box = placedBox(legends, 'svg-text-31')
    const c = centreOf(box)
    expect(contains(slot.box, c.x, c.y)).toBe(true)
    // "A" sits where the template's own sample "A" was drawn (within its glyph's size).
    expect(Math.abs(box.x - 130.98)).toBeLessThan(3)
    const path = descendants(legends).find(n => n.attrs.id === 'svg-text-31')
    expect(path?.attrs.fill).toBe('#ff0000')
  })

  it('places every legend inside its slot', () => {
    for (const sheet of ['R1-R2', 'R3-R4'] as const) {
      const { legends } = exported(sheet)
      const template = loadTemplateModel(sheet)
      for (const p of placeOnTemplate(design, template, slotMap)) {
        for (const id of p.key.legendIds) {
          const c = centreOf(placedBox(legends, id))
          expect(contains(grow(p.slot.box, p.slot.strokeWidth / 2), c.x, c.y), `${id} on ${p.key.id} in ${p.slot.id}`).toBe(true)
        }
      }
    }
  })

  it('applies size, offset and stretch, matching the editor', () => {
    const plain = placedBox(exported('R1-R2').legends, 'svg-text-31')
    const edited = placedBox(exported('R1-R2', { 'svg-text-31': { fontSize: 15.69 * 2, dx: 3, dy: -1, scaleX: 1.5 } }).legends, 'svg-text-31')
    expect(edited.w).toBeCloseTo(plain.w * 2 * 1.5, 2)
    expect(edited.h).toBeCloseTo(plain.h * 2, 2)
  })

  it('writes fill opacity only when it is not 100 %', () => {
    const { legends } = exported('R1-R2', { 'svg-text-31': { opacity: 40 } })
    expect(descendants(legends).find(n => n.attrs.id === 'svg-text-31')?.attrs['fill-opacity']).toBe('0.4')
    expect(descendants(legends).find(n => n.attrs.id === 'svg-text-32')?.attrs['fill-opacity']).toBeUndefined()
  })

  it('leaves out hidden keys and legends', () => {
    const { legends } = exported('R1-R2', {}, ['key-r4c02', 'svg-text-32'])
    expect(legends.children.find(g => g.attrs.id === 'key-r4c02')).toBeUndefined()
    expect(descendants(legends).find(n => n.attrs.id === 'svg-text-32')).toBeUndefined()
    expect(descendants(legends).find(n => n.attrs.id === 'svg-text-33')).toBeDefined()
  })
})

describe('export failures', () => {
  it('refuses to export with a font that is not loaded, naming the legend', () => {
    try {
      exportTemplateSvg(input('R1-R2', { 'svg-text-31': { fontFamily: 'Not Loaded' } }))
      throw new Error('expected an ExportError')
    } catch (err) {
      expect(err).toBeInstanceOf(ExportError)
      expect(err instanceof ExportError && err.problems).toEqual(['A (svg-text-31): font "Not Loaded" 600 normal is not loaded'])
    }
  })

  it('refuses characters the font has no glyph for, instead of printing boxes', () => {
    expect(() => exportTemplateSvg(input('R1-R2', { 'svg-text-31': { text: 'A中' } })))
      .toThrow('A (svg-text-31): "Inter" 600 normal has no glyph for "中"')
  })

  it('lists the fonts an export needs, once each', () => {
    const needs = fontsNeeded(input('R1-R2', { 'svg-text-31': { fontFamily: 'Georgia', fontWeight: 700 }, 'svg-text-32': { fontFamily: 'Georgia', fontWeight: 700 } }))
    expect(needs).toEqual([
      { family: 'Inter', weight: 600, style: 'normal' },
      { family: 'Georgia', weight: 700, style: 'normal' },
    ])
  })
})
