import type { Tab } from './tabs'

/** 닫은 탭 기록. 지금 열린 탭(모든 화면)을 볼 때마다 앞 것과 견줘 없어진 탭을 쌓는다 */
export interface ClosedTabs {
  /** 이 기록이 속한 곳(Vault · 세션). 바뀌면 처음부터 */
  readonly scope: string | null
  readonly open: readonly Tab[]
  readonly closed: readonly Tab[]
}

export const NO_CLOSED_TABS: ClosedTabs = { scope: null, open: [], closed: [] }
const LIMIT = 20

export function trackClosedTabs(state: ClosedTabs, scope: string, open: readonly Tab[]): ClosedTabs {
  if (state.scope !== scope) return { scope, open, closed: [] }
  const now = new Set(open.map((tab) => tab.id))
  const gone = state.open.filter((tab) => !now.has(tab.id))
  return { scope, open, closed: gone.length === 0 ? state.closed : [...state.closed, ...gone].slice(-LIMIT) }
}

/** 가장 나중에 닫은 탭 하나를 꺼낸다 */
export function takeClosedTab(state: ClosedTabs): { readonly tab: Tab | undefined; readonly rest: ClosedTabs } {
  return { tab: state.closed.at(-1), rest: { ...state, closed: state.closed.slice(0, -1) } }
}
