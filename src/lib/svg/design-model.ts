import { classifyRow, parseTranslateY, ROW_BOUNDARIES, type LayerNode, type PictureData, type SVGTheme } from '@/app/types'
import { namespaceCss, parseStyles, styleOf, styleText, type ClassStyles } from './css'
import {
  applyPoint, centreOf, cluster, contains, elementBox, mode, parseTransform,
  type Box, type Point,
} from './geometry'
import { descendants, findById, leaves, textContent, type SvgNode } from './tree'
import type { KeyTop } from './key-tops'

/** Class prefix for the design preview when it is rendered inline. */
export const DESIGN_PREFIX = 'fp_'

const KEY_GROUP_ID = 'Make_your_own_previews'
const LEGEND_GROUP_ID = 'Layer_4'

/** Which theme colour a key shape's class takes (see SVGTheme). */
export type ThemeColorKey = keyof Pick<SVGTheme, 'accentColor' | 'modifierColor' | 'alphaColor' | 'navColor'>

const KEY_CLASS_THEME: Record<string, ThemeColorKey> = {
  'cls-1': 'accentColor',
  'cls-3': 'modifierColor',
  'cls-6': 'alphaColor',
  'cls-7': 'navColor',
}

export interface RowGroup { id: string; name: string }

export interface DesignLegend {
  /**
   * `svg-text-N`, N = position among all <text> elements. Stable while the
   * file's order is. A text layer added in the editor has `<key id>-add<N>`.
   */
  id: string
  node: SvgNode
  text: string
  className: string
  /** Font size from the legend's class, in SVG units. */
  fontSize: number | null
  /** Where the text is anchored, in root coordinates. */
  anchor: Point
  /** Origin of the text's own coordinate system (its transform applied to 0,0), in root coordinates. */
  origin: Point
  /** The text as drawn in the file: one run per tspan, in the text's own coordinates. */
  spans: LegendSpan[]
  /** Letter spacing of the text element itself, in em (applies to replacement text). */
  letterSpacing: number
  /** Fill from the legend's class, if the stylesheet sets one. */
  classFill: string | null
  /** Row group from classifyRow(), as the editor has always computed it. */
  rowGroup: RowGroup | null
  keyId: string | null
  /**
   * The font the legend starts in instead of the theme's: a font for its
   * script, when a language puts characters on it the theme font may not
   * have (src/lib/keyboard/apply.ts). Its weight is the one nearest the
   * theme's. A font override still wins.
   */
  font?: LegendFont
  /** 'end': the text ends at its x instead of starting there (sub-legends sit against the key's right edge). */
  textAnchor?: 'end'
  /** 'sub': the key's sub-legend, from the Sub-legend setting. */
  role?: 'sub'
}

export interface LegendFont {
  family: string
  /** The family's upright weights. */
  weights: readonly number[]
}

export interface LegendSpan {
  text: string
  x: number
  y: number
  /** Letter spacing in em, from the span's class or else the text's. */
  letterSpacing: number
  /**
   * The span continues the previous span's line (same y). The file splits
   * kerned words this way ("Sc" "r" "oll") with each piece at an absolute x
   * measured for the file's own font and size; drawn at those x values in
   * any other font, weight, style or size, the pieces gap or overlap. So such
   * a span is drawn from where the previous one ends, keeping its own letter
   * spacing (the file's kerning tweak), on screen and in the export alike.
   */
  flows: boolean
}

export interface DesignIcon {
  /**
   * `<key id>-icon<N>`: N = position among the key's icons in document order
   * (1-based). An icon layer added in the editor has `<key id>-add<N>`.
   */
  id: string
  keyId: string | null
  node: SvgNode
  /** Geometry box in root coordinates. */
  box: Box
  /** Fill the icon's classes give it (none of the file's icons set one, so black is the SVG default). */
  defaultFill: string
  /**
   * Icons added in the editor only: the lucide icon the layer starts as. Such
   * an icon has no artwork of its own (`node` is an empty group).
   */
  lucide?: string
}

/** A picture added to a key in the editor. */
export interface DesignImage extends PictureData {
  /** `<key id>-add<N>`. */
  id: string
  keyId: string
  /** Where the picture sits before its overrides: fitted inside its key, centred. Root coordinates. */
  box: Box
}

/** One layer of a key. */
export type KeyPart =
  | { kind: 'legend'; legend: DesignLegend }
  | { kind: 'icon'; icon: DesignIcon }
  | { kind: 'image'; image: DesignImage }

export const partId = (part: KeyPart): string =>
  part.kind === 'legend' ? part.legend.id : part.kind === 'icon' ? part.icon.id : part.image.id

/** Default fill of icons and legends whose classes set none (SVG's initial value). */
export const DEFAULT_ARTWORK_FILL = '#000000'

export interface DesignKey {
  /** `key-rNcNN`: physical row (1-based) and column within it (1-based, two digits). */
  id: string
  /** Position among the key shapes in the file. */
  docIndex: number
  node: SvgNode
  box: Box
  className: string
  /** Fill given by the file's stylesheet. */
  fill: string
  themeColor: ThemeColorKey | null
  row: number
  col: number
  /** Derived width/height in key units, rounded to the nearest quarter. */
  wUnits: number
  hUnits: number
  rowGroup: RowGroup
  legendIds: string[]
  icons: DesignIcon[]
  /** Pictures added in the editor (the artwork has none). */
  images: DesignImage[]
  /**
   * Every layer of the key in stacking order, back to front: the order they
   * are painted in, on screen and in the export. The Layers panel lists them
   * front to back. The artwork's own layers start as its icons under its
   * legends, each in reverse file order, so the panel reads in file order.
   */
  parts: KeyPart[]
  name: string
  /**
   * The keycap's top face, where legends are printed (key-tops.ts), once the
   * templates it is read from are loaded (attachKeyTops). Vertical alignment
   * and snapping work within it.
   */
  top?: KeyTop
}

export interface DesignModel {
  viewBox: string
  /** The file's stylesheet with class names prefixed. */
  css: string
  /** The file's class rules, unprefixed (for resolving styles on export). */
  styles: ClassStyles
  keys: DesignKey[]
  legends: DesignLegend[]
  keyById: Map<string, DesignKey>
  legendById: Map<string, DesignLegend>
  iconById: Map<string, DesignIcon>
  imageById: Map<string, DesignImage>
  /** Non-key children of the key group (the shadow image), drawn above the caps. */
  keyGroupExtras: SvgNode[]
  /** Top-level groups other than the key and legend groups (the outline). */
  otherGroups: SvgNode[]
  /** Legends that sit outside every key shape, and icons likewise. */
  strayLegendIds: string[]
  strayIcons: DesignIcon[]
  unit: { width: number; height: number; stepX: number; stepY: number }
}

const quarter = (n: number): number => Math.round(n * 4) / 4

/** CSS letter-spacing as em: "-.02em" → -0.02, "1px" at 10px → 0.1, anything else → 0. */
export function letterSpacingEm(value: string | undefined, fontSize: number | null): number {
  if (!value) return 0
  const m = /^(-?(?:\d+\.?\d*|\.\d+))(em|px)?$/.exec(value.trim())
  if (!m) return 0
  const n = Number(m[1])
  if (m[2] === 'px') return fontSize ? n / fontSize : 0
  return m[2] === 'em' ? n : 0
}
const unitText = (n: number): string => String(n)

export function buildDesignModel(root: SvgNode): DesignModel {
  const styles = parseStyles(root)
  const keyGroup = findById(root, KEY_GROUP_ID)
  const legendGroup = findById(root, LEGEND_GROUP_ID)
  if (!keyGroup) throw new Error(`Design SVG: group #${KEY_GROUP_ID} not found`)
  if (!legendGroup) throw new Error(`Design SVG: group #${LEGEND_GROUP_ID} not found`)

  // ── Key shapes ──
  const shapes = keyGroup.children.filter(node => node.tag === 'path').map((node, docIndex) => {
    const box = elementBox(node)
    if (!box) throw new Error('Design SVG: key shape without geometry')
    return { node, docIndex, box }
  })
  const rows = cluster(shapes, s => s.box.y, 10)
  for (const row of rows) row.sort((a, b) => a.box.x - b.box.x)

  const unitWidth = mode(shapes.map(s => s.box.w))
  const unitHeight = mode(shapes.map(s => s.box.h))
  const xSteps: number[] = []
  for (const row of rows) {
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1], b = row[i]
      if (Math.abs(a.box.w - unitWidth) < 0.2 && Math.abs(b.box.w - unitWidth) < 0.2) xSteps.push(b.box.x - a.box.x)
    }
  }
  const stepX = mode(xSteps)
  const rowTops = rows.map(row => Math.min(...row.map(s => s.box.y)))
  const stepY = mode(rowTops.slice(1).map((y, i) => y - rowTops[i]))

  const keys: DesignKey[] = []
  rows.forEach((row, r) => {
    row.forEach((shape, c) => {
      const className = shape.node.attrs.class ?? ''
      keys.push({
        id: `key-r${r + 1}c${String(c + 1).padStart(2, '0')}`,
        docIndex: shape.docIndex,
        node: shape.node,
        box: shape.box,
        className,
        fill: styleOf(styles, shape.node, 'fill') ?? '#000000',
        themeColor: KEY_CLASS_THEME[className] ?? null,
        row: r + 1,
        col: c + 1,
        wUnits: quarter((shape.box.w + (stepX - unitWidth)) / stepX),
        hUnits: quarter((shape.box.h + (stepY - unitHeight)) / stepY),
        // A tall key belongs to the row it starts in, so classify its first unit.
        rowGroup: classifyRow(shape.box.y + unitHeight / 2),
        legendIds: [],
        icons: [],
        images: [],
        parts: [],
        name: '',
      })
    })
  })
  const keyAt = (x: number, y: number): DesignKey | undefined => keys.find(k => contains(k.box, x, y))

  // ── Legends ──
  const strayLegendIds: string[] = []
  const legends: DesignLegend[] = descendants(root).filter(node => node.tag === 'text').map((node, index) => {
    const transform = node.attrs.transform ?? ''
    const matrix = parseTransform(transform)
    const first = descendants(node).find(d => d.tag === 'tspan')
    const [x, y] = applyPoint(matrix, Number(first?.attrs.x ?? 0), Number(first?.attrs.y ?? 0))
    const [ox, oy] = applyPoint(matrix, 0, 0)
    const translateY = parseTranslateY(transform)
    const size = parseFloat(styleOf(styles, node, 'font-size') ?? '')
    const fontSize = Number.isFinite(size) ? size : null
    const textSpacing = letterSpacingEm(styleOf(styles, node, 'letter-spacing'), fontSize)
    const tspans = node.children.filter(child => child.tag === 'tspan')
    const spans: LegendSpan[] = tspans.length > 0
      ? tspans.map((span, i) => {
        const own = span.attrs.class !== undefined ? styleOf(styles, span, 'letter-spacing') : undefined
        const spanY = Number(span.attrs.y ?? 0)
        return {
          text: span.text,
          x: Number(span.attrs.x ?? 0),
          y: spanY,
          letterSpacing: own !== undefined ? letterSpacingEm(own, fontSize) : textSpacing,
          flows: i > 0 && Number(tspans[i - 1].attrs.y ?? 0) === spanY,
        }
      })
      : [{ text: node.text.trim(), x: 0, y: 0, letterSpacing: textSpacing, flows: false }]
    const id = `svg-text-${index}`
    const key = keyAt(x, y)
    if (key) key.legendIds.push(id)
    else strayLegendIds.push(id)
    return {
      id,
      node,
      text: textContent(node),
      className: node.attrs.class ?? '',
      fontSize,
      anchor: { x, y },
      origin: { x: ox, y: oy },
      spans,
      letterSpacing: textSpacing,
      classFill: styleOf(styles, node, 'fill') ?? null,
      rowGroup: translateY === null ? null : classifyRow(translateY),
      keyId: key?.id ?? null,
    }
  })

  // ── Icons: every non-text child of the legend group ──
  const strayIcons: DesignIcon[] = []
  for (const node of legendGroup.children) {
    if (node.tag === 'text') continue
    const box = elementBox(node)
    if (!box) continue
    const c = centreOf(box)
    const key = keyAt(c.x, c.y)
    const shapes = node.tag === 'g' ? leaves(node) : [node]
    const fills = new Set(shapes.map(s => styleOf(styles, s, 'fill') ?? DEFAULT_ARTWORK_FILL))
    const defaultFill = fills.size === 1 ? [...fills][0] : DEFAULT_ARTWORK_FILL
    if (key) key.icons.push({ id: `${key.id}-icon${key.icons.length + 1}`, keyId: key.id, node, box, defaultFill })
    else strayIcons.push({ id: `stray-icon${strayIcons.length + 1}`, keyId: null, node, box, defaultFill })
  }

  const legendById = new Map(legends.map(l => [l.id, l]))
  for (const key of keys) {
    const keyLegends = key.legendIds.flatMap(id => legendById.get(id) ?? [])
    key.parts = defaultParts(keyLegends, key.icons, [])
    key.name = keyName(key, keyLegends)
  }

  return {
    viewBox: root.attrs.viewBox ?? '',
    css: namespaceCss(styleText(root), DESIGN_PREFIX),
    styles,
    keys,
    legends,
    keyById: new Map(keys.map(k => [k.id, k])),
    legendById,
    iconById: new Map(keys.flatMap(k => k.icons).map(icon => [icon.id, icon])),
    imageById: new Map(),
    keyGroupExtras: keyGroup.children.filter(node => node.tag !== 'path'),
    otherGroups: root.children.filter(node => node.tag === 'g' && node !== keyGroup && node !== legendGroup),
    strayLegendIds,
    strayIcons,
    unit: { width: unitWidth, height: unitHeight, stepX, stepY },
  }
}

/**
 * A key's layers in their default stacking order, back to front: pictures,
 * then icons, then legends. Icons and legends are each reversed, so the
 * Layers panel (front to back) lists them in the given order.
 */
export function defaultParts(legends: DesignLegend[], icons: DesignIcon[], images: DesignImage[]): KeyPart[] {
  return [
    ...images.map((image): KeyPart => ({ kind: 'image', image })),
    ...[...icons].reverse().map((icon): KeyPart => ({ kind: 'icon', icon })),
    ...[...legends].reverse().map((legend): KeyPart => ({ kind: 'legend', legend })),
  ]
}

/** A key's name: its legends' text (not its sub-legend), or what it carries instead, with its size. */
export function keyName(key: Pick<DesignKey, 'wUnits' | 'hUnits' | 'icons' | 'images'>, legends: DesignLegend[]): string {
  const named = legends.filter(l => l.role !== 'sub' && l.text !== '')
  if (named.length > 0) return named.map(l => l.text).join(' ')
  const size = `${unitText(key.wUnits)}${key.hUnits === 1 ? '' : ` × ${unitText(key.hUnits)}`}u`
  if (key.icons.length > 0) return `Icon key (${size})`
  return key.images.length > 0 ? `Picture key (${size})` : `Blank key (${size})`
}

/** "R1" … "R4" for a key, from its row group name. */
export function profileRow(key: DesignKey): string {
  return key.rowGroup.name.slice(0, 2)
}

/** Number of leaf shapes in an icon (for reports). */
export function iconParts(icon: DesignIcon): number {
  return icon.node.tag === 'g' ? leaves(icon.node).length : 1
}

/**
 * Layer tree for the design page: row groups in ROW_BOUNDARIES order, then
 * keys left to right. A key with layers is a group of them, listed front to
 * back (the reverse of the order they are painted in), so each can be
 * selected on its own; a blank key is a single layer.
 */
export function buildDesignLayers(model: DesignModel): LayerNode[] {
  const layers: LayerNode[] = []
  for (const boundary of ROW_BOUNDARIES) {
    const keys = model.keys
      .filter(key => key.rowGroup.id === boundary.id)
      .sort((a, b) => a.row - b.row || a.col - b.col)
    if (keys.length === 0) continue
    layers.push({
      id: boundary.id,
      name: boundary.name,
      type: 'group',
      children: keys.map((key): LayerNode => {
        if (key.parts.length === 0) return { id: key.id, name: key.name, type: 'layer' }
        const children = [...key.parts].reverse().map((part): LayerNode => {
          if (part.kind === 'legend') {
            const text = part.legend.text === '' ? '(empty)' : part.legend.text
            return { id: part.legend.id, name: part.legend.role === 'sub' ? `${text} · sub-legend` : text, type: 'layer', kind: 'text' }
          }
          if (part.kind === 'image') return { id: part.image.id, name: part.image.name || 'Picture', type: 'layer', kind: 'image' }
          const n = key.icons.indexOf(part.icon) + 1
          return { id: part.icon.id, name: key.icons.length > 1 ? `Icon ${n}` : 'Icon', type: 'layer', kind: 'icon' }
        })
        return { id: key.id, name: key.name, type: 'group', children }
      }),
    })
  }
  return layers
}
