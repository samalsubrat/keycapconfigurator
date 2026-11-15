/**
 * SVG audit for the keycap configurator.
 *
 * Parses the design preview and the manufacturing templates and reports only
 * what is present in the files: element ids, geometry, text, layer structure
 * and how (or whether) design keys correspond to template slots.
 *
 * Read-only for the SVGs. Writes docs/recon/svg-audit.md and prints it.
 *
 *   pnpm audit:svg
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DOMParser, Element as XmlElement } from '@xmldom/xmldom'
import { classifyRow, parseTranslateY } from '../src/app/types.ts'

const ROOT = resolve(import.meta.dirname, '..')
const OUT_FILE = resolve(ROOT, 'docs/recon/svg-audit.md')

// ─── Plain element tree ─────────────────────────────────────────────────

interface El {
  tag: string
  attrs: Record<string, string>
  children: El[]
  /** Text nodes directly inside this element, concatenated. */
  ownText: string
}

function toEl(node: XmlElement): El {
  const attrs: Record<string, string> = {}
  for (let i = 0; i < node.attributes.length; i++) {
    const attr = node.attributes.item(i)
    if (attr) attrs[attr.name] = attr.value
  }
  const children: El[] = []
  let ownText = ''
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes.item(i)
    if (!child) continue
    if (child instanceof XmlElement) children.push(toEl(child))
    else if (child.nodeType === 3 || child.nodeType === 4) ownText += child.nodeValue ?? ''
  }
  return { tag: node.tagName, attrs, children, ownText }
}

function loadSvg(file: string): { root: El; source: string } {
  const source = readFileSync(resolve(ROOT, 'public', file), 'utf8')
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const rootNode = doc.documentElement
  if (!rootNode || rootNode.tagName !== 'svg') throw new Error(`${file}: root element is not <svg>`)
  return { root: toEl(rootNode), source }
}

function descendants(el: El): El[] {
  const out: El[] = []
  const visit = (node: El) => {
    for (const child of node.children) {
      out.push(child)
      visit(child)
    }
  }
  visit(el)
  return out
}

function findById(root: El, id: string): El | undefined {
  return descendants(root).find(el => el.attrs.id === id)
}

/** Same rule as getTextContent() in src/app/types.ts, on the plain tree. */
function textContent(el: El): string {
  const spans = descendants(el).filter(d => d.tag === 'tspan')
  if (spans.length > 0) return spans.map(s => s.ownText).join('')
  return el.ownText.trim()
}

// ─── Geometry ───────────────────────────────────────────────────────────

/** SVG affine matrix [a b c d e f]. */
type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

interface Box { x: number; y: number; w: number; h: number }

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

function numbers(s: string): number[] {
  return (s.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
}

function parseTransform(value: string | undefined): Matrix {
  if (!value) return IDENTITY
  let result = IDENTITY
  for (const [, name, args] of value.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const n = numbers(args)
    let m: Matrix
    if (name === 'translate') m = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]
    else if (name === 'scale') m = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
    else if (name === 'matrix' && n.length === 6) m = [n[0], n[1], n[2], n[3], n[4], n[5]]
    else throw new Error(`Unsupported transform: ${value}`)
    result = multiply(result, m)
  }
  return result
}

function applyPoint(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

class Bounds {
  minX = Infinity
  minY = Infinity
  maxX = -Infinity
  maxY = -Infinity
  add(x: number, y: number): void {
    if (x < this.minX) this.minX = x
    if (x > this.maxX) this.maxX = x
    if (y < this.minY) this.minY = y
    if (y > this.maxY) this.maxY = y
  }
  addBox(b: Box): void {
    this.add(b.x, b.y)
    this.add(b.x + b.w, b.y + b.h)
  }
  get empty(): boolean { return this.minX === Infinity }
  box(): Box {
    if (this.empty) throw new Error('Empty bounds')
    return { x: this.minX, y: this.minY, w: this.maxX - this.minX, h: this.maxY - this.minY }
  }
}

function transformBox(m: Matrix, b: Box): Box {
  const out = new Bounds()
  for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) {
    out.add(...applyPoint(m, x, y))
  }
  return out.box()
}

/** Parameter values in (0,1) where a cubic Bézier coordinate has an extremum. */
function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3
  const b = 2 * (p0 - 2 * p1 + p2)
  const c = p1 - p0
  const ts: number[] = []
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) ts.push(-c / b)
  } else {
    const disc = b * b - 4 * a * c
    if (disc >= 0) {
      const root = Math.sqrt(disc)
      ts.push((-b + root) / (2 * a), (-b - root) / (2 * a))
    }
  }
  return ts.filter(t => t > 0 && t < 1)
}

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
}

/** Exact bounding box of path data. Throws on commands it does not handle. */
function pathBox(d: string): Box {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []
  const bounds = new Bounds()
  let i = 0
  let cx = 0, cy = 0, startX = 0, startY = 0
  let lastCtrlX: number | null = null, lastCtrlY: number | null = null
  let cmd = ''
  const next = (): number => {
    const token = tokens[i++]
    if (token === undefined || /^[a-zA-Z]$/.test(token)) throw new Error(`Malformed path data near token ${i}: ${d.slice(0, 60)}`)
    return Number(token)
  }
  const cubicTo = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => {
    for (const t of cubicExtrema(cx, x1, x2, x)) bounds.add(cubicAt(cx, x1, x2, x, t), cy)
    for (const t of cubicExtrema(cy, y1, y2, y)) bounds.add(cx, cubicAt(cy, y1, y2, y, t))
    // The two loops above add x- and y-extrema with a placeholder for the other
    // axis taken from the start point, which is already inside the box.
    bounds.add(x, y)
    lastCtrlX = x2; lastCtrlY = y2
    cx = x; cy = y
  }
  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) cmd = tokens[i++]
    else if (cmd === 'M') cmd = 'L'
    else if (cmd === 'm') cmd = 'l'
    else if (cmd === '' || cmd === 'Z' || cmd === 'z') throw new Error(`Unexpected number in path: ${d.slice(0, 60)}`)
    const rel = cmd === cmd.toLowerCase()
    const ox = rel ? cx : 0
    const oy = rel ? cy : 0
    switch (cmd.toUpperCase()) {
      case 'M': {
        cx = ox + next(); cy = oy + next()
        startX = cx; startY = cy
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
      }
      case 'L': {
        cx = ox + next(); cy = oy + next()
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
      }
      case 'H': {
        cx = ox + next()
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
      }
      case 'V': {
        cy = oy + next()
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
      }
      case 'C': {
        const x1 = ox + next(), y1 = oy + next()
        const x2 = ox + next(), y2 = oy + next()
        const x = ox + next(), y = oy + next()
        cubicTo(x1, y1, x2, y2, x, y)
        break
      }
      case 'S': {
        const x1 = lastCtrlX === null ? cx : 2 * cx - lastCtrlX
        const y1 = lastCtrlY === null ? cy : 2 * cy - lastCtrlY
        const x2 = ox + next(), y2 = oy + next()
        const x = ox + next(), y = oy + next()
        cubicTo(x1, y1, x2, y2, x, y)
        break
      }
      case 'Z': {
        cx = startX; cy = startY
        lastCtrlX = lastCtrlY = null
        break
      }
      default:
        throw new Error(`Unsupported path command "${cmd}" in: ${d.slice(0, 60)}`)
    }
  }
  return bounds.box()
}

const num = (el: El, name: string): number => Number(el.attrs[name] ?? 0)

/** Geometry box of an element in root coordinates. Stroke is not included. */
function elementBox(el: El, parent: Matrix): Box | null {
  const m = multiply(parent, parseTransform(el.attrs.transform))
  switch (el.tag) {
    case 'rect':
    case 'image':
      return transformBox(m, { x: num(el, 'x'), y: num(el, 'y'), w: num(el, 'width'), h: num(el, 'height') })
    case 'line': {
      const b = new Bounds()
      b.add(num(el, 'x1'), num(el, 'y1'))
      b.add(num(el, 'x2'), num(el, 'y2'))
      return transformBox(m, b.box())
    }
    case 'polyline':
    case 'polygon': {
      const pts = numbers(el.attrs.points ?? '')
      const b = new Bounds()
      for (let i = 0; i + 1 < pts.length; i += 2) b.add(pts[i], pts[i + 1])
      return b.empty ? null : transformBox(m, b.box())
    }
    case 'path':
      return transformBox(m, pathBox(el.attrs.d ?? ''))
    case 'g': {
      const b = new Bounds()
      for (const child of el.children) {
        const box = elementBox(child, m)
        if (box) b.addBox(box)
      }
      return b.empty ? null : b.box()
    }
    default:
      return null
  }
}

const centre = (b: Box): [number, number] => [b.x + b.w / 2, b.y + b.h / 2]
const contains = (b: Box, x: number, y: number): boolean =>
  x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
const grow = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by })

// ─── CSS ────────────────────────────────────────────────────────────────

type ClassStyles = Map<string, Record<string, string>>

function parseStyles(root: El): ClassStyles {
  const styles: ClassStyles = new Map()
  for (const style of descendants(root).filter(el => el.tag === 'style')) {
    for (const [, selectorList, body] of style.ownText.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const decls: Record<string, string> = {}
      for (const decl of body.split(';')) {
        const colon = decl.indexOf(':')
        if (colon === -1) continue
        decls[decl.slice(0, colon).trim()] = decl.slice(colon + 1).trim()
      }
      for (const selector of selectorList.split(',')) {
        const name = selector.trim().replace(/^\./, '')
        styles.set(name, { ...styles.get(name), ...decls })
      }
    }
  }
  return styles
}

function styleOf(styles: ClassStyles, el: El, prop: string): string | undefined {
  for (const cls of (el.attrs.class ?? '').split(/\s+/)) {
    const value = styles.get(cls)?.[prop]
    if (value !== undefined) return value
  }
  return el.attrs[prop]
}

// ─── Small helpers ──────────────────────────────────────────────────────

const f = (n: number): string => String(Math.round(n * 100) / 100)
const boxText = (b: Box): string => `${f(b.x)}, ${f(b.y)}, ${f(b.w)} × ${f(b.h)}`
const md = (s: string): string => s.replace(/([\\|`*_<>[\]~])/g, '\\$1')

function tally<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
  return counts
}

function tallyText(counts: Map<string, number>): string {
  return [...counts].map(([k, n]) => `${n} × ${k}`).join(', ') || 'none'
}

/** Most frequent value after rounding to one decimal. */
function mode(values: number[]): number {
  const counts = tally(values, v => (Math.round(v * 10) / 10).toFixed(1))
  let best = NaN, bestCount = 0
  for (const [k, n] of counts) if (n > bestCount) { best = Number(k); bestCount = n }
  return best
}

/** Group items whose sorted values are within `tolerance` of the previous one. */
function cluster<T>(items: T[], value: (item: T) => number, tolerance: number): T[][] {
  const sorted = [...items].sort((a, b) => value(a) - value(b))
  const groups: T[][] = []
  let previous = -Infinity
  for (const item of sorted) {
    const v = value(item)
    if (v - previous > tolerance) groups.push([])
    groups[groups.length - 1].push(item)
    previous = v
  }
  return groups
}

function table(header: string[], rows: string[][]): string[] {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map(r => `| ${r.join(' | ')} |`),
  ]
}

function structureRows(root: El): string[][] {
  const rows: string[][] = []
  for (const child of root.children) {
    if (child.tag === 'defs') continue
    const inside = descendants(child)
    const counted = inside.filter(el => el.tag === 'text' || (el.children.length === 0 && el.tag !== 'tspan'))
    rows.push([
      child.tag,
      child.attrs.id ?? '(none)',
      child.attrs['data-name'] ?? '',
      tallyText(tally(counted, el => `${el.tag}${el.attrs.class ? '.' + el.attrs.class : ''}`)),
      String(inside.filter(el => el.tag === 'g').length),
    ])
  }
  return rows
}

function idList(root: El): string {
  const withId = descendants(root).filter(el => el.attrs.id !== undefined)
  return withId.map(el => `\`${el.attrs.id}\` (${el.tag})`).join(', ') || 'none'
}

// ─── Design preview (FullPreview.svg) ───────────────────────────────────

interface DesignKey {
  ref: string
  docIndex: number
  box: Box
  cls: string
  fill: string
  row: number
  col: number
  wUnits: number
  hUnits: number
  legends: DesignLegend[]
  icons: DesignIcon[]
}

interface DesignLegend {
  /** The id the running app assigns: `svg-text-${index among all <text>}`. */
  runtimeId: string
  text: string
  cls: string
  fontSize: string
  anchor: [number, number]
  rowGroup: { id: string; name: string } | null
  key: DesignKey | null
}

interface DesignIcon {
  ref: string
  tag: string
  box: Box
  parts: number
  key: DesignKey | null
}

interface DesignAudit {
  lines: string[]
  keys: DesignKey[]
  legends: DesignLegend[]
}

const quarter = (n: number): number => Math.round(n * 4) / 4

function profileRowOf(key: DesignKey, rowMajority: Map<number, string>): { row: string; source: string } {
  const names = new Set(key.legends.map(l => l.rowGroup?.name).filter((n): n is string => n !== undefined))
  if (names.size === 1) return { row: [...names][0].slice(0, 2), source: 'legend' }
  if (names.size > 1) return { row: [...names].map(n => n.slice(0, 2)).join('/'), source: 'legends disagree' }
  return { row: rowMajority.get(key.row) ?? '?', source: 'no legend; taken from the other keys in the same physical row' }
}

function auditDesign(): DesignAudit {
  const file = 'FullPreview.svg'
  const { root } = loadSvg(file)
  const styles = parseStyles(root)
  const lines: string[] = []

  lines.push(`## 1. Design preview: \`public/${file}\``, '')
  lines.push(`- viewBox: \`${root.attrs.viewBox}\``)
  lines.push(`- Elements with an \`id\`: ${idList(root)}`)
  lines.push('', ...table(['Top-level', 'id', 'data-name', 'Leaf elements (tag.class)', 'Nested groups'], structureRows(root)), '')

  // Key shapes
  const keyGroup = findById(root, 'Make_your_own_previews')
  if (!keyGroup) throw new Error('FullPreview.svg: group #Make_your_own_previews not found')
  const keyEls = keyGroup.children.filter(el => el.tag === 'path')
  const otherKeyGroupChildren = keyGroup.children.filter(el => el.tag !== 'path')

  const keys: DesignKey[] = keyEls.map((el, docIndex) => {
    const box = elementBox(el, IDENTITY)
    if (!box) throw new Error('Key path without geometry')
    return {
      ref: '', docIndex, box,
      cls: el.attrs.class ?? '',
      fill: styleOf(styles, el, 'fill') ?? '(none)',
      row: 0, col: 0, wUnits: 0, hUnits: 0, legends: [], icons: [],
    }
  })

  const rows = cluster(keys, k => k.box.y, 10)
  rows.forEach((rowKeys, r) => {
    rowKeys.sort((a, b) => a.box.x - b.box.x)
    rowKeys.forEach((key, c) => {
      key.row = r + 1
      key.col = c + 1
      key.ref = `K${String(key.docIndex).padStart(3, '0')}`
    })
  })

  const unitW = mode(keys.map(k => k.box.w))
  const unitH = mode(keys.map(k => k.box.h))
  const xSteps: number[] = []
  for (const rowKeys of rows) {
    for (let i = 1; i < rowKeys.length; i++) {
      const a = rowKeys[i - 1], b = rowKeys[i]
      if (Math.abs(a.box.w - unitW) < 0.2 && Math.abs(b.box.w - unitW) < 0.2) xSteps.push(b.box.x - a.box.x)
    }
  }
  const pitchX = mode(xSteps)
  const rowTops = rows.map(r => Math.min(...r.map(k => k.box.y)))
  const pitchY = mode(rowTops.slice(1).map((y, i) => y - rowTops[i]))
  for (const key of keys) {
    key.wUnits = (key.box.w + (pitchX - unitW)) / pitchX
    key.hUnits = (key.box.h + (pitchY - unitH)) / pitchY
  }

  // Legends
  const textEls = descendants(root).filter(el => el.tag === 'text')
  const legends: DesignLegend[] = textEls.map((el, index) => {
    const transform = el.attrs.transform ?? ''
    const m = parseTransform(transform)
    const first = descendants(el).find(d => d.tag === 'tspan')
    const anchor = applyPoint(m, first ? num(first, 'x') : 0, first ? num(first, 'y') : 0)
    const y = parseTranslateY(transform)
    return {
      runtimeId: `svg-text-${index}`,
      text: textContent(el),
      cls: el.attrs.class ?? '',
      fontSize: styleOf(styles, el, 'font-size') ?? '(none)',
      anchor,
      rowGroup: y === null ? null : classifyRow(y),
      key: null,
    }
  })
  const legendsOutsideKeys: DesignLegend[] = []
  const legendsInSeveralKeys: DesignLegend[] = []
  for (const legend of legends) {
    const hits = keys.filter(k => contains(k.box, legend.anchor[0], legend.anchor[1]))
    if (hits.length === 0) legendsOutsideKeys.push(legend)
    else {
      if (hits.length > 1) legendsInSeveralKeys.push(legend)
      legend.key = hits[0]
      hits[0].legends.push(legend)
    }
  }

  // Icons: every non-text direct child of the legend layer
  const legendLayer = findById(root, 'Layer_4')
  if (!legendLayer) throw new Error('FullPreview.svg: group #Layer_4 not found')
  const icons: DesignIcon[] = []
  legendLayer.children.filter(el => el.tag !== 'text').forEach((el, i) => {
    const box = elementBox(el, IDENTITY)
    if (!box) return
    const [x, y] = centre(box)
    const key = keys.find(k => contains(k.box, x, y)) ?? null
    const icon: DesignIcon = {
      ref: `icon-${i}`, tag: el.tag, box,
      parts: el.tag === 'g' ? descendants(el).filter(d => d.children.length === 0).length : 1,
      key,
    }
    icons.push(icon)
    key?.icons.push(icon)
  })

  lines.push('### 1.1 Key shapes', '')
  lines.push(`- \`#Make_your_own_previews\` holds **${keys.length} \`<path>\` key shapes** and ${otherKeyGroupChildren.length} other child(ren): ${tallyText(tally(otherKeyGroupChildren, el => `${el.tag}${el.attrs.id ? '#' + el.attrs.id : ''}`))}.`)
  lines.push(`- **None of the key shapes has an \`id\`.** The reference \`K000\`…\`K${String(keys.length - 1).padStart(3, '0')}\` used below is the path's document order inside the group; it is assigned by this audit and is not in the file.`)
  lines.push(`- Fill classes: ${tallyText(tally(keys, k => `\`${k.cls}\` (${k.fill})`))}.`)
  lines.push(`- Key tops cluster into **${rows.length} physical rows** (top y within 10 units): ${rows.map((r, i) => `row ${i + 1}: y≈${f(rowTops[i])}, ${r.length} keys`).join('; ')}.`)
  lines.push(`- Most common key size: ${f(unitW)} × ${f(unitH)}. Most common step between adjacent keys of that size: ${f(pitchX)} horizontally, ${f(pitchY)} between row tops.`)
  lines.push(`- "Units" below are **derived**, not stored: \`(size + gap) / step\`, with gap = step − most common size. The raw value is shown next to the nearest quarter unit.`)
  lines.push('')

  lines.push('### 1.2 Legends and icons', '')
  lines.push(`- **${legends.length} \`<text>\` elements**, all live text (not outlined). ${legends.filter(l => l.text.trim() === '').length} are empty.`)
  lines.push(`- **None has an \`id\`.** The app assigns \`svg-text-N\` at runtime, where N is the element's position among all \`<text>\` elements (\`src/app/types.ts\`). Those ids are what the per-element overrides are keyed by today.`)
  lines.push(`- Font classes: ${tallyText(tally(legends, l => `\`${l.cls}\` (${l.fontSize})`))}. Font family in the file: \`${styles.get('cls-8')?.['font-family'] ?? '(not found)'}\`.`)
  lines.push(`- A legend is assigned to the key shape whose box contains the text's anchor point. Assigned: ${legends.length - legendsOutsideKeys.length}; outside every key: ${legendsOutsideKeys.length}; inside more than one key: ${legendsInSeveralKeys.length}.`)
  lines.push(`- **${icons.length} icon artworks** (non-text children of \`#Layer_4\`: ${tallyText(tally(icons, i => `<${i.tag}>`))}), all outlined paths/rects. Assigned to a key by box centre: ${icons.filter(i => i.key).length}; unassigned: ${icons.filter(i => !i.key).length}.`)
  const multi = keys.filter(k => k.legends.length > 1)
  const iconOnly = keys.filter(k => k.legends.length === 0 && k.icons.length > 0)
  const mixed = keys.filter(k => k.legends.length > 0 && k.icons.length > 0)
  const blank = keys.filter(k => k.legends.length === 0 && k.icons.length === 0)
  lines.push(`- Keys with exactly one legend: ${keys.filter(k => k.legends.length === 1 && k.icons.length === 0).length}; with several legends: ${multi.length}; icon only: ${iconOnly.length}; legend and icon: ${mixed.length}; blank: ${blank.length} (${blank.map(k => k.ref).join(', ') || 'none'}).`)
  lines.push('')

  // Row classification
  const rowMajority = new Map<number, string>()
  lines.push('### 1.3 Row classification', '')
  lines.push('`classifyRow()` in `src/app/types.ts` classifies each legend by the y of its `translate()`. Compared with the physical rows of the key shapes:', '')
  const rowRows: string[][] = []
  for (let r = 0; r < rows.length; r++) {
    const rowLegends = rows[r].flatMap(k => k.legends)
    const groups = tally(rowLegends, l => l.rowGroup?.name ?? '(no translate)')
    const top = [...groups].sort((a, b) => b[1] - a[1])[0]
    if (top) rowMajority.set(r + 1, top[0].slice(0, 2))
    rowRows.push([
      String(r + 1), f(rowTops[r]), String(rows[r].length), String(rowLegends.length),
      tallyText(groups),
      String(rows[r].filter(k => k.legends.length === 0).length),
    ])
  }
  lines.push(...table(['Physical row', 'Top y', 'Keys', 'Legends', 'classifyRow result for those legends', 'Keys without a legend'], rowRows), '')

  // Per-key table
  lines.push('### 1.4 All key shapes', '')
  const keyRows = rows.flat().map(key => {
    const profile = profileRowOf(key, rowMajority)
    return [
      key.ref, `${key.row}.${key.col}`, boxText(key.box),
      `${f(quarter(key.wUnits))} × ${f(quarter(key.hUnits))} (${f(key.wUnits)} × ${f(key.hUnits)})`,
      `${key.cls} ${key.fill}`,
      key.legends.map(l => `${md(l.text)} (\`${l.runtimeId}\`)`).join('<br>') || '—',
      key.icons.map(i => `${i.ref} (${i.parts} part${i.parts === 1 ? '' : 's'})`).join(', ') || '—',
      profile.source === 'legend' ? profile.row : `${profile.row}*`,
    ]
  })
  lines.push(...table(['Ref', 'Row.Col', 'Box (x, y, w × h)', 'Units w × h (raw)', 'Class / fill', 'Legends (runtime id)', 'Icons', 'Row'], keyRows))
  lines.push('', '`*` = the key has no legend, so `classifyRow()` never sees it; the row shown is the one its physical-row neighbours get.', '')

  if (legendsOutsideKeys.length > 0) {
    lines.push('Legends outside every key shape:', '')
    lines.push(...table(['Runtime id', 'Text', 'Anchor'], legendsOutsideKeys.map(l => [l.runtimeId, md(l.text), `${f(l.anchor[0])}, ${f(l.anchor[1])}`])), '')
  }
  const strayIcons = icons.filter(i => !i.key)
  if (strayIcons.length > 0) {
    lines.push('Icons outside every key shape:', '')
    lines.push(...table(['Ref', 'Box'], strayIcons.map(i => [i.ref, boxText(i.box)])), '')
  }

  return { lines, keys, legends }
}

// ─── Templates ──────────────────────────────────────────────────────────

interface Slot {
  ref: string
  docIndex: number
  tag: string
  box: Box
  cls: string
  fill: string
  strokeWidth: number
  band: number
  col: number
  gridCount: number
  gridBounds: Bounds
  frameBoxes: Box[]
  tickCount: number
  texts: string[]
  /** Stroked label drawn under the slot (grid-layer line work, not text). */
  labelCount: number
  labelBounds: Bounds
  labelSignature: string
  /** Label as transcribed by eye from a render; see LABEL_TRANSCRIPTION. */
  labelName: string
}

/**
 * The slot labels are stroked line work, so the script cannot read them.
 * They were read BY EYE from a render of each template and recorded here, one
 * array per band, left to right. This is a human transcription, not data
 * stored in the files. The script checks it against the files in two ways:
 * the band/column counts must match, and slots given the same label must have
 * label line work of the same extent (see "Label check" in the report).
 */
const rep = (n: number, label: string): string[] => Array.from({ length: n }, () => label)
const LABEL_TRANSCRIPTION: Record<string, string[][]> = {
  'R1-R2': [
    rep(10, 'R2'),
    [...rep(4, 'R2'), 'R2-1.75', 'R2-2.25', ...rep(3, 'R1')],
    rep(10, 'R1'),
    [...rep(5, 'R1'), 'R1-2.25', 'R1-2', 'ADD'],
    [...rep(6, 'R1-1.25'), 'R1-2.75'],
    [...rep(3, 'R1-1.25'), 'Enter', 'R1-6.25'],
  ],
  'R3-R4': [
    rep(10, 'R4'),
    rep(10, 'R4'),
    rep(10, 'R4'),
    [...rep(7, 'R4'), 'R4-2.0', 'R3'],
    rep(10, 'R3'),
    [...rep(7, 'R3'), ...rep(2, 'R3-1.5')],
  ],
}

interface TemplateAudit {
  sheet: string
  lines: string[]
  slots: Slot[]
}

interface Segment { box: Box; ends: [number, number][] }

/** Single-linkage clusters of line segments whose endpoints lie within `gap`. */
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

function auditTemplate(section: number, file: string, ids: { holes: string; colors: string; grid: string; extra?: string }): TemplateAudit {
  const sheet = file.replace('.svg', '')
  const { root } = loadSvg(file)
  const styles = parseStyles(root)
  const lines: string[] = []
  const viewBox = numbers(root.attrs.viewBox ?? '')

  lines.push(`## ${section}. Template: \`public/${file}\``, '')
  lines.push(`- viewBox: \`${root.attrs.viewBox}\``)
  lines.push(`- Elements with an \`id\`: ${idList(root)}`)
  lines.push('', ...table(['Top-level', 'id', 'data-name', 'Leaf elements (tag.class)', 'Nested groups'], structureRows(root)), '')
  lines.push('Class styles: ' + [...styles].map(([name, decls]) => `\`${name}\` { ${Object.entries(decls).map(([k, v]) => `${k}: ${v}`).join('; ')} }`).join(' · '), '')

  const group = (id: string): El => {
    const el = findById(root, id)
    if (!el) throw new Error(`${file}: group #${id} not found`)
    return el
  }

  // Slots
  const slots: Slot[] = []
  const nonRect: { el: El; box: Box }[] = []
  group(ids.colors).children.forEach((el, docIndex) => {
    const box = elementBox(el, IDENTITY)
    if (!box) return
    if (el.tag !== 'rect') { nonRect.push({ el, box }); return }
    slots.push({
      ref: '', docIndex, tag: el.tag, box,
      cls: el.attrs.class ?? '',
      fill: styleOf(styles, el, 'fill') ?? '(none)',
      strokeWidth: parseFloat(styleOf(styles, el, 'stroke-width') ?? '0'),
      band: 0, col: 0, gridCount: 0, gridBounds: new Bounds(), frameBoxes: [], tickCount: 0, texts: [],
      labelCount: 0, labelBounds: new Bounds(), labelSignature: '', labelName: '',
    })
  })
  const bands = cluster(slots, s => centre(s.box)[1], 20)
  bands.forEach((bandSlots, b) => {
    bandSlots.sort((a, c) => a.box.x - c.box.x)
    bandSlots.forEach((slot, c) => {
      slot.band = b + 1
      slot.col = c + 1
      slot.ref = `${sheet}:b${b + 1}c${c + 1}`
    })
  })
  const outer = (slot: Slot): Box => grow(slot.box, slot.strokeWidth / 2)
  const slotAt = (x: number, y: number): Slot[] => slots.filter(s => contains(outer(s), x, y))

  // Grid
  const gridEls = descendants(group(ids.grid)).filter(el => el.children.length === 0)
  // 1. inside a slot rect (grown by GRID_MARGIN)            → that slot's guide grid
  // 2. below a slot rect, within its horizontal extent      → that slot's label
  // 3. anything else                                        → reported separately
  const GRID_MARGIN = 4
  const LABEL_REACH = 22
  const otherSegments: Segment[] = []
  for (const el of gridEls) {
    const box = elementBox(el, IDENTITY)
    if (!box) continue
    const [x, y] = centre(box)
    const inside = slots.find(s => contains(grow(s.box, GRID_MARGIN), x, y))
    if (inside) {
      inside.gridCount++
      inside.gridBounds.addBox(box)
      continue
    }
    const below = slots
      .filter(s => {
        const o = outer(s)
        const bottom = s.box.y + s.box.h
        return x >= o.x && x <= o.x + o.w && y > bottom + GRID_MARGIN && y <= bottom + s.strokeWidth / 2 + LABEL_REACH
      })
      .sort((a, b) => a.box.y + a.box.h - (b.box.y + b.box.h))
      .pop()
    if (below) {
      below.labelCount++
      below.labelBounds.addBox(box)
      continue
    }
    const pts = el.tag === 'line' ? [num(el, 'x1'), num(el, 'y1'), num(el, 'x2'), num(el, 'y2')] : numbers(el.attrs.points ?? '')
    const ends: [number, number][] = []
    for (let i = 0; i + 1 < pts.length; i += 2) ends.push([pts[i], pts[i + 1]])
    otherSegments.push({ box, ends })
  }
  const transcription = LABEL_TRANSCRIPTION[sheet] ?? []
  if (transcription.length !== bands.length) throw new Error(`${sheet}: transcription has ${transcription.length} bands, file has ${bands.length}`)
  bands.forEach((bandSlots, b) => {
    if (transcription[b].length !== bandSlots.length) throw new Error(`${sheet}: transcription band ${b + 1} has ${transcription[b].length} labels, file has ${bandSlots.length} slots`)
    bandSlots.forEach((slot, c) => {
      slot.labelName = transcription[b][c]
      if (slot.labelCount === 0) { slot.labelSignature = 'no label line work'; return }
      const box = slot.labelBounds.box()
      slot.labelSignature = `${slot.labelCount} strokes, ${f(box.w)} × ${f(box.h)}`
    })
  })
  const labelGroups = new Map<string, Slot[]>()
  for (const slot of bands.flat()) labelGroups.set(slot.labelName, [...(labelGroups.get(slot.labelName) ?? []), slot])
  const range = (values: number[]): string => {
    const lo = Math.min(...values), hi = Math.max(...values)
    return lo === hi ? f(lo) : `${f(lo)}–${f(hi)}`
  }
  const labelChecks = [...labelGroups].map(([name, group]) => {
    const boxes = group.filter(s => s.labelCount > 0).map(s => s.labelBounds.box())
    const widths = boxes.map(b => b.w), heights = boxes.map(b => b.h)
    const consistent = boxes.length === group.length
      && Math.max(...widths) - Math.min(...widths) <= 1.5
      && Math.max(...heights) - Math.min(...heights) <= 1.5
    return { name, group, widths, heights, consistent }
  })
  const otherClusters = clusterSegments(otherSegments, 3).map(cluster => {
    const b = new Bounds()
    for (const s of cluster) b.addBox(s.box)
    return { box: b.box(), count: cluster.length }
  }).sort((a, b) => b.count - a.count)

  // Extra layer (frames and tick marks)
  let extraOutside = 0
  const extraEls = ids.extra ? descendants(group(ids.extra)).filter(el => el.children.length === 0) : []
  for (const el of extraEls) {
    const box = elementBox(el, IDENTITY)
    if (!box) continue
    const hit = slotAt(...centre(box))[0]
    if (!hit) { extraOutside++; continue }
    if (el.tag === 'path') hit.frameBoxes.push(box)
    else hit.tickCount++
  }

  // Text
  const textEls = descendants(root).filter(el => el.tag === 'text')
  const textRows = textEls.map(el => {
    const anchor = applyPoint(parseTransform(el.attrs.transform), 0, 0)
    const hit = slotAt(anchor[0], anchor[1])[0]
    const content = textContent(el)
    hit?.texts.push(content)
    return [md(content), `${f(anchor[0])}, ${f(anchor[1])}`, el.attrs.class ?? '', styleOf(styles, el, 'font-family') ?? '', styleOf(styles, el, 'font-size') ?? '', hit?.ref ?? '(none)']
  })

  lines.push(`### ${section}.1 Slots`, '')
  lines.push(`- \`#${ids.colors}\` holds **${slots.length} \`<rect>\` slots**${nonRect.length ? ` and ${nonRect.length} non-rect child(ren) (listed below)` : ''}.`)
  lines.push(`- **No slot has an \`id\` or a \`data-name\`.** The reference \`${sheet}:b<band>c<column>\` used below is assigned by this audit from position (bands = rect centres within 20 units vertically, then left to right). It is not in the file.`)
  lines.push(`- Slot classes: ${tallyText(tally(slots, s => `\`${s.cls}\` (fill ${s.fill}, stroke-width ${s.strokeWidth})`))}.`)
  lines.push(`- Distinct rect sizes (w × h): ${tallyText(tally([...slots].sort((a, b) => a.box.w - b.box.w), s => `${f(s.box.w)} × ${f(s.box.h)}`))}.`)
  lines.push(`- ${bands.length} bands: ${bands.map((b, i) => `b${i + 1}: ${b.length}`).join(', ')}.`)
  const gridInside = slots.reduce((n, s) => n + s.gridCount, 0)
  const gridLabel = slots.reduce((n, s) => n + s.labelCount, 0)
  lines.push(`- \`#${ids.grid}\` holds ${gridEls.length} elements (${tallyText(tally(gridEls, el => el.tag))}), which the audit splits by position: **${gridInside} guide-grid elements** inside a slot rect (grown by ${GRID_MARGIN}); **${gridLabel} label strokes** directly below a slot; ${otherSegments.length} elsewhere (section ${section}.2).`)
  lines.push(`- Slots with a label below them: ${slots.filter(s => s.labelCount > 0).length} of ${slots.length}. Labels are **stroked line work, not text**, so the script cannot read them. They were transcribed by eye from a render (\`LABEL_TRANSCRIPTION\` in the script) into ${labelGroups.size} distinct labels; the script checks that slots given the same label have label line work of the same extent.`)
  if (ids.extra) lines.push(`- \`#${ids.extra}\`: ${tallyText(tally(extraEls, el => `${el.tag}.${el.attrs.class ?? ''}`))}; outside every slot: ${extraOutside}. Each path is a thin rectangular frame; the lines are short tick marks around it.`)
  lines.push('')

  const header = ['Ref', 'Doc #', 'Rect (x, y, w × h)', 'Class', 'Fill', 'Stroke w', 'Grid elements', 'Grid extent (w × h)']
  if (ids.extra) header.push('Frame (w × h)', 'Ticks')
  header.push('Text', 'Label geometry', 'Label (read by eye)')
  lines.push(...table(header, bands.flat().map(slot => {
    const row = [
      slot.ref, String(slot.docIndex), boxText(slot.box), slot.cls, slot.fill, f(slot.strokeWidth),
      String(slot.gridCount),
      slot.gridBounds.empty ? '—' : `${f(slot.gridBounds.box().w)} × ${f(slot.gridBounds.box().h)}`,
    ]
    if (ids.extra) row.push(slot.frameBoxes.map(b => `${f(b.w)} × ${f(b.h)}`).join(', ') || '—', String(slot.tickCount))
    row.push(slot.texts.map(md).join(', ') || '—', slot.labelSignature, slot.labelName)
    return row
  })), '')

  lines.push('Label check. "Label" is the by-eye transcription. The other columns are measured from the file. "Same extent" is yes when every slot with that label has label line work whose width and height agree within 1.5 units.', '')
  lines.push(...table(['Label (read by eye)', 'Slots', 'Label extent w', 'Label extent h', 'Strokes', 'Same extent', 'Rect sizes', 'Fills'], labelChecks.map(c => [
    c.name, String(c.group.length), range(c.widths), range(c.heights),
    range(c.group.map(s => s.labelCount)),
    c.consistent ? 'yes' : '**no**',
    tallyText(tally(c.group, s => `${f(s.box.w)} × ${f(s.box.h)}`)),
    tallyText(tally(c.group, s => s.fill)),
  ])), '')

  if (nonRect.length > 0) {
    lines.push(`Non-rect children of \`#${ids.colors}\`:`, '')
    lines.push(...table(['Tag', 'Class', 'Fill', 'Box (x, y, w × h)', 'Slots whose rect centre it covers'], nonRect.map(({ el, box }) => [
      el.tag, el.attrs.class ?? '', styleOf(styles, el, 'fill') ?? '',
      boxText(box),
      slots.filter(s => contains(box, ...centre(s.box))).map(s => s.ref).join(', ') || 'none',
    ])), '')
  }

  // Text and other line work
  lines.push(`### ${section}.2 Text and other line work`, '')
  if (textRows.length === 0) lines.push('No `<text>` elements. Nothing in this file is live text.', '')
  else lines.push(`${textRows.length} live \`<text>\` element(s):`, '', ...table(['Content', 'Anchor', 'Class', 'Font family', 'Font size', 'Inside slot'], textRows), '')
  lines.push(`Grid-layer elements that are neither inside a slot nor a label below one: ${otherSegments.length}, forming ${otherClusters.length} connected group(s) (endpoints within 3 units):`, '')
  lines.push(...table(['Elements', 'Box (x, y, w × h)'], otherClusters.map(c => [String(c.count), boxText(c.box)])), '')

  // Registration marks
  const holeEls = descendants(group(ids.holes)).filter(el => el.children.length === 0)
  const segments: Segment[] = holeEls.flatMap(el => {
    const box = elementBox(el, IDENTITY)
    if (!box || el.tag !== 'line') return []
    const ends: [number, number][] = [[num(el, 'x1'), num(el, 'y1')], [num(el, 'x2'), num(el, 'y2')]]
    return [{ box, ends }]
  })
  const marks = clusterSegments(segments, 3).map(group => {
    const b = new Bounds()
    for (const s of group) b.addBox(s.box)
    return { box: b.box(), count: group.length }
  }).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)

  lines.push(`### ${section}.3 Registration marks`, '')
  lines.push(`- \`#${ids.holes}\` contains ${holeEls.length} elements: ${tallyText(tally(holeEls, el => `${el.tag}.${el.attrs.class ?? ''}`))}. Stroke: ${styleOf(styles, holeEls[0], 'stroke') ?? '(none)'}, width ${styleOf(styles, holeEls[0], 'stroke-width') ?? '(default)'}.`)
  lines.push(`- They are **short \`<line>\` segments that approximate circles**, not \`<circle>\` elements. Ring-sized groups at the same positions in the "other line work" table of section ${section}.2 are further rings drawn in the grid layer. Grouping segments whose endpoints are within 3 units gives **${marks.length} marks**:`, '')
  lines.push(...table(['#', 'Centre (x, y)', 'Extent (w × h)', 'Segments', 'Position in viewBox'], marks.map((m, i) => {
    const [x, y] = centre(m.box)
    const horizontal = x < viewBox[2] / 3 ? 'left' : x > (2 * viewBox[2]) / 3 ? 'right' : 'centre'
    const vertical = y < viewBox[3] / 3 ? 'top' : y > (2 * viewBox[3]) / 3 ? 'bottom' : 'middle'
    return [String(i + 1), `${f(x)}, ${f(y)}`, `${f(m.box.w)} × ${f(m.box.h)}`, String(m.count), `${vertical} ${horizontal}`]
  })), '')

  return { sheet, lines, slots }
}

// ─── UI icon (Angle.svg) ────────────────────────────────────────────────

function auditAngle(section: number): string[] {
  const { root } = loadSvg('Angle.svg')
  const all = descendants(root)
  return [
    `## ${section}. \`public/Angle.svg\``, '',
    `- viewBox \`${root.attrs.viewBox}\`, ${all.length} element(s): ${tallyText(tally(all, el => el.tag))}. Elements with an \`id\`: ${idList(root)}. No text, no classes.`,
    '- It is used only as the angle icon in the right panel (`RightBar.tsx`). It contains no keys, slots or registration marks.', '',
  ]
}

// ─── Design ↔ template correspondence ───────────────────────────────────

/** Plain names for the fill values found in the three files (for readability only). */
const COLOUR_NAMES: Record<string, string> = {
  '#fff': 'white', '#d92830': 'red', '#1f7cca': 'blue', '#fdc32c': 'yellow',
  '#f4ddc9': 'light', '#ac766a': 'mid', '#71564e': 'dark',
}
const colourName = (fill: string): string => COLOUR_NAMES[fill] ?? fill

function keyName(key: DesignKey): string {
  if (key.legends.length > 0) return key.legends.map(l => l.text).join(' ')
  return key.icons.length > 0 ? `(icon, ${key.ref})` : `(blank, ${key.ref})`
}

function auditMatching(section: number, design: DesignAudit, templates: TemplateAudit[]): string[] {
  const lines: string[] = []

  // Profile row (R1…R4) of each physical row: what classifyRow() gives most of its legends.
  const rowName = new Map<number, string>()
  for (const row of new Set(design.keys.map(k => k.row))) {
    const names = tally(
      design.keys.filter(k => k.row === row).flatMap(k => k.legends).flatMap(l => (l.rowGroup ? [l.rowGroup.name.slice(0, 2)] : [])),
      n => n,
    )
    const top = [...names].sort((a, b) => b[1] - a[1])[0]
    if (top) rowName.set(row, top[0])
  }
  const designClass = (key: DesignKey): string => {
    const w = quarter(key.wUnits), h = quarter(key.hUnits)
    if (h !== 1) return `(tall key, ${f(w)} × ${f(h)} u)`
    const row = rowName.get(key.row) ?? '?'
    return w === 1 ? row : `${row}-${f(w)}`
  }
  const slotClass = (slot: Slot): string => {
    const m = /^(R[1-4])(?:-([\d.]+))?$/.exec(slot.labelName)
    if (!m) return `"${slot.labelName}"`
    return m[2] === undefined || Number(m[2]) === 1 ? m[1] : `${m[1]}-${f(Number(m[2]))}`
  }
  const readingOrder = (a: DesignKey, b: DesignKey): number => a.row - b.row || a.col - b.col
  const allSlots = templates.flatMap(t => t.slots)
  const slotOrder = (a: Slot, b: Slot): number => a.ref.localeCompare(b.ref, undefined, { numeric: true })

  lines.push(`## ${section}. Do design keys correspond to template slots?`, '')

  lines.push(`### ${section}.1 By id`, '')
  lines.push(`- Design key shapes with an id: 0 of ${design.keys.length}. Design legends with an id in the file: 0 of ${design.legends.length}.`)
  lines.push(`- Template slots with an id: 0 of ${allSlots.length}.`)
  lines.push('- **Exact id match: not possible for any key.** There are no ids on either side.', '')

  lines.push(`### ${section}.2 By row and width`, '')
  lines.push('Each design key gets a class from two derived values: the profile row of its physical row (what `classifyRow()` gives that row\'s legends) and its width in units. Each slot gets a class from its label as transcribed by eye, with `R4-2.0` written as `R4-2`. A key and a slot "correspond by row and width" when the classes are equal.', '')

  const classes = new Map<string, { keys: DesignKey[]; slots: Slot[] }>()
  const entry = (name: string) => {
    let e = classes.get(name)
    if (!e) { e = { keys: [], slots: [] }; classes.set(name, e) }
    return e
  }
  for (const key of [...design.keys].sort(readingOrder)) entry(designClass(key)).keys.push(key)
  for (const slot of [...allSlots].sort(slotOrder)) entry(slotClass(slot)).slots.push(slot)
  const ordered = [...classes].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))

  lines.push(...table(['Class', 'Design keys', 'Template slots', 'Slots on sheet', 'Slots minus keys', 'Design keys in this class (if not plain 1u)'], ordered.map(([name, e]) => [
    name, String(e.keys.length), String(e.slots.length),
    tallyText(tally(e.slots, s => s.ref.split(':')[0])),
    String(e.slots.length - e.keys.length),
    /^R[1-4]$/.test(name) ? '' : e.keys.map(k => md(keyName(k))).join(', '),
  ])), '')

  const matchedKeys = ordered.reduce((n, [, e]) => n + Math.min(e.keys.length, e.slots.length), 0)
  const keysWithoutClass = ordered.filter(([, e]) => e.slots.length === 0).flatMap(([, e]) => e.keys)
  const slotsWithoutClass = ordered.filter(([, e]) => e.keys.length === 0).flatMap(([, e]) => e.slots)
  const spare = ordered.filter(([, e]) => e.keys.length > 0 && e.slots.length > e.keys.length)
  const short = ordered.filter(([, e]) => e.slots.length > 0 && e.keys.length > e.slots.length)
  lines.push(`- Design keys whose class has enough slots: **${matchedKeys} of ${design.keys.length}**.`)
  lines.push(`- Classes with more keys than slots: ${short.map(([name, e]) => `${name} (${e.keys.length} keys, ${e.slots.length} slots)`).join(', ') || 'none'}.`)
  lines.push(`- Every slot labelled R1 or R2 is on the R1-R2 sheet and every slot labelled R3 or R4 is on the R3-R4 sheet: ${allSlots.every(s => !/^R[1-4]/.test(s.labelName) || s.ref.startsWith(s.labelName.slice(0, 2) === 'R1' || s.labelName.slice(0, 2) === 'R2' ? 'R1-R2' : 'R3-R4')) ? 'yes' : '**no**'}.`)
  lines.push('')

  lines.push(`### ${section}.3 Unmatched on each side`, '')
  lines.push('Design keys with no slot of the same class:', '')
  lines.push(...table(['Ref', 'Key', 'Physical row', 'Size (derived units)', 'Fill'], keysWithoutClass.map(k => [
    k.ref, md(keyName(k)), String(k.row), `${f(quarter(k.wUnits))} × ${f(quarter(k.hUnits))}`, colourName(k.fill),
  ])), '')
  lines.push('Slots with no design key of the same class:', '')
  lines.push(...table(['Ref', 'Label (read by eye)', 'Rect size', 'Fill'], slotsWithoutClass.map(s => [
    s.ref, s.labelName, `${f(s.box.w)} × ${f(s.box.h)}`, colourName(s.fill),
  ])), '')
  lines.push('Classes with spare slots (more slots than keys):', '')
  lines.push(...table(['Class', 'Keys', 'Slots', 'Spare'], spare.map(([name, e]) => [name, String(e.keys.length), String(e.slots.length), String(e.slots.length - e.keys.length)])), '')
  lines.push(`Totals: ${design.keys.length} design keys, ${allSlots.length} labelled slots. The R1-R2 sheet also has one unlabelled outline with no rect (the non-rect child in section 2.1).`, '')

  lines.push(`### ${section}.4 What stays ambiguous inside a class`, '')
  lines.push('Row and width only narrow a key down to a class. Inside a class with several slots, nothing in the files says which key goes in which slot. The lists below put both sides in reading order (keys: physical row, then left to right; slots: band, then left to right) with their fill, so the two sequences can be compared. This is evidence for a decision, not a mapping.', '')
  for (const [name, e] of ordered) {
    if (e.keys.length < 2 || e.slots.length < 2) continue
    lines.push(`**${name}**: ${e.keys.length} keys, ${e.slots.length} slots`, '')
    lines.push(`- Keys: ${e.keys.map(k => `${md(keyName(k))} · ${colourName(k.fill)}`).join(', ')}`)
    lines.push(`- Slots: ${e.slots.map(s => `${s.ref.split(':')[1]} · ${colourName(s.fill)}`).join(', ')}`)
    const pairs = Math.min(e.keys.length, e.slots.length)
    let agree = 0
    for (let i = 0; i < pairs; i++) {
      if ((colourName(e.keys[i].fill) === 'white') === (colourName(e.slots[i].fill) === 'light')) agree++
    }
    lines.push(`- Pairing the two lists position by position, a white key meets a light slot and a coloured key meets a mid or dark slot in **${agree} of ${pairs}** pairs.`)
    lines.push('')
  }
  return lines
}

// ─── Main ───────────────────────────────────────────────────────────────

function main(): void {
  const design = auditDesign()
  const r12 = auditTemplate(2, 'R1-R2.svg', { holes: 'Holes', colors: 'Colors', grid: 'Grids', extra: 'Layer_8' })
  const r34 = auditTemplate(3, 'R3-R4.svg', { holes: 'Hole', colors: 'Colors', grid: 'Grid' })

  const report = [
    '# SVG audit',
    '',
    'Generated by `pnpm audit:svg` (`scripts/audit-svgs.ts`). Do not edit by hand; re-run the script.',
    '',
    'Everything here is read from the files. Values the script derives (units, row bands, audit reference names) are marked as derived. Boxes are geometry only, in each file\'s own viewBox units, and do not include stroke.',
    '',
    ...design.lines,
    ...r12.lines,
    ...r34.lines,
    ...auditAngle(4),
    ...auditMatching(5, design, [r12, r34]),
  ].join('\n') + '\n'

  mkdirSync(dirname(OUT_FILE), { recursive: true })
  writeFileSync(OUT_FILE, report)
  console.log(report)
  console.log(`Report written to ${OUT_FILE}`)
}

main()
