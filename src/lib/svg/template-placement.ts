import type { SlotMap } from './slot-assignment'
import type { DesignKey, DesignModel } from './design-model'
import { centreOf, type Box } from './geometry'
import type { TemplateModel, TemplateSlot } from './template-model'

/**
 * Which way a tall key's content is turned when its slot lies on its side.
 *
 * The two tall keys (numpad + and numpad Enter, 1 × 2u) have slots drawn
 * lying down on R1-R2 ("ADD" and "Enter"): the slot's guide is as long as the
 * key is tall. So their content makes a quarter turn into the slot. The
 * sheet does not say which way; -90 (anticlockwise) puts the key's top edge
 * at the slot's left end, so its legends read from the bottom of the sheet
 * upwards, as turned text does on a drawing. Use 90 for the other way round.
 */
export const TURNED_KEY_ROTATION: 90 | -90 = -90

export interface SlotPlacement {
  key: DesignKey
  slot: TemplateSlot
  /**
   * Translation from the centre of the key shape to the centre of the slot
   * rect. The content keeps its size (both files are drawn in points).
   */
  dx: number
  dy: number
  /**
   * Degrees (clockwise) the key's content is turned about the key's centre:
   * 0, or TURNED_KEY_ROTATION for a tall key whose slot lies on its side.
   */
  rotation: number
  /**
   * The SVG transform that carries the key's layers from the design preview
   * into the slot: the turn about the key's centre, then the move onto the
   * slot's centre. The template page and the export both use exactly this.
   */
  transform: string
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000

type Orientation = 'tall' | 'wide' | 'square'

/** Clearly taller than wide, clearly wider than tall, or neither. */
function orientationOf(box: Box): Orientation {
  const aspect = box.w / box.h
  return aspect > 1.25 ? 'wide' : aspect < 0.8 ? 'tall' : 'square'
}

/** Whether a key's slot is drawn turned a quarter against the key: a tall key in a wide slot, or the reverse. */
export function isTurned(key: DesignKey, slot: TemplateSlot): boolean {
  const k = orientationOf(key.box), s = orientationOf(slot.box)
  return (k === 'tall' && s === 'wide') || (k === 'wide' && s === 'tall')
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
    const dx = to.x - from.x, dy = to.y - from.y
    const rotation = isTurned(key, slot) ? TURNED_KEY_ROTATION : 0
    const transform = rotation === 0
      ? `translate(${r3(dx)} ${r3(dy)})`
      : `translate(${r3(to.x)} ${r3(to.y)}) rotate(${rotation}) translate(${r3(-from.x)} ${r3(-from.y)})`
    placements.push({ key, slot, dx, dy, rotation, transform })
  }
  return placements
}
