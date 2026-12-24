// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DocumentView, type DocumentViewProps } from './DocumentView'
import { createShape } from '../../core/pdfOverlays'

const pane = vi.hoisted(() => ({ current: null as null | { zoomPercent: number; onViewportChange: (viewport: { width: number; height: number }) => void } }))
vi.mock('../../pdf/PdfPane', () => ({ PdfPane: (props: NonNullable<typeof pane.current>) => { pane.current = props; return <div /> } }))
vi.mock('./PdfSearchPanel', () => ({ PdfSearchPanel: () => <div /> }))
vi.mock('./CrossRefPreview', () => ({ CrossRefPreview: () => null }))
vi.mock('./PdfPrintDialog', () => ({ PdfPrintDialog: () => <div role="dialog" aria-label="인쇄" /> }))

const redact = vi.hoisted(() => vi.fn(() => ''))
vi.mock('./markdownRedact', () => ({ redactedMarkdownHtml: redact }))
vi.mock('./pdfPrint', () => ({ printMarkdown: vi.fn() }))
vi.mock('./MarkdownPane', () => ({ MarkdownPane: () => <article className="markdown-pane" /> }))

afterEach(cleanup)

function props(extra: Record<string, unknown> = {}): DocumentViewProps {
  return {
    paneId: 'left',
    state: { tabs: [{ id: 'a', title: 'a', kind: 'pdf' }], activeId: 'a' },
    tab: { id: 'a', title: 'a', kind: 'pdf' },
    meta: { docId: 'a', sha256: 'sha-a', title: 'a', pageCount: 3, pageSizes: [[595, 842], [595, 842], [595, 842]], hasText: true },
    pendingPageRef: { current: null }, readingPositions: {}, recordReadingPosition: () => undefined,
    onViewChange: () => undefined, controllersRef: { current: {} }, shortcutTarget: true, paneActive: true,
    pins: [], pdfViewPrefs: {}, onPdfViewPrefsChange: () => undefined, rotations: {}, sourceHighlights: [], persistentHighlights: [],
    markdownHighlights: [], markdownJumpRequest: null, fullTitle: 'a', placeholder: '', fullscreen: false,
    ...extra,
  } as unknown as DocumentViewProps
}

describe('문서 도구줄과 문서 칸의 이음', () => {
  it('「⋯」의 인쇄가 인쇄 창을 연다', async () => {
    render(<DocumentView {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: '도구 더 보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /인쇄/u }))
    expect(await screen.findByRole('dialog', { name: '인쇄' })).toBeTruthy()
  })

  it('표시를 숨긴 채 그리는 도구를 켜면 표시를 다시 보인다(고르기 도구는 그대로 둔다)', () => {
    const onPdfViewPrefsChange = vi.fn()
    render(<DocumentView {...props({ pdfViewPrefs: { clean: true, marginWriting: true }, onPdfViewPrefsChange })} />)
    act(() => { fireEvent.click(screen.getByRole('button', { name: '손 도구' })) })
    expect(onPdfViewPrefsChange).not.toHaveBeenCalled()
    act(() => { fireEvent.click(screen.getByRole('button', { name: '박스 메모' })) })
    expect(onPdfViewPrefsChange).toHaveBeenCalledWith({ clean: false, marginWriting: true })
  })

  it('Ctrl+P 는 문서를 연 뒤에 그린 가리기 상자까지 넘겨 찍는다', () => {
    const markdown = { tab: { id: 'a.md', title: 'a', kind: 'markdown' }, state: { tabs: [{ id: 'a.md', title: 'a', kind: 'markdown' }], activeId: 'a.md' }, meta: null, markdownSource: '# a', markdownTheme: 'light' }
    const view = render(<DocumentView {...props({ ...markdown, overlays: [] })} />)
    const overlays = [createShape(0, 'redact', { x: 0, y: 0 }, { x: 50, y: 20 })]
    view.rerender(<DocumentView {...props({ ...markdown, overlays })} />)
    act(() => { window.dispatchEvent(new Event('iwae:print')) })
    expect(redact).toHaveBeenCalledWith(expect.any(HTMLElement), overlays, expect.any(Number))
  })
})

describe('문서 칸: 영역 캡처와 실제 크기', () => {
  it('표시를 숨긴 채 영역 캡처를 켜도 표시를 다시 보인다', () => {
    const onPdfViewPrefsChange = vi.fn()
    render(<DocumentView {...props({ pdfViewPrefs: { clean: true }, onPdfViewPrefsChange })} />)
    act(() => { fireEvent.click(screen.getByRole('button', { name: /영역 캡처/u })) })
    expect(onPdfViewPrefsChange).toHaveBeenCalledWith({ clean: false })
  })

  it.each([['single', 1, 1304], ['double', 2, 1304], ['triple', 3, 704]] as const)('「실제 크기」는 %s 보기에서도 쪽 폭이 종이 크기다', (spread, columns, width) => {
    pane.current = null
    render(<DocumentView {...props({ pdfViewPrefs: { spread } })} />)
    act(() => { pane.current!.onViewportChange({ width, height: 800 }) })
    act(() => { fireEvent.click(screen.getByRole('button', { name: '실제 크기' })) })
    // PdfPane 의 셈: 한 줄 폭 = 칸 폭 × 배율, 쪽 폭 = (줄 폭 − 간격) ÷ 장수
    const rowWidth = width * pane.current!.zoomPercent / 100
    expect((rowWidth - 6 * (columns - 1)) / columns).toBeCloseTo(595 * 96 / 72, 3)
  })
})
