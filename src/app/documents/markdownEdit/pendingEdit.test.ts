import { describe, expect, it } from 'vitest'
import { hasMarkdownEditRequest, requestMarkdownEdit, takeMarkdownEditRequest } from './pendingEdit'

describe('새 문서는 편집으로 연다', () => {
  it('적어 둔 경로는 한 번만 꺼낼 수 있다', () => {
    requestMarkdownEdit('A/새 글.md')
    expect(hasMarkdownEditRequest('A/새 글.md')).toBe(true)
    expect(takeMarkdownEditRequest('A/새 글.md')).toBe(true)
    expect(takeMarkdownEditRequest('A/새 글.md')).toBe(false)
    expect(hasMarkdownEditRequest('A/새 글.md')).toBe(false)
  })
})
