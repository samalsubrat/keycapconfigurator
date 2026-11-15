import type { Font } from 'opentype.js'
import type { ElementOverrides, ElementStyleOverride, SVGTheme } from '@/app/types'
import { legendFontSpec, legendLocalBox } from '@/lib/fonts/legend-outline'
import type { DesignKey, DesignLegend, DesignModel } from '@/lib/svg/design-model'
import type { Box } from '@/lib/svg/geometry'
import type { FontStyle } from '@/lib/fonts/catalog'

/**
 * Position and Layout work on legend *groups*: the legends of one key that
 * are in the selection. Selecting a key selects all of its legends as one
 * group, so a two-legend key like "!/1" moves, aligns and resizes as a unit.
 *
 * All values are in SVG units, in the key's frame (0,0 is the key's top-left
 * corner), measured on the glyph outlines and ignoring rotation and flips.
 */

/**
 * Insets used by the align buttons. Derived from FullPreview.svg: measured
 * with Inter SemiBold (the editor's default), the file's own legends most
 * often sit 13 units from the key's left edge and 8 from its top. Right and
 * bottom mirror them.
 */
export const ALIGN_INSET = { x: 13, y: 8 } as const

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'

export interface LegendGroup {
  key: DesignKey
  legends: DesignLegend[]
}

/** Group selected legends by the key they sit on. Legends without a key are left out. */
export function groupLegends(model: DesignModel, legends: DesignLegend[]): LegendGroup[] {
  const groups = new Map<string, LegendGroup>()
  for (const legend of legends) {
    const key = legend.keyId ? model.keyById.get(legend.keyId) : undefined
    if (!key) continue
    const group = groups.get(key.id) ?? { key, legends: [] }
    group.legends.push(legend)
    groups.set(key.id, group)
  }
  return [...groups.values()]
}

export type FontLookup = (family: string, weight: number, style: FontStyle) => Font | undefined

interface Measured {
  legend: DesignLegend
  override: ElementStyleOverride | undefined
  size: number
  /** Glyph box in root coordinates, before rotation and flips. */
  box: Box | null
}

export interface GroupMetrics {
  group: LegendGroup
  members: Measured[]
  /** Union of the members' boxes in root coordinates; null if nothing is drawn. */
  box: Box
}

export type MeasureResult =
  | { ok: true; groups: GroupMetrics[] }
  | { ok: false; reason: 'loading' | 'empty' }

/** Measure every group, or say why it cannot be done yet. */
export function measureGroups(groups: LegendGroup[], overrides: ElementOverrides, theme: SVGTheme, fontOf: FontLookup): MeasureResult {
  const result: GroupMetrics[] = []
  for (const group of groups) {
    const members: Measured[] = []
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const legend of group.legends) {
      const override = overrides[legend.id]
      const spec = legendFontSpec(legend, override, theme)
      if (spec.size === null) continue
      const font = fontOf(spec.family, spec.weight, spec.style)
      if (!font) return { ok: false, reason: 'loading' }
      const local = legendLocalBox(font, legend, override, spec.size)
      const box = local && {
        x: legend.origin.x + (override?.dx ?? 0) + local.x,
        y: legend.origin.y + (override?.dy ?? 0) + local.y,
        w: local.w,
        h: local.h,
      }
      members.push({ legend, override, size: spec.size, box })
      if (box) {
        x1 = Math.min(x1, box.x); y1 = Math.min(y1, box.y)
        x2 = Math.max(x2, box.x + box.w); y2 = Math.max(y2, box.y + box.h)
      }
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
  for (const { legend, override } of m.members) {
    const patch: ElementStyleOverride = {}
    if (ddx !== 0) patch.dx = r3((override?.dx ?? 0) + ddx)
    if (ddy !== 0) patch.dy = r3((override?.dy ?? 0) + ddy)
    patches.set(legend.id, patch)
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
    const current = groupPosition(m)[axis]
    const delta = value - current
    shift(patches, m, axis === 'x' ? delta : 0, axis === 'y' ? delta : 0)
  }
  return patches
}

/** Align each group inside its own key. */
export function alignGroups(groups: GroupMetrics[], mode: AlignMode): OverridePatches {
  const patches: OverridePatches = new Map()
  for (const m of groups) {
    const key = m.group.key.box
    const b = m.box
    let ddx = 0, ddy = 0
    if (mode === 'left') ddx = key.x + ALIGN_INSET.x - b.x
    else if (mode === 'hcenter') ddx = key.x + key.w / 2 - (b.x + b.w / 2)
    else if (mode === 'right') ddx = key.x + key.w - ALIGN_INSET.x - (b.x + b.w)
    else if (mode === 'top') ddy = key.y + ALIGN_INSET.y - b.y
    else if (mode === 'vcenter') ddy = key.y + key.h / 2 - (b.y + b.h / 2)
    else ddy = key.y + key.h - ALIGN_INSET.y - (b.y + b.h)
    shift(patches, m, ddx, ddy)
  }
  return patches
}

/**
 * Resize each group to `value` on one dimension, keeping its top-left corner.
 * With proportions constrained the font size scales (both dimensions follow);
 * otherwise the legends are stretched on that axis only.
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
    for (const { legend, override, size } of m.members) {
      // Keep each legend's place relative to the group's top-left corner, scaled.
      const ox = legend.origin.x + (override?.dx ?? 0) - m.box.x
      const oy = legend.origin.y + (override?.dy ?? 0) - m.box.y
      const patch: ElementStyleOverride = {
        dx: r3(m.box.x + ox * fx - legend.origin.x),
        dy: r3(m.box.y + oy * fy - legend.origin.y),
      }
      if (constrain) patch.fontSize = r2(size * f)
      else if (dimension === 'w') patch.scaleX = r3((override?.scaleX ?? 1) * f)
      else patch.scaleY = r3((override?.scaleY ?? 1) * f)
      patches.set(legend.id, patch)
    }
  }
  return patches
}
