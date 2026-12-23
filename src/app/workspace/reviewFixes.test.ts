import { describe, expect, it } from 'vitest'
import { layoutForCount, leaves } from '../../core/layoutTree'
import { applyLayoutPreset } from './layoutPresets'
import { moveTabToNewPane } from './paneLayoutOps'
import type { PanesState } from './tabs'

const doc = (id: string) => ({ id, title: id, kind: 'pdf' as const })

describe('떠 있는 칸', () => {
  const panes: PanesState = {
    p0: { tabs: [doc('a')], activeId: 'a' },
    p1: { tabs: [doc('f')], activeId: 'f' },
  }

  it('템플릿을 다시 적용해도 떠 있는 칸의 탭은 남고 새 칸 id 가 겹치지 않는다', () => {
    for (const id of ['read', 'compare'] as const) {
      const out = applyLayoutPreset({ id, panes, channels: { p0: 'blue' }, layout: layoutForCount(1, ['p0']), anchor: 'p0', lastTouched: null, fallbackNote: null })
      expect(out.panes.p1, id).toEqual(panes.p1)
      expect(leaves(out.layout), id).not.toContain('p1')
    }
  })

  it('떠 있는 칸의 탭은 「새 칸으로」 옮기지 않는다', () => {
    expect(moveTabToNewPane({ panes, channels: {}, layout: layoutForCount(1, ['p0']) }, 'f', 'p1', 'right')).toBeNull()
  })
})
