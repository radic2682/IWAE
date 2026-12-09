// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { composeMarkdown, openForEditing, type DocNode } from '../../../core/markdownEditCodec'
import { markdownEditExtensions } from './extensions'
import { cleanPastedHtml, looksLikeMarkdown } from './typing'

let editor: Editor | null = null
afterEach(() => { editor?.destroy(); editor = null })

function make(source = ''): Editor {
  const opened = openForEditing(source)
  editor = new Editor({ element: document.createElement('div'), extensions: markdownEditExtensions(), content: opened.doc })
  editor.commands.focus('end')
  return editor
}

/** 글자를 하나씩 쳐서 입력 규칙이 돌게 한다 */
function type(target: Editor, text: string): void {
  for (const char of text) {
    const { from, to } = target.state.selection
    const handled = target.view.someProp('handleTextInput', (handler) => handler(target.view, from, to, char, () => target.state.tr.insertText(char, from, to)))
    if (!handled) target.view.dispatch(target.state.tr.insertText(char, from, to))
  }
}

/** 이 글이 있는 곳의 끝에 커서를 둔다 */
function caretAfter(target: Editor, text: string): void {
  let found = -1
  target.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text?.includes(text) === true) found = pos + (node.text?.indexOf(text) ?? 0) + text.length
  })
  target.commands.setTextSelection(found)
}

const press = (target: Editor, key: string, shift = false): boolean =>
  target.view.someProp('handleKeyDown', (handler) => handler(target.view, new KeyboardEvent('keydown', { key, shiftKey: shift, bubbles: true, cancelable: true }))) === true

const md = (target: Editor): string => composeMarkdown('', target.getJSON() as DocNode, '\n')

describe('Markdown 단축 입력', () => {
  it.each([1, 2, 3, 4, 5, 6])('%i개의 # 와 빈칸이 제목이 된다', (level) => {
    const e = make()
    type(e, `${'#'.repeat(level)} 제목`)
    expect(md(e)).toBe(`${'#'.repeat(level)} 제목\n`)
  })

  it.each(['- ', '* ', '+ '])('"%s" 가 글머리 목록이 된다', (mark) => {
    const e = make()
    type(e, `${mark}하나`)
    expect(e.isActive('bulletList')).toBe(true)
    expect(md(e)).toMatch(/^[-*+] 하나\n$/u)
  })

  it('1. 이 번호 목록이 된다', () => {
    const e = make()
    type(e, '1. 하나')
    expect(e.isActive('orderedList')).toBe(true)
    expect(md(e)).toBe('1. 하나\n')
  })

  it('[ ] 와 [x] 가 할 일이 된다', () => {
    const e = make()
    type(e, '[ ] 할 일')
    expect(md(e)).toBe('- [ ] 할 일\n')
    editor?.destroy()
    const f = make()
    type(f, '[x] 한 일')
    expect(md(f)).toBe('- [x] 한 일\n')
  })

  it('글머리 항목 안에서 [ ] 를 치면 그 항목이 할 일이 된다', () => {
    const e = make()
    type(e, '- 가')
    press(e, 'Enter')
    type(e, '[x] 나')
    expect(e.isActive('taskList')).toBe(true)
    expect(md(e)).toContain('- 가')
    expect(md(e)).toContain('- [x] 나')
  })

  it('> 가 인용이 된다', () => {
    const e = make()
    type(e, '> 말')
    expect(md(e)).toBe('> 말\n')
  })

  it('``` 와 언어 + Enter 가 코드 블록이 된다', () => {
    const e = make()
    type(e, '```ts')
    expect(press(e, 'Enter')).toBe(true)
    expect(e.isActive('codeBlock')).toBe(true)
    type(e, 'const a = 1')
    expect(md(e)).toBe('```ts\nconst a = 1\n```\n')
  })

  it('``` 만 치고 Enter 하면 언어 없는 코드 블록이다', () => {
    const e = make()
    type(e, '```')
    press(e, 'Enter')
    type(e, 'x')
    expect(md(e)).toBe('```\nx\n```\n')
  })

  it('--- 가 구분선이 된다', () => {
    const e = make()
    type(e, '앞')
    press(e, 'Enter')
    type(e, '---')
    expect(md(e)).toContain('---')
    expect(e.getJSON().content?.some((node) => node.type === 'horizontalRule')).toBe(true)
  })

  it('**굵게** *기울임* ~~취소~~ `코드` 가 표식이 된다', () => {
    const e = make()
    type(e, '**굵게** ')
    type(e, '*기울임* ')
    type(e, '~~취소~~ ')
    type(e, '`코드` 끝')
    expect(md(e)).toBe('**굵게** *기울임* ~~취소~~ `코드` 끝\n')
  })

  it('[글](주소) 를 치면 링크가 된다', () => {
    const e = make()
    type(e, '앞 [글](https://a.b) 뒤')
    expect(md(e)).toBe('앞 [글](https://a.b) 뒤\n')
    expect(e.getJSON().content?.[0]?.content?.some((node) => node.marks?.some((mark) => mark.type === 'link'))).toBe(true)
  })

  it('그림 문법 ![글](주소) 는 링크로 바꾸지 않는다', () => {
    const e = make()
    type(e, '![글](a.png)')
    expect(e.getJSON().content?.[0]?.content?.some((node) => node.marks?.some((mark) => mark.type === 'link'))).toBeFalsy()
  })
})

describe('목록 · 제목 키', () => {
  it('Tab 과 Shift+Tab 이 목록 항목을 들여 쓰고 내어 쓴다', () => {
    const e = make('- 가\n- 나\n')
    caretAfter(e, '나')
    expect(press(e, 'Tab')).toBe(true)
    expect(md(e)).toBe('- 가\n  - 나\n')
    expect(press(e, 'Tab', true)).toBe(true)
    expect(md(e)).toBe('- 가\n- 나\n')
  })

  it('빈 목록 항목에서 Enter 를 치면 목록을 나온다', () => {
    const e = make('- 가\n')
    caretAfter(e, '가')
    press(e, 'Enter')
    expect(e.isActive('bulletList')).toBe(true)
    press(e, 'Enter')
    expect(e.isActive('bulletList')).toBe(false)
  })

  it('제목 맨 앞의 Backspace 가 본문으로 되돌린다', () => {
    const e = make('# 제목\n')
    e.commands.setTextSelection(1)
    expect(press(e, 'Backspace')).toBe(true)
    expect(md(e)).toBe('제목\n')
  })

  it('인용 맨 앞의 Backspace 가 인용을 푼다', () => {
    const e = make('> 말\n')
    e.commands.setTextSelection(2)
    expect(press(e, 'Backspace')).toBe(true)
    expect(md(e)).toBe('말\n')
  })

  it('표에서 Tab 은 다음 칸으로, 마지막 칸에서는 줄을 더한다', () => {
    const e = make('| a | b |\n| --- | --- |\n| 1 | 2 |\n')
    caretAfter(e, '2')
    const rows = (): number => e.getJSON().content?.[0]?.content?.length ?? 0
    expect(rows()).toBe(2)
    expect(press(e, 'Tab')).toBe(true)
    expect(rows()).toBe(3)
    press(e, 'Tab', true)
    expect(rows()).toBe(3)
    expect(e.state.selection.$from.parent.textContent).toBe('2')
  })
})

describe('붙여 넣기', () => {
  const paste = (target: Editor, data: Record<string, string>): boolean => {
    const clipboardData = { files: [], getData: (type: string) => data[type] ?? '' } as unknown as DataTransfer
    const event = Object.assign(new Event('paste', { cancelable: true }), { clipboardData }) as ClipboardEvent
    return target.view.someProp('handlePaste', (handler) => handler(target.view, event, null as never)) === true
  }

  it('Markdown 글(text/plain 만)은 서식으로 바뀐다', () => {
    const e = make()
    expect(paste(e, { 'text/plain': '# 제목\n\n- 하나\n- 둘\n\n**굵게** 글' })).toBe(true)
    expect(md(e)).toContain('# 제목')
    expect(md(e)).toContain('- 하나')
    expect(md(e)).toContain('**굵게** 글')
  })

  it('한 문단 Markdown 은 글 가운데에 이어 붙는다', () => {
    const e = make('앞 뒤\n')
    e.commands.setTextSelection(3)
    expect(paste(e, { 'text/plain': '**중간**' })).toBe(true)
    expect(md(e)).toBe('앞 **중간**뒤\n')
  })

  it('그냥 글은 기본 붙여 넣기에 맡긴다', () => {
    const e = make()
    expect(paste(e, { 'text/plain': '그냥 한 줄' })).toBe(false)
  })

  it('HTML 이 있으면 Markdown 변환을 하지 않는다', () => {
    const e = make()
    expect(paste(e, { 'text/plain': '# 제목', 'text/html': '<h1>제목</h1>' })).toBe(false)
  })

  it('코드 블록 안에서는 글 그대로 붙인다', () => {
    const e = make('```\n\n```\n')
    e.commands.focus('start')
    expect(paste(e, { 'text/plain': '# 제목' })).toBe(false)
  })

  it('looksLikeMarkdown', () => {
    expect(looksLikeMarkdown('그냥 글입니다')).toBe(false)
    expect(looksLikeMarkdown('- 항목')).toBe(true)
    expect(looksLikeMarkdown('1. 항목')).toBe(true)
    expect(looksLikeMarkdown('[a](http://x.y)')).toBe(true)
    expect(looksLikeMarkdown('| a | b |')).toBe(true)
  })

  it('붙여 넣은 HTML 은 스크립트 · 이벤트 속성이 걸러진다', () => {
    const cleaned = cleanPastedHtml('<p onclick="x()">글<script>alert(1)</script><style>p{}</style></p>')
    expect(cleaned).not.toMatch(/script|onclick|style/iu)
    expect(cleaned).toContain('글')
  })

  it('GFM 에 없는 서식(밑줄 · 색)은 글만 남고, 있는 것은 살아남는다', () => {
    const e = make()
    e.commands.insertContent('<p><u>밑줄</u> <span style="color:red">빨강</span> <strong>굵게</strong></p>', { parseOptions: { preserveWhitespace: false } })
    expect(md(e)).toBe('밑줄 빨강 **굵게**\n')
  })
})
