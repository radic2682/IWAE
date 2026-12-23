// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_MEMO_NOTE } from '../../core/memoNote'
import { createFlowHighlight } from '../../core/flowHighlight'
import { MemoNoteContext, type MemoNoteApi } from '../../pdf/memoNoteContext'
import { MarkdownPane } from './MarkdownPane'
import { PaneIdContext, WorkspaceContext, getRoutedMemoDraft, setRoutedMemoDraft, resetNoOpenNoteAnnouncements, type WorkspaceLink } from '../workspace/workspaceContext'
import { DEFAULT_CHANNELS } from '../workspace/workspaceChannels'

beforeEach(() => {
  window.localStorage.clear()
  setRoutedMemoDraft(null)
  resetNoOpenNoteAnnouncements()
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10, toJSON: () => ({}) }) as DOMRect
})
afterEach(cleanup)

const select = (start: number, end: number, label: string) => {
  const article = screen.getByRole('article', { name: label })
  const node = article.querySelector('p')!.firstChild!
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(range)
  fireEvent.mouseUp(article)
}

describe('MarkdownPane: 읽기', () => {
  it('읽던 자리가 없는 문서로 바뀌면 맨 위에서 연다', () => {
    const view = render(<MarkdownPane title="a" path="a.md" source="가" />)
    const article = view.container.querySelector('article')!
    let top = 0
    Object.defineProperty(article, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => { top = value } })
    top = 500
    view.rerender(<MarkdownPane title="b" path="b.md" source="나" />)
    expect(top).toBe(0)
  })

  it('검색 결과는 검색어를 바꾼 때만 queryChanged 다', () => {
    vi.useFakeTimers()
    const onSearchHits = vi.fn()
    const pane = (path: string, query: string, source = '사과 배 사과') => <MarkdownPane title={path} path={path} source={source} searchQuery={query} onSearchHits={onSearchHits} />
    const view = render(pane('a.md', ''))
    view.rerender(pane('a.md', '사과'))
    act(() => { vi.advanceTimersByTime(200) })
    expect(onSearchHits.mock.lastCall?.[2]).toBe(true)
    view.rerender(pane('a.md', '사과', '사과 감 사과'))
    expect(onSearchHits.mock.lastCall?.[2]).toBe(false)
    onSearchHits.mockClear()
    view.rerender(pane('b.md', '배'))
    act(() => { vi.advanceTimersByTime(200) })
    expect(onSearchHits.mock.calls.every((call) => call[2] === false)).toBe(true)
    vi.useRealTimers()
  })

  it('캔버스가 꺼져 있으면 「노트로 끌기」를 두지 않는다', () => {
    render(<MarkdownPane title="a" path="a.md" source="고를 글입니다" />)
    select(0, 2, 'a')
    expect(screen.getByRole('button', { name: '복사' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '선택 내용을 노트로 끌기' })).toBeNull()
  })

  it('메모가 달린 글과 겹쳐 고르면 새로 칠하지 않고 그 메모를 보인다', () => {
    const source = '하나 둘 셋 넷'
    const memo = createFlowHighlight('a.md', { rects: [], charRange: [0, 4], quote: '하나 둘' }, 'yellow')
    const api = { noteAt: () => EMPTY_MEMO_NOTE, updateNoteAt: vi.fn(), notesOf: () => ['N.iwnote'], entries: [] } as unknown as MemoNoteApi
    const revealMemo = vi.fn()
    const workspace = { channels: DEFAULT_CHANNELS, memoNoteTargetFor: () => 'N.iwnote', visibleNotePathsFor: () => [], revealMemo, pinTab: vi.fn() } as unknown as WorkspaceLink
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoNoteContext.Provider value={api}><WorkspaceContext.Provider value={workspace}><PaneIdContext.Provider value="left">{children}</PaneIdContext.Provider></WorkspaceContext.Provider></MemoNoteContext.Provider>
    )
    render(<MarkdownPane title="a" path="a.md" source={source} boxHighlights={[memo]} onBoxHighlightCreated={vi.fn()} />, { wrapper })
    select(2, 7, 'a')
    expect(getRoutedMemoDraft()).toBeNull()
    expect(revealMemo).toHaveBeenCalledWith('left', memo.id)
  })
})
