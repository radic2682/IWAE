// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { previewBlocks } from './MarkdownSplit'

it('배율이 걸린 미리보기 블록의 자리를 스크롤과 같은 단위로 잰다', () => {
  const article = document.createElement('article')
  article.innerHTML = '<h2 data-line="0-1"></h2><p data-line="2-3"></p>'
  article.scrollTop = 300
  const rect = (top: number, height: number) => () => ({ top, height }) as DOMRect
  vi.spyOn(article, 'getBoundingClientRect').mockImplementation(rect(100, 800))
  vi.spyOn(article.children[0]!, 'getBoundingClientRect').mockImplementation(rect(-200, 45))
  vi.spyOn(article.children[1]!, 'getBoundingClientRect').mockImplementation(rect(-140, 150))
  expect(previewBlocks(article)).toEqual([{ from: 0, to: 1, top: 0, height: 45 }, { from: 2, to: 3, top: 60, height: 150 }])
})
