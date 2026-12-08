import { describe, expect, it } from 'vitest'
import { MAX_SCALE, MIN_SCALE, centerTransform, clampScale, fitScale, wheelFactor, zoomAround } from './imageViewerMath'

describe('imageViewerMath', () => {
  it('작은 그림은 맞춤에서 키우지 않고, 큰 그림은 여백을 남기고 줄인다', () => {
    expect(fitScale(100, 50, 800, 600)).toBe(1)
    expect(fitScale(2000, 500, 800, 600, 0)).toBeCloseTo(0.4)
    expect(fitScale(2000, 500, 800, 600, 50)).toBeCloseTo(0.35)
    expect(fitScale(0, 0, 800, 600)).toBe(1)
  })

  it('배율은 10%~800% 안에 묶인다', () => {
    expect(clampScale(0.01)).toBe(MIN_SCALE)
    expect(clampScale(50)).toBe(MAX_SCALE)
    expect(clampScale(2)).toBe(2)
    expect(zoomAround({ scale: 1, x: 0, y: 0 }, 100, 5, 5).scale).toBe(MAX_SCALE)
  })

  it('점 둘레로 확대해도 그 점이 가리키는 그림 자리는 그대로다', () => {
    const view = { scale: 0.5, x: 40, y: -20 }
    const point = { x: 300, y: 200 }
    const before = { u: (point.x - view.x) / view.scale, v: (point.y - view.y) / view.scale }
    const next = zoomAround(view, 1.7, point.x, point.y)
    expect((point.x - next.x) / next.scale).toBeCloseTo(before.u)
    expect((point.y - next.y) / next.scale).toBeCloseTo(before.v)
  })

  it('가운데 놓기와 휠 방향', () => {
    expect(centerTransform(0.5, 400, 200, 800, 600)).toEqual({ scale: 0.5, x: 300, y: 250 })
    expect(wheelFactor(-100)).toBeGreaterThan(1)
    expect(wheelFactor(100)).toBeLessThan(1)
  })
})
