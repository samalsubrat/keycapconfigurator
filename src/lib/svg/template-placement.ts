import type { SlotMap } from './slot-assignment'
import type { DesignKey, DesignModel } from './design-model'
import { centreOf } from './geometry'
import type { TemplateModel, TemplateSlot } from './template-model'

export interface SlotPlacement {
  key: DesignKey
  slot: TemplateSlot
  /**
   * Translation that carries the key's legends and icons from the design
   * preview into the slot: the centre of the key shape lands on the centre of
   * the slot rect, at 1:1 scale (both files are drawn in points).
   */
  dx: number
  dy: number
}

/**
 * Where each design key's content goes on one template sheet. A template
 * stores nothing of its own: this is derived from the design model and the
 * slot map every time.
 */
export function placeOnTemplate(design: DesignModel, template: TemplateModel, slotMap: SlotMap): SlotPlacement[] {
  const placements: SlotPlacement[] = []
  for (const key of design.keys) {
    const ref = slotMap[key.id]
    if (!ref || ref.sheet !== template.sheet) continue
    const slot = template.slotById.get(ref.slotId)
    if (!slot) throw new Error(`Slot map points ${key.id} at ${ref.slotId}, which is not on ${template.sheet}`)
    const from = centreOf(key.box)
    const to = centreOf(slot.box)
    placements.push({ key, slot, dx: to.x - from.x, dy: to.y - from.y })
  }
  return placements
}
