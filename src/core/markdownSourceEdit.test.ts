import { describe, expect, it } from 'vitest'
import { applySourceFormat, continueListOnEnter, indentOnTab, insertAtSelection, lineFormatAt, type TextState } from './markdownSourceEdit'

const at = (text: string, start = text.length, end = start): TextState => ({ text, start, end })
const show = (state: TextState): string => `${state.text.slice(0, state.start)}|${state.text.slice(state.start, state.end)}|${state.text.slice(state.end)}`

describe('원문 서식: 감싸기', () => {
  it('고른 글을 굵게 감싼다', () => {
    expect(show(applySourceFormat(at('가나다', 1, 2), 'bold'))).toBe('가**|나|**다')
  })
  it('이미 굵으면 벗긴다', () => {
    expect(show(applySourceFormat(at('가**나**다', 3, 4), 'bold'))).toBe('가|나|다')
  })
  it('고른 글이 기호까지 포함해도 벗긴다', () => {
    expect(show(applySourceFormat(at('가**나**다', 1, 6), 'bold'))).toBe('가|나|다')
  })
  it('고른 것이 없으면 기호 사이에 커서를 둔다', () => {
    expect(show(applySourceFormat(at('가', 1), 'italic'))).toBe('가*||*')
  })
  it('굵은 글을 기울임으로 바꿔도 굵게가 벗겨지지 않는다', () => {
    expect(show(applySourceFormat(at('**나**', 2, 3), 'italic'))).toBe('***|나|***')
  })
  it('취소선과 코드', () => {
    expect(applySourceFormat(at('a b', 0, 1), 'strike').text).toBe('~~a~~ b')
    expect(applySourceFormat(at('a b', 2, 3), 'code').text).toBe('a `b`')
  })
})

describe('원문 서식: 줄 기호', () => {
  it('제목은 줄 앞 #을 바꾸고, 같은 제목을 다시 고르면 뗀다', () => {
    expect(applySourceFormat(at('글', 1), 'h2').text).toBe('## 글')
    expect(applySourceFormat(at('## 글', 4), 'h3').text).toBe('### 글')
    expect(applySourceFormat(at('## 글', 4), 'h2').text).toBe('글')
    expect(applySourceFormat(at('## 글', 4), 'paragraph').text).toBe('글')
  })
  it('여러 줄에 글머리를 붙이고 다시 누르면 뗀다', () => {
    const on = applySourceFormat(at('가\n나\n다', 0, 5), 'bullet')
    expect(on.text).toBe('- 가\n- 나\n- 다')
    expect(applySourceFormat(on, 'bullet').text).toBe('가\n나\n다')
  })
  it('번호 목록은 번호를 매기고, 글머리를 번호로 바꾼다', () => {
    expect(applySourceFormat(at('가\n나', 0, 3), 'number').text).toBe('1. 가\n2. 나')
    expect(applySourceFormat(at('- 가\n- 나', 0, 7), 'number').text).toBe('1. 가\n2. 나')
  })
  it('할 일 목록과 인용', () => {
    expect(applySourceFormat(at('가', 1), 'task').text).toBe('- [ ] 가')
    expect(applySourceFormat(at('가', 1), 'quote').text).toBe('> 가')
    expect(applySourceFormat(at('> 가', 3), 'quote').text).toBe('가')
  })
  it('들여쓴 줄은 들여쓰기를 지킨다', () => {
    expect(applySourceFormat(at('  가', 3), 'bullet').text).toBe('  - 가')
  })
})

describe('원문 서식: 넣기', () => {
  it('링크: 고른 글은 글자로 두고 주소 자리를 고른다', () => {
    const state = applySourceFormat(at('가 나', 2, 3), 'link')
    expect(show(state)).toBe('가 [나](||)')
  })
  it('링크: 고른 글이 없으면 글 자리를 고른다', () => {
    expect(show(applySourceFormat(at(''), 'link'))).toBe('[||]()')
  })
  it('코드 블록: 고른 글을 감싼다', () => {
    expect(applySourceFormat(at('a\nb', 0, 3), 'codeBlock').text).toBe('```\na\nb\n```')
  })
  it('코드 블록: 문단 사이에 빈 줄을 두고 넣는다', () => {
    expect(show(applySourceFormat(at('앞\n뒤', 2), 'codeBlock'))).toBe('앞\n\n```\n||\n```\n\n뒤')
  })
  it('표와 수평선', () => {
    expect(applySourceFormat(at(''), 'table').text).toBe('|  |  |\n| --- | --- |\n|  |  |')
    expect(applySourceFormat(at('글'), 'rule').text).toBe('글\n\n---')
  })
  it('그림', () => {
    expect(show(applySourceFormat(at(''), 'image', { imagePath: 'images/a.png', alt: '설명' }))).toBe('![설명](|images/a.png|)')
    expect(insertAtSelection(at('ab', 1), '![](x.png)').text).toBe('a![](x.png)b')
  })
  it('lineFormatAt 은 지금 줄의 서식을 알려 준다', () => {
    expect(lineFormatAt('## 가', 3)).toEqual({ block: 'h2', list: null })
    expect(lineFormatAt('- [x] 가', 5).list).toBe('task')
    expect(lineFormatAt('1. 가', 3).list).toBe('number')
  })
})

describe('원문: Enter 로 목록 이어 쓰기', () => {
  it('글머리', () => {
    const next = continueListOnEnter(at('- 가'))!
    expect(next.text).toBe('- 가\n- ')
    expect(next.start).toBe(next.text.length)
  })
  it('번호는 하나 올린다', () => {
    expect(continueListOnEnter(at('1. 가\n2. 나'))!.text).toBe('1. 가\n2. 나\n3. ')
  })
  it('할 일은 빈 칸으로 이어 쓴다', () => {
    expect(continueListOnEnter(at('- [x] 가'))!.text).toBe('- [x] 가\n- [ ] ')
  })
  it('인용', () => {
    expect(continueListOnEnter(at('> 가'))!.text).toBe('> 가\n> ')
  })
  it('들여쓴 목록은 들여쓰기를 지킨다', () => {
    expect(continueListOnEnter(at('- 가\n  - 나'))!.text).toBe('- 가\n  - 나\n  - ')
  })
  it('빈 항목에서 치면 목록을 끝낸다', () => {
    expect(continueListOnEnter(at('- 가\n- '))!.text).toBe('- 가\n')
    expect(continueListOnEnter(at('1. 가\n2. '))!.text).toBe('1. 가\n')
    expect(continueListOnEnter(at('- [ ] '))!.text).toBe('')
  })
  it('글 한가운데서 치면 뒤의 글을 새 항목으로 넘긴다', () => {
    const next = continueListOnEnter(at('- 가나', 3))!
    expect(show(next)).toBe('- 가\n- ||나')
  })
  it('목록이 아니거나 고른 글이 있으면 null', () => {
    expect(continueListOnEnter(at('그냥 글'))).toBeNull()
    expect(continueListOnEnter(at('- 가', 0, 3))).toBeNull()
    expect(continueListOnEnter(at('- 가', 1))).toBeNull()
  })
})

describe('원문: Tab', () => {
  it('커서에는 두 칸', () => {
    expect(show(indentOnTab(at('가'), false))).toBe('가  ||')
  })
  it('목록 줄에서는 줄 전체를 들여쓴다', () => {
    expect(indentOnTab(at('- 가'), false).text).toBe('  - 가')
  })
  it('여러 줄을 들여쓰고 내어쓴다', () => {
    const indented = indentOnTab(at('가\n나', 0, 3), false)
    expect(indented.text).toBe('  가\n  나')
    expect(indentOnTab(indented, true).text).toBe('가\n나')
  })
  it('내어쓸 것이 없으면 그대로', () => {
    expect(indentOnTab(at('가', 1), true).text).toBe('가')
  })
})

describe('코드 블록 토글', () => {
  it('한 번 더 누르면 울타리를 뺀다', () => {
    const once = applySourceFormat(at('글자', 0, 2), 'codeBlock')
    expect(once.text).toBe('```\n글자\n```')
    expect(show(applySourceFormat(once, 'codeBlock'))).toBe('|글자|')
  })
  it('빈 블록 안 커서도 빼고, 울타리 밖에서는 새로 넣는다', () => {
    expect(applySourceFormat(at('```\n\n```', 4), 'codeBlock').text).toBe('')
    expect(applySourceFormat(at('```\na\n```\n\nb', 11, 12), 'codeBlock').text).toBe('```\na\n```\n\n```\nb\n```')
  })
})
