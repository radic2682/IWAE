// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { composeMarkdown, openForEditing, type DocNode } from '../../../core/markdownEditCodec'
import { markdownEditExtensions } from './extensions'

let editor: Editor | null = null
afterEach(() => { editor?.destroy(); editor = null })

/** 파일 글 → 실제 편집기에 올렸다가 → 다시 파일 글(고친 것 없음) */
function throughEditor(source: string): string {
  const opened = openForEditing(source)
  editor = new Editor({ element: document.createElement('div'), extensions: markdownEditExtensions(), content: opened.doc })
  return composeMarkdown(opened.front, editor.getJSON() as DocNode, opened.eol)
}

const SAMPLE = [
  '---', 'title: 문서', '---', '',
  '# 제목', '',
  '문단 **굵게** *기울임* ~~취소~~ `코드` [링크](https://a.b "설명") 와',
  '줄바꿈이 있는 글.', '',
  '- 하나', '  - 안쪽', '- 둘', '',
  '3. 셋', '4. 넷', '',
  '- [ ] 할 일', '- [x] 한 일', '',
  '| a | b |', '| :--- | ---: |', '| 1 | 2 |', '',
  '```ts', 'const a = 1', '```', '',
  '> 인용', '',
  '---', '',
  '<div align="center">', '  <b>HTML</b>', '</div>', '',
  '![그림](images/a.png)', '',
].join('\n')

describe('Tiptap 편집기를 거쳐도 글이 그대로다', () => {
  it('여러 블록이 섞인 문서', () => {
    expect(throughEditor(SAMPLE)).toBe(SAMPLE)
  })

  it('글머리 기호 · 번호 방식 · 굵게 기호 · 수평선 기호가 속성으로 살아남는다', () => {
    const source = '* 별표\n* 목록\n\n1. a\n1. b\n\n__굵게__ _기울임_\n\n***\n'
    expect(throughEditor(source)).toBe(source)
  })

  it('CRLF 파일은 CRLF 로 돌려준다', () => {
    const source = '# 제목\r\n\r\n- 가\r\n- 나\r\n'
    expect(throughEditor(source)).toBe(source)
  })

  it('편집기에서 글을 치면 그 글이 Markdown 에 반영된다', () => {
    const opened = openForEditing('# 제목\n\n본문\n')
    editor = new Editor({ element: document.createElement('div'), extensions: markdownEditExtensions(), content: opened.doc })
    editor.chain().focus('end').insertContent(' 추가').run()
    editor.chain().focus('end').toggleBold().insertContent('굵게').run()
    const text = composeMarkdown(opened.front, editor.getJSON() as DocNode, opened.eol)
    expect(text).toContain('본문 추가**굵게**')
  })

  it('편집기에서 목록과 할 일을 만들 수 있다', () => {
    editor = new Editor({ element: document.createElement('div'), extensions: markdownEditExtensions(), content: openForEditing('글\n').doc })
    editor.chain().focus('end').toggleBulletList().run()
    expect(composeMarkdown('', editor.getJSON() as DocNode, '\n')).toBe('- 글\n')
    editor.chain().focus().toggleBulletList().toggleTaskList().run()
    expect(composeMarkdown('', editor.getJSON() as DocNode, '\n')).toBe('- [ ] 글\n')
  })

  it('편집기에서 표를 넣으면 첫 줄이 머리글인 GFM 표가 된다', () => {
    editor = new Editor({ element: document.createElement('div'), extensions: markdownEditExtensions(), content: openForEditing('글\n').doc })
    editor.chain().focus('end').insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()
    const text = composeMarkdown('', editor.getJSON() as DocNode, '\n')
    expect(text).toContain('|  |  |\n| --- | --- |\n|  |  |')
  })

  it('글이 비어 있어도 편집기가 열린다', () => {
    expect(throughEditor('')).toBe('')
  })

  it('바깥 주소 그림은 불러오지 않고 글에는 그대로 남긴다', () => {
    const host = document.createElement('div')
    const source = '![밖](https://example.com/a.png)\n\n![안](images/a.png)\n'
    const opened = openForEditing(source)
    const resolve = (path: string) => Promise.resolve(path === 'images/a.png' ? 'blob:local' : null)
    editor = new Editor({ element: host, extensions: markdownEditExtensions({ resolveImage: resolve }), content: opened.doc })
    const images = [...host.querySelectorAll('img[data-md-src]')]
    expect(images).toHaveLength(2)
    expect(images[0]?.hasAttribute('src')).toBe(false)
    expect(images[0]?.classList.contains('md-image-missing')).toBe(true)
    expect(composeMarkdown(opened.front, editor.getJSON() as DocNode, opened.eol)).toBe(source)
  })
})

describe('코드 블록', () => {
  const mount = (source: string): { host: HTMLElement; opened: ReturnType<typeof openForEditing> } => {
    const host = document.createElement('div')
    const opened = openForEditing(source)
    editor = new Editor({ element: host, extensions: markdownEditExtensions(), content: opened.doc })
    return { host, opened }
  }

  it.each(['```ts', '```c++', '```ts title="a.ts"', '```mermaid', '```'])('정보 문자열이 그대로 돌아온다: %s', (fence) => {
    const source = `${fence}\nx\n\`\`\`\n`
    expect(throughEditor(source)).toBe(source)
  })

  it('알려진 언어는 색칠하고(정보 문자열이 더 길어도 첫 낱말로), 언어가 없거나 모르면 색칠하지 않는다', () => {
    expect(mount('```ts\nconst a: number = 1\n```\n').host.querySelector('.hljs-keyword')).not.toBeNull()
    editor?.destroy()
    expect(mount('```typescript title="a"\nconst a = 1\n```\n').host.querySelector('.hljs-keyword')).not.toBeNull()
    editor?.destroy()
    expect(mount('```\nconst a = 1\n```\n').host.querySelector('[class*="hljs"]')).toBeNull()
    editor?.destroy()
    expect(mount('```mermaid\ngraph TD\n```\n').host.querySelector('[class*="hljs"]')).toBeNull()
  })

  it.each(['js', 'ts', 'json', 'bash', 'powershell', 'python', 'rust', 'html', 'css', 'markdown', 'sql', 'yaml', 'c', 'cpp', 'java', 'go'])('%s 를 색칠할 수 있다', (language) => {
    const samples: Record<string, string> = {
      js: 'const a = 1', ts: 'const a: number = 1', json: '{"a": 1, "b": true}', bash: 'if [ -f a ]; then echo hi; fi', powershell: 'Get-ChildItem -Path . | Where-Object { $true }',
      python: 'def f(x):\n    return x', rust: 'fn main() { let a = 1; }', html: '<div class="a">x</div>', css: 'a { color: red; }', markdown: '# 제목\n**굵게**', sql: 'SELECT * FROM a WHERE b = 1',
      yaml: 'a: 1\nb: true', c: 'int main() { return 0; }', cpp: 'class A { public: int x; };', java: 'public class A { int x = 1; }', go: 'func main() { x := 1 }',
    }
    const { host } = mount(`\`\`\`${language}\n${samples[language]}\n\`\`\`\n`)
    expect(host.querySelector('[class*="hljs"]')).not.toBeNull()
  })

  it('오른쪽 위 고르개로 언어를 바꾸면 울타리가 바뀐다', () => {
    const { host, opened } = mount('```ts\nlet a\n```\n')
    const select = host.querySelector<HTMLSelectElement>('.md-code-lang-select')!
    expect(select.value).toBe('ts')
    select.value = 'rust'
    select.dispatchEvent(new Event('change'))
    expect(composeMarkdown(opened.front, editor!.getJSON() as DocNode, opened.eol)).toBe('```rust\nlet a\n```\n')
    select.value = ''
    select.dispatchEvent(new Event('change'))
    expect(composeMarkdown(opened.front, editor!.getJSON() as DocNode, opened.eol)).toBe('```\nlet a\n```\n')
  })

  it('고르개가 모르는 언어(mermaid)도 목록에 남겨 지킨다', () => {
    const { host } = mount('```mermaid\ngraph TD\n```\n')
    const select = host.querySelector<HTMLSelectElement>('.md-code-lang-select')!
    expect(select.value).toBe('mermaid')
    expect([...select.options].map((option) => option.value)).toContain('mermaid')
  })

  it('Tab 은 코드 안에 들여쓰기를 넣는다', () => {
    const { opened } = mount('```\n\n```\n')
    editor!.commands.setTextSelection(2)
    editor!.view.someProp('handleKeyDown', (handler) => handler(editor!.view, new KeyboardEvent('keydown', { key: 'Tab' })))
    expect(composeMarkdown(opened.front, editor!.getJSON() as DocNode, opened.eol)).toBe('```\n  \n```\n')
  })
})

describe('안내 글(placeholder)', () => {
  const placeholders = (host: HTMLElement): string[] => [...host.querySelectorAll('[data-placeholder]')].map((node) => node.getAttribute('data-placeholder') ?? '')

  it('빈 문서는 제목을 쓰거나 / 를 치라고 안내한다', () => {
    const host = document.createElement('div')
    editor = new Editor({ element: host, extensions: markdownEditExtensions(), content: openForEditing('').doc })
    expect(placeholders(host)).toEqual(["제목을 쓰거나 '/'로 블록을 넣으세요"])
  })

  it('커서가 놓인 빈 문단에 / 안내가 뜬다(커서가 없는 빈 문단에는 없다)', () => {
    const host = document.createElement('div')
    editor = new Editor({ element: host, extensions: markdownEditExtensions(), content: openForEditing('글\n').doc })
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph' })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    expect(placeholders(host)).toContain("'/'를 눌러 블록 넣기")
    editor.commands.setTextSelection(2)
    expect(placeholders(host).filter((text) => text !== '')).toEqual([])
  })

  it('빈 제목은 커서와 상관없이 제목 N 이 보인다', () => {
    const host = document.createElement('div')
    editor = new Editor({ element: host, extensions: markdownEditExtensions(), content: openForEditing('# 글\n\n## \n\n### \n').doc })
    editor.commands.setTextSelection(2)
    expect(placeholders(host).filter((text) => text !== '')).toEqual(['제목 2', '제목 3'])
  })
})

describe('HTML 블록 원문 칸', () => {
  it('Esc 는 버린다(지우면서 오는 blur 가 반영하지 않는다)', () => {
    const source = '<div>원래</div>\n'
    const opened = openForEditing(source)
    const element = document.body.appendChild(document.createElement('div'))
    editor = new Editor({ element, extensions: markdownEditExtensions(), content: opened.doc })
    element.querySelector('.md-html-block')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const area = element.querySelector('textarea')!
    area.value = '<div>바뀜</div>'
    // 브라우저는 초점이 있는 요소를 지울 때 blur 를 먼저 보낸다(jsdom 은 안 보낸다)
    const remove = area.remove.bind(area)
    area.remove = () => { area.dispatchEvent(new FocusEvent('blur')); remove() }
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(composeMarkdown(opened.front, editor.getJSON() as DocNode, opened.eol)).toBe(source)
    element.remove()
  })
})
