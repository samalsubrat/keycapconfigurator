import { describe, expect, it } from 'vitest'
import { ALIGN_INSET } from '@/lib/legend-geometry'
import { areaSnapLines, keySnapLines, snapAxis, snapMove } from './snapping'

describe('snapAxis', () => {
  const lines = [{ at: 10, point: 'start' as const }, { at: 50, point: 'centre' as const }, { at: 90, point: 'end' as const }]

  it('snaps the matching point of the box to the closest line within reach', () => {
    // Box 0–20 moved by 8: its start (8) is 2 from the start line (10).
    expect(snapAxis(0, 20, 8, lines, 3)).toEqual({ delta: 10, line: lines[0] })
    // Its centre (10 + 41 = 51) is 1 from the centre line.
    expect(snapAxis(0, 20, 41, lines, 3)).toEqual({ delta: 40, line: lines[1] })
    // Its end (20 + 68.5 = 88.5) is 1.5 from the end line.
    expect(snapAxis(0, 20, 68.5, lines, 3)).toEqual({ delta: 70, line: lines[2] })
  })

  it('leaves the move alone when no line is close enough', () => {
    expect(snapAxis(0, 20, 25, lines, 3)).toEqual({ delta: 25, line: null })
    expect(snapAxis(0, 20, 6.9, lines, 3)).toEqual({ delta: 6.9, line: null })
  })

  it('takes the nearest of two lines in reach', () => {
    const close = [{ at: 10, point: 'start' as const }, { at: 12, point: 'start' as const }]
    expect(snapAxis(0, 4, 11.5, close, 3).line).toEqual(close[1])
  })
})

describe('snap lines', () => {
  it('on a key without a known top face are the Align insets and the key centre', () => {
    const lines = keySnapLines({ box: { x: 100, y: 20, w: 50, h: 40 } })
    expect(lines.x).toEqual([
      { at: 100 + ALIGN_INSET.x, point: 'start' }, { at: 125, point: 'centre' }, { at: 150 - ALIGN_INSET.x, point: 'end' },
    ])
    expect(lines.y).toEqual([
      { at: 20 + ALIGN_INSET.y, point: 'start' }, { at: 40, point: 'centre' }, { at: 60 - ALIGN_INSET.y, point: 'end' },
    ])
  })

  it('in an area are its edges and its centre', () => {
    expect(areaSnapLines({ x: 0, y: 0, w: 10, h: 4 }).y).toEqual([
      { at: 0, point: 'start' }, { at: 2, point: 'centre' }, { at: 4, point: 'end' },
    ])
  })
})

describe('snap lines on a key with a top face', () => {
  it('run down the key within the face, as the Align buttons do', () => {
    const box = { x: 0, y: 0, w: 50, h: 50 }
    const top = { box: { x: 5, y: 2, w: 40, h: 40 }, r: 4 }
    // Top inset 8 is 6 inside the face; the bottom line is 6 inside it too.
    expect(keySnapLines({ box, top }).y.map(l => l.at)).toEqual([8, 22, 36])
    expect(keySnapLines({ box, top }).x).toEqual(keySnapLines({ box }).x)
  })
})

describe('snapMove', () => {
  const key = { x: 0, y: 0, w: 50, h: 50 }
  const lines = keySnapLines({ box: key })

  it('snaps both axes and returns a guide across the key for each', () => {
    // A 10 × 10 box at (0, 0) moved to about the centre.
    const result = snapMove({ x: 0, y: 0, w: 10, h: 10 }, { dx: 19, dy: 21.5 }, lines, 3, key)
    expect(result.dx).toBe(20)
    expect(result.dy).toBe(20)
    expect(result.guides).toEqual([{ axis: 'x', at: 25, from: 0, to: 50 }, { axis: 'y', at: 25, from: 0, to: 50 }])
  })

  it('neither moves nor snaps a locked axis', () => {
    const result = snapMove({ x: 0, y: 0, w: 10, h: 10 }, { dx: 19, dy: 0 }, lines, 3, key, 'y')
    expect(result).toEqual({ dx: 20, dy: 0, guides: [{ axis: 'x', at: 25, from: 0, to: 50 }] })
  })
})
