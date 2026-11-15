import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { slotMap } from '@/lib/slot-map'
import { applyPoint, centreOf, parseTransform, transformBox } from '@/lib/svg/geometry'
import { isTurned, placeOnTemplate, TURNED_KEY_ROTATION } from '@/lib/svg/template-placement'
import { buildTemplateLayers } from '@/lib/svg/template-model'
import { editorStore } from '@/store/editor-store'
import { loadDesignModel, loadTemplateModel } from '@/test/fixtures'
import TemplateCanvas from './TemplateCanvas'

const design = loadDesignModel()
const r12 = loadTemplateModel('R1-R2')
const r34 = loadTemplateModel('R3-R4')
const state = () => editorStore.getState()

const KEY_A = 'key-r4c02'      // "A"   (svg-text-31) → R1-R2
const KEY_ESC = 'key-r1c01'    // "Esc" (svg-text-87) → R3-R4
const KEY_SPACE = 'key-r6c04'  // blank → R1-R2
const KEY_PLUS = 'key-r3c21'       // numpad "+", 1 × 2u → R1-R2 "ADD"
const KEY_NUM_ENTER = 'key-r5c17'  // numpad Enter, 1 × 2u → R1-R2 "Enter"

/** The slot a key prints in, looked up the only allowed way: through the slot map. */
function slotOf(keyId: string): string {
  const ref = slotMap[keyId]
  if (!ref) throw new Error(`${keyId} has no slot`)
  return ref.slotId
}

function slotContent(canvas: HTMLElement, slotId: string): Element {
  const el = canvas.querySelector(`[data-layer="legends"] [data-slot-id="${slotId}"]`)
  if (!el) throw new Error(`nothing rendered in slot ${slotId}`)
  return el
}

beforeEach(() => {
  editorStore.setState(editorStore.getInitialState(), true)
})

describe('placeOnTemplate', () => {
  it('places every mapped key of a sheet exactly once, centre on centre', () => {
    const placements = placeOnTemplate(design, r12, slotMap)
    const expected = Object.entries(slotMap).filter(([, ref]) => ref.sheet === 'R1-R2')
    expect(placements).toHaveLength(expected.length)
    expect(new Set(placements.map(p => p.slot.id)).size).toBe(placements.length)
    for (const { key, slot, dx, dy } of placements) {
      expect(slot.id).toBe(slotOf(key.id))
      expect(key.box.x + key.box.w / 2 + dx).toBeCloseTo(slot.box.x + slot.box.w / 2, 6)
      expect(key.box.y + key.box.h / 2 + dy).toBeCloseTo(slot.box.y + slot.box.h / 2, 6)
    }
  })

  it('turns only the two tall keys, a quarter turn into their slots that lie on their side', () => {
    const all = [...placeOnTemplate(design, r12, slotMap), ...placeOnTemplate(design, r34, slotMap)]
    const turned = all.filter(p => p.rotation !== 0)
    expect(turned.map(p => [p.key.id, p.slot.label]).sort()).toEqual([[KEY_PLUS, 'ADD'], [KEY_NUM_ENTER, 'Enter']])
    for (const p of all) {
      expect(isTurned(p.key, p.slot), p.key.id).toBe(p.rotation !== 0)
      if (p.rotation === 0) expect(p.transform).toMatch(/^translate\(-?[\d.]+ -?[\d.]+\)$/)
    }
    for (const p of turned) {
      expect(p.rotation).toBe(TURNED_KEY_ROTATION)
      expect(p.key.box.h).toBeGreaterThan(p.key.box.w * 1.5)
      expect(p.slot.box.w).toBeGreaterThan(p.slot.box.h * 1.5)
      // The key's outline lands lying down, centred on the slot.
      const m = parseTransform(p.transform)
      const placed = transformBox(m, p.key.box)
      expect(placed.w).toBeCloseTo(p.key.box.h, 2)
      expect(placed.h).toBeCloseTo(p.key.box.w, 2)
      expect(centreOf(placed).x).toBeCloseTo(centreOf(p.slot.box).x, 2)
      expect(centreOf(placed).y).toBeCloseTo(centreOf(p.slot.box).y, 2)
      // It fits the painted slot (the rect grown by half its stroke) along its length.
      expect(placed.w).toBeLessThan(p.slot.box.w + p.slot.strokeWidth)
      // TURNED_KEY_ROTATION -90: the key's top edge is at the slot's left end.
      const [topX, topY] = applyPoint(m, centreOf(p.key.box).x, p.key.box.y)
      expect(topY).toBeCloseTo(centreOf(p.slot.box).y, 2)
      expect(Math.sign(topX - centreOf(p.slot.box).x)).toBe(TURNED_KEY_ROTATION === -90 ? -1 : 1)
    }
  })

  it('splits the 104 keys between the two sheets', () => {
    const a = placeOnTemplate(design, r12, slotMap).length
    const b = placeOnTemplate(design, r34, slotMap).length
    expect(a + b).toBe(104)
    expect(b).toBe(57)
  })
})

describe('TemplateCanvas', () => {
  it('renders the template artwork unchanged, with namespaced classes', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    expect(canvas.getAttribute('viewBox')).toBe(r12.viewBox)
    expect(canvas.querySelectorAll('[data-slot-rect] rect')).toHaveLength(49)
    expect(canvas.querySelectorAll('line')).toHaveLength(5068)
    expect(canvas.querySelector('[data-slot-rect] rect')?.getAttribute('class')).toMatch(/^r12_cls-/)
    const [templateCss, designCss] = Array.from(canvas.querySelectorAll('style')).map(s => s.textContent ?? '')
    expect(templateCss).toContain('.r12_cls-1')
    expect(designCss).toContain('.fp_cls-11')
    expect(templateCss + designCss).not.toMatch(/\.cls-\d/)
  })

  it('shows the design legend in the slot the slot map gives its key', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    const content = slotContent(canvas, slotOf(KEY_A))
    expect(content.getAttribute('data-key-id')).toBe(KEY_A)
    expect(content.querySelector('text[data-legend-id="svg-text-31"]')?.textContent).toBe('A')
    // Esc belongs to the other sheet.
    expect(canvas.querySelector('text[data-legend-id="svg-text-87"]')).toBeNull()
  })

  it('contains the expected legend in the expected slot for a set of overrides', () => {
    act(() => {
      state().setOverride(['svg-text-31'], { text: 'Ä', fill: '#ff0000', fontSize: 20, fontFamily: 'Georgia' })
      state().setOverride(['svg-text-87'], { text: 'Exit', fontStyle: 'italic' })
      state().setOverride(['svg-text-44'], { text: 'zed' })
    })

    const first = render(<TemplateCanvas design={design} template={r12} />)
    const sheet12 = screen.getByTestId('template-canvas-R1-R2')
    const a = slotContent(sheet12, slotOf(KEY_A)).querySelector('text')
    expect(a?.textContent).toBe('Ä')
    expect(a).toHaveProperty('style.fill', 'rgb(255, 0, 0)')
    expect(a).toHaveProperty('style.fontSize', '20px')
    expect(a).toHaveProperty('style.fontFamily', 'Georgia, sans-serif')
    // "Z" (svg-text-44) sits on key-r5c02.
    expect(slotContent(sheet12, slotOf('key-r5c02')).textContent).toBe('zed')
    expect(sheet12.textContent).not.toContain('Exit')
    first.unmount()

    render(<TemplateCanvas design={design} template={r34} />)
    const sheet34 = screen.getByTestId('template-canvas-R3-R4')
    const esc = slotContent(sheet34, slotOf(KEY_ESC)).querySelector('text')
    expect(slotOf(KEY_ESC)).toBe('R3-R4:b1c1')
    expect(esc?.textContent).toBe('Exit')
    expect(esc).toHaveProperty('style.fontStyle', 'italic')
    expect(sheet34.textContent).not.toContain('Ä')
  })

  it('reflects a design edit live, and its undo', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    const legend = () => slotContent(canvas, slotOf(KEY_A)).querySelector('text')
    expect(legend()?.textContent).toBe('A')
    act(() => state().setOverride(['svg-text-31'], { text: 'Q' }))
    expect(legend()?.textContent).toBe('Q')
    act(() => state().undo())
    expect(legend()?.textContent).toBe('A')
  })

  it('carries each key into its slot by the placement transform', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    const placements = placeOnTemplate(design, r12, slotMap)
    const a = placements.find(p => p.key.id === KEY_A)
    if (!a) throw new Error('no placement for A')
    const round = (n: number) => Math.round(n * 1000) / 1000
    expect(slotContent(canvas, a.slot.id).getAttribute('transform')).toBe(`translate(${round(a.dx)} ${round(a.dy)})`)
    expect(slotContent(canvas, a.slot.id).getAttribute('data-turned')).toBeNull()
    for (const p of placements) expect(slotContent(canvas, p.slot.id).getAttribute('transform'), p.key.id).toBe(p.transform)
    // The tall numpad + is turned into its slot, which lies on its side.
    const plus = placements.find(p => p.key.id === KEY_PLUS)
    if (!plus) throw new Error('no placement for +')
    expect(slotContent(canvas, plus.slot.id).getAttribute('transform')).toContain(`rotate(${TURNED_KEY_ROTATION})`)
    expect(slotContent(canvas, plus.slot.id).getAttribute('data-turned')).toBe(String(TURNED_KEY_ROTATION))
  })

  it('highlights the slot of the selected design key, on its own sheet only', () => {
    act(() => state().select([KEY_A, KEY_ESC]))
    const first = render(<TemplateCanvas design={design} template={r12} />)
    let marks = screen.getByTestId('template-canvas-R1-R2').querySelectorAll('[data-highlighted-slot]')
    expect(Array.from(marks).map(m => m.getAttribute('data-highlighted-slot'))).toEqual([slotOf(KEY_A)])
    first.unmount()

    render(<TemplateCanvas design={design} template={r34} />)
    marks = screen.getByTestId('template-canvas-R3-R4').querySelectorAll('[data-highlighted-slot]')
    expect(Array.from(marks).map(m => m.getAttribute('data-highlighted-slot'))).toEqual([slotOf(KEY_ESC)])
  })

  it('highlights the slot of a key selected through one of its legends', () => {
    act(() => state().select('svg-text-31'))
    render(<TemplateCanvas design={design} template={r12} />)
    const marks = screen.getByTestId('template-canvas-R1-R2').querySelectorAll('[data-highlighted-slot]')
    expect(Array.from(marks).map(m => m.getAttribute('data-highlighted-slot'))).toEqual([slotOf(KEY_A)])
  })

  it('is read-only: clicking it changes neither selection nor overrides', () => {
    act(() => state().select(KEY_SPACE))
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    const legend = slotContent(canvas, slotOf(KEY_A)).querySelector('text')
    if (!legend) throw new Error('no legend')
    fireEvent.click(legend)
    fireEvent.doubleClick(legend)
    fireEvent.click(canvas)
    expect(state().selection).toEqual([KEY_SPACE])
    expect(state().overrides).toEqual({})
    expect(screen.queryByLabelText('Legend text')).toBeNull()
  })

  it('hides a template layer or a single slot', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    const slotId = slotOf(KEY_A)
    act(() => state().setHiddenIds(['R1-R2:group:Holes', slotId]))
    expect(canvas.querySelector('[data-layer-id="R1-R2:group:Holes"]')).toHaveProperty('style.display', 'none')
    expect(canvas.querySelector('[data-layer-id="R1-R2:group:Grids"]')).toHaveProperty('style.display', '')
    expect(canvas.querySelector(`[data-slot-rect="${slotId}"]`)).toHaveProperty('style.display', 'none')
    expect(slotContent(canvas, slotId)).toHaveProperty('style.display', 'none')
  })
})

describe('TemplateCanvas slot colours', () => {
  const colourOf = (canvas: HTMLElement, slotId: string) =>
    canvas.querySelector(`[data-slot-rect="${slotId}"]`)?.getAttribute('data-slot-colour')
  const paintOf = (canvas: HTMLElement, slotId: string) => {
    const rect = canvas.querySelector(`[data-slot-rect="${slotId}"] rect`)
    if (!(rect instanceof SVGElement)) throw new Error(`no rect for ${slotId}`)
    return { fill: rect.style.fill, stroke: rect.style.stroke }
  }

  it('starts clean: every used slot takes the default design colour, spare slots are unpainted', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    const used = new Set(placeOnTemplate(design, r12, slotMap).map(p => p.slot.id))
    for (const slot of r12.slots) {
      expect(colourOf(canvas, slot.id), slot.id).toBe(used.has(slot.id) ? '#ffffff' : 'none')
    }
    // The file's own slot colours are overridden on every rect.
    expect(paintOf(canvas, slotOf(KEY_A))).toEqual({ fill: 'rgb(255, 255, 255)', stroke: 'rgb(255, 255, 255)' })
    expect(paintOf(canvas, 'R1-R2:b6c2')).toEqual({ fill: 'none', stroke: 'none' })
    expect(Array.from(canvas.querySelectorAll('[data-spare-slot]')).map(r => r.getAttribute('data-spare-slot'))).toEqual(['R1-R2:b6c2', 'R1-R2:b6c3'])
  })

  it('follows key colour edits and theme colours live, and their undo', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const canvas = screen.getByTestId('template-canvas-R1-R2')
    act(() => state().setOverride([KEY_A], { fill: '#123456' }))
    expect(colourOf(canvas, slotOf(KEY_A))).toBe('#123456')
    act(() => state().setTheme({ alphaColor: '#abcdef' }))
    // F (key-r4c05) is an alpha key without its own colour.
    expect(colourOf(canvas, slotOf('key-r4c05'))).toBe('#abcdef')
    expect(colourOf(canvas, slotOf(KEY_A))).toBe('#123456')
    act(() => state().undo())
    act(() => state().undo())
    expect(colourOf(canvas, slotOf(KEY_A))).toBe('#ffffff')
  })

  it('carries icon edits into the slot', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const icon = design.keyById.get('key-r4c01')?.icons[0]
    if (!icon) throw new Error('no Caps Lock icon')
    act(() => state().setOverride([icon.id], { fill: '#00aa00', dx: 3 }))
    const g = screen.getByTestId('template-canvas-R1-R2').querySelector(`[data-slot-id="${slotOf('key-r4c01')}"] [data-icon-id="${icon.id}"]`)
    expect(g?.getAttribute('transform')).toBe('translate(3 0)')
    const shape = g?.querySelector('path, rect')
    expect(shape).toHaveProperty('style.fill', 'rgb(0, 170, 0)')
  })
})

describe('template layers', () => {
  it('lists slots, registration marks and base art of the sheet', () => {
    const layers = buildTemplateLayers(r12)
    expect(layers.map(l => l.name)).toEqual(['Slots', 'Registration marks', 'Base art'])
    expect(layers[0].children).toHaveLength(49)
    expect(layers[0].children?.[0]).toEqual({ id: 'R1-R2:b1c1', name: 'R2 · b1c1', type: 'layer' })
    expect(layers[1].id).toBe('R1-R2:group:Holes')
    expect(layers[2].children?.map(l => l.id)).toEqual(['R1-R2:group:Grids', 'R1-R2:group:Layer_8', 'R1-R2:group:Layer_10'])
    expect(layers[2].children?.[2].name).toBe('Sample legend')
  })

  it('starts with the sample legend of R1-R2 hidden, and lets it be shown', () => {
    render(<TemplateCanvas design={design} template={r12} />)
    const sample = () => screen.getByTestId('template-canvas-R1-R2').querySelector('[data-layer-id="R1-R2:group:Layer_10"]')
    expect(sample()).toHaveProperty('style.display', 'none')
    act(() => state().setHiddenIds([]))
    expect(sample()).toHaveProperty('style.display', '')
  })
})
