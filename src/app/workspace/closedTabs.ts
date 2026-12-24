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

/** 파일 이름이 바뀌었다(옛 경로 → 새 경로): 닫은 것으로 세지 않고, 닫아 둔 탭도 새 경로로 다시 연다 */
export function moveClosedTabs(state: ClosedTabs, moved: ReadonlyMap<string, string>, titleOf: (path: string) => string): ClosedTabs {
  const move = (tab: Tab): Tab => {
    const to = moved.get(tab.id)
    return to === undefined ? tab : { ...tab, id: to, title: titleOf(to) }
  }
  return { ...state, open: state.open.map(move), closed: state.closed.map(move) }
}

/** 가장 나중에 닫은 탭 하나를 꺼낸다. 이제 없는 것(exists 가 아님)은 버리고 그 앞 것을 꺼낸다 */
export function takeClosedTab(state: ClosedTabs, exists: (tab: Tab) => boolean = () => true): { readonly tab: Tab | undefined; readonly rest: ClosedTabs } {
  let at = state.closed.length - 1
  while (at >= 0 && !exists(state.closed[at]!)) at -= 1
  return { tab: state.closed[at], rest: { ...state, closed: state.closed.slice(0, Math.max(at, 0)) } }
}
