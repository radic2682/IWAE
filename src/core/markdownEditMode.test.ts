import { describe, expect, it } from 'vitest'
import { isEditableMarkdownPath, isMarkdownEditMode, toggledMarkdownMode } from './markdownEditMode'

describe('Markdown 보기 방식', () => {
  it('Ctrl+E 는 읽기와 마지막으로 쓴 고치는 방식을 오간다', () => {
    expect(toggledMarkdownMode('read', 'split')).toBe('split')
    expect(toggledMarkdownMode('split', 'split')).toBe('read')
    expect(toggledMarkdownMode('wysiwyg', 'source')).toBe('read')
  })
  it('.md 와 .markdown 만 고친다', () => {
    expect(isEditableMarkdownPath('a/b.MD')).toBe(true)
    expect(isEditableMarkdownPath('a.markdown')).toBe(true)
    expect(isEditableMarkdownPath('a.txt')).toBe(false)
    expect(isEditableMarkdownPath('a.html')).toBe(false)
    expect(isEditableMarkdownPath('a.xml')).toBe(false)
  })
  it('알 수 없는 방식은 받지 않는다', () => {
    expect(isMarkdownEditMode('split')).toBe(true)
    expect(isMarkdownEditMode('read')).toBe(false)
    expect(isMarkdownEditMode(3)).toBe(false)
  })
})
