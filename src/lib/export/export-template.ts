import type { ElementOverrides, SVGTheme } from '@/app/types'
import type { BoardPictureSlice } from '@/lib/board-picture'
import { variantKey, type FontStyle } from '@/lib/fonts/catalog'
import { legendFontSpec, legendRuns, missingGlyphs, outlineRuns, pathBoxOf, runsNeedShaping } from '@/lib/fonts/legend-outline'
import { shaperReady } from '@/lib/fonts/shaping'
import type { FontLookup } from '@/lib/legend-geometry'
import type { IconNode } from '@/lib/icons/lucide'
import { iconBox, iconFill, iconName, iconTransform, imageTransform, keyFill, legendTransform, lucidePlacement } from '@/lib/selection'
import type { ClassStyles } from '@/lib/svg/css'
import type { Box } from '@/lib/svg/geometry'
import type { DesignImage, DesignKey, DesignModel } from '@/lib/svg/design-model'
import type { SlotMap } from '@/lib/svg/slot-assignment'
import { placeOnTemplate, type SlotPlacement } from '@/lib/svg/template-placement'
import { SHEETS, type TemplateModel } from '@/lib/svg/template-model'
import type { SvgNode } from '@/lib/svg/tree'

/**
 * Export a manufacturing template with the design's legends as outlines.
 *
 * The template file is kept byte for byte, with three exceptions: each slot
 * rect gets style="fill:…;stroke:…" with the colour of its design key (spare
 * slots: none), the sheet's sample legend group (a placeholder "A" in live
 * text) is removed, and one group, id="Legends", is inserted before </svg>.
 * Geometry is never touched. Every legend is converted
 * to an outlined <path> with opentype.js from the same font file the editor
 * displays; icons are copied as paths with their styles written inline, so
 * nothing depends on either file's stylesheet. Lucide icons (replacements and
 * added icon layers) are written as lucide's own stroked shapes. Pictures are
 * embedded as <image> elements holding their PNG or JPEG data, cropped to
 * their key's outline with a <clipPath>. Each key's layers are written back
 * to front, as they are painted on screen, behind them its piece of the board
 * picture (src/lib/board-picture.ts), cropped to its outline in the same way.
 *
 * `design` is the composed design (the artwork with the document's layer
 * changes, see src/lib/layers.ts).
 */

export const LEGENDS_GROUP_ID = 'Legends'

export class ExportError extends Error {
  constructor(readonly problems: string[]) {
    super(`Export failed:\n${problems.join('\n')}`)
  }
}

export interface ExportInput {
  /** The template file exactly as it is in public/. */
  source: string
  template: TemplateModel
  design: DesignModel
  slotMap: SlotMap
  overrides: ElementOverrides
  theme: SVGTheme
  /** Hidden design layers (keys and legends) are left out of the export. */
  hiddenIds: ReadonlySet<string>
  fontOf: FontLookup
  /** Loaded lucide icons, for icons replaced through their `icon` override. */
  iconOf: (name: string) => IconNode | undefined
  /**
   * Each key's piece of the board picture, by key id (boardPictureSlices),
   * cut beforehand because cutting needs the browser's canvas. Leave it out
   * when there is no board picture or its layer is hidden.
   */
  boardSlices?: ReadonlyMap<string, BoardPictureSlice>
}

export interface FontNeed {
  family: string
  weight: number
  style: FontStyle
}

function visiblePlacements(input: Pick<ExportInput, 'design' | 'template' | 'slotMap' | 'hiddenIds'>): SlotPlacement[] {
  return placeOnTemplate(input.design, input.template, input.slotMap).filter(p => !input.hiddenIds.has(p.key.id))
}

/** The keys an export of this sheet prints (hidden keys are left out), for cutting the board picture first. */
export function keysExported(input: Pick<ExportInput, 'design' | 'template' | 'slotMap' | 'hiddenIds'>): DesignKey[] {
  return visiblePlacements(input).map(p => p.key)
}

/** The font variants an export of this sheet needs, so they can be loaded first. */
export function fontsNeeded(input: Pick<ExportInput, 'design' | 'template' | 'slotMap' | 'hiddenIds' | 'overrides' | 'theme'>): FontNeed[] {
  const needs = new Map<string, FontNeed>()
  for (const { key } of visiblePlacements(input)) {
    for (const id of key.legendIds) {
      const legend = input.design.legendById.get(id)
      if (!legend || input.hiddenIds.has(id)) continue
      const spec = legendFontSpec(legend, input.overrides[id], input.theme)
      needs.set(variantKey(spec.family, spec.weight, spec.style), { family: spec.family, weight: spec.weight, style: spec.style })
    }
  }
  return [...needs.values()]
}

/** Whether an export of this sheet has text that needs the text shaper (shaping.ts), so it can be loaded first. */
export function shapingNeeded(input: Pick<ExportInput, 'design' | 'template' | 'slotMap' | 'hiddenIds' | 'overrides'>): boolean {
  return visiblePlacements(input).some(({ key }) => key.legendIds.some(id => {
    const legend = input.design.legendById.get(id)
    return legend !== undefined && !input.hiddenIds.has(id) && runsNeedShaping(legendRuns(legend, input.overrides[id]))
  }))
}

/** The lucide icons an export of this sheet needs, so they can be loaded first. */
export function iconsNeeded(input: Pick<ExportInput, 'design' | 'template' | 'slotMap' | 'hiddenIds' | 'overrides'>): string[] {
  const names = new Set<string>()
  for (const { key } of visiblePlacements(input)) {
    for (const icon of key.icons) {
      const name = iconName(icon, input.overrides[icon.id])
      if (name && !input.hiddenIds.has(icon.id)) names.add(name)
    }
  }
  return [...names]
}

// ── XML helpers ─────────────────────────────────────────────

const escapeAttr = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const attrs = (pairs: [string, string | undefined][]): string =>
  pairs.filter((p): p is [string, string] => p[1] !== undefined).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')

/** CSS properties that are also SVG presentation attributes, written inline on export. */
const PRESENTATION = new Set([
  'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-miterlimit', 'stroke-dasharray', 'stroke-opacity', 'opacity', 'clip-rule',
])

/**
 * A design element with its classes replaced by the presentation attributes
 * they set. `fill`, when given, replaces the fill of every shape.
 */
function serializeInline(node: SvgNode, styles: ClassStyles, indent: string, fill?: string): string {
  const own: [string, string | undefined][] = []
  for (const [name, value] of Object.entries(node.attrs)) {
    if (name === 'class' || name.startsWith('data-') || name.startsWith('xmlns')) continue
    own.push([name, value])
  }
  const resolved: Record<string, string> = {}
  for (const cls of (node.attrs.class ?? '').split(/\s+/).filter(Boolean)) {
    for (const [prop, value] of Object.entries(styles.get(cls) ?? {})) {
      if (PRESENTATION.has(prop) && !(prop in resolved)) resolved[prop] = value
    }
  }
  for (const [prop, value] of Object.entries(resolved)) {
    if (!(prop in node.attrs) && !(prop === 'fill' && fill !== undefined)) own.push([prop, value.replace(/px$/, '')])
  }
  if (fill !== undefined && node.tag !== 'g') {
    const i = own.findIndex(([name]) => name === 'fill')
    if (i === -1) own.push(['fill', fill])
    else own[i] = ['fill', fill]
  }
  if (node.children.length === 0) return `${indent}<${node.tag}${attrs(own)}/>`
  const inner = node.children.map(child => serializeInline(child, styles, `${indent}  `, fill)).join('\n')
  return `${indent}<${node.tag}${attrs(own)}>\n${inner}\n${indent}</${node.tag}>`
}

/** Where <g id="…"> starts, where its opening tag ends, where its </g> starts and ends. */
function groupRange(source: string, id: string): { start: number; openEnd: number; closeStart: number; end: number } {
  const start = source.indexOf(`<g id="${id}"`)
  if (start === -1) throw new Error(`Template has no group #${id}`)
  const tag = /<(\/?)g\b[^>]*?(\/?)>/g
  tag.lastIndex = start
  let depth = 0
  let openEnd = -1
  for (let m = tag.exec(source); m; m = tag.exec(source)) {
    if (m[2] === '/') continue
    if (depth === 0 && m[1] !== '/') openEnd = m.index + m[0].length
    depth += m[1] === '/' ? -1 : 1
    if (depth === 0) return { start, openEnd, closeStart: m.index, end: m.index + m[0].length }
  }
  throw new Error(`Template group #${id} is not closed`)
}

const PAINT = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|none)$/

/**
 * Paint children of a group by position: child `i` gets
 * style="fill:P;stroke:P" for `paints.get(i)`. Every child must be a
 * self-closing element without a style attribute, and there must be exactly
 * `expectedChildren` of them; anything else throws rather than guessing.
 */
export function paintGroupChildren(source: string, groupId: string, paints: ReadonlyMap<number, string>, expectedChildren: number): string {
  const range = groupRange(source, groupId)
  const inner = source.slice(range.openEnd, range.closeStart)
  const element = /<([a-zA-Z][\w:-]*)\b([^>]*?)(\/?)>/g
  let out = ''
  let last = 0
  let index = 0
  for (const m of inner.matchAll(element)) {
    if (m[3] !== '/') throw new Error(`#${groupId}: <${m[1]}> has content; expected only self-closing shapes`)
    const paint = paints.get(index)
    if (paint !== undefined) {
      if (!PAINT.test(paint)) throw new Error(`#${groupId}: invalid colour "${paint}"`)
      if (/\sstyle\s*=/.test(m[2])) throw new Error(`#${groupId}: child ${index} already has a style attribute`)
      out += `${inner.slice(last, m.index)}<${m[1]}${m[2].replace(/\s+$/, '')} style="fill:${paint};stroke:${paint}"/>`
      last = m.index + m[0].length
    }
    index++
  }
  if (index !== expectedChildren) throw new Error(`#${groupId}: ${index} children in the file, ${expectedChildren} in the model`)
  return source.slice(0, range.openEnd) + out + inner.slice(last) + source.slice(range.closeStart)
}

/** Remove the top-level <g id="…"> … </g> from the file text, with its line. */
export function removeGroup(source: string, id: string): string {
  const { start, end } = groupRange(source, id)
  const lineStart = source.lastIndexOf('\n', start - 1) + 1
  const before = source.slice(lineStart, start)
  const from = /^\s*$/.test(before) ? lineStart : start
  const to = source[end] === '\r' && source[end + 1] === '\n' ? end + 2 : source[end] === '\n' ? end + 1 : end
  return source.slice(0, from) + source.slice(to)
}

// ── Export ──────────────────────────────────────────────────

const r3 = (n: number): string => String(Math.round(n * 1000) / 1000)

/**
 * A lucide replacement icon: the same placement and presentation as on
 * screen (LucideShapes.tsx), with currentColor resolved to the icon's colour.
 * Strokes stay strokes; they need no font, so nothing is outlined.
 */
function serializeLucide(id: string, transform: string, box: Box, node: IconNode, colour: string, opacity: number | undefined): string {
  const shapes = node.map(([tag, shapeAttrs]) => {
    const pairs: [string, string | undefined][] = Object.entries(shapeAttrs)
      .filter(([name]) => name !== 'key')
      .map(([name, value]) => [name, value === 'currentColor' ? colour : value])
    return `          <${tag}${attrs(pairs)}/>`
  })
  return [
    `      <g${attrs([
      ['id', id],
      ['transform', transform || undefined],
      ['opacity', opacity !== undefined && opacity !== 100 ? r3(opacity / 100) : undefined],
    ])}>`,
    `        <g${attrs([
      ['transform', lucidePlacement(box)],
      ['fill', 'none'],
      ['stroke', colour],
      ['stroke-width', '2'],
      ['stroke-linecap', 'round'],
      ['stroke-linejoin', 'round'],
    ])}>`,
    ...shapes,
    '        </g>',
    '      </g>',
  ].join('\n')
}

/** Id of the clip path that crops a key's pictures to the key's outline. */
export const clipIdOf = (key: DesignKey): string => `${key.id}-clip`

/** The XLink namespace: `xlink:href` is the one way to reference image data that every SVG tool reads. */
const XLINK_NS = 'http://www.w3.org/1999/xlink'

/**
 * A picture: its data embedded, stretched over its box, moved and turned by
 * its overrides, inside a group cropped to its key's outline (as on screen).
 */
function serializeImage(image: DesignImage, key: DesignKey, transform: string, opacity: number | undefined): string {
  return [
    `      <g${attrs([['clip-path', `url(#${clipIdOf(key)})`]])}>`,
    `        <image${attrs([
      ['id', image.id],
      ['x', r3(image.box.x)],
      ['y', r3(image.box.y)],
      ['width', r3(image.box.w)],
      ['height', r3(image.box.h)],
      ['preserveAspectRatio', 'none'],
      ['transform', transform || undefined],
      ['opacity', opacity !== undefined && opacity !== 100 ? r3(opacity / 100) : undefined],
      ['xlink:href', image.src],
    ])}/>`,
    '      </g>',
  ].join('\n')
}

/** A key's piece of the board picture, cropped to the key's outline like its pictures. */
function serializeBoardSlice(slice: BoardPictureSlice, key: DesignKey): string {
  return [
    `      <g${attrs([['clip-path', `url(#${clipIdOf(key)})`]])}>`,
    `        <image${attrs([
      ['id', `${key.id}-board`],
      ['x', r3(slice.box.x)],
      ['y', r3(slice.box.y)],
      ['width', r3(slice.box.w)],
      ['height', r3(slice.box.h)],
      ['preserveAspectRatio', 'none'],
      ['opacity', slice.opacity !== 100 ? r3(slice.opacity / 100) : undefined],
      ['xlink:href', slice.src],
    ])}/>`,
    '      </g>',
  ].join('\n')
}

export function exportTemplateSvg(input: ExportInput): string {
  const { design, template, overrides, theme, hiddenIds, fontOf } = input
  const problems: string[] = []
  const keyGroups: string[] = []
  let hasImages = false

  for (const placement of visiblePlacements(input)) {
    const { key, slot } = placement
    const parts: string[] = []
    let clipped = false
    const boardSlice = input.boardSlices?.get(key.id)
    if (boardSlice) {
      parts.push(serializeBoardSlice(boardSlice, key))
      clipped = true
    }
    for (const part of key.parts) {
      if (part.kind === 'image') {
        const { image } = part
        if (hiddenIds.has(image.id)) continue
        const override = overrides[image.id]
        parts.push(serializeImage(image, key, imageTransform(image, key, override), override?.opacity))
        clipped = true
        continue
      }

      if (part.kind === 'icon') {
        const { icon } = part
        if (hiddenIds.has(icon.id)) continue
        const override = overrides[icon.id]
        const transform = iconTransform(icon, key, override)
        const name = iconName(icon, override)
        if (name) {
          const node = input.iconOf(name)
          if (!node) { problems.push(`${key.name} (${icon.id}): icon "${name}" is not loaded`); continue }
          parts.push(serializeLucide(icon.id, transform, iconBox(icon, override), node, iconFill(icon, override), override?.opacity))
          continue
        }
        parts.push([
          `      <g${attrs([
            ['id', icon.id],
            ['transform', transform || undefined],
            ['fill-opacity', override?.opacity !== undefined && override.opacity !== 100 ? r3(override.opacity / 100) : undefined],
          ])}>`,
          serializeInline(icon.node, design.styles, '        ', override?.fill),
          '      </g>',
        ].join('\n'))
        continue
      }

      const { legend } = part
      const id = legend.id
      if (hiddenIds.has(id)) continue
      const override = overrides[id]
      const spec = legendFontSpec(legend, override, theme)
      const runs = legendRuns(legend, override)
      if (spec.size === null) { problems.push(`${key.name} (${id}): no font size`); continue }
      const font = fontOf(spec.family, spec.weight, spec.style)
      if (!font) { problems.push(`${key.name} (${id}): font "${spec.family}" ${spec.weight} ${spec.style} is not loaded`); continue }
      if (!shaperReady() && runsNeedShaping(runs)) { problems.push(`${key.name} (${id}): the text shaper is not loaded`); continue }
      const missing = missingGlyphs(font, runs)
      if (missing.length > 0) {
        problems.push(`${key.name} (${id}): "${spec.family}" ${spec.weight} ${spec.style} has no glyph for ${missing.map(ch => `"${ch}"`).join(', ')}`)
        continue
      }
      const path = outlineRuns(font, runs, spec.size)
      if (!pathBoxOf(path)) continue
      parts.push(`      <path${attrs([
        ['id', id],
        ['d', path.toPathData(3)],
        ['fill', override?.fill ?? legend.classFill ?? '#000000'],
        ['fill-opacity', override?.opacity !== undefined && override.opacity !== 100 ? r3(override.opacity / 100) : undefined],
        ['transform', legendTransform(legend, key, override)],
      ])}/>`)
    }

    if (parts.length === 0) continue
    if (clipped) {
      hasImages = true
      parts.unshift(`      <clipPath${attrs([['id', clipIdOf(key)]])}><path${attrs([['d', key.node.attrs.d]])}/></clipPath>`)
    }
    keyGroups.push(
      `    <g${attrs([['id', key.id], ['data-name', `${key.name} in ${slot.id}`], ['transform', placement.transform]])}>\n${parts.join('\n')}\n    </g>`,
    )
  }

  if (problems.length > 0) throw new ExportError(problems)

  // Slots take the colour of the design key printed in them; spare slots are left unpainted.
  const paints = new Map<number, string>()
  const keyBySlot = new Map(placeOnTemplate(design, template, input.slotMap).map(p => [p.slot.id, p.key]))
  for (const slot of template.slots) {
    const key = keyBySlot.get(slot.id)
    paints.set(slot.docIndex, key ? keyFill(key, overrides, theme) : 'none')
  }

  const config = SHEETS[template.sheet]
  const painted = paintGroupChildren(input.source, config.colors, paints, template.colorsGroup.children.length)
  const base = config.sample ? removeGroup(painted, config.sample) : painted
  const close = base.lastIndexOf('</svg>')
  if (close === -1) throw new Error('Template has no closing </svg>')
  const newline = base.includes('\r\n') ? '\r\n' : '\n'
  // Declared here, and only when a picture needs it, so an export without pictures is as before.
  const xlink = hasImages ? ` xmlns:xlink="${XLINK_NS}"` : ''
  const group = `  <g id="${LEGENDS_GROUP_ID}" data-name="Legends"${xlink}>\n${keyGroups.join('\n')}\n  </g>\n`.replace(/\n/g, newline)
  return base.slice(0, close) + group + base.slice(close)
}
