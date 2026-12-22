// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EMPTY_MEMO_NOTE, type MemoNote } from '../../core/memoNote'
import { MemoNoteContext, type MemoNoteApi } from '../../pdf/memoNoteContext'
import { shownQuote } from '../../pdf/shownQuote'
import { MarkdownPane } from './MarkdownPane'
import { PaneIdContext, WorkspaceContext, getAttachRequest, getRoutedMemoDraft, setAttachRequest, setRoutedMemoDraft, resetNoOpenNoteAnnouncements, type WorkspaceLink } from '../workspace/workspaceContext'
import { DEFAULT_CHANNELS } from '../workspace/workspaceChannels'
import { resetPointSignals } from '../workspace/workspaceSignal'

const NOTE = '노트/N.iwnote'

beforeEach(() => {
  resetPointSignals()
  setRoutedMemoDraft(null)
  setAttachRequest(null)
  resetNoOpenNoteAnnouncements()
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10, toJSON: () => ({}) }) as DOMRect
})
afterEach(cleanup)

const noteApi = (overrides: Partial<MemoNoteApi> = {}): MemoNoteApi => ({
  entries: [{ path: NOTE, title: 'N' }],
  openPath: null,
  openTitle: null,
  openNote: null,
  open: vi.fn(),
  create: vi.fn().mockResolvedValue(null),
  updateOpen: vi.fn(),
  noteAt: () => EMPTY_MEMO_NOTE,
  updateNoteAt: vi.fn(),
  notesOf: () => [],
  ...overrides,
})

const link = (overrides: Partial<WorkspaceLink> = {}): WorkspaceLink => ({
  channels: DEFAULT_CHANNELS,
  memoNoteTargetFor: () => null,
  visibleNotePathsFor: () => [],
  pinTab: vi.fn(),
  openNoteBeside: vi.fn().mockResolvedValue(null),
  resolveNoteFor: vi.fn().mockResolvedValue(null),
  revealMemo: vi.fn(),
  ...overrides,
})

function mount(api: MemoNoteApi, workspace: WorkspaceLink, onCreated = vi.fn(), interactionMode: 'text' | 'lasso' = 'text') {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoNoteContext.Provider value={api}>
      <WorkspaceContext.Provider value={workspace}>
        <PaneIdContext.Provider value="left">{children}</PaneIdContext.Provider>
      </WorkspaceContext.Provider>
    </MemoNoteContext.Provider>
  )
  return render(
    <MarkdownPane sourceFileId="md-id" path="docs/guide.md" title="Guide" source={'## 중요한 제목\n\n본문입니다.'} interactionMode={interactionMode} onBoxHighlightCreated={onCreated} boxHighlights={[]} />,
    { wrapper },
  )
}

const selectHeading = () => {
  const heading = screen.getByRole('heading', { name: '중요한 제목' })
  const range = document.createRange()
  range.selectNodeContents(heading)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  fireEvent.mouseUp(screen.getByRole('article', { name: 'Guide' }))
}

/** 영역 선택 도구로 끈다: 글 칸들의 자리를 한 상자로 모의해 영역에 들어오게 한다 */
const lassoDrag = () => {
  const rect = { x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 400, width: 400, height: 400, toJSON: () => ({}) } as DOMRect
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect)
  const host = document.querySelector('[data-markdown-pane]')!
  fireEvent.pointerDown(host, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
  fireEvent.pointerUp(window, { clientX: 200, clientY: 200, pointerId: 1 })
}

describe('MarkdownPane — 영역 캡처는 보이는 노트가 없으면 노트를 열지 않고 넣는다', () => {
  it('노트를 열지 않고 노트 끝에 메모 블록을 넣고 알린다', async () => {
    const messages: string[] = []
    window.addEventListener('iwae:action-feedback', (event) => { messages.push((event as CustomEvent<string>).detail) })
    const updateNoteAt = vi.fn()
    const created = vi.fn()
    const workspace = link({ resolveNoteFor: vi.fn().mockResolvedValue(NOTE) })
    mount(noteApi({ updateNoteAt }), workspace, created, 'lasso')
    lassoDrag()
    await waitFor(() => expect(updateNoteAt).toHaveBeenCalled())
    expect(workspace.openNoteBeside).not.toHaveBeenCalled()
    expect(updateNoteAt.mock.calls[0]![0]).toBe(NOTE)
    const next = updateNoteAt.mock.calls[0]![1](EMPTY_MEMO_NOTE) as MemoNote
    expect(next.blocks.at(-1)).toMatchObject({ kind: 'memo' })
    expect(created).toHaveBeenCalledWith(expect.objectContaining({ kind: 'region' }))
    expect(getRoutedMemoDraft()).toBeNull()
    expect(messages.some((message) => message.startsWith('캡처를 「N」 노트에 넣었습니다'))).toBe(true)
  })

  it('보이는 노트가 있으면 그 노트의 초안 카드로 간다', async () => {
    const workspace = link({ memoNoteTargetFor: () => NOTE })
    const updateNoteAt = vi.fn()
    mount(noteApi({ updateNoteAt }), workspace, vi.fn(), 'lasso')
    lassoDrag()
    await waitFor(() => expect(getRoutedMemoDraft()).not.toBeNull())
    expect(workspace.resolveNoteFor).not.toHaveBeenCalled()
    expect(updateNoteAt).not.toHaveBeenCalled()
  })
})

describe('MarkdownPane — 새 메모는 노트 탭으로 간다(노트 바는 없다)', () => {
  it('같은 색 창에 노트 탭이 보이면 그 노트로 초안을 보낸다', async () => {
    const workspace = link({ memoNoteTargetFor: () => NOTE })
    mount(noteApi(), workspace)
    selectHeading()
    await waitFor(() => expect(getRoutedMemoDraft()).not.toBeNull())
    expect(getRoutedMemoDraft()!.path).toBe(NOTE)
    expect(workspace.openNoteBeside).not.toHaveBeenCalled()
  })

  it('같은 색 창에 보이는 노트의 초안에는 고른 글이 원문으로 간다', async () => {
    const workspace = link({ memoNoteTargetFor: () => NOTE })
    mount(noteApi(), workspace)
    selectHeading()
    await waitFor(() => expect(getRoutedMemoDraft()).not.toBeNull())
    expect(getRoutedMemoDraft()!.highlight.anchor.quote).toBe('중요한 제목')
  })

  it('새 메모 칸이 포커스를 가져가 화면 선택이 사라져도 고른 글을 복사하고 찾을 수 있다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }))
    const view = mount(noteApi(), link({ memoNoteTargetFor: () => NOTE }))
    selectHeading()
    await waitFor(() => expect(getRoutedMemoDraft()).not.toBeNull())
    window.getSelection()?.removeAllRanges()
    expect(shownQuote()).toBe('중요한 제목')
    // 한글 자판이면 key 가 'ㅊ' 으로 온다
    fireEvent.keyDown(window, { key: 'ㅊ', code: 'KeyC', ctrlKey: true })
    expect(writeText).toHaveBeenCalledWith('중요한 제목')
    view.unmount()
    expect(shownQuote()).toBe('')
    vi.unstubAllGlobals()
  })

  it('보이는 노트가 없으면 노트를 열지 않고 알리기만 한다(초안·형광펜도 없다)', async () => {
    const messages: string[] = []
    const listen = (event: Event) => { messages.push((event as CustomEvent<string>).detail) }
    window.addEventListener('iwae:action-feedback', listen)
    const created = vi.fn()
    const workspace = link({ openNoteBeside: vi.fn().mockResolvedValue(NOTE) })
    const api = noteApi()
    mount(api, workspace, created)
    selectHeading()
    await waitFor(() => expect(messages.some((message) => message.startsWith('열린 노트가 없습니다'))).toBe(true))
    window.removeEventListener('iwae:action-feedback', listen)
    await act(async () => { await Promise.resolve() })
    expect(workspace.openNoteBeside).not.toHaveBeenCalled()
    expect(workspace.resolveNoteFor).not.toHaveBeenCalled()
    expect(getRoutedMemoDraft()).toBeNull()
    expect(created).not.toHaveBeenCalled()
    expect(api.updateNoteAt).not.toHaveBeenCalled()
    // 고른 글은 그대로 남는다
    expect(window.getSelection()?.toString()).toBe('중요한 제목')
  })

  it('쓰지 않고 비워 두면 아무것도 남지 않고, 글을 쓰면 형광펜을 만들고 그 노트에 끼운다', async () => {
    const created = vi.fn()
    const api = noteApi()
    mount(api, link({ memoNoteTargetFor: () => NOTE }), created)
    selectHeading()
    await waitFor(() => expect(getRoutedMemoDraft()).not.toBeNull())
    act(() => getRoutedMemoDraft()!.cancel())
    await waitFor(() => expect(getRoutedMemoDraft()).toBeNull())
    expect(created).not.toHaveBeenCalled()

    selectHeading()
    await waitFor(() => expect(getRoutedMemoDraft()).not.toBeNull())
    act(() => getRoutedMemoDraft()!.save({ text: '쓴 글', html: '' }, undefined, 0))
    expect(created).toHaveBeenCalledTimes(1)
    expect(api.updateNoteAt).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.updateNoteAt).mock.calls[0]![0]).toBe(NOTE)
    const next = vi.mocked(api.updateNoteAt).mock.calls[0]![1]({ version: 1, blocks: [] } as MemoNote)
    expect(next.blocks.map((block) => block.kind)).toEqual(['memo'])
  })

  it('원문 더하기 요청이 있으면 고른 글은 새 메모가 아니라 그 카드의 원문이 된다', async () => {
    const created = vi.fn()
    const api = noteApi()
    const workspace = link()
    mount(api, workspace, created)
    setAttachRequest({ path: NOTE, key: 'card' })
    selectHeading()
    await waitFor(() => expect(api.updateNoteAt).toHaveBeenCalledTimes(1))
    expect(vi.mocked(api.updateNoteAt).mock.calls[0]![0]).toBe(NOTE)
    expect(created).toHaveBeenCalledTimes(1)
    expect(getAttachRequest()).toBeNull()
    expect(getRoutedMemoDraft()).toBeNull()
    expect(workspace.openNoteBeside).not.toHaveBeenCalled()
  })
})

describe('MarkdownPane — 메모 위 마우스 올림 보고는 떠나거나 사라지면 기다리던 프레임을 거둔다', () => {
  const stubFrames = () => {
    const callbacks = new Map<number, FrameRequestCallback>()
    let next = 1
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { const id = next++; callbacks.set(id, callback); return id })
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { callbacks.delete(id) })
    return { callbacks, request, cancel }
  }
  afterEach(() => vi.restoreAllMocks())

  it('포인터가 칸을 떠나면 기다리던 프레임을 취소한다', () => {
    const frames = stubFrames()
    mount(noteApi(), link())
    const article = screen.getByRole('article', { name: 'Guide' })
    const before = new Set(frames.callbacks.keys())
    fireEvent.pointerMove(article, { clientX: 5, clientY: 5 })
    const pending = [...frames.callbacks.keys()].filter((id) => !before.has(id))
    expect(pending).toHaveLength(1)
    fireEvent.pointerLeave(article)
    expect(frames.cancel).toHaveBeenCalledWith(pending[0])
    expect(frames.callbacks.has(pending[0]!)).toBe(false)
  })

  it('칸이 사라지면 기다리던 프레임을 취소한다', () => {
    const frames = stubFrames()
    const view = mount(noteApi(), link())
    const before = new Set(frames.callbacks.keys())
    fireEvent.pointerMove(screen.getByRole('article', { name: 'Guide' }), { clientX: 5, clientY: 5 })
    const pending = [...frames.callbacks.keys()].filter((id) => !before.has(id))
    expect(pending).toHaveLength(1)
    view.unmount()
    expect(frames.cancel).toHaveBeenCalledWith(pending[0])
  })
})
