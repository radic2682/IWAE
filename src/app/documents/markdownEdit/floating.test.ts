import { describe, expect, it } from 'vitest'
import { isOutside, placeFloat } from './floating'

const bounds = { left: 0, top: 40, right: 800, bottom: 600 }
const size = { width: 200, height: 36 }

describe('떠 있는 상자의 자리', () => {
  it('기준 위쪽 가운데에 놓는다', () => {
    const place = placeFloat({ left: 300, right: 400, top: 200, bottom: 220 }, size, bounds)
    expect(place).toEqual({ left: 250, top: 156, placement: 'above' })
  })

  it('위가 모자라면 아래로 뒤집는다', () => {
    const place = placeFloat({ left: 300, right: 400, top: 50, bottom: 70 }, size, bounds)
    expect(place.placement).toBe('below')
    expect(place.top).toBe(78)
  })

  it('칸의 왼쪽 · 오른쪽 끝을 넘지 않는다', () => {
    expect(placeFloat({ left: 0, right: 10, top: 200, bottom: 220 }, size, bounds).left).toBe(6)
    expect(placeFloat({ left: 790, right: 800, top: 200, bottom: 220 }, size, bounds).left).toBe(800 - 6 - 200)
  })

  it('아래를 먼저 원하면 아래에, 모자라면 위로', () => {
    expect(placeFloat({ left: 100, right: 120, top: 200, bottom: 220 }, size, bounds, { prefer: 'below', align: 'start' })).toEqual({ left: 100, top: 228, placement: 'below' })
    expect(placeFloat({ left: 100, right: 120, top: 560, bottom: 580 }, size, bounds, { prefer: 'below' }).placement).toBe('above')
  })

  it('칸 밖으로 스크롤되어 나갔는지', () => {
    expect(isOutside({ left: 10, right: 20, top: 10, bottom: 30 }, bounds)).toBe(true)
    expect(isOutside({ left: 10, right: 20, top: 100, bottom: 120 }, bounds)).toBe(false)
    expect(isOutside({ left: 10, right: 20, top: 700, bottom: 720 }, bounds)).toBe(true)
  })
})
