import { useSyncExternalStore } from 'react'
import { t } from '../../i18n'
import type { PaneId } from './tabs'
import type { WorkspaceLink } from './workspaceContext'

/**
 * 문서 칸과 그 메모가 가는 노트 칸의 「이어짐」을 눈에 보이게 하는 작은 저장소.
 * - 상단바의 이어진 노트 칩에 마우스를 올린 동안 두 칸의 윤곽(hover)
 * - 문서 칸에서 만든 메모가 노트에 들어왔을 때: 노트 칸의 반짝임(ring, 0.9초)과 알림(toast, 2.4초, 빨리 이어 들어오면 하나로 합친다)
 * 칸 카드(PaneCard)가 읽어 `data-memo-link` 와 알림을 그린다. 정적인 상태일 뿐이고 움직임은 CSS 가 맡는다.
 */

/** 노트 칸 윤곽이 남는 시간(ms) */
export const MEMO_ARRIVE_RING_MS = 900
/** 알림이 남는 시간(ms). 새로 들어오면 다시 이 시간부터 센다 */
export const MEMO_ARRIVE_TOAST_MS = 2400

/** 들어온 것의 종류: 메모(형광펜 · 글) · 영역 캡처 · 박스 메모 */
export type MemoArrivalKind = 'memo' | 'region' | 'box'

export interface MemoArrival {
  readonly kind: MemoArrivalKind
  /** 합쳐진 개수 */
  readonly count: number
  /** 마지막으로 들어온 것의 쪽(쪽이 없는 문서는 null) */
  readonly page: number | null
  /** 알림이 새로 바뀔 때마다 늘어난다(CSS 움직임을 다시 시작하는 열쇠) */
  readonly nonce: number
}

export type MemoLinkRing = 'hover' | 'arrive'

/** 알림 글: 「박스 메모 1개 들어옴 · p.6」 */
export function memoArrivalText(arrival: Pick<MemoArrival, 'kind' | 'count' | 'page'>): string {
  const kind = arrival.kind === 'box' ? t('박스 메모') : arrival.kind === 'region' ? t('영역 캡처') : t('메모')
  return arrival.page === null
    ? t('{kind} {count}개 들어옴', { kind, count: arrival.count })
    : t('{kind} {count}개 들어옴 · p.{page}', { kind, count: arrival.count, page: arrival.page })
}

let hoverPanes: ReadonlySet<PaneId> = new Set()
const arrivePanes = new Set<PaneId>()
const toasts = new Map<PaneId, MemoArrival>()
const ringTimers = new Map<PaneId, ReturnType<typeof setTimeout>>()
const toastTimers = new Map<PaneId, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()
let nonce = 0
const emit = () => { for (const listener of [...listeners]) listener() }

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** 이어진 노트 칩에 마우스를 올린 동안 윤곽을 켤 칸들(null 이면 거둔다) */
export function setMemoLinkHover(panes: readonly PaneId[] | null): void {
  const next = new Set(panes ?? [])
  if (next.size === hoverPanes.size && [...next].every((pane) => hoverPanes.has(pane))) return
  hoverPanes = next
  emit()
}

/**
 * 문서 칸의 메모가 notePane 의 노트에 들어왔다: 그 칸을 잠깐 반짝이고 알림을 띄운다.
 * 알림이 떠 있는 동안 같은 종류가 또 들어오면 개수만 늘려 하나로 합친다(다른 종류면 새로 시작).
 */
export function emitMemoArrival(notePane: PaneId, kind: MemoArrivalKind, page: number | null): void {
  const before = toasts.get(notePane)
  nonce += 1
  toasts.set(notePane, before !== undefined && before.kind === kind ? { kind, count: before.count + 1, page, nonce } : { kind, count: 1, page, nonce })
  arrivePanes.add(notePane)
  const ring = ringTimers.get(notePane)
  if (ring !== undefined) clearTimeout(ring)
  ringTimers.set(notePane, setTimeout(() => {
    ringTimers.delete(notePane)
    arrivePanes.delete(notePane)
    emit()
  }, MEMO_ARRIVE_RING_MS))
  const toast = toastTimers.get(notePane)
  if (toast !== undefined) clearTimeout(toast)
  toastTimers.set(notePane, setTimeout(() => {
    toastTimers.delete(notePane)
    toasts.delete(notePane)
    emit()
  }, MEMO_ARRIVE_TOAST_MS))
  emit()
}

/**
 * 문서 칸 pane 이 notePath 에 메모를 넣었다고 알린다. 그 노트가 pane 의 같은 색 칸에 보이는 메모 목적지일 때만 알린다
 * (보이지 않는 노트에 조용히 넣은 영역 캡처는 알릴 칸이 없다).
 */
export function notifyMemoArrival(workspace: WorkspaceLink, pane: PaneId | null, notePath: string, kind: MemoArrivalKind, page: number | null): void {
  if (pane === null || workspace.memoNoteTargetFor(pane) !== notePath) return
  const notePane = workspace.memoNoteTargetPaneFor?.(pane) ?? null
  if (notePane !== null) emitMemoArrival(notePane, kind, page)
}

/** 시험용: 모두 비운다 */
export function resetMemoLink(): void {
  for (const timer of [...ringTimers.values(), ...toastTimers.values()]) clearTimeout(timer)
  ringTimers.clear()
  toastTimers.clear()
  arrivePanes.clear()
  toasts.clear()
  hoverPanes = new Set()
  emit()
}

export function memoLinkRingOf(pane: PaneId): MemoLinkRing | null {
  return arrivePanes.has(pane) ? 'arrive' : hoverPanes.has(pane) ? 'hover' : null
}

export function usePaneMemoLinkRing(pane: PaneId): MemoLinkRing | null {
  return useSyncExternalStore(subscribe, () => memoLinkRingOf(pane), () => null)
}

export function usePaneMemoArrival(pane: PaneId): MemoArrival | null {
  return useSyncExternalStore(subscribe, () => toasts.get(pane) ?? null, () => null)
}
