import type { ElementOverrides, ElementStyleOverride, SVGTheme } from '@/app/types'
import type { DesignKey, DesignLegend, DesignModel } from './svg/design-model'
import { centreOf, type Point } from './svg/geometry'

export interface ResolvedSelection {
  /** Keys the selection touches: selected keys plus the keys of selected legends. */
  keys: DesignKey[]
  /** Legends the selection edits: selected legends plus every legend of a selected key. */
  legends: DesignLegend[]
}

/** Turn selected ids (key ids and legend ids) into the keys and legends they stand for. */
export function resolveSelection(model: DesignModel, selection: readonly string[]): ResolvedSelection {
  const keys = new Map<string, DesignKey>()
  const legends = new Map<string, DesignLegend>()
  for (const id of selection) {
    const key = model.keyById.get(id)
    if (key) {
      keys.set(key.id, key)
      for (const legendId of key.legendIds) {
        const legend = model.legendById.get(legendId)
        if (legend) legends.set(legend.id, legend)
      }
      continue
    }
    const legend = model.legendById.get(id)
    if (legend) {
      legends.set(legend.id, legend)
      const owner = legend.keyId ? model.keyById.get(legend.keyId) : undefined
      if (owner) keys.set(owner.id, owner)
    }
  }
  return { keys: [...keys.values()], legends: [...legends.values()] }
}

export interface Summary<T> {
  /** The shared value, when every item has the same one. */
  value: T | undefined
  /** True when the items disagree. */
  mixed: boolean
  /** True when there are no items. */
  empty: boolean
}

/** Collapse one value per selected element into "this value", "mixed" or "nothing". */
export function summarize<T>(values: readonly T[]): Summary<T> {
  if (values.length === 0) return { value: undefined, mixed: false, empty: true }
  const first = values[0]
  const mixed = values.some(v => v !== first)
  return { value: mixed ? undefined : first, mixed, empty: false }
}

/** Fully resolved style of a legend: its overrides on top of the defaults. */
export interface LegendStyle {
  fill: string
  opacity: number
  fontFamily: string
  fontWeight: number
  fontSize: number | null
  fontStyle: 'normal' | 'italic'
  x: number
  y: number
  rotation: number
  flipX: boolean
  flipY: boolean
}

export const DEFAULT_LEGEND_FILL = '#000000'

export function legendStyle(legend: DesignLegend, override: ElementStyleOverride | undefined, theme: SVGTheme): LegendStyle {
  return {
    fill: override?.fill ?? DEFAULT_LEGEND_FILL,
    opacity: override?.opacity ?? 100,
    fontFamily: override?.fontFamily ?? theme.fontFamily,
    fontWeight: override?.fontWeight ?? theme.fontWeight,
    fontSize: override?.fontSize ?? legend.fontSize,
    fontStyle: override?.fontStyle ?? 'normal',
    x: legend.anchor.x + (override?.dx ?? 0),
    y: legend.anchor.y + (override?.dy ?? 0),
    rotation: override?.rotation ?? 0,
    flipX: override?.flipX ?? false,
    flipY: override?.flipY ?? false,
  }
}

/** Colour a key cap is drawn with: its override, else its theme colour, else the file's fill. */
export function keyFill(key: DesignKey, overrides: ElementOverrides, theme: SVGTheme): string {
  return overrides[key.id]?.fill ?? (key.themeColor ? theme[key.themeColor] : key.fill)
}

const round = (n: number): number => Math.round(n * 1000) / 1000

/**
 * Extra transform a legend's overrides add in front of its own transform.
 * Rotation and flips pivot on the centre of the legend's key (or on the
 * legend's anchor when it has no key).
 */
export function legendOverrideTransform(pivot: Point, override: ElementStyleOverride | undefined): string {
  if (!override) return ''
  const parts: string[] = []
  const dx = override.dx ?? 0, dy = override.dy ?? 0
  if (dx !== 0 || dy !== 0) parts.push(`translate(${round(dx)} ${round(dy)})`)
  const rotation = override.rotation ?? 0
  if (rotation !== 0) parts.push(`rotate(${round(rotation)} ${round(pivot.x)} ${round(pivot.y)})`)
  if (override.flipX || override.flipY) {
    parts.push(
      `translate(${round(pivot.x)} ${round(pivot.y)})`,
      `scale(${override.flipX ? -1 : 1} ${override.flipY ? -1 : 1})`,
      `translate(${round(-pivot.x)} ${round(-pivot.y)})`,
    )
  }
  return parts.join(' ')
}

export function legendPivot(legend: DesignLegend, key: DesignKey | undefined): Point {
  return key ? centreOf(key.box) : legend.anchor
}

/**
 * The full transform of a legend: its overrides (offset, rotation, flips),
 * then its own transform from the file, then its stretch about the text origin.
 */
export function legendTransform(legend: DesignLegend, key: DesignKey | undefined, override: ElementStyleOverride | undefined): string {
  const sx = override?.scaleX ?? 1
  const sy = override?.scaleY ?? 1
  const stretch = sx !== 1 || sy !== 1 ? `scale(${round(sx)} ${round(sy)})` : ''
  return [legendOverrideTransform(legendPivot(legend, key), override), legend.node.attrs.transform, stretch]
    .filter(Boolean)
    .join(' ')
}

/** A font family as a CSS font-family value, quoted, with a generic fallback. */
export function cssFontFamily(family: string): string {
  return `"${family.replace(/["\\]/g, '\\$&')}", sans-serif`
}
