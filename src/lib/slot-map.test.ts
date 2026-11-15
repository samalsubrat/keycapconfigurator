import { describe, expect, it } from 'vitest'
import { slotMap, slotMapAllowlist } from './slot-map'
import { assignSlots, keyClass, slotClass } from './svg/slot-assignment'
import { SHEET_IDS } from './svg/template-model'
import { loadDesignModel, loadTemplateModel } from '@/test/fixtures'

const design = loadDesignModel()
const templates = SHEET_IDS.map(loadTemplateModel)
const allSlots = templates.flatMap(t => t.slots)
const slotById = new Map(allSlots.map(s => [s.id, s]))

describe('slot map', () => {
  it('gives every design key a slot, unless the key is allowlisted with a reason', () => {
    const allowed = new Set(slotMapAllowlist.keysWithoutSlot.map(k => k.keyId))
    const missing = design.keys.map(k => k.id).filter(id => !(id in slotMap) && !allowed.has(id))
    expect(missing, 'design keys without a slot').toEqual([])
    for (const entry of slotMapAllowlist.keysWithoutSlot) {
      expect(entry.reason.trim(), `reason for ${entry.keyId}`).not.toBe('')
      expect(entry.keyId in slotMap, `${entry.keyId} is allowlisted but has a slot`).toBe(false)
    }
  })

  it('never puts two keys in the same slot', () => {
    const keysBySlot = new Map<string, string[]>()
    for (const [keyId, ref] of Object.entries(slotMap)) {
      keysBySlot.set(ref.slotId, [...(keysBySlot.get(ref.slotId) ?? []), keyId])
    }
    const shared = [...keysBySlot].filter(([, keys]) => keys.length > 1)
    expect(shared, 'slots shared by several keys').toEqual([])
  })

  it('references every slot, unless the slot is allowlisted with a reason', () => {
    const referenced = new Set(Object.values(slotMap).map(ref => ref.slotId))
    const allowed = new Set(slotMapAllowlist.unusedSlots.map(s => s.slotId))
    const unreferenced = allSlots.map(s => s.id).filter(id => !referenced.has(id) && !allowed.has(id))
    expect(unreferenced, 'slots no key references').toEqual([])
    for (const entry of slotMapAllowlist.unusedSlots) {
      expect(entry.reason.trim(), `reason for ${entry.slotId}`).not.toBe('')
      expect(slotById.has(entry.slotId), `${entry.slotId} is allowlisted but does not exist`).toBe(true)
      expect(referenced.has(entry.slotId), `${entry.slotId} is allowlisted but a key uses it`).toBe(false)
    }
  })

  it('only refers to keys and slots that exist, on the right sheet', () => {
    for (const [keyId, ref] of Object.entries(slotMap)) {
      expect(design.keyById.has(keyId), `unknown key ${keyId}`).toBe(true)
      const slot = slotById.get(ref.slotId)
      expect(slot, `unknown slot ${ref.slotId}`).toBeDefined()
      expect(slot?.sheet).toBe(ref.sheet)
    }
  })

  it('pairs each key with a slot of the same row-and-width class', () => {
    for (const [keyId, ref] of Object.entries(slotMap)) {
      const key = design.keyById.get(keyId)
      const slot = slotById.get(ref.slotId)
      if (!key || !slot) throw new Error(`dangling entry ${keyId}`)
      expect(slotClass(slot), `${keyId} (${key.name}) → ${ref.slotId}`).toBe(keyClass(key))
    }
  })

  it('is up to date with the SVGs (re-run `pnpm audit:svg` if this fails)', () => {
    expect(slotMap).toEqual(assignSlots(design, templates).map)
  })
})

describe('design model ids', () => {
  it('finds the 104 keys and 98 legends of the preview, with unique ids', () => {
    expect(design.keys).toHaveLength(104)
    expect(design.legends).toHaveLength(98)
    expect(new Set(design.keys.map(k => k.id)).size).toBe(104)
    expect(design.strayLegendIds).toEqual([])
    expect(design.strayIcons).toEqual([])
  })

  it('keeps the legend ids the editor has always used', () => {
    // svg-text-N is the position among all <text> elements; the first one in the file is "V".
    expect(design.legendById.get('svg-text-0')?.text).toBe('V')
    expect(design.legendById.get('svg-text-87')?.text).toBe('Esc')
    expect(design.legends.map(l => l.id)).toEqual(design.legends.map((_, i) => `svg-text-${i}`))
  })

  it('keeps row groups in ROW_BOUNDARIES order and agrees with the legends', () => {
    const disagreeing = design.legends.filter(l => {
      const key = l.keyId ? design.keyById.get(l.keyId) : undefined
      return key !== undefined && l.rowGroup?.id !== key.rowGroup.id
    })
    // Only the numpad "+": a 1 × 2 key whose legend sits in the lower half.
    expect(disagreeing.map(l => l.id)).toEqual(['svg-text-63'])
  })
})
