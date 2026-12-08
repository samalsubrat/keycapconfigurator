import type { SlotMap } from './slot-assignment'
import type { DesignModel } from './design-model'
import { centreOf, type Box } from './geometry'
import type { SheetId, TemplateModel } from './template-model'
import { isTurned } from './template-placement'

/**
 * The top face of each keycap, for the design page: the area the legends are
 * printed on, as the manufacturing templates draw it around each key's slot.
 *
 * The size comes from the key's own slot (so a 2.25u key gets the 2.25u
 * top), grown by TOP_FACE_GROW on every side, and turned with the key for
 * the two tall keys whose slots lie on their side. It is centred across the
 * key, and sits nearer the key's top edge
 * than its bottom, as a keycap's top does (its front wall is the taller):
 * TOP_FACE_RAISE of the free height is above it, the rest below. The
 * templates' hand-drawn guides are no help for the position: they sit up to
 * about 4 units off their slot's centre, in all directions.
 */

/** The share of the key's height not covered by its top face that lies above the face (a half would centre it). */
export const TOP_FACE_RAISE = 1 / 5

/**
 * How much bigger than the templates' guide the face is drawn, on every side,
 * in SVG units (a 1u top: 32 × 37.3 on the template, 36 × 41.3 here). The
 * corner radius grows with it, so the outline is the guide's, offset.
 */
export const TOP_FACE_GROW = 2

/** Layer id of the keycap tops on the design page (view state: shown, or hidden with the layer). */
export const KEY_TOPS_LAYER_ID = 'design:key-tops'

export interface KeyTop {
  /** The top face in design coordinates. */
  box: Box
  /** Corner radius. */
  r: number
}

const round2 = (n: number): number => Math.round(n * 100) / 100

/**
 * The design with each key's top face on the key (DesignKey.top). The
 * artwork model is not changed: keys with a face are new objects.
 */
export function attachKeyTops(design: DesignModel, tops: ReadonlyMap<string, KeyTop>): DesignModel {
  const keys = design.keys.map(key => {
    const top = tops.get(key.id)
    return top ? { ...key, top } : key
  })
  return { ...design, keys, keyById: new Map(keys.map(key => [key.id, key])) }
}

/** Each design key's top face, by key id. Keys without a slot, or whose slot has no top drawn, have none. */
export function keyTops(design: DesignModel, templates: Record<SheetId, TemplateModel>, slotMap: SlotMap): Map<string, KeyTop> {
  const tops = new Map<string, KeyTop>()
  for (const key of design.keys) {
    const ref = slotMap[key.id]
    const slot = ref ? templates[ref.sheet].slotById.get(ref.slotId) : undefined
    if (!slot?.top) continue
    const turned = isTurned(key, slot)
    const w = round2((turned ? slot.top.h : slot.top.w) + 2 * TOP_FACE_GROW)
    const h = round2((turned ? slot.top.w : slot.top.h) + 2 * TOP_FACE_GROW)
    const c = centreOf(key.box)
    const y = key.box.y + (key.box.h - h) * TOP_FACE_RAISE
    tops.set(key.id, { box: { x: round2(c.x - w / 2), y: round2(y), w, h }, r: round2(slot.top.r + TOP_FACE_GROW) })
  }
  return tops
}
