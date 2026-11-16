import type { SvgNode } from './tree'

/** SVG affine matrix [a b c d e f]. */
export type Matrix = [number, number, number, number, number, number]
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export interface Box { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

/** All numbers in a string, in SVG's compact notation ("1.5.5", "-.2-.3"). */
export function numbers(s: string): number[] {
  return (s.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
}

/** Parse a transform attribute. Throws on functions it does not handle. */
export function parseTransform(value: string | undefined): Matrix {
  if (!value) return IDENTITY
  let result = IDENTITY
  for (const [, name, args] of value.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const n = numbers(args)
    let m: Matrix
    if (name === 'translate') m = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]
    else if (name === 'scale') m = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
    else if (name === 'matrix' && n.length === 6) m = [n[0], n[1], n[2], n[3], n[4], n[5]]
    else if (name === 'rotate' && (n.length === 1 || n.length === 3)) {
      // rotate(a) turns about the origin, rotate(a cx cy) about that point. Degrees, clockwise.
      const a = (n[0] * Math.PI) / 180
      const cos = Math.cos(a), sin = Math.sin(a)
      const cx = n[1] ?? 0, cy = n[2] ?? 0
      m = [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy]
    }
    else throw new Error(`Unsupported transform: ${value}`)
    result = multiply(result, m)
  }
  return result
}

export function applyPoint(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

export class Bounds {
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

export function transformBox(m: Matrix, b: Box): Box {
  const out = new Bounds()
  for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) {
    out.add(...applyPoint(m, x, y))
  }
  return out.box()
}

/** Parameter values in (0,1) where one coordinate of a cubic Bézier has an extremum. */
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

/**
 * Exact bounding box of path data. Handles M L H V C S Z (absolute and
 * relative), which is everything the project's SVGs use; throws on anything
 * else rather than returning a wrong box.
 */
export function pathBox(d: string): Box {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []
  const bounds = new Bounds()
  let i = 0
  let cx = 0, cy = 0, startX = 0, startY = 0
  let lastCtrlX: number | null = null, lastCtrlY: number | null = null
  let cmd = ''
  const next = (): number => {
    const token = tokens[i++]
    if (token === undefined || /^[a-zA-Z]$/.test(token)) throw new Error(`Malformed path data: ${d.slice(0, 60)}`)
    return Number(token)
  }
  const cubicTo = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => {
    // Extrema are added one axis at a time; the other coordinate is the start
    // point's, which is already inside the box.
    for (const t of cubicExtrema(cx, x1, x2, x)) bounds.add(cubicAt(cx, x1, x2, x, t), cy)
    for (const t of cubicExtrema(cy, y1, y2, y)) bounds.add(cx, cubicAt(cy, y1, y2, y, t))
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
      case 'M':
        cx = ox + next(); cy = oy + next()
        startX = cx; startY = cy
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
      case 'L':
        cx = ox + next(); cy = oy + next()
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
      case 'H':
        cx = ox + next()
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
      case 'V':
        cy = oy + next()
        bounds.add(cx, cy)
        lastCtrlX = lastCtrlY = null
        break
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
      case 'Q': {
        // A quadratic curve is the cubic with control points 2/3 of the way to its one control point
        // (TrueType glyph outlines are written this way).
        const qx = ox + next(), qy = oy + next()
        const x = ox + next(), y = oy + next()
        cubicTo(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y)
        // A following S does not reflect a quadratic's control point.
        lastCtrlX = lastCtrlY = null
        break
      }
      case 'Z':
        cx = startX; cy = startY
        lastCtrlX = lastCtrlY = null
        break
      default:
        throw new Error(`Unsupported path command "${cmd}" in: ${d.slice(0, 60)}`)
    }
  }
  return bounds.box()
}

const attrNumber = (node: SvgNode, name: string): number => Number(node.attrs[name] ?? 0)

/** Geometry box of an element in root coordinates. Stroke is not included. */
export function elementBox(node: SvgNode, parent: Matrix = IDENTITY): Box | null {
  const m = multiply(parent, parseTransform(node.attrs.transform))
  switch (node.tag) {
    case 'rect':
    case 'image':
      return transformBox(m, { x: attrNumber(node, 'x'), y: attrNumber(node, 'y'), w: attrNumber(node, 'width'), h: attrNumber(node, 'height') })
    case 'line': {
      const b = new Bounds()
      b.add(attrNumber(node, 'x1'), attrNumber(node, 'y1'))
      b.add(attrNumber(node, 'x2'), attrNumber(node, 'y2'))
      return transformBox(m, b.box())
    }
    case 'polyline':
    case 'polygon': {
      const pts = numbers(node.attrs.points ?? '')
      const b = new Bounds()
      for (let i = 0; i + 1 < pts.length; i += 2) b.add(pts[i], pts[i + 1])
      return b.empty ? null : transformBox(m, b.box())
    }
    case 'path':
      return transformBox(m, pathBox(node.attrs.d ?? ''))
    case 'g': {
      const b = new Bounds()
      for (const child of node.children) {
        const box = elementBox(child, m)
        if (box) b.addBox(box)
      }
      return b.empty ? null : b.box()
    }
    default:
      return null
  }
}

export const centreOf = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

export const contains = (b: Box, x: number, y: number): boolean =>
  x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h

export const grow = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by })

/** Most frequent value after rounding to one decimal. */
export function mode(values: number[]): number {
  const counts = new Map<string, number>()
  for (const v of values) {
    const k = (Math.round(v * 10) / 10).toFixed(1)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  let best = NaN, bestCount = 0
  for (const [k, n] of counts) if (n > bestCount) { best = Number(k); bestCount = n }
  return best
}

/** Group items whose sorted values are within `tolerance` of the previous one. */
export function cluster<T>(items: T[], value: (item: T) => number, tolerance: number): T[][] {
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
