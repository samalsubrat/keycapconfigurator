import type { ElementOverrides, ElementStyleOverride, SVGTheme } from '@/app/types'
import { legendFontSpec } from './fonts/legend-outline'
import type { DesignIcon, DesignImage, DesignKey, DesignLegend, DesignModel } from './svg/design-model'
import { centreOf, type Box, type Point } from './svg/geometry'

export interface ResolvedSelection {
  /** Keys the selection touches: selected keys plus the keys of selected legends and icons. */
  keys: DesignKey[]
  /** Legends the selection edits: selected legends plus every legend of a selected key. */
  legends: DesignLegend[]
  /** Icons the selection edits: selected icons plus every icon of a selected key. */
  icons: DesignIcon[]
  /** Pictures the selection edits: selected pictures plus every picture of a selected key. */
  images: DesignImage[]
}

/** Turn selected ids (key and layer ids) into the keys, legends, icons and pictures they stand for. */
export function resolveSelection(model: DesignModel, selection: readonly string[]): ResolvedSelection {
  const keys = new Map<string, DesignKey>()
  const legends = new Map<string, DesignLegend>()
  const icons = new Map<string, DesignIcon>()
  const images = new Map<string, DesignImage>()
  const addOwner = (keyId: string | null) => {
    const owner = keyId ? model.keyById.get(keyId) : undefined
    if (owner) keys.set(owner.id, owner)
  }
  for (const id of selection) {
    const key = model.keyById.get(id)
    if (key) {
      keys.set(key.id, key)
      for (const legendId of key.legendIds) {
        const legend = model.legendById.get(legendId)
        if (legend) legends.set(legend.id, legend)
      }
      for (const icon of key.icons) icons.set(icon.id, icon)
      for (const image of key.images) images.set(image.id, image)
      continue
    }
    const legend = model.legendById.get(id)
    if (legend) {
      legends.set(legend.id, legend)
      addOwner(legend.keyId)
      continue
    }
    const icon = model.iconById.get(id)
    if (icon) {
      icons.set(icon.id, icon)
      addOwner(icon.keyId)
      continue
    }
    const image = model.imageById.get(id)
    if (image) {
      images.set(image.id, image)
      addOwner(image.keyId)
    }
  }
  return { keys: [...keys.values()], legends: [...legends.values()], icons: [...icons.values()], images: [...images.values()] }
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
  const font = legendFontSpec(legend, override, theme)
  return {
    fill: override?.fill ?? legend.classFill ?? DEFAULT_LEGEND_FILL,
    opacity: override?.opacity ?? 100,
    fontFamily: font.family,
    fontWeight: font.weight,
    fontSize: font.size,
    fontStyle: font.style,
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

/**
 * Lucide icons are drawn on a 24-unit grid whose live area is the inner 20
 * units (a 2-unit margin). A replacement icon's live area is a square
 * centred on the original artwork, as wide as the original's longer side, so
 * a new icon lands where the old one was at a comparable size.
 */
export const LUCIDE_GRID = 24
export const LUCIDE_MARGIN = 2
const LUCIDE_LIVE = LUCIDE_GRID - 2 * LUCIDE_MARGIN

/** The lucide icon an icon draws: its override, else the one it was added as; none for the file's own artwork. */
export function iconName(icon: DesignIcon, override: ElementStyleOverride | undefined): string | undefined {
  return override?.icon ?? icon.lucide
}

/** The box an icon occupies before its overrides: the file's artwork, or its lucide icon's live area. */
export function iconBox(icon: DesignIcon, override: ElementStyleOverride | undefined): Box {
  if (!iconName(icon, override)) return icon.box
  const side = Math.max(icon.box.w, icon.box.h)
  const c = centreOf(icon.box)
  return { x: c.x - side / 2, y: c.y - side / 2, w: side, h: side }
}

/** Places a lucide icon's live area on `box` (before the icon's overrides). */
export function lucidePlacement(box: Box): string {
  // The scale multiplies grid units (up to 22), so it keeps more precision than offsets.
  const s = Math.round((box.w / LUCIDE_LIVE) * 1e6) / 1e6
  return `translate(${round(box.x)} ${round(box.y)}) scale(${s}) translate(${-LUCIDE_MARGIN} ${-LUCIDE_MARGIN})`
}

/** Where an icon is scaled from: the top-left corner of its box. */
export function iconOrigin(icon: DesignIcon, override?: ElementStyleOverride): Point {
  const box = iconBox(icon, override)
  return { x: box.x, y: box.y }
}

/**
 * The full transform of artwork that occupies a box (an icon or a picture):
 * its overrides (offset, rotation, flips, as for legends), then its scale
 * about the box's top-left corner.
 */
function boxTransform(box: Box, pivot: Point, override: ElementStyleOverride | undefined): string {
  const sx = override?.scaleX ?? 1
  const sy = override?.scaleY ?? 1
  const scale = sx !== 1 || sy !== 1
    ? `translate(${round(box.x)} ${round(box.y)}) scale(${round(sx)} ${round(sy)}) translate(${round(-box.x)} ${round(-box.y)})`
    : ''
  return [legendOverrideTransform(pivot, override), scale].filter(Boolean).join(' ')
}

/** The full transform of an icon (see boxTransform); rotation and flips pivot on the centre of its key. */
export function iconTransform(icon: DesignIcon, key: DesignKey | undefined, override: ElementStyleOverride | undefined): string {
  return boxTransform(iconBox(icon, override), key ? centreOf(key.box) : centreOf(icon.box), override)
}

/** The full transform of a picture (see boxTransform); rotation and flips pivot on the centre of its key. */
export function imageTransform(image: DesignImage, key: DesignKey, override: ElementStyleOverride | undefined): string {
  return boxTransform(image.box, centreOf(key.box), override)
}

/** Colour an icon is drawn with: its override, else the colour its classes give it. */
export function iconFill(icon: DesignIcon, override: ElementStyleOverride | undefined): string {
  return override?.fill ?? icon.defaultFill
}

/** A font family as a CSS font-family value, quoted, with a generic fallback. */
export function cssFontFamily(family: string): string {
  return `"${family.replace(/["\\]/g, '\\$&')}", sans-serif`
}
