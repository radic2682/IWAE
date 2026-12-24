import { describe, expect, it } from 'vitest'
import { cssRules, cssSource } from '../app/cssRules.testutil'

describe('왼쪽 바: 여러 개 고른 줄', () => {
  it('문서 줄(버전 줄 안의 단추)에도 선택 표시를 칠한다', () => {
    const rule = cssRules(cssSource('whale-theme.css')).find((item) => item.selectors.some((selector) => selector.startsWith('.sidebar .side-tree-node-selected')) && item.body.includes('--selected-bg-strong'))
    expect(rule?.selectors).toEqual(expect.arrayContaining([
      '.sidebar .side-tree-node-selected > .side-tree-row > .side-version-line',
      '.sidebar .side-tree-node-selected > .side-tree-row > .side-version-line-plain > .side-item',
    ]))
  })
})
