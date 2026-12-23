import { describe, expect, it } from 'vitest'
import { historyFileId, safeComponent } from './vaultHistoryId'

describe('버전 기록 fileId', () => {
  it('이름 길이가 같은 한글 문서도 폴더가 다르고, 구분자·대소문자만 다른 경로는 같다', () => {
    expect(safeComponent(historyFileId('markdown-edit', 'C:/V/가.md'))).not.toBe(safeComponent(historyFileId('markdown-edit', 'C:/V/나.md')))
    expect(safeComponent(historyFileId('vault', 'a/B.md'))).toBe(safeComponent(historyFileId('vault', 'a/B.md')))
    expect(historyFileId('markdown-edit', 'C:\\V\\a.md').split(':')[1]).toBe(historyFileId('markdown-edit', 'c:/v/A.md').split(':')[1])
  })

  it('긴 경로도 폴더 이름이 짧다', () => {
    expect(safeComponent(historyFileId('markdown-edit', `C:/${'가'.repeat(300)}.md`)).length).toBeLessThan(100)
  })

  it('Rust 와 같이 글자 하나를 _ 하나로 바꾼다', () => {
    expect(safeComponent('a:\\가 😀.md')).toBe('a_____.md')
  })
})
