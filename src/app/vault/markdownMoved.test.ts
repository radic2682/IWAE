// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { PersistentMarkdownHighlight } from '../../core/markdownHighlight'
import { moveMarkdownHighlight, moveReadingPositions, renameKeys } from './markdownMoved'

const moved = new Map([['a.md', '폴더/a.md'], ['b.md', 'a.md']])

describe('옮긴 글 문서 따라가기', () => {
  it('열쇠를 한꺼번에 바꾼다(서로 자리를 물려받아도 섞이지 않는다)', () => {
    expect(renameKeys({ 'a.md': 1, 'b.md': 2, c: 3 }, moved)).toEqual({ '폴더/a.md': 1, 'a.md': 2, c: 3 })
    const same = { c: 3 }
    expect(renameKeys(same, moved)).toBe(same)
  })

  it('형광펜은 경로를 바꾸고, 색인 id 는 지키되 경로가 id 이던 것은 함께 바꾼다', () => {
    const item = (sourceFileId: string) => ({ id: `${sourceFileId}:h:0:3`, sourceFileId, selection: { path: 'a.md' } }) as unknown as PersistentMarkdownHighlight
    expect(moveMarkdownHighlight(item('md-1'), moved)).toMatchObject({ id: 'md-1:h:0:3', sourceFileId: 'md-1', selection: { path: '폴더/a.md' } })
    expect(moveMarkdownHighlight(item('a.md'), moved)).toMatchObject({ id: '폴더/a.md:h:0:3', sourceFileId: '폴더/a.md', selection: { path: '폴더/a.md' } })
  })

  it('읽던 자리도 옮긴다', () => {
    window.localStorage.setItem('iwae:md-position:v1', JSON.stringify({ 'a.md': 0.4, c: 0.1 }))
    moveReadingPositions(moved)
    expect(JSON.parse(window.localStorage.getItem('iwae:md-position:v1')!)).toEqual({ '폴더/a.md': 0.4, c: 0.1 })
  })
})
