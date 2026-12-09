// @vitest-environment jsdom
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DocumentView, type DocumentViewProps } from './DocumentView'
import { requestMarkdownEdit, takeMarkdownEditRequest } from './markdownEdit/pendingEdit'
import { setAppPref } from '../appPrefs'

// 고치는 칸과 읽는 칸은 속이 무겁다: 어떤 방식으로 그려졌는지만 보이는 자리표시로 바꾼다
vi.mock('./markdownEdit/MarkdownEditPane', () => ({
  MarkdownEditPane: ({ mode }: { mode: string }) => <div data-testid="edit-pane" data-mode={mode} />,
}))
vi.mock('./MarkdownPane', () => ({
  MarkdownPane: () => <div data-testid="read-pane" />,
}))

const PATH = '가져온/글.md'

beforeEach(() => {
  setAppPref('markdownEditMode', 'wysiwyg')
  takeMarkdownEditRequest(PATH)
})
afterEach(cleanup)

function Harness({ allowedAtStart, onAllow, forced, extra = {} }: { allowedAtStart: boolean; onAllow?: (path: string) => void; forced?: boolean; extra?: Partial<DocumentViewProps> }) {
  const [allowed, setAllowed] = useState(allowedAtStart)
  const props = {
    paneId: 'left',
    state: { tabs: [{ id: PATH, title: '글', kind: 'markdown' }], activeId: PATH },
    tab: { id: PATH, title: '글', kind: 'markdown' },
    meta: null,
    fullscreen: false,
    onToggleFullscreen: () => undefined,
    pendingPageRef: { current: null },
    readingPositions: {},
    recordReadingPosition: () => undefined,
    onViewChange: () => undefined,
    controllersRef: { current: {} },
    shortcutTarget: true,
    paneActive: true,
    jumpToPage: () => undefined,
    canGoBack: false,
    canGoForward: false,
    onBack: () => undefined,
    onForward: () => undefined,
    pins: [],
    onAddPin: () => '',
    onUpdatePin: () => undefined,
    onRemovePin: () => undefined,
    pdfViewPrefs: {},
    onPdfViewPrefsChange: () => undefined,
    rotations: {},
    onRotationsChange: () => undefined,
    draftHighlight: null,
    onAnchorCreated: () => undefined,
    sourceHighlights: [],
    persistentHighlights: [],
    onPersistentHighlightCreated: () => undefined,
    onPersistentHighlightRemoved: () => undefined,
    onPersistentHighlightUpdated: () => undefined,
    flashHighlightId: null,
    onExternalLink: () => undefined,
    onNavigateBack: () => undefined,
    onNavigateForward: () => undefined,
    markdownSource: '# 제목\n',
    markdownSourceFileId: 'file-1',
    vaultRoot: 'C:/vault',
    markdownTheme: 'light',
    markdownHighlights: [],
    onMarkdownHighlightCreated: () => undefined,
    onMarkdownHighlightRemoved: () => undefined,
    markdownJumpRequest: null,
    onMarkdownJumpHandled: () => undefined,
    placeholder: '',
    fullTitle: '글',
    markdownEditAllowed: forced ?? allowed,
    onAllowMarkdownEdit: (path: string) => { onAllow?.(path); setAllowed(true) },
    ...extra,
  } as unknown as DocumentViewProps
  return <DocumentView {...props} />
}

const switchLabels = () => Array.from(document.querySelectorAll('.md-mode-switch button')).map((button) => button.textContent)

describe('가져온 Markdown 의 편집 허락 문', () => {
  it('허락 안 된 파일은 읽기와 「편집 허용」만 보인다', async () => {
    render(<Harness allowedAtStart={false} />)
    expect(switchLabels()).toEqual(['읽기'])
    expect(screen.getByRole('button', { name: '편집 허용' })).toBeTruthy()
    expect(screen.queryByTestId('edit-pane')).toBeNull()
  })

  it('「편집 허용」을 누르면 허락을 알리고 편집 화면으로 바뀌며, 이제 네 가지 방식이 보인다', async () => {
    const onAllow = vi.fn()
    render(<Harness allowedAtStart={false} onAllow={onAllow} />)
    fireEvent.click(screen.getByRole('button', { name: '편집 허용' }))
    expect(onAllow).toHaveBeenCalledWith(PATH)
    expect((await screen.findByTestId('edit-pane')).getAttribute('data-mode')).toBe('wysiwyg')
    expect(switchLabels()).toEqual(['읽기', '편집', '원문', '나란히'])
    expect(screen.queryByRole('button', { name: '편집 허용' })).toBeNull()
  })

  it('IWAE 에서 만든(허락된) 파일은 처음부터 네 가지 방식이 보인다', async () => {
    render(<Harness allowedAtStart />)
    expect(switchLabels()).toEqual(['읽기', '편집', '원문', '나란히'])
    expect(screen.queryByRole('button', { name: '편집 허용' })).toBeNull()
    expect(screen.queryByTestId('edit-pane')).toBeNull()
  })

  it('Ctrl+E 는 허락 안 된 파일에서 「편집 허용」을 누른 것과 같다', async () => {
    const onAllow = vi.fn()
    setAppPref('markdownEditMode', 'source')
    render(<Harness allowedAtStart={false} onAllow={onAllow} />)
    act(() => { fireEvent.keyDown(window, { key: 'e', ctrlKey: true }) })
    expect(onAllow).toHaveBeenCalledWith(PATH)
    expect((await screen.findByTestId('edit-pane')).getAttribute('data-mode')).toBe('wysiwyg')
    expect(switchLabels()).toEqual(['읽기', '편집', '원문', '나란히'])
  })

  it('허락된 파일의 Ctrl+E 는 읽기 ↔ 마지막으로 쓴 고치는 방식이다', async () => {
    setAppPref('markdownEditMode', 'source')
    render(<Harness allowedAtStart />)
    act(() => { fireEvent.keyDown(window, { key: 'e', ctrlKey: true }) })
    expect((await screen.findByTestId('edit-pane')).getAttribute('data-mode')).toBe('source')
    act(() => { fireEvent.keyDown(window, { key: 'e', ctrlKey: true }) })
    expect(screen.queryByTestId('edit-pane')).toBeNull()
  })

  it('허락 안 된 파일에 남아 있는 편집 요청은 무시하고 읽기로 연다', async () => {
    requestMarkdownEdit(PATH)
    render(<Harness allowedAtStart={false} />)
    expect(screen.queryByTestId('edit-pane')).toBeNull()
    expect(switchLabels()).toEqual(['읽기'])
  })

  it('허락된 파일의 편집 요청(새로 만든 문서)은 편집으로 연다', async () => {
    requestMarkdownEdit(PATH)
    render(<Harness allowedAtStart />)
    expect((await screen.findByTestId('edit-pane')).getAttribute('data-mode')).toBe('wysiwyg')
  })

  it('편집으로 열려 있던 탭도 허락이 없는 상태로 그려지면 읽기다(저장해 둔 고치는 방식으로 복원돼도 같다)', async () => {
    const { rerender } = render(<Harness allowedAtStart forced />)
    act(() => { fireEvent.keyDown(window, { key: 'e', ctrlKey: true }) })
    expect(await screen.findByTestId('edit-pane')).toBeTruthy()
    rerender(<Harness allowedAtStart forced={false} />)
    expect(screen.queryByTestId('edit-pane')).toBeNull()
    expect(switchLabels()).toEqual(['읽기'])
  })
})
