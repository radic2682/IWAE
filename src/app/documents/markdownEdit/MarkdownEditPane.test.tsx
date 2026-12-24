// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarkdownEditMode } from '../../../core/markdownEditMode'

const bridge = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), image: vi.fn() }))

vi.mock('../../../bridge/markdownFile', async () => {
  const actual = await vi.importActual<typeof import('../../../bridge/markdownFile')>('../../../bridge/markdownFile')
  return { ...actual, markdownAbsolutePath: async (_root: string, path: string) => `C:/v/${path}`, readMarkdownDisk: bridge.read, writeMarkdownDisk: bridge.write }
})
vi.mock('@tauri-apps/plugin-fs', () => ({ readFile: async () => new Uint8Array([137, 80, 78, 71]) }))
vi.mock('../../../bridge/markdownImages', () => ({ saveMarkdownImage: bridge.image }))

import { MarkdownConflictError } from '../../../bridge/markdownFile'
import { MarkdownEditPane, type MarkdownEditPaneProps } from './MarkdownEditPane'

const DISK = { text: '# 제목\n\n본문\n', bom: false, hash: 'h1' }

function pane(mode: MarkdownEditMode, extra: Partial<MarkdownEditPaneProps> = {}) {
  const props: MarkdownEditPaneProps = {
    path: 'n.md', vaultRoot: 'C:/v', title: 'n', theme: 'light', zoom: 100, mode,
    onModeChange: vi.fn(), externalText: DISK.text, onSaved: vi.fn(), ...extra,
  }
  return { props, view: render(<MarkdownEditPane {...props} />) }
}

const area = (): HTMLTextAreaElement => screen.getByRole('textbox', { name: 'Markdown 원문' }) as HTMLTextAreaElement
const waitSource = async () => { await screen.findByRole('textbox', { name: 'Markdown 원문' }) }

beforeEach(() => {
  // jsdom 에는 글자 범위의 자리가 없다: 편집기가 다음 그림에서 커서로 굴릴 때 찾는다
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  bridge.read.mockReset().mockResolvedValue(DISK)
  bridge.write.mockReset().mockResolvedValue('h2')
  bridge.image.mockReset()
})
afterEach(() => { vi.useRealTimers(); cleanup() })

describe('Markdown 고치기 칸', () => {
  it('열기만 하고 고치지 않으면 파일을 쓰지 않는다(편집 · 원문 · 나란히 모두)', async () => {
    for (const mode of ['wysiwyg', 'source', 'split'] as const) {
      const { view } = pane(mode)
      await waitFor(() => expect(document.querySelector(`[data-md-edit="${mode}"]`)).not.toBeNull())
      vi.useFakeTimers()
      await vi.advanceTimersByTimeAsync(3000)
      vi.useRealTimers()
      view.unmount()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(bridge.write).not.toHaveBeenCalled()
  })

  it('원문을 고치면 800ms 뒤에 한 번 저장하고 앱에 알린다', async () => {
    const { props } = pane('source')
    await waitSource()
    vi.useFakeTimers()
    fireEvent.input(area(), { target: { value: '# 제목\n\n고친 본문\n' } })
    await vi.advanceTimersByTimeAsync(799)
    expect(bridge.write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2)
    expect(bridge.write).toHaveBeenCalledTimes(1)
    expect(bridge.write).toHaveBeenCalledWith('C:/v', 'C:/v/n.md', '# 제목\n\n고친 본문\n', false, 'h1')
    expect(props.onSaved).toHaveBeenCalledWith('n.md', '# 제목\n\n고친 본문\n')
  })

  it('Ctrl+S 는 기다리지 않고 바로 저장한다', async () => {
    pane('source')
    await waitSource()
    fireEvent.input(area(), { target: { value: '바뀜' } })
    fireEvent.keyDown(area(), { key: 's', ctrlKey: true })
    await waitFor(() => expect(bridge.write).toHaveBeenCalledTimes(1))
    expect(bridge.write.mock.calls[0]?.[2]).toBe('바뀜')
  })

  it('CRLF 파일은 원문에서 고쳐도 CRLF 로 저장한다', async () => {
    bridge.read.mockResolvedValue({ text: '가\r\n나\r\n', bom: false, hash: 'h1' })
    pane('source', { externalText: '가\r\n나\r\n' })
    await waitSource()
    expect(area().value).toBe('가\n나\n')
    fireEvent.input(area(), { target: { value: '가\n나\n다\n' } })
    fireEvent.keyDown(area(), { key: 's', ctrlKey: true })
    await waitFor(() => expect(bridge.write).toHaveBeenCalled())
    expect(bridge.write.mock.calls[0]?.[2]).toBe('가\r\n나\r\n다\r\n')
  })

  it('목록 줄에서 Enter 를 누르면 다음 항목을 이어 쓴다', async () => {
    bridge.read.mockResolvedValue({ text: '- 가', bom: false, hash: 'h1' })
    pane('source', { externalText: '- 가' })
    await waitSource()
    area().setSelectionRange(3, 3)
    fireEvent.keyDown(area(), { key: 'Enter' })
    expect(area().value).toBe('- 가\n- ')
  })

  it('방식을 바꿔도 고친 글이 이어진다', async () => {
    const { props, view } = pane('source')
    await waitSource()
    fireEvent.input(area(), { target: { value: '# 제목\n\n새로 쓴 글\n' } })
    view.rerender(<MarkdownEditPane {...props} mode="wysiwyg" />)
    await waitFor(() => expect(document.querySelector('.md-edit-article')?.textContent).toContain('새로 쓴 글'))
    view.rerender(<MarkdownEditPane {...props} mode="split" />)
    await waitFor(() => expect(area().value).toBe('# 제목\n\n새로 쓴 글\n'))
    await waitFor(() => expect(document.querySelector('.md-preview-article')?.textContent).toContain('새로 쓴 글'))
    // 모양만 바꿨으니 아직 쓰지 않는다(고친 것은 자동 저장을 기다린다)
    expect(bridge.write).not.toHaveBeenCalled()
  })

  it('편집으로 열어 모양이 달라질 글이면 알림과 원문 단추를 보인다', async () => {
    bridge.read.mockResolvedValue({ text: '제목\n===\n\n본문\n', bom: false, hash: 'h1' })
    const { props } = pane('wysiwyg', { externalText: '제목\n===\n\n본문\n' })
    const button = await screen.findByRole('button', { name: '원문으로 고치기' })
    fireEvent.click(button)
    expect(props.onModeChange).toHaveBeenCalledWith('source')
  })

  it('그대로 돌아오는 글에는 알림이 없다', async () => {
    pane('wysiwyg')
    await waitFor(() => expect(document.querySelector('.md-edit-article')).not.toBeNull())
    expect(screen.queryByRole('button', { name: '원문으로 고치기' })).toBeNull()
  })

  it('UTF-8 이 아닌 파일은 고치지 않고 이유를 알린다', async () => {
    bridge.read.mockResolvedValue(null)
    pane('source')
    expect(await screen.findByText('이 파일은 UTF-8이 아니어서 여기서 고칠 수 없습니다.')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Markdown 원문' })).toBeNull()
  })

  it('그림을 붙여 넣으면 저장하고 상대 경로 링크를 끼워 넣는다', async () => {
    bridge.image.mockResolvedValue({ link: 'images/n-20261207-235500.png', absolutePath: 'C:/v/images/n-20261207-235500.png', reused: false })
    pane('source')
    await waitSource()
    const file = new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array([1, 2, 3]).buffer })
    fireEvent.paste(area(), { clipboardData: { files: [file], items: [], getData: () => '' } })
    await waitFor(() => expect(area().value).toContain('![](images/n-20261207-235500.png)'))
    expect(bridge.image).toHaveBeenCalledWith('C:/v/n.md', expect.any(Uint8Array), 'png')
  })

  it('디스크가 밖에서 바뀌면 충돌 줄을 보이고, 그쪽 내용을 불러올 수 있다', async () => {
    pane('source')
    await waitSource()
    bridge.write.mockRejectedValueOnce(new MarkdownConflictError())
    bridge.read.mockResolvedValue({ text: '다른 프로그램이 쓴 글', bom: false, hash: 'h9' })
    fireEvent.input(area(), { target: { value: '내가 고친 글' } })
    fireEvent.keyDown(area(), { key: 's', ctrlKey: true })
    expect(await screen.findByText('파일이 다른 곳에서 바뀌었습니다.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '그쪽 내용 불러오기' }))
    await waitFor(() => expect(area().value).toBe('다른 프로그램이 쓴 글'))
    expect(bridge.write).toHaveBeenCalledTimes(1)
  })

  it('충돌에서 내 내용으로 덮어쓰기를 고르면 그때 쓴다', async () => {
    pane('source')
    await waitSource()
    bridge.write.mockRejectedValueOnce(new MarkdownConflictError())
    bridge.read.mockResolvedValue({ text: '다른 글', bom: false, hash: 'h9' })
    fireEvent.input(area(), { target: { value: '내 글' } })
    fireEvent.keyDown(area(), { key: 's', ctrlKey: true })
    fireEvent.click(await screen.findByRole('button', { name: '내 내용으로 덮어쓰기' }))
    await waitFor(() => expect(bridge.write).toHaveBeenCalledTimes(2))
    expect(bridge.write.mock.calls[1]).toEqual(['C:/v', 'C:/v/n.md', '내 글', false, 'h9'])
  })

  it('고친 채 닫으면 닫을 때 저장한다', async () => {
    const { view } = pane('source')
    await waitSource()
    fireEvent.input(area(), { target: { value: '닫기 전에 고침' } })
    await act(async () => { view.unmount() })
    await waitFor(() => expect(bridge.write).toHaveBeenCalledTimes(1))
    expect(bridge.write.mock.calls[0]?.[2]).toBe('닫기 전에 고침')
  })

  it('Ctrl+휠은 Markdown 배율을 바꾼다(원문에서도)', async () => {
    const onZoomChange = vi.fn()
    pane('source', { onZoomChange })
    await waitSource()
    const root = document.querySelector('.md-edit-pane') as HTMLElement
    await waitFor(() => {
      fireEvent.wheel(root, { deltaY: -100, ctrlKey: true })
      expect(onZoomChange).toHaveBeenCalledWith(110)
    })
    onZoomChange.mockClear()
    fireEvent.wheel(root, { deltaY: 100 })
    expect(onZoomChange).not.toHaveBeenCalled()
  })

  it('고른 글을 끌어 옮기지 않는다(dragstart 를 막는다)', async () => {
    pane('wysiwyg')
    const dom = await waitFor(() => { const e = document.querySelector('.md-edit-article'); if (e === null) throw new Error('x'); return e })
    const editor = (dom as unknown as { editor: import('@tiptap/core').Editor }).editor
    editor.commands.setTextSelection({ from: 1, to: 3 })
    const event = new Event('dragstart', { cancelable: true, bubbles: true })
    dom.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })
})

describe('Markdown 고치기 칸: 단축키 · 끌어 놓기', () => {
  it('Ctrl+S 는 바로 저장하고 Ctrl+K 는 링크 칸을 연다(원문). 앱 단축키로는 넘어가지 않는다', async () => {
    pane('source')
    await waitSource()
    const seen = vi.fn()
    window.addEventListener('keydown', seen)
    fireEvent.input(area(), { target: { value: '# 고침\n' } })
    fireEvent.keyDown(area(), { key: 's', code: 'KeyS', ctrlKey: true })
    await waitFor(() => expect(bridge.write).toHaveBeenCalledTimes(1), { timeout: 400 })
    fireEvent.keyDown(area(), { key: 'k', code: 'KeyK', ctrlKey: true })
    expect(screen.getByRole('textbox', { name: '링크 주소' })).toBeDefined()
    expect(seen).not.toHaveBeenCalled()
    window.removeEventListener('keydown', seen)
  })

  it('편집 화면에서도 Ctrl+S 가 바로 저장한다(웹뷰 단축키 막이가 먼저 막은 키도)', async () => {
    const guard = (event: Event) => event.preventDefault()
    window.addEventListener('keydown', guard, { capture: true })
    pane('wysiwyg')
    await waitFor(() => expect(document.querySelector('.md-edit-article p')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: '구분선' }))
    fireEvent.keyDown(document.querySelector('.md-edit-article')!, { key: 's', code: 'KeyS', ctrlKey: true })
    await waitFor(() => expect(bridge.write).toHaveBeenCalledTimes(1), { timeout: 400 })
    window.removeEventListener('keydown', guard, { capture: true })
  })

  it('편집 화면에서도 Ctrl+K 가 링크 칸을 연다', async () => {
    pane('wysiwyg')
    await waitFor(() => expect(document.querySelector('.md-edit-article')).not.toBeNull())
    fireEvent.keyDown(document.querySelector('.md-edit-article')!, { key: 'k', code: 'KeyK', ctrlKey: true })
    expect(screen.getByRole('textbox', { name: '링크 주소' })).toBeDefined()
  })

  it('탐색기에서 놓은 그림은 저장하고 링크를 넣는다', async () => {
    bridge.image.mockResolvedValue({ link: 'images/a.png' })
    pane('source')
    await waitSource()
    fireEvent(document.querySelector('[data-md-edit-pane]')!, new CustomEvent('iwae:pdf-image-drop', { detail: { paths: ['C:/x/a.png'], point: { x: 1, y: 1 } } }))
    await waitFor(() => expect(area().value).toContain('![](images/a.png)'))
  })
})
