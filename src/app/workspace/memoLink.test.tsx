// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PaneCard } from './PaneCard'
import {
  MEMO_ARRIVE_RING_MS, MEMO_ARRIVE_TOAST_MS, emitMemoArrival, memoArrivalText, memoLinkRingOf, notifyMemoArrival, resetMemoLink, setMemoLinkHover,
} from './memoLink'
import { NO_WORKSPACE_LINK, type WorkspaceLink } from './workspaceContext'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  cleanup()
  resetMemoLink()
  vi.useRealTimers()
})

const card = (pane: string) => render(<PaneCard paneId={pane} channel="blue" active={false}><span>본문</span></PaneCard>)

describe('들어온 메모 알림 글', () => {
  it('종류 · 개수 · 쪽을 읽는다: 「박스 메모 1개 들어옴 · p.6」, 쪽이 없으면 쪽을 뺀다', () => {
    expect(memoArrivalText({ kind: 'box', count: 1, page: 6 })).toBe('박스 메모 1개 들어옴 · p.6')
    expect(memoArrivalText({ kind: 'region', count: 2, page: 3 })).toBe('영역 캡처 2개 들어옴 · p.3')
    expect(memoArrivalText({ kind: 'memo', count: 4, page: null })).toBe('메모 4개 들어옴')
  })
})

describe('노트 칸의 반짝임 · 알림', () => {
  it('들어오면 그 칸에 윤곽(data-memo-link=arrive)과 알림이 생기고, 0.9초 뒤 윤곽 · 2.4초 뒤 알림이 사라진다', () => {
    const { container } = card('note')
    const root = container.querySelector('.pane-card')!
    expect(root.hasAttribute('data-memo-link')).toBe(false)
    expect(container.querySelector('.memo-arrival-toast')).toBeNull()
    act(() => emitMemoArrival('note', 'box', 6))
    expect(root.getAttribute('data-memo-link')).toBe('arrive')
    expect(container.querySelector('.memo-arrival-toast')?.textContent).toBe('박스 메모 1개 들어옴 · p.6')
    act(() => { vi.advanceTimersByTime(MEMO_ARRIVE_RING_MS) })
    expect(root.hasAttribute('data-memo-link')).toBe(false)
    expect(container.querySelector('.memo-arrival-toast')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(MEMO_ARRIVE_TOAST_MS - MEMO_ARRIVE_RING_MS) })
    expect(container.querySelector('.memo-arrival-toast')).toBeNull()
  })

  it('빨리 이어 들어오면 알림 하나로 합친다(같은 종류는 개수 · 마지막 쪽, 다른 종류면 새로 시작). 다른 칸은 그대로다', () => {
    const { container } = card('note')
    const other = card('other')
    act(() => { emitMemoArrival('note', 'box', 6) })
    act(() => { vi.advanceTimersByTime(500) })
    act(() => { emitMemoArrival('note', 'box', 7) })
    act(() => { vi.advanceTimersByTime(500) })
    act(() => { emitMemoArrival('note', 'box', 7) })
    expect(container.querySelectorAll('.memo-arrival-toast')).toHaveLength(1)
    expect(container.querySelector('.memo-arrival-toast')?.textContent).toBe('박스 메모 3개 들어옴 · p.7')
    // 알림 시간은 마지막 도착부터 다시 센다
    act(() => { vi.advanceTimersByTime(MEMO_ARRIVE_TOAST_MS - 1) })
    expect(container.querySelector('.memo-arrival-toast')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(1) })
    expect(container.querySelector('.memo-arrival-toast')).toBeNull()
    act(() => { emitMemoArrival('note', 'box', 1) })
    act(() => { emitMemoArrival('note', 'region', 2) })
    expect(container.querySelector('.memo-arrival-toast')?.textContent).toBe('영역 캡처 1개 들어옴 · p.2')
    expect(other.container.querySelector('.memo-arrival-toast')).toBeNull()
  })

  it('이어진 노트 칩에 마우스를 올린 동안 두 칸에 부드러운 윤곽(hover), 떠나면 거둔다. 도착 반짝임이 hover 보다 우선', () => {
    const doc = card('doc')
    const note = card('note')
    act(() => setMemoLinkHover(['doc', 'note']))
    expect(doc.container.querySelector('.pane-card')!.getAttribute('data-memo-link')).toBe('hover')
    expect(note.container.querySelector('.pane-card')!.getAttribute('data-memo-link')).toBe('hover')
    act(() => emitMemoArrival('note', 'memo', null))
    expect(memoLinkRingOf('note')).toBe('arrive')
    expect(memoLinkRingOf('doc')).toBe('hover')
    act(() => setMemoLinkHover(null))
    expect(doc.container.querySelector('.pane-card')!.hasAttribute('data-memo-link')).toBe(false)
  })
})

describe('notifyMemoArrival — 문서 칸이 노트에 넣었다고 알린다', () => {
  const link = (overrides: Partial<WorkspaceLink>): WorkspaceLink => ({ ...NO_WORKSPACE_LINK, ...overrides })

  it('그 노트가 이 문서 칸의 메모 목적지(보이는 노트)일 때만 그 노트 칸에 알린다', () => {
    const workspace = link({ memoNoteTargetFor: () => 'A.iwnote', memoNoteTargetPaneFor: () => 'note' })
    notifyMemoArrival(workspace, 'doc', 'B.iwnote', 'memo', 1)
    expect(memoLinkRingOf('note')).toBeNull()
    notifyMemoArrival(workspace, null, 'A.iwnote', 'memo', 1)
    expect(memoLinkRingOf('note')).toBeNull()
    notifyMemoArrival(workspace, 'doc', 'A.iwnote', 'memo', 1)
    expect(memoLinkRingOf('note')).toBe('arrive')
  })

  it('노트가 보이는 칸이 없으면(조용히 넣은 캡처) 아무 데도 알리지 않는다', () => {
    notifyMemoArrival(link({ memoNoteTargetFor: () => null }), 'doc', 'A.iwnote', 'region', 1)
    expect(memoLinkRingOf('note')).toBeNull()
  })
})
