// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { findInArticle } from './findInEditor'

const article = (html: string): HTMLElement => {
  const element = document.createElement('div')
  element.innerHTML = html
  document.body.append(element)
  return element
}
afterEach(() => { document.body.innerHTML = '' })

describe('findInArticle', () => {
  it('굵은 글자로 나뉜 낱말도 한 자리로 찾는다', () => {
    const { ranges } = findInArticle(article('<p>앞 형<strong>광</strong>펜 뒤 형광펜</p>'), '형광펜')
    expect(ranges.map((range) => range.toString())).toEqual(['형광펜', '형광펜'])
  })

  it('두 문단에 걸친 글은 찾지 않고, 글이 아닌 표시는 뺀다', () => {
    const element = article('<p>형광</p><p>펜</p><pre><span contenteditable="false">json</span><code>json</code></pre>')
    expect(findInArticle(element, '형광펜').ranges).toHaveLength(0)
    expect(findInArticle(element, 'JSON').ranges).toHaveLength(1)
  })
})
