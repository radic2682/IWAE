// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), image: vi.fn() }))

vi.mock('../../../bridge/markdownFile', async () => {
  const actual = await vi.importActual<typeof import('../../../bridge/markdownFile')>('../../../bridge/markdownFile')
  return { ...actual, markdownAbsolutePath: async (_root: string, path: string) => `C:/v/${path}`, readMarkdownDisk: bridge.read, writeMarkdownDisk: bridge.write }
})
vi.mock('../../../bridge/markdownImages', () => ({ saveMarkdownImage: bridge.image }))

import { MarkdownConflictError } from '../../../bridge/markdownFile'
import { flushCanvasSaves } from '../../notes/useCanvasAutosave'
import { dropMarkdownSessions, resetMarkdownSessions, retargetMarkdownSessions } from './editSessions'
import { MarkdownEditPane, type MarkdownEditPaneProps } from './MarkdownEditPane'

const DISK = { text: '원래 글\n', bom: false, hash: 'h1' }
const props = (extra: Partial<MarkdownEditPaneProps> = {}): MarkdownEditPaneProps => ({
  path: 'n.md', vaultRoot: 'C:/v', title: 'n', theme: 'light', zoom: 100, mode: 'source',
  onModeChange: vi.fn(), externalText: DISK.text, onSaved: vi.fn(), ...extra,
})
const area = (): HTMLTextAreaElement => screen.getByRole('textbox', { name: 'Markdown 원문' }) as HTMLTextAreaElement
const open = async (extra: Partial<MarkdownEditPaneProps> = {}) => {
  const view = render(<MarkdownEditPane {...props(extra)} />)
  await screen.findByRole('textbox', { name: 'Markdown 원문' })
  return view
}
const type = (value: string) => fireEvent.input(area(), { target: { value } })
const save = () => fireEvent.keyDown(area(), { key: 's', ctrlKey: true })
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
/** 저장이 충돌로 막히게 한다 */
const conflictOnSave = () => {
  bridge.write.mockRejectedValue(new MarkdownConflictError())
  bridge.read.mockResolvedValue({ text: '남이 쓴 글', bom: false, hash: 'h9' })
}

beforeEach(() => {
  bridge.read.mockReset().mockResolvedValue(DISK)
  bridge.write.mockReset().mockResolvedValue('h2')
})
afterEach(() => { vi.useRealTimers(); cleanup(); resetMarkdownSessions() })

describe('열 때 앱이 가진 옛 글', () => {
  it('디스크에서 새로 읽은 글을 옛 글로 바꾸지 않는다(StrictMode 에서도)', async () => {
    bridge.read.mockResolvedValue({ text: '밖에서 고친 새 글', bom: false, hash: 'h2' })
    render(<StrictMode><MarkdownEditPane {...props({ externalText: '옛 글' })} /></StrictMode>)
    await screen.findByRole('textbox', { name: 'Markdown 원문' })
    await settle()
    expect(area().value).toBe('밖에서 고친 새 글')
  })

  it('연 뒤에 바뀐 앱의 글은 받는다', async () => {
    const view = await open()
    view.rerender(<MarkdownEditPane {...props({ externalText: '감시가 알려 온 글' })} />)
    await waitFor(() => expect(area().value).toBe('감시가 알려 온 글'))
  })
})

describe('저장하지 못한 고침', () => {
  it('충돌 중에 닫았다 다시 열면 글과 충돌 줄이 그대로다', async () => {
    const view = await open()
    conflictOnSave()
    type('내 글'); save()
    await screen.findByText('파일이 다른 곳에서 바뀌었습니다.')
    type('내 글 더')
    view.unmount()
    await settle()
    await open()
    expect(area().value).toBe('내 글 더')
    expect(screen.getByText('파일이 다른 곳에서 바뀌었습니다.')).toBeTruthy()
  })

  it('저장에 실패한 채 닫았다 다시 열면 글과 오류 줄이 그대로이고 다시 저장할 수 있다', async () => {
    const view = await open()
    bridge.write.mockRejectedValue(new Error('읽기 전용'))
    type('내 글')
    view.unmount()
    await settle()
    await open()
    expect(area().value).toBe('내 글')
    expect(screen.getByText('읽기 전용')).toBeTruthy()
    bridge.write.mockReset().mockResolvedValue('h2')
    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(bridge.write).toHaveBeenCalledWith('C:/v', 'C:/v/n.md', '내 글', false, 'h1'))
  })

  it('저장 중에 바로 다시 열면 같은 상태를 이어받는다(디스크의 옛 글을 읽지 않는다)', async () => {
    const view = await open()
    let finish!: (hash: string) => void
    bridge.write.mockImplementation(() => new Promise<string>((resolve) => { finish = resolve }))
    type('저장 중인 글')
    view.unmount()
    await open()
    expect(area().value).toBe('저장 중인 글')
    await act(async () => { finish('h2') })
  })

  it('저장이 끝난 것은 남기지 않고 다시 열 때 디스크를 읽는다', async () => {
    const view = await open()
    type('저장할 글')
    view.unmount()
    await settle()
    bridge.read.mockResolvedValue({ text: '그 뒤 밖에서 바뀐 글', bom: false, hash: 'h3' })
    await open()
    expect(area().value).toBe('그 뒤 밖에서 바뀐 글')
  })

  it('다른 Vault 의 같은 경로에는 이어 붙이지 않는다', async () => {
    const view = await open()
    bridge.write.mockRejectedValue(new Error('x'))
    type('첫 Vault 글')
    view.unmount()
    await settle()
    await open({ vaultRoot: 'C:/w' })
    expect(area().value).toBe('원래 글\n')
  })

  it('이름이 바뀌면 새 경로가 이어받고 새 경로에 쓴다', async () => {
    const view = await open()
    bridge.write.mockRejectedValue(new Error('x'))
    type('내 글')
    act(() => retargetMarkdownSessions('C:/v', (path) => (path === 'n.md' ? 'm.md' : path)))
    view.unmount()
    await settle()
    bridge.write.mockReset().mockResolvedValue('h2')
    await open({ path: 'm.md' })
    expect(area().value).toBe('내 글')
    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(bridge.write).toHaveBeenCalledWith('C:/v', 'C:/v/m.md', '내 글', false, 'h1'))
  })

  it('지운 파일의 고침은 버리고 다시 쓰지 않는다', async () => {
    const view = await open()
    type('지울 글')
    dropMarkdownSessions('C:/v', (path) => path === 'n.md')
    view.unmount()
    await settle()
    await flushCanvasSaves()
    expect(bridge.write).not.toHaveBeenCalled()
  })
})

describe('닫기 전 저장', () => {
  it('저장이 끝날 때까지 기다린다', async () => {
    await open()
    let finish!: (hash: string) => void
    bridge.write.mockImplementation(() => new Promise<string>((resolve) => { finish = resolve }))
    type('닫기 전 글')
    let done = false
    const flushing = flushCanvasSaves().then(() => { done = true })
    await settle()
    expect(done).toBe(false)
    await act(async () => { finish('h2'); await flushing })
    expect(done).toBe(true)
  })

  it('충돌 · 오류가 남으면 실패로 알린다(닫힌 문서도)', async () => {
    const view = await open()
    conflictOnSave()
    type('내 글')
    view.unmount()
    await settle()
    await expect(flushCanvasSaves()).rejects.toThrow('n.md')
    // 노트 하나만 내리는 호출은 막지 않는다
    await expect(flushCanvasSaves('a.canvas')).resolves.toBeUndefined()
  })

  it('끝나지 않는 저장은 잠시 뒤 실패로 알린다', async () => {
    await open()
    bridge.write.mockImplementation(() => new Promise<string>(() => undefined))
    type('멈춘 저장')
    vi.useFakeTimers()
    const result = flushCanvasSaves().then(() => 'ok', () => 'failed')
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(result).resolves.toBe('failed')
  })

  it('밖에서 지워진 파일의 닫힌 고침은 한 번만 알려 Vault 전환을 영영 막지 않는다', async () => {
    const view = await open()
    bridge.write.mockRejectedValue(new Error('x'))
    type('내 글')
    view.unmount()
    await settle()
    bridge.read.mockRejectedValue(new Error('not found'))
    await expect(flushCanvasSaves()).rejects.toThrow('n.md')
    await expect(flushCanvasSaves()).resolves.toBeUndefined()
  })
})
