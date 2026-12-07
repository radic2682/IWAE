import { describe, expect, it } from 'vitest'
import { markdownNameTaken, newMarkdownContent, stripMarkdownExtension, suggestedMarkdownName, uniqueMarkdownBase } from './newMarkdown'

describe('새 Markdown 이름', () => {
  it('확장자를 떼어 낸다', () => {
    expect(stripMarkdownExtension(' 메모.md ')).toBe('메모')
    expect(stripMarkdownExtension('a.MARKDOWN')).toBe('a')
    expect(stripMarkdownExtension('a.txt')).toBe('a.txt')
  })
  it('같은 이름이 있으면 번호를 붙인다(대소문자 무관)', () => {
    expect(uniqueMarkdownBase([], '메모')).toBe('메모')
    expect(uniqueMarkdownBase(['메모.md'], '메모')).toBe('메모 (2)')
    expect(uniqueMarkdownBase(['메모.md', '메모 (2).md'], '메모')).toBe('메모 (3)')
    expect(uniqueMarkdownBase(['README.MD'], 'readme')).toBe('readme (2)')
    expect(uniqueMarkdownBase(['메모.pdf'], '메모')).toBe('메모')
  })
  it('창에 미리 채울 이름은 「이름 2」 꼴이다', () => {
    expect(suggestedMarkdownName([], '제목 없는 Markdown')).toBe('제목 없는 Markdown')
    expect(suggestedMarkdownName(['제목 없는 Markdown.md'], '제목 없는 Markdown')).toBe('제목 없는 Markdown 2')
    expect(markdownNameTaken(['a.md'], 'A')).toBe(true)
  })
  it('처음 글은 이름 제목과 빈 줄이다', () => {
    expect(newMarkdownContent('메모')).toBe('# 메모\n\n')
  })
})
