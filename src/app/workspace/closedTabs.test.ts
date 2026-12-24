import { describe, expect, it } from 'vitest'
import { NO_CLOSED_TABS, moveClosedTabs, takeClosedTab, trackClosedTabs } from './closedTabs'

const tab = (id: string) => ({ id, title: id, kind: 'pdf' as const })

describe('닫은 탭 기록', () => {
  it('없어진 탭만 쌓고 나중 것부터 꺼낸다', () => {
    let state = trackClosedTabs(NO_CLOSED_TABS, 's', [tab('a'), tab('b'), tab('c')])
    state = trackClosedTabs(state, 's', [tab('a'), tab('c')])
    state = trackClosedTabs(state, 's', [tab('a')])
    const first = takeClosedTab(state)
    expect(first.tab?.id).toBe('c')
    expect(takeClosedTab(first.rest).tab?.id).toBe('b')
  })

  it('세션이나 Vault 가 바뀌면 앞의 탭을 닫은 것으로 치지 않는다', () => {
    const state = trackClosedTabs(trackClosedTabs(NO_CLOSED_TABS, 's1', [tab('a')]), 's2', [tab('b')])
    expect(takeClosedTab(state).tab).toBeUndefined()
  })
})

describe('닫은 탭: 이름을 바꿨거나 없어진 노트', () => {
  const note = (id: string) => ({ id, title: id, kind: 'memoNote' as const })

  it('이름을 바꾼 탭은 닫은 것이 아니고, 닫아 둔 탭은 새 경로로 열린다', () => {
    let state = trackClosedTabs(NO_CLOSED_TABS, 's', [note('a'), note('b')])
    state = trackClosedTabs(state, 's', [note('a')])
    state = moveClosedTabs(state, new Map([['a', 'a2'], ['b', 'b2']]), (path) => path)
    state = trackClosedTabs(state, 's', [note('a2')])
    expect(state.closed.map((tab) => [tab.id, tab.title])).toEqual([['b2', 'b2']])
  })

  it('없는 노트는 건너뛰고 그 앞에 닫은 탭을 꺼낸다', () => {
    let state = trackClosedTabs(NO_CLOSED_TABS, 's', [note('a'), note('b')])
    state = trackClosedTabs(state, 's', [note('b')])
    state = trackClosedTabs(state, 's', [])
    const { tab, rest } = takeClosedTab(state, (closed) => closed.id !== 'b')
    expect(tab?.id).toBe('a')
    expect(rest.closed).toEqual([])
    expect(takeClosedTab(state, () => false).tab).toBeUndefined()
  })
})
