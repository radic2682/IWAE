// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DocumentView, type DocumentViewProps } from './DocumentView'

const seen = vi.hoisted(() => ({ pane: null as any, panel: null as any, search: null as any }))

vi.mock('../../pdf/PdfPane', () => ({ PdfPane: (props: any) => { seen.pane = props; return <div /> } }))
vi.mock('./PdfSearchPanel', () => ({ PdfSearchPanel: (props: any) => { seen.panel = props; return <div /> } }))
vi.mock('./CrossRefPreview', () => ({ CrossRefPreview: () => null }))
vi.mock('./usePdfSearch', () => ({
  usePdfSearch: (input: any) => {
    seen.search = input
    return { status: 'idle', matches: [], activeIndex: -1, progress: { completed: 0, total: 0 }, recentQueries: [], next: () => undefined, previous: () => undefined, select: () => undefined, cancel: () => undefined }
  },
}))

afterEach(cleanup)

const slot = document.createElement('div')
document.body.append(slot)

function props(docId: string, sha256 = `sha-${docId}`): DocumentViewProps {
  return {
    paneId: 'left',
    state: { tabs: [{ id: docId, title: docId, kind: 'pdf' }], activeId: docId },
    tab: { id: docId, title: docId, kind: 'pdf' },
    meta: { docId, sha256, title: docId, pageCount: 3, pageSizes: [[595, 842], [595, 842], [595, 842]], hasText: true },
    pendingPageRef: { current: null }, readingPositions: {}, recordReadingPosition: () => undefined,
    onViewChange: () => undefined, controllersRef: { current: {} }, shortcutTarget: true, paneActive: true,
    searchSlot: slot, pins: [], pdfViewPrefs: {}, rotations: {}, sourceHighlights: [], persistentHighlights: [],
    markdownHighlights: [], markdownJumpRequest: null, fullTitle: docId, placeholder: '', fullscreen: false,
  } as unknown as DocumentViewProps
}

describe('PDF 검색어는 문서마다', () => {
  it('다른 PDF 로 바꾸면 검색어가 따라가지 않고, 돌아오면 남아 있되 화면은 옮기지 않는다', () => {
    const view = render(<DocumentView {...props('a')} />)
    act(() => seen.panel.onQueryChange('낱말'))
    expect(seen.search.query).toBe('낱말')
    expect(seen.pane.searchAutoJump).toBe(true)

    view.rerender(<DocumentView {...props('b')} />)
    expect(seen.search.query).toBe('')

    view.rerender(<DocumentView {...props('a')} />)
    expect(seen.search.query).toBe('낱말')
    expect(seen.search.contentKey).toBe('sha-a')
    expect(seen.pane.searchAutoJump).toBe(false)

    const nonce = seen.pane.searchJumpNonce
    act(() => seen.panel.search.next())
    expect(seen.pane.searchAutoJump).toBe(true)
    expect(seen.pane.searchJumpNonce).toBeGreaterThan(nonce)
  })

  it('쪽 편집으로 내용이 바뀌면 다시 찾되 화면은 옮기지 않는다', () => {
    const view = render(<DocumentView {...props('a')} />)
    act(() => seen.panel.onQueryChange('낱말'))
    view.rerender(<DocumentView {...props('a', 'edited')} />)
    expect(seen.search.query).toBe('낱말')
    expect(seen.search.contentKey).toBe('edited')
    expect(seen.pane.searchAutoJump).toBe(false)
  })
})
