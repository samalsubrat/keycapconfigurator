import { describe, expect, it } from 'vitest'
import { slotMap } from '@/lib/slot-map'
import { loadDesignModel, loadTemplateModel } from '@/test/fixtures'
import { centreOf } from './geometry'
import { keyTops, TOP_FACE_GROW, TOP_FACE_RAISE } from './key-tops'
import { placeOnTemplate } from './template-placement'

const design = loadDesignModel()
const templates = { 'R1-R2': loadTemplateModel('R1-R2'), 'R3-R4': loadTemplateModel('R3-R4') }

describe('keycap tops on the templates', () => {
  it('reads every slot\'s top face from its sheet\'s grid: 37.3 tall, rounded 2.8, as wide as the key size', () => {
    for (const template of Object.values(templates)) {
      for (const slot of template.slots) {
        if (!slot.top) throw new Error(`${slot.id} has no top`)
        expect(slot.top.h, slot.id).toBeGreaterThan(37.2)
        expect(slot.top.h, slot.id).toBeLessThan(37.6)
        expect(slot.top.r, slot.id).toBeCloseTo(2.85, 0)
        // Inside its slot as painted (the rect grown by half its stroke).
        expect(slot.top.w, slot.id).toBeLessThan(slot.box.w + slot.strokeWidth)
      }
    }
    const width = (slotId: string) => templates['R1-R2'].slotById.get(slotId)?.top?.w
    expect(width('R1-R2:b1c1')).toBeCloseTo(32, 0)          // 1u
    expect(width('R1-R2:b5c1')).toBeCloseTo(46.4, 1)        // 1.25u
    expect(width('R1-R2:b2c5')).toBeCloseTo(70.5, 1)        // 1.75u
    expect(width('R1-R2:b6c5')).toBeCloseTo(314.6, 1)       // 6.25u
  })
})

describe('keyTops', () => {
  const tops = keyTops(design, templates, slotMap)

  it('gives every key the top of its own slot, centred across the key, nearer its top edge, inside it', () => {
    expect(tops.size).toBe(design.keys.length)
    for (const key of design.keys) {
      const top = tops.get(key.id)
      if (!top) throw new Error(`${key.id} has no top`)
      expect(centreOf(top.box).x, key.id).toBeCloseTo(centreOf(key.box).x, 1)
      // TOP_FACE_RAISE of the free height above the face, the rest below.
      const above = top.box.y - key.box.y
      const below = key.box.y + key.box.h - (top.box.y + top.box.h)
      expect(above, key.id).toBeCloseTo((above + below) * TOP_FACE_RAISE, 1)
      expect(below, key.id).toBeGreaterThan(above)
      expect(top.box.x, key.id).toBeGreaterThan(key.box.x)
      expect(top.box.y, key.id).toBeGreaterThan(key.box.y)
      expect(top.box.x + top.box.w, key.id).toBeLessThan(key.box.x + key.box.w)
      expect(top.box.y + top.box.h, key.id).toBeLessThan(key.box.y + key.box.h)
    }
    // The template's 32 × 37.3 guide, grown by TOP_FACE_GROW on every side, its corners too.
    expect(tops.get('key-r4c02')?.box.w).toBeCloseTo(32 + 2 * TOP_FACE_GROW, 0)
    expect(tops.get('key-r4c02')?.box.h).toBeCloseTo(37.3 + 2 * TOP_FACE_GROW, 1)
    expect(tops.get('key-r4c02')?.r).toBeCloseTo(2.8 + TOP_FACE_GROW, 1)
  })

  it('turns the top of the two tall keys with them', () => {
    for (const sheet of ['R1-R2', 'R3-R4'] as const) {
      for (const p of placeOnTemplate(design, templates[sheet], slotMap).filter(p => p.rotation !== 0)) {
        const top = tops.get(p.key.id)
        expect(top?.box.h, p.key.id).toBeCloseTo((p.slot.top?.w ?? 0) + 2 * TOP_FACE_GROW, 2)
        expect(top?.box.w, p.key.id).toBeCloseTo((p.slot.top?.h ?? 0) + 2 * TOP_FACE_GROW, 2)
        expect(top && top.box.h > top.box.w).toBe(true)
      }
    }
  })
})
