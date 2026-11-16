import { describe, expect, it } from 'vitest'
import { applyPoint, parseTransform, pathBox } from './geometry'

describe('pathBox', () => {
  it('bounds a quadratic curve by its extremum, not its control point', () => {
    // Peak at t = 0.5: y = 2 · 0.5 · 0.5 · 100 = 50 (the control point is at 100).
    const box = pathBox('M0 0Q50 100 100 0Z')
    expect(box.x).toBe(0)
    expect(box.w).toBe(100)
    expect(box.y).toBe(0)
    expect(box.h).toBeCloseTo(50, 9)
  })

  it('reads relative quadratic curves, as glyph outlines may use', () => {
    const box = pathBox('m10 10q50 -100 100 0z')
    expect(box.x).toBe(10)
    expect(box.y).toBeCloseTo(-40, 9)
    expect(box.w).toBe(100)
  })

  it('still refuses commands it does not handle', () => {
    expect(() => pathBox('M0 0A5 5 0 0 1 10 10')).toThrow('Unsupported path command "A"')
  })
})

describe('parseTransform', () => {
  it('turns about the origin or about a point, clockwise in degrees', () => {
    const [x, y] = applyPoint(parseTransform('rotate(90)'), 10, 0)
    expect(x).toBeCloseTo(0, 9)
    expect(y).toBeCloseTo(10, 9)
    const [px, py] = applyPoint(parseTransform('rotate(-90 5 5)'), 10, 5)
    expect(px).toBeCloseTo(5, 9)
    expect(py).toBeCloseTo(0, 9)
  })
})
