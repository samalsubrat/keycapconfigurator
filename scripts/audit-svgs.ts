/**
 * SVG audit and slot-map generator for the keycap configurator.
 *
 * Parses the design preview and the manufacturing templates with the same
 * model code the app uses (src/lib/svg) and reports only what is in the files:
 * element ids, geometry, text, layer structure, registration marks, and how
 * design keys correspond to template slots.
 *
 * Read-only for the SVGs. Writes:
 *   docs/recon/svg-audit.md   the report (also printed)
 *   src/lib/slot-map.json     design key id → { sheet, slotId }
 *
 *   pnpm audit:svg
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DOMParser, Element as XmlElement } from '@xmldom/xmldom'
import { parseStyles, styleOf, type ClassStyles } from '../src/lib/svg/css'
import {
  buildDesignModel, iconParts, type DesignKey, type DesignLegend, type DesignModel,
} from '../src/lib/svg/design-model'
import {
  applyPoint, Bounds, centreOf, contains, elementBox, grow, numbers, parseTransform, type Box,
} from '../src/lib/svg/geometry'
import { assignSlots, keyClass, slotClass, type SlotAssignment } from '../src/lib/svg/slot-assignment'
import {
  buildTemplateModel, SHEETS, type SheetId, type TemplateModel, type TemplateSlot,
} from '../src/lib/svg/template-model'
import { descendants, findById, leaves, textContent, type SvgNode } from '../src/lib/svg/tree'

const ROOT = resolve(import.meta.dirname, '..')
const REPORT_FILE = resolve(ROOT, 'docs/recon/svg-audit.md')
const SLOT_MAP_FILE = resolve(ROOT, 'src/lib/slot-map.json')

// ─── Parsing (xmldom → the app's plain tree) ────────────────────────────

function toNode(el: XmlElement): SvgNode {
  const attrs: Record<string, string> = {}
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes.item(i)
    if (attr) attrs[attr.name] = attr.value
  }
  const children: SvgNode[] = []
  let text = ''
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes.item(i)
    if (!child) continue
    if (child instanceof XmlElement) children.push(toNode(child))
    else if (child.nodeType === 3 || child.nodeType === 4) text += child.nodeValue ?? ''
  }
  return { tag: el.tagName, attrs, children, text }
}

function loadSvg(file: string): SvgNode {
  const source = readFileSync(resolve(ROOT, 'public', file), 'utf8')
  const root = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement
  if (!root || root.tagName !== 'svg') throw new Error(`${file}: root element is not <svg>`)
  return toNode(root)
}

// ─── Small helpers ──────────────────────────────────────────────────────

const f = (n: number): string => String(Math.round(n * 100) / 100)
const boxText = (b: Box): string => `${f(b.x)}, ${f(b.y)}, ${f(b.w)} × ${f(b.h)}`
const md = (s: string): string => s.replace(/([\\|`*_<>[\]~])/g, '\\$1')
const num = (node: SvgNode, name: string): number => Number(node.attrs[name] ?? 0)

function tally<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
  return counts
}

function tallyText(counts: Map<string, number>): string {
  return [...counts].map(([k, n]) => `${n} × ${k}`).join(', ') || 'none'
}

function range(values: number[]): string {
  if (values.length === 0) return '—'
  const lo = Math.min(...values), hi = Math.max(...values)
  return lo === hi ? f(lo) : `${f(lo)}–${f(hi)}`
}

function table(header: string[], rows: string[][]): string[] {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map(r => `| ${r.join(' | ')} |`),
  ]
}

function structureRows(root: SvgNode): string[][] {
  const rows: string[][] = []
  for (const child of root.children) {
    if (child.tag === 'defs') continue
    const inside = descendants(child)
    const counted = inside.filter(node => node.tag === 'text' || (node.children.length === 0 && node.tag !== 'tspan'))
    rows.push([
      child.tag,
      child.attrs.id ?? '(none)',
      child.attrs['data-name'] ?? '',
      tallyText(tally(counted, node => `${node.tag}${node.attrs.class ? '.' + node.attrs.class : ''}`)),
      String(inside.filter(node => node.tag === 'g').length),
    ])
  }
  return rows
}

function idList(root: SvgNode): string {
  const withId = descendants(root).filter(node => node.attrs.id !== undefined)
  return withId.map(node => `\`${node.attrs.id}\` (${node.tag})`).join(', ') || 'none'
}

function styleSummary(styles: ClassStyles): string {
  return [...styles]
    .map(([name, decls]) => `\`${name}\` { ${Object.entries(decls).map(([k, v]) => `${k}: ${v}`).join('; ')} }`)
    .join(' · ')
}

/** Plain names for the fill values found in the three files (for readability only). */
const COLOUR_NAMES: Record<string, string | undefined> = {
  '#fff': 'white', '#d92830': 'red', '#1f7cca': 'blue', '#fdc32c': 'yellow',
  '#f4ddc9': 'light', '#ac766a': 'mid', '#71564e': 'dark',
}
const colourName = (fill: string): string => COLOUR_NAMES[fill] ?? fill

const legendsOf = (design: DesignModel, key: DesignKey): DesignLegend[] =>
  key.legendIds.flatMap(id => {
    const legend = design.legendById.get(id)
    return legend ? [legend] : []
  })

// ─── 1. Design preview ──────────────────────────────────────────────────

function auditDesign(root: SvgNode, design: DesignModel): string[] {
  const styles = parseStyles(root)
  const lines: string[] = []
  const { keys, legends } = design
  const rowNumbers = [...new Set(keys.map(k => k.row))].sort((a, b) => a - b)
  const icons = keys.flatMap(k => k.icons)

  lines.push('## 1. Design preview: `public/FullPreview.svg`', '')
  lines.push(`- viewBox: \`${design.viewBox}\``)
  lines.push(`- Elements with an \`id\`: ${idList(root)}`)
  lines.push('', ...table(['Top-level', 'id', 'data-name', 'Leaf elements (tag.class)', 'Nested groups'], structureRows(root)), '')

  lines.push('### 1.1 Key shapes', '')
  lines.push(`- \`#Make_your_own_previews\` holds **${keys.length} \`<path>\` key shapes** and ${design.keyGroupExtras.length} other child(ren): ${tallyText(tally(design.keyGroupExtras, node => `${node.tag}${node.attrs.id ? '#' + node.attrs.id : ''}`))}.`)
  lines.push('- **None of the key shapes has an `id`.** The app and this audit give each one the id `key-r<row>c<column>`: its physical row (top to bottom) and its position in that row (left to right). The id is derived from geometry by `src/lib/svg/design-model.ts`; it is not in the file.')
  lines.push(`- Fill classes: ${tallyText(tally(keys, k => `\`${k.className}\` (${k.fill})`))}.`)
  lines.push(`- Key tops cluster into **${rowNumbers.length} physical rows** (top y within 10 units): ${rowNumbers.map(r => {
    const rowKeys = keys.filter(k => k.row === r)
    return `row ${r}: y≈${f(Math.min(...rowKeys.map(k => k.box.y)))}, ${rowKeys.length} keys`
  }).join('; ')}.`)
  lines.push(`- Most common key size: ${f(design.unit.width)} × ${f(design.unit.height)}. Most common step between adjacent keys of that size: ${f(design.unit.stepX)} horizontally, ${f(design.unit.stepY)} between row tops.`)
  lines.push('- "Units" below are **derived**, not stored: `(size + gap) / step`, with gap = step − most common size, rounded to the nearest quarter unit.')
  lines.push(`- Derived sizes (w × h units): ${tallyText(tally([...keys].sort((a, b) => a.wUnits - b.wUnits || a.hUnits - b.hUnits), k => `${k.wUnits} × ${k.hUnits}`))}.`)
  lines.push('')

  lines.push('### 1.2 Legends and icons', '')
  lines.push(`- **${legends.length} \`<text>\` elements**, all live text (not outlined). ${legends.filter(l => l.text.trim() === '').length} are empty.`)
  lines.push('- **None has an `id`.** The app gives each one `svg-text-N`, where N is the element\'s position among all `<text>` elements. Per-legend overrides are keyed by these ids.')
  lines.push(`- Font classes: ${tallyText(tally(legends, l => `\`${l.className}\` (${l.fontSize ?? '?'}px)`))}. Font family in the file: \`${styles.get('cls-8')?.['font-family'] ?? '(not found)'}\`.`)
  lines.push(`- A legend belongs to the key shape whose box contains the text's anchor point. Assigned: ${legends.filter(l => l.keyId).length}; outside every key: ${design.strayLegendIds.length}.`)
  lines.push(`- **${icons.length + design.strayIcons.length} icon artworks** (non-text children of \`#Layer_4\`), all outlined paths/rects. Assigned to a key by box centre: ${icons.length}; unassigned: ${design.strayIcons.length}.`)
  const blank = keys.filter(k => k.legendIds.length === 0 && k.icons.length === 0)
  lines.push(`- Keys with exactly one legend: ${keys.filter(k => k.legendIds.length === 1 && k.icons.length === 0).length}; with several legends: ${keys.filter(k => k.legendIds.length > 1).length}; icon only: ${keys.filter(k => k.legendIds.length === 0 && k.icons.length > 0).length}; legend and icon: ${keys.filter(k => k.legendIds.length > 0 && k.icons.length > 0).length}; blank: ${blank.length} (${blank.map(k => k.id).join(', ') || 'none'}).`)
  lines.push('')

  lines.push('### 1.3 Row classification', '')
  lines.push('`classifyRow()` in `src/app/types.ts` maps a y-coordinate to a row group. A **key** is classified by the centre of its first unit; a **legend** by the y of its `translate()`, as the editor has always done.', '')
  lines.push(...table(['Physical row', 'Top y', 'Keys', 'Row group of the keys', 'Legends', 'Row group of those legends', 'Keys without a legend'], rowNumbers.map(r => {
    const rowKeys = keys.filter(k => k.row === r)
    const rowLegends = rowKeys.flatMap(k => legendsOf(design, k))
    return [
      String(r), f(Math.min(...rowKeys.map(k => k.box.y))), String(rowKeys.length),
      tallyText(tally(rowKeys, k => k.rowGroup.name)),
      String(rowLegends.length),
      tallyText(tally(rowLegends, l => l.rowGroup?.name ?? '(no translate)')),
      String(rowKeys.filter(k => k.legendIds.length === 0).length),
    ]
  })), '')
  const disagreeing = legends.filter(l => {
    const key = l.keyId ? design.keyById.get(l.keyId) : undefined
    return key !== undefined && l.rowGroup?.id !== key.rowGroup.id
  })
  lines.push(`Legends whose own row group differs from their key's: ${disagreeing.length === 0 ? 'none.' : disagreeing.map(l => `\`${l.id}\` "${md(l.text)}" (legend: ${l.rowGroup?.name ?? 'none'}; key \`${l.keyId}\`: ${l.keyId ? design.keyById.get(l.keyId)?.rowGroup.name : ''})`).join('; ') + '. The key\'s row group is the one used for layers and for slot matching.'}`, '')

  lines.push('### 1.4 All key shapes', '')
  lines.push(...table(['Key id', 'Doc #', 'Box (x, y, w × h)', 'Units w × h', 'Class / fill', 'Legends (id)', 'Icons', 'Row group'], keys.map(key => [
    `\`${key.id}\``, String(key.docIndex), boxText(key.box),
    `${key.wUnits} × ${key.hUnits}`,
    `${key.className} ${key.fill}`,
    legendsOf(design, key).map(l => `${md(l.text)} (\`${l.id}\`)`).join('<br>') || '—',
    key.icons.length === 0 ? '—' : key.icons.map(icon => `${iconParts(icon)} part${iconParts(icon) === 1 ? '' : 's'}`).join(', '),
    key.rowGroup.id,
  ])), '')

  if (design.strayLegendIds.length > 0) {
    lines.push(`Legends outside every key shape: ${design.strayLegendIds.map(id => `\`${id}\``).join(', ')}.`, '')
  }
  if (design.strayIcons.length > 0) {
    lines.push('Icons outside every key shape:', '', ...table(['Tag', 'Box'], design.strayIcons.map(icon => [icon.node.tag, boxText(icon.box)])), '')
  }
  return lines
}

// ─── 2–3. Templates ─────────────────────────────────────────────────────

interface SlotStats {
  gridCount: number
  gridBounds: Bounds
  frameBoxes: Box[]
  tickCount: number
  texts: string[]
  labelCount: number
  labelBounds: Bounds
}

interface Segment { box: Box; ends: [number, number][] }

/** Single-linkage clusters of line work whose points lie within `gap`. */
function clusterSegments(segments: Segment[], gap: number): Segment[][] {
  const parent = segments.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const near = segments[i].ends.some(a => segments[j].ends.some(b => Math.hypot(a[0] - b[0], a[1] - b[1]) <= gap))
      if (near) parent[find(i)] = find(j)
    }
  }
  const groups = new Map<number, Segment[]>()
  segments.forEach((s, i) => {
    const rootIndex = find(i)
    groups.set(rootIndex, [...(groups.get(rootIndex) ?? []), s])
  })
  return [...groups.values()]
}

function segmentOf(node: SvgNode, box: Box): Segment {
  const pts = node.tag === 'line'
    ? [num(node, 'x1'), num(node, 'y1'), num(node, 'x2'), num(node, 'y2')]
    : numbers(node.attrs.points ?? '')
  const ends: [number, number][] = []
  for (let i = 0; i + 1 < pts.length; i += 2) ends.push([pts[i], pts[i + 1]])
  return { box, ends }
}

function auditTemplate(section: number, root: SvgNode, model: TemplateModel): string[] {
  const sheet = model.sheet
  const config = SHEETS[sheet]
  const styles = parseStyles(root)
  const lines: string[] = []
  const viewBox = numbers(model.viewBox)
  const { slots } = model

  lines.push(`## ${section}. Template: \`public/${config.file}\``, '')
  lines.push(`- viewBox: \`${model.viewBox}\``)
  lines.push(`- Elements with an \`id\`: ${idList(root)}`)
  lines.push('', ...table(['Top-level', 'id', 'data-name', 'Leaf elements (tag.class)', 'Nested groups'], structureRows(root)), '')
  lines.push(`Class styles: ${styleSummary(styles)}`, '')

  const stats = new Map<string, SlotStats>(slots.map(slot => [slot.id, {
    gridCount: 0, gridBounds: new Bounds(), frameBoxes: [], tickCount: 0, texts: [], labelCount: 0, labelBounds: new Bounds(),
  }]))
  const statsOf = (slot: TemplateSlot): SlotStats => {
    const s = stats.get(slot.id)
    if (!s) throw new Error(`No stats for ${slot.id}`)
    return s
  }
  const outer = (slot: TemplateSlot): Box => grow(slot.box, slot.strokeWidth / 2)
  const slotAt = (x: number, y: number): TemplateSlot | undefined => slots.find(s => contains(outer(s), x, y))

  // Grid layer, split by position:
  // 1. inside a slot rect (grown by GRID_MARGIN)        → that slot's guide grid
  // 2. below a slot rect, within its horizontal extent  → that slot's label
  // 3. anything else                                    → reported separately
  const GRID_MARGIN = 4
  const LABEL_REACH = 22
  const gridGroup = findById(root, config.grid)
  if (!gridGroup) throw new Error(`${config.file}: group #${config.grid} not found`)
  const gridNodes = leaves(gridGroup)
  const otherSegments: Segment[] = []
  for (const node of gridNodes) {
    const box = elementBox(node)
    if (!box) continue
    const c = centreOf(box)
    const inside = slots.find(s => contains(grow(s.box, GRID_MARGIN), c.x, c.y))
    if (inside) {
      statsOf(inside).gridCount++
      statsOf(inside).gridBounds.addBox(box)
      continue
    }
    const below = slots
      .filter(s => {
        const o = outer(s)
        const bottom = s.box.y + s.box.h
        return c.x >= o.x && c.x <= o.x + o.w && c.y > bottom + GRID_MARGIN && c.y <= bottom + s.strokeWidth / 2 + LABEL_REACH
      })
      .sort((a, b) => a.box.y + a.box.h - (b.box.y + b.box.h))
      .pop()
    if (below) {
      statsOf(below).labelCount++
      statsOf(below).labelBounds.addBox(box)
      continue
    }
    otherSegments.push(segmentOf(node, box))
  }
  const otherClusters = clusterSegments(otherSegments, 3).map(group => {
    const b = new Bounds()
    for (const s of group) b.addBox(s.box)
    return { box: b.box(), count: group.length }
  }).sort((a, b) => b.count - a.count)

  // Remaining top-level groups (frames, tick marks, sample text)
  const knownGroups = new Set([model.holesGroup, model.colorsGroup, gridGroup])
  const extraGroups = model.groups.filter(g => !knownGroups.has(g))
  const extraNodes = extraGroups.flatMap(g => leaves(g)).filter(node => node.tag !== 'tspan')
  let extraOutside = 0
  for (const node of extraNodes) {
    const box = elementBox(node)
    if (!box) continue
    const c = centreOf(box)
    const hit = slotAt(c.x, c.y)
    if (!hit) { extraOutside++; continue }
    if (node.tag === 'path') statsOf(hit).frameBoxes.push(box)
    else statsOf(hit).tickCount++
  }

  // Live text
  const textNodes = descendants(root).filter(node => node.tag === 'text')
  const textRows = textNodes.map(node => {
    const [x, y] = applyPoint(parseTransform(node.attrs.transform), 0, 0)
    const hit = slotAt(x, y)
    const content = textContent(node)
    if (hit) statsOf(hit).texts.push(content)
    return [md(content), `${f(x)}, ${f(y)}`, node.attrs.class ?? '', styleOf(styles, node, 'font-family') ?? '', styleOf(styles, node, 'font-size') ?? '', hit?.id ?? '(none)']
  })

  // Label check: slots given the same transcribed label must have label line work of the same extent.
  const labelGroups = new Map<string, TemplateSlot[]>()
  for (const slot of slots) labelGroups.set(slot.label, [...(labelGroups.get(slot.label) ?? []), slot])
  const labelChecks = [...labelGroups].map(([name, group]) => {
    const boxes = group.filter(s => statsOf(s).labelCount > 0).map(s => statsOf(s).labelBounds.box())
    const widths = boxes.map(b => b.w), heights = boxes.map(b => b.h)
    const consistent = boxes.length === group.length
      && Math.max(...widths) - Math.min(...widths) <= 1.5
      && Math.max(...heights) - Math.min(...heights) <= 1.5
    return { name, group, widths, heights, consistent }
  })
  const failed = labelChecks.filter(c => !c.consistent)
  if (failed.length > 0) {
    throw new Error(`${config.file}: SLOT_LABELS does not fit the file for: ${failed.map(c => c.name).join(', ')}`)
  }

  const nonRect = model.colorsGroup.children.filter(node => node.tag !== 'rect')
  const bandCount = Math.max(...slots.map(s => s.band))
  const hasFrames = slots.some(s => statsOf(s).frameBoxes.length > 0)

  lines.push(`### ${section}.1 Slots`, '')
  lines.push(`- \`#${config.colors}\` holds **${slots.length} \`<rect>\` slots**${nonRect.length ? ` and ${nonRect.length} non-rect child(ren) (listed below)` : ''}.`)
  lines.push(`- **No slot has an \`id\` or a \`data-name\`.** The app and this audit give each one the id \`${sheet}:b<band>c<column>\` from its position (bands = rect centres within 20 units vertically, then left to right). The id is derived by \`src/lib/svg/template-model.ts\`; it is not in the file.`)
  lines.push(`- Slot classes: ${tallyText(tally(slots, s => `\`${s.className}\` (fill ${s.fill}, stroke-width ${s.strokeWidth})`))}.`)
  lines.push(`- Distinct rect sizes (w × h): ${tallyText(tally([...slots].sort((a, b) => a.box.w - b.box.w), s => `${f(s.box.w)} × ${f(s.box.h)}`))}.`)
  lines.push(`- ${bandCount} bands: ${Array.from({ length: bandCount }, (_, b) => `b${b + 1}: ${slots.filter(s => s.band === b + 1).length}`).join(', ')}.`)
  const gridInside = slots.reduce((n, s) => n + statsOf(s).gridCount, 0)
  const gridLabel = slots.reduce((n, s) => n + statsOf(s).labelCount, 0)
  lines.push(`- \`#${config.grid}\` holds ${gridNodes.length} elements (${tallyText(tally(gridNodes, node => node.tag))}), which the audit splits by position: **${gridInside} guide-grid elements** inside a slot rect (grown by ${GRID_MARGIN}); **${gridLabel} label strokes** directly below a slot; ${otherSegments.length} elsewhere (section ${section}.2).`)
  lines.push(`- Slots with a label below them: ${slots.filter(s => statsOf(s).labelCount > 0).length} of ${slots.length}. Labels are **stroked line work, not text**, so code cannot read them. They were transcribed by eye from a render (\`SLOT_LABELS\` in \`src/lib/svg/template-model.ts\`) into ${labelGroups.size} distinct labels. This audit fails if slots given the same label do not have label line work of the same extent.`)
  if (extraGroups.length > 0) lines.push(`- Other groups (${extraGroups.map(g => `\`#${g.attrs.id}\``).join(', ')}): ${tallyText(tally(extraNodes, node => `${node.tag}.${node.attrs.class ?? ''}`))}; outside every slot: ${extraOutside}. Each path is a thin rectangular frame inside a slot; the lines are short tick marks around it.`)
  lines.push('')

  const header = ['Slot id', 'Doc #', 'Rect (x, y, w × h)', 'Class', 'Fill', 'Stroke w', 'Grid elements', 'Grid extent (w × h)']
  if (hasFrames) header.push('Frame (w × h)', 'Ticks')
  header.push('Text', 'Label strokes / extent', 'Label (read by eye)')
  lines.push(...table(header, slots.map(slot => {
    const s = statsOf(slot)
    const row = [
      `\`${slot.id}\``, String(slot.docIndex), boxText(slot.box), slot.className, slot.fill, f(slot.strokeWidth),
      String(s.gridCount),
      s.gridBounds.empty ? '—' : `${f(s.gridBounds.box().w)} × ${f(s.gridBounds.box().h)}`,
    ]
    if (hasFrames) row.push(s.frameBoxes.map(b => `${f(b.w)} × ${f(b.h)}`).join(', ') || '—', String(s.tickCount))
    row.push(
      s.texts.map(md).join(', ') || '—',
      s.labelCount === 0 ? '—' : `${s.labelCount} / ${f(s.labelBounds.box().w)} × ${f(s.labelBounds.box().h)}`,
      slot.label,
    )
    return row
  })), '')

  lines.push('Label check. "Label" is the by-eye transcription; the other columns are measured from the file. "Same extent" is yes when every slot with that label has label line work whose width and height agree within 1.5 units.', '')
  lines.push(...table(['Label (read by eye)', 'Slots', 'Label extent w', 'Label extent h', 'Strokes', 'Same extent', 'Rect sizes', 'Fills'], labelChecks.map(c => [
    c.name, String(c.group.length), range(c.widths), range(c.heights),
    range(c.group.map(s => statsOf(s).labelCount)),
    c.consistent ? 'yes' : '**no**',
    tallyText(tally(c.group, s => `${f(s.box.w)} × ${f(s.box.h)}`)),
    tallyText(tally(c.group, s => s.fill)),
  ])), '')

  if (nonRect.length > 0) {
    lines.push(`Non-rect children of \`#${config.colors}\` (not slots):`, '')
    lines.push(...table(['Tag', 'Class', 'Fill', 'Box (x, y, w × h)'], nonRect.map(node => {
      const box = elementBox(node)
      return [node.tag, node.attrs.class ?? '', styleOf(styles, node, 'fill') ?? '', box ? boxText(box) : '—']
    })), '')
  }

  lines.push(`### ${section}.2 Text and other line work`, '')
  if (textRows.length === 0) lines.push('No `<text>` elements. Nothing in this file is live text.', '')
  else lines.push(`${textRows.length} live \`<text>\` element(s):`, '', ...table(['Content', 'Anchor', 'Class', 'Font family', 'Font size', 'Inside slot'], textRows), '')
  lines.push(`Grid-layer elements that are neither inside a slot nor a label below one: ${otherSegments.length}, forming ${otherClusters.length} connected group(s) (points within 3 units):`, '')
  lines.push(...table(['Elements', 'Box (x, y, w × h)'], otherClusters.map(c => [String(c.count), boxText(c.box)])), '')

  // Registration marks
  const holeNodes = leaves(model.holesGroup)
  const holeSegments = holeNodes.flatMap(node => {
    const box = elementBox(node)
    return box && node.tag === 'line' ? [segmentOf(node, box)] : []
  })
  const marks = clusterSegments(holeSegments, 3).map(group => {
    const b = new Bounds()
    for (const s of group) b.addBox(s.box)
    return { box: b.box(), count: group.length }
  }).sort((a, b) => Math.round(a.box.y / 50) - Math.round(b.box.y / 50) || a.box.x - b.box.x)

  lines.push(`### ${section}.3 Registration marks`, '')
  lines.push(`- \`#${config.holes}\` contains ${holeNodes.length} elements: ${tallyText(tally(holeNodes, node => `${node.tag}.${node.attrs.class ?? ''}`))}. Stroke: ${styleOf(styles, holeNodes[0], 'stroke') ?? '(none)'}, width ${styleOf(styles, holeNodes[0], 'stroke-width') ?? '(default)'}.`)
  lines.push(`- They are **short \`<line>\` segments that approximate circles**, not \`<circle>\` elements. Ring-sized groups at the same positions in the "other line work" table of section ${section}.2 are further rings drawn in the grid layer. Grouping segments whose endpoints are within 3 units gives **${marks.length} marks**:`, '')
  lines.push(...table(['#', 'Centre (x, y)', 'Extent (w × h)', 'Segments', 'Position in viewBox'], marks.map((m, i) => {
    const c = centreOf(m.box)
    const horizontal = c.x < viewBox[2] / 3 ? 'left' : c.x > (2 * viewBox[2]) / 3 ? 'right' : 'centre'
    const vertical = c.y < viewBox[3] / 3 ? 'top' : c.y > (2 * viewBox[3]) / 3 ? 'bottom' : 'middle'
    return [String(i + 1), `${f(c.x)}, ${f(c.y)}`, `${f(m.box.w)} × ${f(m.box.h)}`, String(m.count), `${vertical} ${horizontal}`]
  })), '')

  return lines
}

// ─── 4. UI icon ─────────────────────────────────────────────────────────

function auditAngle(section: number): string[] {
  const root = loadSvg('Angle.svg')
  const all = descendants(root)
  return [
    `## ${section}. \`public/Angle.svg\``, '',
    `- viewBox \`${root.attrs.viewBox}\`, ${all.length} element(s): ${tallyText(tally(all, node => node.tag))}. Elements with an \`id\`: ${idList(root)}. No text, no classes.`,
    '- It is used only as the angle icon in the right panel (`RightBar.tsx`). It contains no keys, slots or registration marks.', '',
  ]
}

// ─── 5. Design ↔ template correspondence ────────────────────────────────

function auditMatching(section: number, design: DesignModel, templates: TemplateModel[], assignment: SlotAssignment): string[] {
  const lines: string[] = []
  const allSlots = templates.flatMap(t => t.slots)
  const slotById = new Map(allSlots.map(s => [s.id, s]))

  lines.push(`## ${section}. Do design keys correspond to template slots?`, '')

  lines.push(`### ${section}.1 By id`, '')
  lines.push(`- Design key shapes with an id in the file: 0 of ${design.keys.length}. Design legends with an id in the file: 0 of ${design.legends.length}.`)
  lines.push(`- Template slots with an id in the file: 0 of ${allSlots.length}.`)
  lines.push('- **Exact id match: not possible for any key.** There are no ids on either side.', '')

  lines.push(`### ${section}.2 By row and width`, '')
  lines.push('Each design key gets a class from two derived values: the profile row of its row group (R1…R4) and its width in units. Each slot gets a class from its transcribed label, with `R4-2.0` written as `R4-2`. The two tall (1 × 2) keys have no row-and-width label on the sheets; by project decision they take the two named slots, "ADD" for the one that starts in the R3 row and "Enter" for the one that starts in the R1 shift row (`src/lib/svg/slot-assignment.ts`).', '')

  const classes = new Map<string, { keys: DesignKey[]; slots: TemplateSlot[] }>()
  const entry = (name: string) => {
    let e = classes.get(name)
    if (!e) { e = { keys: [], slots: [] }; classes.set(name, e) }
    return e
  }
  for (const key of design.keys) entry(keyClass(key)).keys.push(key)
  for (const slot of allSlots) entry(slotClass(slot)).slots.push(slot)
  const ordered = [...classes].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))

  lines.push(...table(['Class', 'Design keys', 'Template slots', 'Slots on sheet', 'Slots minus keys', 'Design keys in this class (if not plain 1u)'], ordered.map(([name, e]) => [
    name, String(e.keys.length), String(e.slots.length),
    tallyText(tally(e.slots, s => s.sheet)),
    String(e.slots.length - e.keys.length),
    /^R[1-4]$/.test(name) ? '' : e.keys.map(k => `${md(k.name)} (\`${k.id}\`)`).join(', '),
  ])), '')
  const sheetOfLabel = (label: string): SheetId | null => (/^R[12]/.test(label) ? 'R1-R2' : /^R[34]/.test(label) ? 'R3-R4' : null)
  lines.push(`- Design keys with a slot of their class: **${Object.keys(assignment.map).length} of ${design.keys.length}**.`)
  lines.push(`- Every slot labelled R1 or R2 is on the R1-R2 sheet and every slot labelled R3 or R4 is on the R3-R4 sheet: ${allSlots.every(s => sheetOfLabel(s.label) === null || sheetOfLabel(s.label) === s.sheet) ? 'yes' : '**no**'}.`)
  lines.push('')

  lines.push(`### ${section}.3 Order inside a class`, '')
  lines.push('Row and width only narrow a key down to a class. Inside a class with several slots, nothing in the files says which key goes in which slot. The slot map pairs them in reading order (keys: physical row, then left to right; slots: band, then left to right). The lists below show both sequences with their fill, as evidence for that rule. The sheets shade some slots darker; the counts below show how often that shading agrees with the key colours when paired in reading order. Agreement is high but not total (the files do not say what the shading means), so the order inside a class remains a project decision.', '')
  for (const [name, e] of ordered) {
    if (e.keys.length < 2 || e.slots.length < 2) continue
    lines.push(`**${name}**: ${e.keys.length} keys, ${e.slots.length} slots`, '')
    lines.push(`- Keys: ${e.keys.map(k => `${md(k.name)} · ${colourName(k.fill)}`).join(', ')}`)
    lines.push(`- Slots: ${e.slots.map(s => `${s.id.split(':')[1]} · ${colourName(s.fill)}`).join(', ')}`)
    const pairs = Math.min(e.keys.length, e.slots.length)
    let agree = 0
    for (let i = 0; i < pairs; i++) {
      if ((colourName(e.keys[i].fill) === 'white') === (colourName(e.slots[i].fill) === 'light')) agree++
    }
    lines.push(`- Pairing the two lists position by position, a white key meets a light slot and a coloured key meets a mid or dark slot in **${agree} of ${pairs}** pairs.`, '')
  }

  lines.push(`### ${section}.4 Generated slot map`, '')
  lines.push(`\`src/lib/slot-map.json\` is written by this script from the rules above: ${Object.keys(assignment.map).length} keys mapped.`, '')
  lines.push(`Design keys without a slot: ${assignment.unmappedKeys.length === 0 ? '**none**.' : ''}`, '')
  if (assignment.unmappedKeys.length > 0) {
    lines.push(...table(['Key id', 'Key', 'Class'], assignment.unmappedKeys.map(u => [`\`${u.keyId}\``, md(design.keyById.get(u.keyId)?.name ?? ''), u.keyClass])), '')
  }
  lines.push(`Slots no key uses (${assignment.unusedSlots.length}). In a class with spare slots, the last slots in reading order stay empty; which ones stay empty is a project decision, not something the files state:`, '')
  lines.push(...table(['Slot id', 'Label', 'Class', 'Rect size', 'Fill'], assignment.unusedSlots.map(u => {
    const slot = slotById.get(u.slotId)
    return [`\`${u.slotId}\``, slot?.label ?? '', u.slotClass, slot ? `${f(slot.box.w)} × ${f(slot.box.h)}` : '', slot ? colourName(slot.fill) : '']
  })), '')
  lines.push('The R1-R2 sheet also has one unlabelled outline with no slot rect (the non-rect child in section 2.1); nothing is mapped to it.', '')

  lines.push('Full map:', '')
  lines.push(...table(['Key id', 'Key', 'Class', 'Slot id', 'Slot label'], design.keys.map(key => {
    const ref = assignment.map[key.id]
    return [`\`${key.id}\``, md(key.name), keyClass(key), ref ? `\`${ref.slotId}\`` : '—', ref ? slotById.get(ref.slotId)?.label ?? '' : '—']
  })), '')
  return lines
}

// ─── Main ───────────────────────────────────────────────────────────────

function main(): void {
  const designRoot = loadSvg('FullPreview.svg')
  const design = buildDesignModel(designRoot)
  const r12Root = loadSvg(SHEETS['R1-R2'].file)
  const r34Root = loadSvg(SHEETS['R3-R4'].file)
  const r12 = buildTemplateModel(r12Root, 'R1-R2')
  const r34 = buildTemplateModel(r34Root, 'R3-R4')
  const assignment = assignSlots(design, [r12, r34])

  const report = [
    '# SVG audit',
    '',
    'Generated by `pnpm audit:svg` (`scripts/audit-svgs.ts`). Do not edit by hand; re-run the script.',
    '',
    'Everything here is read from the files with the same model code the app uses (`src/lib/svg`). Values that are derived (units, row bands, generated ids) or transcribed by a person (slot labels) are marked as such. Boxes are geometry only, in each file\'s own viewBox units, and do not include stroke.',
    '',
    ...auditDesign(designRoot, design),
    ...auditTemplate(2, r12Root, r12),
    ...auditTemplate(3, r34Root, r34),
    ...auditAngle(4),
    ...auditMatching(5, design, [r12, r34], assignment),
  ].join('\n') + '\n'

  mkdirSync(dirname(REPORT_FILE), { recursive: true })
  writeFileSync(REPORT_FILE, report)
  writeFileSync(SLOT_MAP_FILE, JSON.stringify(assignment.map, null, 2) + '\n')
  console.log(report)
  console.log(`Report written to ${REPORT_FILE}`)
  console.log(`Slot map written to ${SLOT_MAP_FILE} (${Object.keys(assignment.map).length} keys)`)
}

main()
