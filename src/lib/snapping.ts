import { ALIGN_INSET } from '@/lib/legend-geometry'
import type { Box } from '@/lib/svg/geometry'

/**
 * Snapping while dragging. A dragged box's start edge, centre or end edge
 * snaps to a line when it comes within a few screen pixels of it. Each line
 * says which of the three it takes: on a key, the left inset line takes the
 * left edge, the centre line the centre and the right inset line the right
 * edge (the same places the Align buttons use), so artwork lands exactly
 * where Align would put it. Holding Alt while dragging turns snapping off.
 */

/** How close, in screen pixels, a box must come to a line to snap to it. */
export const SNAP_PX = 6

export type SnapPoint = 'start' | 'centre' | 'end'

/** A line along one axis that one point of a dragged box snaps to. */
export interface SnapLine {
  at: number
  point: SnapPoint
}

/** A snap line to show while it holds: x = `at` (axis 'x') or y = `at`, from `from` to `to` along the other axis. */
export interface SnapGuide {
  axis: 'x' | 'y'
  at: number
  from: number
  to: number
}

const offsetOf = (point: SnapPoint, size: number): number => (point === 'start' ? 0 : point === 'centre' ? size / 2 : size)

/**
 * Snap a move along one axis. The box spans `start` to `start + size` before
 * the move; `delta` is the move. Returns the move adjusted so the closest
 * point within `threshold` sits on its line, and that line (null when none
 * is close enough).
 */
export function snapAxis(start: number, size: number, delta: number, lines: readonly SnapLine[], threshold: number): { delta: number; line: SnapLine | null } {
  let best: { distance: number; line: SnapLine; delta: number } | null = null
  for (const line of lines) {
    const at = start + delta + offsetOf(line.point, size)
    const distance = Math.abs(line.at - at)
    if (distance <= threshold && (!best || distance < best.distance)) best = { distance, line, delta: delta + line.at - at }
  }
  return best ? { delta: best.delta, line: best.line } : { delta, line: null }
}

/** The lines artwork on a key snaps to: the Align insets and the centre, on both axes. */
export function keySnapLines(key: Box): { x: SnapLine[]; y: SnapLine[] } {
  return {
    x: [
      { at: key.x + ALIGN_INSET.x, point: 'start' },
      { at: key.x + key.w / 2, point: 'centre' },
      { at: key.x + key.w - ALIGN_INSET.x, point: 'end' },
    ],
    y: [
      { at: key.y + ALIGN_INSET.y, point: 'start' },
      { at: key.y + key.h / 2, point: 'centre' },
      { at: key.y + key.h - ALIGN_INSET.y, point: 'end' },
    ],
  }
}

/** The lines a box snaps to inside an area: its edges and its centre (the board picture on the board). */
export function areaSnapLines(area: Box): { x: SnapLine[]; y: SnapLine[] } {
  return {
    x: [
      { at: area.x, point: 'start' },
      { at: area.x + area.w / 2, point: 'centre' },
      { at: area.x + area.w, point: 'end' },
    ],
    y: [
      { at: area.y, point: 'start' },
      { at: area.y + area.h / 2, point: 'centre' },
      { at: area.y + area.h, point: 'end' },
    ],
  }
}

/**
 * Snap a box moved by (dx, dy) to lines on both axes. An axis that is
 * locked (Shift) neither moves nor snaps. Returns the adjusted move and the
 * guides to show, drawn across `span` (the key, or the board).
 */
export function snapMove(
  box: Box,
  move: { dx: number; dy: number },
  lines: { x: SnapLine[]; y: SnapLine[] },
  threshold: number,
  span: Box,
  locked: 'x' | 'y' | null = null,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const guides: SnapGuide[] = []
  let { dx, dy } = move
  if (locked !== 'x') {
    const snapped = snapAxis(box.x, box.w, dx, lines.x, threshold)
    dx = snapped.delta
    if (snapped.line) guides.push({ axis: 'x', at: snapped.line.at, from: span.y, to: span.y + span.h })
  }
  if (locked !== 'y') {
    const snapped = snapAxis(box.y, box.h, dy, lines.y, threshold)
    dy = snapped.delta
    if (snapped.line) guides.push({ axis: 'y', at: snapped.line.at, from: span.x, to: span.x + span.w })
  }
  return { dx, dy, guides }
}
