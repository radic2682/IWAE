// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DocumentView, type DocumentViewProps } from './DocumentView'
import { createMarkdownSession, resetMarkdownSessions } from './markdownEdit/editSessions'
import { setAppPref } from '../appPrefs'
import { PaneIdContext } from '../workspace/workspaceContext'
import { emitPointSignal, resetPointSignals } from '../workspace/workspaceSignal'

const seen = vi.hoisted(() => ({ pane: null as null | Record<string, any>, edit: null as null | Record<string, any>, print: null as null | Record<string, any> }))
vi.mock('./markdownEdit/MarkdownEditPane', () => ({
  MarkdownEditPane: (props: Record<string, any>) => { seen.edit = props; return <div data-testid="edit-pane" /> },
}))
vi.mock('./MarkdownPane', () => ({
  MarkdownPane: (props: Record<string, any>) => { seen.pane = props; return <div data-testid="read-pane" /> },
  loadMarkdownImage: vi.fn().mockResolvedValue(null),
}))
vi.mock('./PdfPrintDialog', () => ({
  PdfPrintDialog: (props: Record<string, any>) => { seen.print = props; return <div role="dialog" aria-label="인쇄" /> },
}))
vi.mock('../../pdf/PdfPane', () => ({ PdfPane: () => <div />, pageFitZoom: () => 100, pageHeightFitZoom: () => 100 }))

const A = '글/a.md'
const B = '글/b.md'

beforeEach(() => {
  window.localStorage.clear()
  resetPointSignals()
  setAppPref('markdownEditMode', 'wysiwyg')
  seen.pane = null
  seen.edit = null
  seen.print = null
})
afterEach(() => { cleanup(); resetMarkdownSessions() })

const tabOf = (path: string) => ({ id: path, title: path, kind: 'markdown' as const })

function propsFor(path: string, extra: Record<string, unknown> = {}) {
  return {
    paneId: 'left', state: { tabs: [tabOf(path)], activeId: path }, tab: tabOf(path), meta: null,
    fullscreen: false, onToggleFullscreen: () => undefined, pendingPageRef: { current: null }, readingPositions: {},
    recordReadingPosition: () => undefined, onViewChange: () => undefined, controllersRef: { current: {} },
    shortcutTarget: true, paneActive: true, jumpToPage: () => undefined, canGoBack: false, canGoForward: false,
    onBack: () => undefined, onForward: () => undefined, pins: [], onAddPin: () => '', onUpdatePin: () => undefined,
    onRemovePin: () => undefined, pdfViewPrefs: {}, onPdfViewPrefsChange: () => undefined, rotations: {},
    onRotationsChange: () => undefined, draftHighlight: null, onAnchorCreated: () => undefined, sourceHighlights: [],
    persistentHighlights: [], flashHighlightId: null, onExternalLink: () => undefined, markdownSource: '# 제목\n',
    markdownSourceFileId: 'file-1', vaultRoot: 'C:/vault', markdownTheme: 'light', markdownHighlights: [],
    markdownJumpRequest: null, onMarkdownJumpHandled: () => undefined, placeholder: '', fullTitle: '글',
    markdownEditAllowed: true, ...extra,
  } as unknown as DocumentViewProps
}

const toEdit = () => act(async () => { fireEvent.keyDown(window, { key: 'e', code: 'KeyE', ctrlKey: true }) })
const jump = { kind: 'markdown' as const, path: A, startOffset: 0, endOffset: 1, quote: '' }

describe('DocumentView: Markdown 보기', () => {
  it('고치는 중에 그 문서로 가라는 부탁이 오면 읽기로 바꾼다', async () => {
    const view = render(<DocumentView {...propsFor(A)} />)
    await toEdit()
    expect(await screen.findByTestId('edit-pane')).toBeTruthy()
    view.rerender(<DocumentView {...propsFor(A, { markdownJumpRequest: jump })} />)
    await waitFor(() => expect(screen.queryByTestId('read-pane')).not.toBeNull())
    expect(seen.pane?.jumpRequest).toEqual(jump)
  })

  it('고치는 중에 이 문서의 메모 신호가 오면 읽기로 바꾸고, 다시 고치기로 가면 그대로 둔다', async () => {
    const highlight = { id: 'm1', anchor: { docId: A } }
    render(<PaneIdContext.Provider value="left"><DocumentView {...propsFor(A, { persistentHighlights: [highlight] })} /></PaneIdContext.Provider>)
    await toEdit()
    await screen.findByTestId('edit-pane')
    await act(async () => { emitPointSignal({ from: 'right', channel: 'blue', target: { kind: 'memo', memoId: 'm1' } } as never) })
    expect(screen.queryByTestId('read-pane')).not.toBeNull()
    await toEdit()
    expect(await screen.findByTestId('edit-pane')).toBeTruthy()
  })

  it('편집 · 원문에서 인쇄하면 저장 전 글을 그려 인쇄 창에 넘긴다', async () => {
    const session = createMarkdownSession('C:/vault', A, { text: '옛 글\n', bom: false, hash: 'h' } as never, () => undefined)
    session.session.edit(() => '# 지금 글\n\n- [x] 끝난 일\n')
    render(<DocumentView {...propsFor(A)} />)
    await toEdit()
    await screen.findByTestId('edit-pane')
    await act(async () => { window.dispatchEvent(new CustomEvent('iwae:print')) })
    await waitFor(() => expect(seen.print?.source.kind).toBe('markdown'))
    const html = seen.print!.source.html as string
    expect(html).toContain('지금 글')
    expect(html).toContain('checked')
  })

  it('편집 화면의 Ctrl+0 은 100% 로 돌린다', async () => {
    window.localStorage.setItem('iwae:md-zoom:v1', '150')
    window.localStorage.setItem('iwae:md-fit:v1', 'off')
    render(<DocumentView {...propsFor(A)} />)
    await toEdit()
    await screen.findByTestId('edit-pane')
    expect(seen.edit?.zoom).toBe(150)
    await act(async () => { window.dispatchEvent(new CustomEvent('iwae:zoom', { detail: 'fit' })) })
    expect(seen.edit?.zoom).toBe(100)
  })

  it('검색어는 문서마다 두고, 검색어를 바꾼 결과만 그 자리로 간다', async () => {
    const view = render(<DocumentView {...propsFor(A, { searchSlot: document.body })} />)
    fireEvent.change(screen.getByLabelText('Markdown 검색어'), { target: { value: '제목' } })
    expect(seen.pane?.searchQuery).toBe('제목')
    const hit = { index: 0, before: '', quote: '제목', after: '' }
    act(() => { seen.pane!.onSearchHits([hit], 0, false) })
    expect(seen.pane?.searchJump).toBeNull()
    act(() => { seen.pane!.onSearchHits([hit], 0, true) })
    expect(seen.pane?.searchJump).toMatchObject({ index: 0 })
    view.rerender(<DocumentView {...propsFor(B, { searchSlot: document.body })} />)
    expect(seen.pane?.searchQuery).toBe('')
    expect(seen.pane?.searchJump).toBeNull()
    view.rerender(<DocumentView {...propsFor(A, { searchSlot: document.body })} />)
    expect(seen.pane?.searchQuery).toBe('제목')
  })
})

describe('DocumentView: PDF 인쇄', () => {
  it('지금 쪽과 PDF 위 편집을 인쇄 창에 넘긴다', async () => {
    const meta = { docId: 'd1', title: 'P', pageCount: 1, pageSizes: [[600, 800]], sha256: 'x', hasText: true }
    const overlays = [{ id: 'o1', kind: 'text', page: 0 }]
    render(<DocumentView {...propsFor(A, { tab: { id: 'd1', title: 'P', kind: 'pdf' }, meta, overlays })} />)
    await act(async () => { window.dispatchEvent(new CustomEvent('iwae:print')) })
    await screen.findByRole('dialog', { name: '인쇄' })
    expect(seen.print?.source).toMatchObject({ kind: 'pdf', docId: 'd1', pageCount: 1, page: 1, extras: { overlays } })
    act(() => seen.print?.onClose())
    expect(screen.queryByRole('dialog', { name: '인쇄' })).toBeNull()
  })
})
