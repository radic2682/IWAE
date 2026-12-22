import { describe, expect, it } from 'vitest'
import { planTabMoves, type TabBox } from './TabStripMotion'

/** 폭 차례로 줄을 늘어놓는다(사이 4px) */
const strip = (tabs: readonly (readonly [string, number])[]): TabBox[] => {
  let left = 0
  return tabs.map(([id, width]) => { const box = { id, left, width }; left += width + 4; return box })
}
/** 진행 p(0~1)에서 눈에 보이는 왼쪽 자리 */
const leftsAt = (before: TabBox[], after: TabBox[], p: number): number[] => {
  let left = after[0]!.left
  return planTabMoves(before, after, 4).map((move) => {
    const at = left + move.shift * (1 - p)
    left += move.from + (move.to - move.from) * p + 4
    return at
  })
}

describe('planTabMoves', () => {
  it('폭이 그대로면 닫은 탭 오른쪽만 그 폭만큼 왼쪽으로 온다', () => {
    const moves = planTabMoves(strip([['a', 40], ['b', 40], ['c', 40], ['d', 240]]), strip([['a', 40], ['c', 40], ['d', 240]]), 4)
    expect(moves.map((move) => move.shift)).toEqual([0, 44, 44])
  })

  it('폭이 함께 바뀌어도 옛 자리에서 시작해 새 자리에서 끝나고, 도중에 되돌아가지 않는다', () => {
    const before = strip([['a', 50], ['b', 50], ['c', 240], ['d', 50]])
    const after = strip([['a', 77], ['b', 77], ['d', 240]])
    expect(leftsAt(before, after, 0)).toEqual([0, 54, 352])
    expect(leftsAt(before, after, 1)).toEqual([0, 81, 162])
    const path = [0, 0.25, 0.5, 0.75, 1].map((p) => leftsAt(before, after, p))
    for (let i = 1; i < path.length; i += 1) {
      expect(path[i]![1]!).toBeGreaterThanOrEqual(path[i - 1]![1]!)
      expect(path[i]![2]!).toBeLessThanOrEqual(path[i - 1]![2]!)
    }
  })

  it('새로 생긴 탭은 움직이지 않고 자리만 차지한다', () => {
    const moves = planTabMoves(strip([['a', 100], ['b', 100]]), strip([['a', 100], ['new', 60], ['b', 100]]), 4)
    expect(moves).toEqual([{ id: 'a', shift: 0, from: 100, to: 100 }, { id: 'b', shift: -64, from: 100, to: 100 }])
  })
})
