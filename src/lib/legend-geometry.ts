import type { Font } from 'opentype.js'
import type { ElementOverrides, ElementStyleOverride, SVGTheme } from '@/app/types'
import type { FontStyle } from '@/lib/fonts/catalog'
import { legendFontSpec, legendLocalBox, legendRuns, runsNeedShaping } from '@/lib/fonts/legend-outline'
import { shaperReady } from '@/lib/fonts/shaping'
import { iconBox, iconOrigin } from '@/lib/selection'
import type { DesignIcon, DesignImage, DesignKey, DesignLegend, DesignModel } from '@/lib/svg/design-model'
import type { Box, Point } from '@/lib/svg/geometry'

/**
 * Position and Layout work on *artwork groups*: the legends, icons and
 * pictures of one key that are in the selection. Selecting a key selects all
 * of its artwork as one group, so a two-legend key like "!/1" moves, aligns
 * and resizes as a unit, and an icon key like Caps Lock works the same way.
 *
 * All values are in SVG units, in the key's frame (0,0 is the key's top-left
 * corner), measured on the glyph outlines and icon shapes, ignoring rotation
 * and flips.
 */

/**
 * Insets used by the align buttons. Derived from FullPreview.svg: measured
 * with Inter SemiBold (the editor's default), the file's own legends most
 * often sit 13 units from the key's left edge and 8 from its top. Right and
 * bottom mirror them.
 */
export const ALIGN_INSET = { x: 13, y: 8 } as const

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'

export interface ArtworkGroup {
  key: DesignKey
  legends: DesignLegend[]
  icons: DesignIcon[]
  images: DesignImage[]
}

/** Group selected legends, icons and pictures by the key they sit on. Artwork without a key is left out. */
export function groupArtwork(model: DesignModel, legends: DesignLegend[], icons: DesignIcon[], images: DesignImage[] = []): ArtworkGroup[] {
  const groups = new Map<string, ArtworkGroup>()
  const groupOf = (keyId: string | null): ArtworkGroup | undefined => {
    const key = keyId ? model.keyById.get(keyId) : undefined
    if (!key) return undefined
    let group = groups.get(key.id)
    if (!group) { group = { key, legends: [], icons: [], images: [] }; groups.set(key.id, group) }
    return group
  }
  for (const legend of legends) groupOf(legend.keyId)?.legends.push(legend)
  for (const icon of icons) groupOf(icon.keyId)?.icons.push(icon)
  for (const image of images) groupOf(image.keyId)?.images.push(image)
  return [...groups.values()]
}

export type FontLookup = (family: string, weight: number, style: FontStyle) => Font | undefined

interface Member {
  id: string
  kind: 'legend' | 'icon' | 'image'
  /** The point the element scales from, in root coordinates, before its offset. */
  origin: Point
  override: ElementStyleOverride | undefined
  /** Legends: the font size the outline was measured at. */
  size: number | null
  /** Box in root coordinates, including offset and scale, before rotation and flips. */
  box: Box | null
}

export interface GroupMetrics {
  group: ArtworkGroup
  members: Member[]
  /** Union of the members' boxes in root coordinates. */
  box: Box
}

export type MeasureResult =
  | { ok: true; groups: GroupMetrics[] }
  | { ok: false; reason: 'loading' | 'empty' }

function placedBox(origin: Point, override: ElementStyleOverride | undefined, local: Box): Box {
  return { x: origin.x + (override?.dx ?? 0) + local.x, y: origin.y + (override?.dy ?? 0) + local.y, w: local.w, h: local.h }
}

/** Measure every group, or say why it cannot be done yet (a legend's font is still loading). */
export function measureGroups(groups: ArtworkGroup[], overrides: ElementOverrides, theme: SVGTheme, fontOf: FontLookup): MeasureResult {
  const result: GroupMetrics[] = []
  for (const group of groups) {
    const members: Member[] = []
    for (const legend of group.legends) {
      const override = overrides[legend.id]
      const spec = legendFontSpec(legend, override, theme)
      if (spec.size === null) continue
      const font = fontOf(spec.family, spec.weight, spec.style)
      if (!font) return { ok: false, reason: 'loading' }
      // Text that needs shaping waits for the shaper (the caller starts it with ensureShaper).
      if (!shaperReady() && runsNeedShaping(legendRuns(legend, override))) return { ok: false, reason: 'loading' }
      const local = legendLocalBox(font, legend, override, spec.size)
      members.push({ id: legend.id, kind: 'legend', origin: legend.origin, override, size: spec.size, box: local && placedBox(legend.origin, override, local) })
    }
    for (const icon of group.icons) {
      const override = overrides[icon.id]
      const origin = iconOrigin(icon, override)
      const box = iconBox(icon, override)
      const local = { x: 0, y: 0, w: box.w * (override?.scaleX ?? 1), h: box.h * (override?.scaleY ?? 1) }
      members.push({ id: icon.id, kind: 'icon', origin, override, size: null, box: placedBox(origin, override, local) })
    }
    for (const image of group.images) {
      const override = overrides[image.id]
      const origin = { x: image.box.x, y: image.box.y }
      const local = { x: 0, y: 0, w: image.box.w * (override?.scaleX ?? 1), h: image.box.h * (override?.scaleY ?? 1) }
      members.push({ id: image.id, kind: 'image', origin, override, size: null, box: placedBox(origin, override, local) })
    }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const { box } of members) {
      if (!box) continue
      x1 = Math.min(x1, box.x); y1 = Math.min(y1, box.y)
      x2 = Math.max(x2, box.x + box.w); y2 = Math.max(y2, box.y + box.h)
    }
    if (x1 === Infinity) continue
    result.push({ group, members, box: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } })
  }
  return result.length > 0 ? { ok: true, groups: result } : { ok: false, reason: 'empty' }
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000
const r2 = (n: number): number => Math.round(n * 100) / 100

export type OverridePatches = Map<string, ElementStyleOverride>

function shift(patches: OverridePatches, m: GroupMetrics, ddx: number, ddy: number): void {
  for (const { id, override } of m.members) {
    const patch: ElementStyleOverride = {}
    if (ddx !== 0) patch.dx = r3((override?.dx ?? 0) + ddx)
    if (ddy !== 0) patch.dy = r3((override?.dy ?? 0) + ddy)
    patches.set(id, patch)
  }
}

/** X / Y in the key's frame: the group's top-left corner. */
export function groupPosition(m: GroupMetrics): { x: number; y: number } {
  return { x: m.box.x - m.group.key.box.x, y: m.box.y - m.group.key.box.y }
}

/** Move each group so its top-left corner is at `value` on one axis, in its key's frame. */
export function moveGroups(groups: GroupMetrics[], axis: 'x' | 'y', value: number): OverridePatches {
  const patches: OverridePatches = new Map()
  for (const m of groups) {
    const delta = value - groupPosition(m)[axis]
    shift(patches, m, axis === 'x' ? delta : 0, axis === 'y' ? delta : 0)
  }
  return patches
}

/** Where artwork aligns on a key, per axis: [start edge, centre, end edge]. */
export interface AlignLines {
  x: [number, number, number]
  y: [number, number, number]
}

/**
 * The lines the Align buttons (and snapping) place artwork on. Across the key:
 * the left and right insets and the key's centre (the top face is centred
 * across the key, so it is the same). Down the key: within the keycap's top
 * face, where legends print, which sits nearer the key's top edge than its
 * bottom: the top inset, the face's centre, and a bottom line as far inside
 * the face as the top one. A key without a known face uses its outline.
 */
export function alignLines(key: Pick<DesignKey, 'box' | 'top'>): AlignLines {
  const k = key.box
  const top = k.y + ALIGN_INSET.y
  const face = key.top?.box
  const y: [number, number, number] = face
    ? [top, face.y + face.h / 2, face.y + face.h - (top - face.y)]
    : [top, k.y + k.h / 2, k.y + k.h - ALIGN_INSET.y]
  return { x: [k.x + ALIGN_INSET.x, k.x + k.w / 2, k.x + k.w - ALIGN_INSET.x], y }
}

/** Align each group inside its own key (see alignLines). */
export function alignGroups(groups: GroupMetrics[], mode: AlignMode): OverridePatches {
  const patches: OverridePatches = new Map()
  for (const m of groups) {
    const lines = alignLines(m.group.key)
    const b = m.box
    let ddx = 0, ddy = 0
    if (mode === 'left') ddx = lines.x[0] - b.x
    else if (mode === 'hcenter') ddx = lines.x[1] - (b.x + b.w / 2)
    else if (mode === 'right') ddx = lines.x[2] - (b.x + b.w)
    else if (mode === 'top') ddy = lines.y[0] - b.y
    else if (mode === 'vcenter') ddy = lines.y[1] - (b.y + b.h / 2)
    else ddy = lines.y[2] - (b.y + b.h)
    shift(patches, m, ddx, ddy)
  }
  return patches
}

/**
 * Resize each group to `value` on one dimension, keeping its top-left corner.
 * Proportions constrained: legends scale their font size, icons and pictures
 * scale evenly, so both dimensions follow. Otherwise everything is stretched on
 * that axis only.
 */
export function resizeGroups(groups: GroupMetrics[], dimension: 'w' | 'h', value: number, constrain: boolean): OverridePatches {
  const patches: OverridePatches = new Map()
  if (!(value > 0)) return patches
  for (const m of groups) {
    const current = dimension === 'w' ? m.box.w : m.box.h
    if (!(current > 0)) continue
    const f = value / current
    const fx = constrain || dimension === 'w' ? f : 1
    const fy = constrain || dimension === 'h' ? f : 1
    for (const { id, kind, origin, override, size } of m.members) {
      // Keep each element's place relative to the group's top-left corner, scaled.
      const ox = origin.x + (override?.dx ?? 0) - m.box.x
      const oy = origin.y + (override?.dy ?? 0) - m.box.y
      const patch: ElementStyleOverride = {
        dx: r3(m.box.x + ox * fx - origin.x),
        dy: r3(m.box.y + oy * fy - origin.y),
      }
      if (constrain && kind === 'legend' && size !== null) {
        patch.fontSize = r2(size * f)
      } else {
        if (fx !== 1) patch.scaleX = r3((override?.scaleX ?? 1) * fx)
        if (fy !== 1) patch.scaleY = r3((override?.scaleY ?? 1) * fy)
      }
      patches.set(id, patch)
    }
  }
  return patches
}

/**
 * Place each picture in its key again: `fit` shows the whole picture inside
 * the key (where it was added), `fill` covers the key and lets the key's
 * outline crop the rest. Rotation and flips are kept.
 */
export function placePictures(images: DesignImage[], model: DesignModel, mode: 'fit' | 'fill'): OverridePatches {
  const patches: OverridePatches = new Map()
  for (const image of images) {
    const key = model.keyById.get(image.keyId)
    if (!key) continue
    if (mode === 'fit') {
      patches.set(image.id, { dx: undefined, dy: undefined, scaleX: undefined, scaleY: undefined })
      continue
    }
    // Rounded up, so the picture never ends a hair short of the key's edge.
    const scale = Math.ceil(Math.max(key.box.w / image.box.w, key.box.h / image.box.h) * 1000) / 1000
    patches.set(image.id, {
      dx: r3(key.box.x + key.box.w / 2 - (image.box.w * scale) / 2 - image.box.x),
      dy: r3(key.box.y + key.box.h / 2 - (image.box.h * scale) / 2 - image.box.y),
      scaleX: scale,
      scaleY: scale,
    })
  }
  return patches
}
