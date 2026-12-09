// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { composeMarkdown, openForEditing, type DocNode } from '../../../core/markdownEditCodec'
import { dropSlotAt } from './BlockHandle'
import { countText, moveTopBlock, topBlocks } from './blockMove'
import { markdownEditExtensions } from './extensions'

let editor: Editor | null = null
afterEach(() => { editor?.destroy(); editor = null })
function make(source: string): Editor {
  editor = new Editor({ element: document.createElement('div'), extensions: markdownEditExtensions(), content: openForEditing(source).doc })
  return editor
}
const md = (target: Editor): string => composeMarkdown('', target.getJSON() as DocNode, '\n')
const SOURCE = '# 하나\n\n둘\n\n- 셋\n\n```\n넷\n```\n'

describe('블록 옮기기', () => {
  it('맨 위 블록 목록', () => {
    expect(topBlocks(make(SOURCE).state).map((block) => block.node.type.name)).toEqual(['heading', 'paragraph', 'bulletList', 'codeBlock'])
  })

  it('아래로 옮긴다(틈 번호는 옮기기 전 기준)', () => {
    const e = make(SOURCE)
    const tr = moveTopBlock(e.state, 0, 3)!
    e.view.dispatch(tr)
    expect(md(e)).toBe('둘\n\n- 셋\n\n# 하나\n\n```\n넷\n```\n')
  })

  it('위로 옮긴다', () => {
    const e = make(SOURCE)
    e.view.dispatch(moveTopBlock(e.state, 3, 0)!)
    expect(md(e)).toBe('```\n넷\n```\n\n# 하나\n\n둘\n\n- 셋\n')
  })

  it('맨 끝으로 옮긴다', () => {
    const e = make(SOURCE)
    e.view.dispatch(moveTopBlock(e.state, 1, 4)!)
    expect(md(e)).toBe('# 하나\n\n- 셋\n\n```\n넷\n```\n\n둘\n')
  })

  it('제자리(자기 앞 · 뒤 틈)는 아무것도 하지 않는다', () => {
    const e = make(SOURCE)
    expect(moveTopBlock(e.state, 1, 1)).toBeNull()
    expect(moveTopBlock(e.state, 1, 2)).toBeNull()
    expect(moveTopBlock(e.state, 9, 0)).toBeNull()
  })

  it('옮겨도 글은 하나도 잃지 않는다', () => {
    const e = make(SOURCE)
    const before = countText(e.state)
    e.view.dispatch(moveTopBlock(e.state, 2, 0)!)
    expect(countText(e.state)).toEqual(before)
  })

  it('끌 때의 틈: 가운데선이 포인터보다 위인 블록 수', () => {
    const boxes = [{ top: 0, bottom: 20 }, { top: 30, bottom: 50 }, { top: 60, bottom: 80 }]
    expect(dropSlotAt(boxes, -5)).toBe(0)
    expect(dropSlotAt(boxes, 25)).toBe(1)
    expect(dropSlotAt(boxes, 55)).toBe(2)
    expect(dropSlotAt(boxes, 500)).toBe(3)
  })
})

describe('글자 수 · 단어 수', () => {
  it('공백은 글자에 세지 않고 단어는 빈칸으로 나눈다', () => {
    expect(countText(make('안녕 하세요\n\nhello world\n').state)).toEqual({ chars: 15, words: 4 })
  })
  it('빈 문서는 0', () => {
    expect(countText(make('').state)).toEqual({ chars: 0, words: 0 })
  })
})
