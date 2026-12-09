import { describe, expect, it } from 'vitest'
import { composeMarkdown, docToMarkdown, escapeMarkdownText, markdownToDoc, openForEditing, roundTripChanges, type DocNode } from './markdownEditCodec'

const roundTrip = (source: string): string => {
  const opened = openForEditing(source)
  return composeMarkdown(opened.front, opened.doc, opened.eol)
}

/** 이 글은 「편집」에서 열었다 닫아도 한 글자도 달라지지 않는다 */
const fixtures: Readonly<Record<string, string>> = {
  제목과_문단: '# 제목\n\n본문 한 줄.\n\n## 둘째\n\n문단 둘째.\n',
  굵게_기울임_취소선_코드: '문장 **굵게** 와 *기울임* 과 ~~취소~~ 와 `code` 와 ***둘 다***.\n',
  밑줄_기호: '__굵게__ 와 _기울임_ 도 원문 기호를 지킨다.\n',
  중첩_목록: '- 하나\n  - 안쪽 하나\n  - 안쪽 둘\n    - 더 안쪽\n- 둘\n',
  번호_목록: '1. 처음\n2. 둘째\n3. 셋째\n',
  번호_모두_1: '1. a\n1. b\n1. c\n',
  번호_시작: '3. 셋\n4. 넷\n',
  별표_목록: '* a\n* b\n',
  느슨한_목록: '- 하나\n\n- 둘\n',
  목록_안_문단: '- 하나\n\n  이어지는 문단\n\n- 둘\n',
  할_일: '- [ ] 할 일\n- [x] 한 일\n',
  중첩_할_일: '- [ ] 위\n  - [x] 아래\n',
  표: '| 이름 | 값 |\n| --- | --- |\n| a | 1 |\n| b | 2 |\n',
  표_정렬: '| 왼 | 가운데 | 오른 |\n| :--- | :---: | ---: |\n| a | b | c |\n',
  표_안_굵게: '| 항목 | 설명 |\n| --- | --- |\n| **a** | `b` |\n',
  코드_울타리: '```ts\nconst a = 1\n\nfunction f() {}\n```\n',
  코드_정보_문자열: '```ts title="a.ts"\nlet a\n```\n\n```c++\nint a;\n```\n\n```powershell\nGet-Date\n```\n',
  코드_언어_없음: '```\nplain\n```\n',
  코드_안_백틱: '````\n```\ninner\n```\n````\n',
  링크: '[링크](https://example.com) 와 [문서](docs/a.md#제목) 와 [제목 붙음](https://a.b "설명").\n',
  한글_경로_그림: '![스크린샷](images/한글 이름.png)\n'.replace('한글 이름', '한글%20이름'),
  그림_제목: '![alt](images/a.png "제목")\n',
  인용: '> 인용 한 줄\n>\n> 둘째 문단\n',
  중첩_인용: '> 바깥\n>\n> > 안쪽\n',
  수평선: '앞\n\n---\n\n뒤\n',
  수평선_별표: '앞\n\n***\n\n뒤\n',
  html_블록: '<div align="center">\n  <b>안녕</b>\n</div>\n\n문단\n',
  html_주석: '<!-- 메모 -->\n\n문단\n',
  html_인라인: '글 <kbd>Ctrl</kbd> 글\n',
  자동_링크: '<https://example.com/a_b>\n',
  하드_브레이크: '첫 줄\\\n둘째 줄\n',
  소프트_브레이크: '줄바꿈이 있는\n문단입니다.\n',
  빈_문서: '',
}

describe('Markdown 편집 코덱: 원문을 그대로 돌려준다', () => {
  for (const [name, source] of Object.entries(fixtures)) {
    it(name, () => {
      expect(roundTrip(source)).toBe(source)
      expect(roundTripChanges(source)).toBe(false)
    })
  }

  it('YAML 앞머리는 한 글자도 건드리지 않는다', () => {
    const source = '---\ntitle: "제목"\ntags: [a, b]\n---\n\n# 본문\n'
    const opened = openForEditing(source)
    expect(opened.front).toBe('---\ntitle: "제목"\ntags: [a, b]\n---\n\n')
    expect(roundTrip(source)).toBe(source)
  })

  it('CRLF 파일은 CRLF 로 돌려준다(앞머리 포함)', () => {
    const source = '---\r\na: 1\r\n---\r\n\r\n# 제목\r\n\r\n- 가\r\n- 나\r\n'
    expect(roundTrip(source)).toBe(source)
  })

  it('YAML 이 아닌 --- 는 수평선으로 읽는다', () => {
    const source = '---\n\n제목 없는 글\n'
    const opened = openForEditing(source)
    expect(opened.front).toBe('')
    expect(opened.doc.content?.[0]?.type).toBe('horizontalRule')
  })
})

describe('Markdown 편집 코덱: 모양이 바뀌는 글은 알아낸다', () => {
  it('줄 맞춰 쓴 표의 빈칸은 달라진다', () => {
    expect(roundTripChanges('| a   | b   |\n|-----|-----|\n| 1   | 2   |\n')).toBe(true)
  })
  it('밑줄 제목은 # 제목으로 바뀐다', () => {
    expect(roundTripChanges('제목\n===\n\n문단\n')).toBe(true)
  })
  it('참조 링크 정의가 있으면 바뀐다', () => {
    expect(roundTripChanges('[글][a]\n\n[a]: https://example.com\n')).toBe(true)
  })
  it('들여쓴 코드는 울타리 코드로 바뀐다', () => {
    expect(roundTripChanges('문단\n\n    들여쓴 코드\n')).toBe(true)
  })
  it('줄 끝 공백과 끝의 빈 줄은 따지지 않는다', () => {
    expect(roundTripChanges('# 제목  \n\n문단\n\n\n')).toBe(false)
  })
})

describe('Markdown 편집 코덱: 고친 문서를 쓴다', () => {
  const doc = (content: DocNode[]): DocNode => ({ type: 'doc', content })

  it('굵게 + 링크 + 코드를 한 문단에 쓴다', () => {
    const text = docToMarkdown(doc([{
      type: 'paragraph',
      content: [
        { type: 'text', text: '굵은 ', marks: [{ type: 'bold' }] },
        { type: 'text', text: '링크', marks: [{ type: 'link', attrs: { href: 'https://a.b' } }] },
        { type: 'text', text: ' ' },
        { type: 'text', text: 'x', marks: [{ type: 'code' }] },
      ],
    }]))
    expect(text).toBe('**굵은** [링크](https://a.b) `x`\n')
  })

  it('굵은 글 끝의 빈칸은 기호 밖으로 뺀다', () => {
    expect(docToMarkdown(doc([{ type: 'paragraph', content: [{ type: 'text', text: '가나 ', marks: [{ type: 'bold' }] }, { type: 'text', text: '다' }] }]))).toBe('**가나** 다\n')
  })

  it('빈 문단은 쓰지 않는다', () => {
    expect(docToMarkdown(doc([{ type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'a' }] }, { type: 'paragraph' }]))).toBe('a\n')
  })

  it('기호처럼 보이는 글은 막는다', () => {
    expect(escapeMarkdownText('a *b* c *d*')).toBe('a \\*b\\* c \\*d\\*')
    expect(escapeMarkdownText('2 * 3')).toBe('2 * 3')
    expect(escapeMarkdownText('snake_case_name')).toBe('snake_case_name')
    expect(escapeMarkdownText('<div> & &amp;')).toBe('\\<div> & \\&amp;')
    expect(escapeMarkdownText('[x] y]')).toBe('\\[x] y]')
    expect(docToMarkdown(doc([{ type: 'paragraph', content: [{ type: 'text', text: '# 제목 아님' }] }]))).toBe('\\# 제목 아님\n')
    expect(docToMarkdown(doc([{ type: 'paragraph', content: [{ type: 'text', text: '1. 목록 아님' }] }]))).toBe('1\\. 목록 아님\n')
  })

  it('표 칸의 | 는 막고 줄바꿈은 <br> 로 쓴다', () => {
    const cell = (text: string, hard = false): DocNode => ({ type: 'tableCell', content: [{ type: 'paragraph', content: hard ? [{ type: 'text', text }, { type: 'hardBreak' }, { type: 'text', text: '둘' }] : [{ type: 'text', text }] }] })
    const header = (text: string): DocNode => ({ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
    const text = docToMarkdown(doc([{ type: 'table', content: [{ type: 'tableRow', content: [header('a'), header('b')] }, { type: 'tableRow', content: [cell('x|y'), cell('가', true)] }] }]))
    expect(text).toBe('| a | b |\n| --- | --- |\n| x\\|y | 가<br>둘 |\n')
  })

  it('새 목록 항목을 더해도 느슨해지지 않는다', () => {
    const { doc: parsed } = markdownToDoc('- a\n- b\n')
    const list = parsed.content![0]!
    list.content!.push({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'c' }] }] })
    expect(docToMarkdown(parsed)).toBe('- a\n- b\n- c\n')
  })

  it('할 일이 섞인 글머리 목록은 체크 상자로 나눠 읽고, 저장하면 한 목록으로 되돌린다', () => {
    const source = '- **굵게**\n- [ ] 하나\n- [x] 둘\n- 셋\n'
    const { doc } = markdownToDoc(source)
    expect(doc.content?.map((node) => node.type)).toEqual(['bulletList', 'taskList', 'bulletList'])
    expect(doc.content?.[1]?.content?.map((item) => item.attrs?.checked)).toEqual([false, true])
    expect(roundTrip(source)).toBe(source)
    expect(roundTripChanges(source)).toBe(false)
  })

  it('섞인 목록의 기호(*)도 지킨다', () => {
    const source = '* a\n* [ ] b\n'
    expect(roundTrip(source)).toBe(source)
  })

  it('번호 목록 안의 할 일 표시는 글자로 둔다', () => {
    const source = '1. [ ] 하나\n2. 둘\n'
    expect(roundTrip(source).replace(/\\\[/gu, '[')).toBe(source)
  })

  it('앞머리 없는 문서도 앞머리 뒤 본문만 고쳐 쓴다', () => {
    const opened = openForEditing('---\na: 1\n---\n# 제목\n')
    opened.doc.content!.push({ type: 'paragraph', content: [{ type: 'text', text: '추가' }] })
    expect(composeMarkdown(opened.front, opened.doc, opened.eol)).toBe('---\na: 1\n---\n# 제목\n\n추가\n')
  })
})
