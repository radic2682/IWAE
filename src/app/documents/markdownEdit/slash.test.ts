// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { composeMarkdown, openForEditing, type DocNode } from '../../../core/markdownEditCodec'
import { markdownEditExtensions } from './extensions'
import { applySlashItem, filterSlashItems, slashQueryAt, SLASH_ITEMS } from './slash'

let editor: Editor | null = null
afterEach(() => { editor?.destroy(); editor = null })

function make(source = ''): Editor {
  editor = new Editor({ element: document.createElement('div'), extensions: markdownEditExtensions(), content: openForEditing(source).doc })
  return editor
}
const md = (target: Editor): string => composeMarkdown('', target.getJSON() as DocNode, '\n')

describe('슬래시 메뉴가 열리는 자리', () => {
  it('빈 블록의 맨 앞 /', () => {
    const e = make()
    e.commands.insertContent('/')
    expect(slashQueryAt(e.state)).toMatchObject({ query: '', from: 1, to: 2 })
  })

  it('/ 뒤에 친 글이 검색어가 된다', () => {
    const e = make()
    e.commands.insertContent('/h1')
    expect(slashQueryAt(e.state)).toMatchObject({ query: 'h1', from: 1, to: 4 })
  })

  it('빈칸 뒤의 / 에서도 열린다', () => {
    const e = make()
    e.commands.insertContent('안녕 /co')
    expect(slashQueryAt(e.state)).toMatchObject({ query: 'co', from: 4 })
  })

  it('글 가운데의 / (a/b · https://)는 열지 않는다', () => {
    const e = make()
    e.commands.insertContent('a/b')
    expect(slashQueryAt(e.state)).toBeNull()
    e.commands.clearContent()
    e.commands.insertContent('https://x')
    expect(slashQueryAt(e.state)).toBeNull()
  })

  it('/ 뒤에 빈칸을 치면 닫힌다', () => {
    const e = make()
    e.commands.insertContent('/ 1')
    expect(slashQueryAt(e.state)).toBeNull()
  })

  it('코드 블록 · 제목 · 표 칸 안에서는 열지 않는다', () => {
    const code = make('```\n\n```\n')
    code.commands.setTextSelection(2)
    code.commands.insertContent('/')
    expect(slashQueryAt(code.state)).toBeNull()
    code.destroy()
    const heading = make('# \n')
    heading.commands.setTextSelection(1)
    heading.commands.insertContent('/')
    expect(slashQueryAt(heading.state)).toBeNull()
    heading.destroy()
    const table = make('| a | b |\n| --- | --- |\n| 1 | 2 |\n')
    table.commands.setTextSelection(table.state.doc.content.size - 8)
    table.commands.insertContent('/')
    expect(slashQueryAt(table.state)).toBeNull()
  })
})

describe('항목 거르기', () => {
  it('비우면 모두, 열두 가지', () => {
    expect(filterSlashItems('')).toHaveLength(12)
    expect(SLASH_ITEMS.map((item) => item.label)).toEqual(['본문', '제목 1', '제목 2', '제목 3', '글머리 목록', '번호 목록', '할 일', '인용', '코드 블록', '표', '그림', '구분선'])
  })

  it.each([
    ['h1', 'h1'], ['bullet', 'bullet'], ['todo', 'task'], ['quote', 'quote'], ['code', 'code'], ['table', 'table'], ['image', 'image'], ['hr', 'rule'],
    ['제목', 'h1'], ['글머리', 'bullet'], ['인용', 'quote'], ['코드', 'code'], ['구분', 'rule'], ['그림', 'image'], ['H2', 'h2'],
  ])('"%s" → %s 이 맨 앞', (query, id) => {
    expect(filterSlashItems(query)[0]?.id).toBe(id)
  })

  it('맞는 것이 없으면 빈 목록', () => {
    expect(filterSlashItems('zzzz')).toHaveLength(0)
  })
})

describe('항목을 고르면 그 자리가 바뀐다', () => {
  const cases: readonly [string, string][] = [
    ['h1', '#\n'], ['h2', '##\n'], ['h3', '###\n'], ['bullet', '- \n'], ['number', '1. \n'], ['task', '- [ ] \n'], ['quote', '>\n'], ['code', '```\n```\n'],
  ]
  it.each(cases)('%s', (id, expected) => {
    const e = make()
    e.commands.insertContent('/')
    const range = slashQueryAt(e.state)!
    applySlashItem(e, SLASH_ITEMS.find((item) => item.id === id)!, range, () => {})
    expect(md(e).replace(/\n+$/u, '\n')).toBe(expected)
    expect(slashQueryAt(e.state)).toBeNull()
  })

  it('표와 구분선', () => {
    const e = make()
    e.commands.insertContent('/')
    applySlashItem(e, SLASH_ITEMS.find((item) => item.id === 'table')!, slashQueryAt(e.state)!, () => {})
    expect(md(e)).toContain('| --- | --- |')
    e.commands.clearContent()
    e.commands.insertContent('/')
    applySlashItem(e, SLASH_ITEMS.find((item) => item.id === 'rule')!, slashQueryAt(e.state)!, () => {})
    expect(md(e)).toContain('---')
  })

  it('본문은 목록 항목을 본문으로 되돌린다(/ 는 지워진다)', () => {
    const e = make('- 글\n')
    e.commands.setTextSelection(3)
    e.commands.insertContent(' /')
    applySlashItem(e, SLASH_ITEMS[0]!, slashQueryAt(e.state)!, () => {})
    expect(md(e).trim()).toBe('글')
  })

  it('그림은 파일 고르기를 열고 / 만 지운다', () => {
    const e = make()
    e.commands.insertContent('/img')
    const pick = vi.fn()
    applySlashItem(e, SLASH_ITEMS.find((item) => item.id === 'image')!, slashQueryAt(e.state)!, pick)
    expect(pick).toHaveBeenCalledOnce()
    expect(md(e).trim()).toBe('')
  })
})
