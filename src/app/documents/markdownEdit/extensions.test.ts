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
