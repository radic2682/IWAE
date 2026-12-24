// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), image: vi.fn() }))

vi.mock('../../../bridge/markdownFile', async () => {
  const actual = await vi.importActual<typeof import('../../../bridge/markdownFile')>('../../../bridge/markdownFile')
  return { ...actual, markdownAbsolutePath: async (_root: string, path: string) => `C:/v/${path}`, readMarkdownDisk: bridge.read, writeMarkdownDisk: bridge.write }
})
vi.mock('../../../bridge/markdownImages', () => ({ saveMarkdownImage: bridge.image }))

import { EXTERNAL_LINK_REQUEST_EVENT } from '../../../bridge/external'
import type { DocNode } from '../../../core/markdownEditCodec'
import { MarkdownEditPane } from './MarkdownEditPane'

const RECT = { left: 100, top: 100, right: 700, bottom: 140, width: 600, height: 40, x: 100, y: 100, toJSON: () => ({}) }
const originals = {
  element: Element.prototype.getBoundingClientRect,
  rangeRect: Range.prototype.getBoundingClientRect,
  rangeRects: Range.prototype.getClientRects,
}

/** jsdom 에는 배치가 없다: 모든 네모를 같은 크기로 돌려줘서 떠 있는 상자가 칸 안에 있다고 보게 한다 */
beforeEach(() => {
  Element.prototype.getBoundingClientRect = function (this: Element) {
    // 칸(host)은 왼쪽으로 더 나와 있어 블록 손잡이가 놓일 여백이 있다
    const left = this.classList.contains('md-edit-host') ? 0 : 100
    return { ...RECT, left, x: left, top: 200, bottom: 220, height: 20, y: 200 } as DOMRect
  }
  Range.prototype.getBoundingClientRect = () => ({ ...RECT, top: 200, bottom: 220, height: 20, y: 200 }) as DOMRect
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
  bridge.read.mockReset()
  bridge.write.mockReset().mockResolvedValue('h2')
})
afterEach(() => {
  cleanup()
  Element.prototype.getBoundingClientRect = originals.element
  Range.prototype.getBoundingClientRect = originals.rangeRect
  Range.prototype.getClientRects = originals.rangeRects
})

async function open(text: string): Promise<Editor> {
  bridge.read.mockResolvedValue({ text, bom: false, hash: 'h1' })
  render(<MarkdownEditPane path="n.md" vaultRoot="C:/v" title="n" theme="light" zoom={100} mode="wysiwyg" onModeChange={vi.fn()} externalText={text} onSaved={vi.fn()} />)
  const dom = await waitFor(() => {
    const element = document.querySelector('.md-edit-article')
    if (element === null) throw new Error('편집기가 아직 없다')
    return element
  })
  const editor = (dom as unknown as { editor: Editor }).editor
  await act(async () => { editor.commands.focus() })
  await waitFor(() => expect(editor.isFocused).toBe(true))
  return editor
}

const key = (editor: Editor, name: string, extra: KeyboardEventInit = {}): void => {
  act(() => { editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, new KeyboardEvent('keydown', { key: name, ...extra, cancelable: true }))) })
}
const popup = (selector: string): HTMLElement | null => document.body.querySelector(selector)

describe('슬래시 메뉴', () => {
  it('/ 를 치면 열두 항목이 뜨고, 글을 치면 걸러진다', async () => {
    const editor = await open('\n')
    await act(async () => { editor.commands.insertContent('/') })
    expect(popup('.md-slash')).not.toBeNull()
    expect(document.querySelectorAll('.md-slash-item')).toHaveLength(12)
    await act(async () => { editor.commands.insertContent('co') })
    expect([...document.querySelectorAll('.md-slash-item')].map((item) => item.textContent)).toEqual(['코드 블록'])
  })

  it('↑↓ 로 고르고 Enter 로 넣는다', async () => {
    const editor = await open('\n')
    await act(async () => { editor.commands.insertContent('/') })
    key(editor, 'ArrowDown')
    expect(document.querySelector('.md-slash-item[aria-selected="true"]')?.textContent).toBe('제목 1')
    key(editor, 'ArrowDown')
    key(editor, 'Enter')
    expect(editor.isActive('heading', { level: 2 })).toBe(true)
    expect(editor.state.doc.textContent).toBe('')
    expect(popup('.md-slash')).toBeNull()
  })

  it('Tab 으로도 고른다', async () => {
    const editor = await open('\n')
    await act(async () => { editor.commands.insertContent('/todo') })
    key(editor, 'Tab')
    expect(editor.isActive('taskList')).toBe(true)
  })

  it('Esc 는 메뉴만 닫고 / 는 남긴다', async () => {
    const editor = await open('\n')
    await act(async () => { editor.commands.insertContent('/') })
    key(editor, 'Escape')
    expect(popup('.md-slash')).toBeNull()
    expect(editor.state.doc.textContent).toBe('/')
  })

  it('맞는 항목이 없으면 열지 않는다', async () => {
    const editor = await open('\n')
    await act(async () => { editor.commands.insertContent('/zzz') })
    expect(popup('.md-slash')).toBeNull()
  })

  it('항목을 눌러도 고를 수 있다', async () => {
    const editor = await open('\n')
    await act(async () => { editor.commands.insertContent('/') })
    fireEvent.click(screen.getByRole('option', { name: '인용' }))
    expect(editor.isActive('blockquote')).toBe(true)
  })
})

describe('고른 글 위의 서식 줄', () => {
  it('글을 고르면 뜨고 굵게를 누르면 굵어진다', async () => {
    const editor = await open('안녕하세요 세상\n')
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }) })
    const bar = popup('.md-bubble')
    expect(bar).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^굵게/ }))
    expect(editor.isActive('bold')).toBe(true)
    expect(editor.getHTML()).toContain('<strong>안녕하세요</strong>')
  })

  it('커서만 있으면 뜨지 않는다', async () => {
    const editor = await open('안녕하세요\n')
    await act(async () => { editor.commands.setTextSelection(3) })
    expect(popup('.md-bubble')).toBeNull()
  })

  it('마우스를 누르고 있는 동안은 숨고, 떼면 나온다', async () => {
    const editor = await open('안녕하세요 세상\n')
    const mount = document.querySelector('.md-edit-host') as HTMLElement
    fireEvent.pointerDown(mount, { button: 0 })
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }) })
    expect(popup('.md-bubble')).toBeNull()
    fireEvent.pointerUp(mount, { button: 0 })
    await waitFor(() => expect(popup('.md-bubble')).not.toBeNull())
  })

  it('코드 블록 안에서는 뜨지 않는다', async () => {
    const editor = await open('```\ncode here\n```\n')
    await act(async () => { editor.commands.setTextSelection({ from: 2, to: 6 }) })
    expect(popup('.md-bubble')).toBeNull()
  })

  it('그림을 고르면(노드 선택) 뜨지 않는다', async () => {
    const editor = await open('![a](images/a.png)\n')
    await act(async () => { editor.commands.setNodeSelection(1) })
    expect(popup('.md-bubble')).toBeNull()
  })

  it('Esc 로 닫는다', async () => {
    const editor = await open('안녕하세요 세상\n')
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }) })
    key(editor, 'Escape')
    expect(popup('.md-bubble')).toBeNull()
  })

  it('편집기가 초점을 잃으면 닫힌다', async () => {
    const editor = await open('안녕하세요 세상\n')
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }) })
    await act(async () => { editor.view.dom.blur() })
    await waitFor(() => expect(popup('.md-bubble')).toBeNull())
  })

  it('블록 종류 목록에서 제목으로 바꾼다', async () => {
    const editor = await open('안녕하세요 세상\n')
    await act(async () => { editor.commands.setTextSelection({ from: 1, to: 6 }) })
    fireEvent.click(document.querySelector('.md-bubble-block') as HTMLElement)
    fireEvent.click(screen.getByRole('menuitem', { name: '제목 2' }))
    expect(editor.isActive('heading', { level: 2 })).toBe(true)
  })
})

describe('링크 안내', () => {
  it('커서가 링크 안에 있으면 주소와 단추가 뜬다', async () => {
    const editor = await open('앞 [사이트](https://example.com/a) 뒤\n')
    await act(async () => { editor.commands.setTextSelection(5) })
    const pop = popup('.md-link-pop')
    expect(pop?.textContent).toContain('https://example.com/a')
    expect(screen.getByRole('button', { name: '열기' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '고치기' })).toBeTruthy()
  })

  it('열기는 읽기 화면과 같은 외부 링크 확인 길로 간다', async () => {
    const editor = await open('앞 [사이트](https://example.com/a) 뒤\n')
    await act(async () => { editor.commands.setTextSelection(5) })
    const requested = vi.fn()
    window.addEventListener(EXTERNAL_LINK_REQUEST_EVENT, requested as EventListener)
    fireEvent.click(screen.getByRole('button', { name: '열기' }))
    window.removeEventListener(EXTERNAL_LINK_REQUEST_EVENT, requested as EventListener)
    expect(requested).toHaveBeenCalledOnce()
    expect((requested.mock.calls[0]![0] as CustomEvent<string>).detail).toBe('https://example.com/a')
  })

  it('Ctrl+클릭은 바로 연다', async () => {
    const editor = await open('앞 [사이트](https://example.com/a) 뒤\n')
    const requested = vi.fn()
    window.addEventListener(EXTERNAL_LINK_REQUEST_EVENT, requested as EventListener)
    const anchor = editor.view.dom.querySelector('a') as HTMLAnchorElement
    act(() => { editor.view.someProp('handleClick', (handler) => handler(editor.view, 5, Object.defineProperty(new MouseEvent('click', { ctrlKey: true, cancelable: true }), 'target', { value: anchor }))) })
    window.removeEventListener(EXTERNAL_LINK_REQUEST_EVENT, requested as EventListener)
    expect(requested).toHaveBeenCalledOnce()
  })

  it('문서 안 링크에는 열기가 없다', async () => {
    const editor = await open('[다른 글](other.md)\n')
    await act(async () => { editor.commands.setTextSelection(3) })
    expect(popup('.md-link-pop')).not.toBeNull()
    expect(screen.queryByRole('button', { name: '열기' })).toBeNull()
  })

  it('링크 떼기가 링크만 없앤다', async () => {
    const editor = await open('앞 [사이트](https://example.com) 뒤\n')
    await act(async () => { editor.commands.setTextSelection(5) })
    fireEvent.click(screen.getByRole('button', { name: '링크 떼기' }))
    expect(editor.getHTML()).not.toContain('<a')
    expect(editor.state.doc.textContent).toBe('앞 사이트 뒤')
  })

  it('고치기는 서식 줄의 링크 입력줄을 연다', async () => {
    const editor = await open('앞 [사이트](https://example.com) 뒤\n')
    await act(async () => { editor.commands.setTextSelection(5) })
    fireEvent.click(screen.getByRole('button', { name: '고치기' }))
    expect(await screen.findByPlaceholderText('링크 주소')).toBeTruthy()
  })
})

describe('표 도구줄', () => {
  const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |\n'

  it('커서가 표 안에 있으면 뜨고, 줄 · 칸을 더하고 지운다', async () => {
    const editor = await open(TABLE)
    await act(async () => { editor.commands.setTextSelection(editor.state.doc.content.size - 6) })
    expect(editor.isActive('table')).toBe(true)
    expect(popup('.md-table-bar')).not.toBeNull()
    const rows = (): number => editor.getJSON().content?.[0]?.content?.length ?? 0
    const columns = (): number => (editor.getJSON() as DocNode).content?.[0]?.content?.[0]?.content?.length ?? 0
    fireEvent.click(screen.getByRole('button', { name: '아래에 줄 넣기' }))
    expect(rows()).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: '오른쪽에 칸 넣기' }))
    expect(columns()).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: '줄 지우기' }))
    expect(rows()).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: '칸 지우기' }))
    expect(columns()).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: '표 지우기' }))
    expect(editor.getJSON().content?.some((node) => node.type === 'table')).toBe(false)
  })

  it('표 밖에서는 뜨지 않는다', async () => {
    const editor = await open(`${TABLE}\n뒤 글\n`)
    await act(async () => { editor.commands.focus('end') })
    expect(popup('.md-table-bar')).toBeNull()
  })
})

describe('블록 손잡이와 글자 수', () => {
  it('글자 수 · 단어 수가 저장 상태 옆에 보인다', async () => {
    await open('안녕 하세요\n')
    expect((await screen.findByLabelText('글자 수와 단어 수')).textContent).toBe('5자 · 2단어')
  })

  it('블록에 마우스를 올리면 손잡이가 뜨고, ＋ 는 아래에 / 를 넣어 메뉴를 연다', async () => {
    const editor = await open('첫 문단\n\n둘째 문단\n')
    const host = document.querySelector('.md-edit-host') as HTMLElement
    await act(async () => { fireEvent.pointerMove(host, { clientX: 300, clientY: 210 }) })
    await waitFor(() => expect(document.querySelector('.md-block-handle')).not.toBeNull())
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '아래에 블록 넣기' })) })
    expect(editor.state.doc.childCount).toBeGreaterThanOrEqual(3)
    expect(popup('.md-slash')).not.toBeNull()
  })
})

describe('블록 「+」 뒤의 Esc', () => {
  const plus = async () => {
    await act(async () => { fireEvent.pointerMove(document.querySelector('.md-edit-host')!, { clientX: 300, clientY: 210 }) })
    const button = await screen.findByRole('button', { name: '아래에 블록 넣기' })
    await act(async () => { fireEvent.click(button) })
    await screen.findByRole('listbox', { name: '블록 넣기' })
  }

  it('「+」 가 친 / 와 새 문단을 거둔다', async () => {
    const editor = await open('첫 문단\n')
    await plus()
    expect(editor.state.doc.childCount).toBe(2)
    key(editor, 'Escape')
    expect(editor.state.doc.childCount).toBe(1)
    expect(editor.state.doc.textContent).toBe('첫 문단')
  })

  it('손으로 친 / 는 Esc 뒤에도 남는다', async () => {
    const editor = await open('첫 문단\n')
    await act(async () => { editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: '/' }] }); editor.commands.focus('end') })
    await screen.findByRole('listbox', { name: '블록 넣기' })
    key(editor, 'Escape')
    expect(editor.state.doc.textContent).toBe('첫 문단/')
  })

  it('Tiptap 이 head 에 스타일을 넣지 않는다', async () => {
    await open('글\n')
    expect(document.head.querySelector('style[data-tiptap-style]')).toBeNull()
  })
})
