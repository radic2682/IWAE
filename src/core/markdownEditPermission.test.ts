import { describe, expect, it } from 'vitest'
import { effectiveMarkdownMode, isMarkdownEditAllowed } from './markdownEditPermission'

describe('Markdown 고치기 허락', () => {
  it('안정 id 나 경로(만들 때 적은 것)가 적혀 있으면 허락된 파일이다', () => {
    const allowed = new Set(['id-1', 'notes/new.md'])
    expect(isMarkdownEditAllowed(allowed, 'id-1', 'notes/a.md')).toBe(true)
    expect(isMarkdownEditAllowed(allowed, 'id-9', 'notes/new.md')).toBe(true)
    expect(isMarkdownEditAllowed(allowed, 'id-9', 'notes/imported.md')).toBe(false)
  })

  it('허락 안 된 파일은 어떤 방식을 부탁받아도 읽기다', () => {
    expect(effectiveMarkdownMode('split', false)).toBe('read')
    expect(effectiveMarkdownMode('wysiwyg', false)).toBe('read')
    expect(effectiveMarkdownMode('split', true)).toBe('split')
    expect(effectiveMarkdownMode(undefined, true)).toBe('read')
  })
})
