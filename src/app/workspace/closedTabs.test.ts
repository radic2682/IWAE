import { describe, expect, it } from 'vitest'
import { NO_CLOSED_TABS, takeClosedTab, trackClosedTabs } from './closedTabs'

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
