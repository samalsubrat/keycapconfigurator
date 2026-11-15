import { profileRow, type DesignKey, type DesignModel } from './design-model'
import type { SheetId, TemplateModel, TemplateSlot } from './template-model'

export interface SlotRef { sheet: SheetId; slotId: string }

/** Design key id → the template slot it prints in. */
export type SlotMap = Record<string, SlotRef>

export interface SlotAssignment {
  map: SlotMap
  /** Keys for which no slot of their class was free. */
  unmappedKeys: { keyId: string; keyClass: string }[]
  /** Slots left over after every key of their class was placed. */
  unusedSlots: { slotId: string; slotClass: string }[]
}

/**
 * Tall (1 × 2) keys have no row-and-width label on the templates. The two
 * tall keys of the layout go to the two named slots, chosen by the row the
 * key starts in. This pairing is a project decision, not something the files
 * state: the numpad "+" (starts in the R3 row) → "ADD", the numpad Enter
 * (starts in the R1 shift row) → "Enter".
 */
const TALL_KEY_SLOT_LABEL: Record<string, string | undefined> = {
  'r3-row': 'ADD',
  'shift-row': 'Enter',
}

const unitText = (n: number): string => String(n)

/** Class of a design key: `R4`, `R1-1.25`, or the named slot of a tall key. */
export function keyClass(key: DesignKey): string {
  if (key.hUnits !== 1) {
    return TALL_KEY_SLOT_LABEL[key.rowGroup.id] ?? `tall ${unitText(key.wUnits)} × ${unitText(key.hUnits)} in ${key.rowGroup.id}`
  }
  const row = profileRow(key)
  return key.wUnits === 1 ? row : `${row}-${unitText(key.wUnits)}`
}

/** Class of a slot: its label, with widths normalised (`R4-2.0` → `R4-2`). */
export function slotClass(slot: TemplateSlot): string {
  const m = /^(R[1-4])(?:-([\d.]+))?$/.exec(slot.label)
  if (!m) return slot.label
  return m[2] === undefined || Number(m[2]) === 1 ? m[1] : `${m[1]}-${unitText(Number(m[2]))}`
}

/**
 * Assign every design key to a template slot.
 *
 * 1. A key can only go to a slot of the same class (row and width).
 * 2. Inside a class, keys in reading order (row, then left to right) take
 *    slots in reading order (sheet, band, then left to right).
 * 3. Whatever is left on either side is reported, never silently dropped.
 */
export function assignSlots(design: DesignModel, templates: TemplateModel[]): SlotAssignment {
  const keysByClass = new Map<string, DesignKey[]>()
  for (const key of [...design.keys].sort((a, b) => a.row - b.row || a.col - b.col)) {
    const name = keyClass(key)
    keysByClass.set(name, [...(keysByClass.get(name) ?? []), key])
  }
  const slotsByClass = new Map<string, TemplateSlot[]>()
  for (const template of templates) {
    for (const slot of [...template.slots].sort((a, b) => a.band - b.band || a.col - b.col)) {
      const name = slotClass(slot)
      slotsByClass.set(name, [...(slotsByClass.get(name) ?? []), slot])
    }
  }

  const map: SlotMap = {}
  const unmappedKeys: SlotAssignment['unmappedKeys'] = []
  const unusedSlots: SlotAssignment['unusedSlots'] = []
  for (const [name, keys] of keysByClass) {
    const slots = slotsByClass.get(name) ?? []
    keys.forEach((key, i) => {
      const slot = slots[i]
      if (slot) map[key.id] = { sheet: slot.sheet, slotId: slot.id }
      else unmappedKeys.push({ keyId: key.id, keyClass: name })
    })
  }
  for (const [name, slots] of slotsByClass) {
    const used = keysByClass.get(name)?.length ?? 0
    for (const slot of slots.slice(used)) unusedSlots.push({ slotId: slot.id, slotClass: name })
  }

  // Stable key order in the generated file.
  const sorted: SlotMap = {}
  for (const id of Object.keys(map).sort()) sorted[id] = map[id]
  return { map: sorted, unmappedKeys, unusedSlots }
}
