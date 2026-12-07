import { useSyncExternalStore } from 'react'
import type { PaneId } from '../workspace/tabs'

/**
 * 창마다 지금 보는 문서 쪽, Markdown 탭마다 지금 절.
 * 쪽·절은 스크롤할 때마다 바뀌어서 App 의 state 에 두면 앱 전체가 다시 그려진다 —
 * 읽는 곳만 구독하고, App 은 필요할 때 getter 로 읽는다.
 */
export interface DocViewState {
  docId: string
  page: number
}

/** 제자리에서 바뀌는 최신 값(MCP 도구가 App 을 다시 그리지 않고도 최신 쪽을 읽게) */
const docViews: Partial<Record<PaneId, DocViewState>> = {}
const sections = new Map<string, number>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** 창이 보는 문서·쪽을 알린다. null 이면 그 창에는 보이는 문서가 없다 */
export function publishDocView(pane: PaneId, view: DocViewState | null): void {
  const previous = docViews[pane]
  if (view === null ? previous === undefined : previous?.docId === view.docId && previous.page === view.page) return
  if (view === null) delete docViews[pane]
  else docViews[pane] = { docId: view.docId, page: view.page }
  notify()
}

export function getDocView(pane: PaneId | null | undefined): DocViewState | undefined {
  return pane == null ? undefined : docViews[pane]
}

/** 창마다 보는 문서·쪽(읽기 전용으로 쓰는 살아 있는 객체) */
export function liveDocViews(): Readonly<Partial<Record<PaneId, DocViewState>>> {
  return docViews
}

/** 창이 보는 쪽(1부터). 보이는 문서가 없으면 undefined */
export function useDocViewPage(pane: PaneId | null | undefined): number | undefined {
  return useSyncExternalStore(subscribe, () => getDocView(pane)?.page, () => undefined)
}

/** Markdown 탭의 지금 절을 알린다 */
export function publishMarkdownSection(path: string, current: number): void {
  if (sections.get(path) === current) return
  sections.set(path, current)
  notify()
}

export function useMarkdownSection(path: string): number {
  return useSyncExternalStore(subscribe, () => sections.get(path) ?? 0, () => 0)
}

/** 구독하는 값을 직접 고른다(바뀐 값이 같으면 다시 그리지 않는다) */
export function useDocViewSelector<T>(select: () => T): T {
  return useSyncExternalStore(subscribe, select, select)
}
