// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { ContextMenuEntry, ContextMenuItem } from '../../ui/ContextMenu'
import { displayEntries, pageLayoutEntries } from './PdfLayoutControls'

const items = (entries: readonly ContextMenuEntry[]) => entries.filter((entry): entry is ContextMenuItem => 'label' in entry)

describe('쪽 배치 메뉴', () => {
  it('한 · 두 · 세 장은 하나만 고르고, 연속 보기는 따로 켜고 끈다', () => {
    const onChange = vi.fn()
    const list = items(pageLayoutEntries({ spread: 'single', continuous: true }, onChange))
    expect(list.map((item) => [item.label, item.check, item.toggle === true])).toEqual([
      ['한 장 보기', true, false], ['두 장 보기', false, false], ['세 장 보기', false, false], ['연속 보기', true, true],
    ])
    list[2]?.onSelect?.()
    expect(onChange).toHaveBeenLastCalledWith({ spread: 'triple', continuous: true })
    list[3]?.onSelect?.()
    expect(onChange).toHaveBeenLastCalledWith({ spread: 'single', continuous: false })
  })
})

describe('표시 메뉴', () => {
  it('열린 노트 것만은 필터가 있을 때만 나온다', () => {
    const onChange = vi.fn()
    const list = items(displayEntries('all', true, onChange))
    expect(list.map((item) => [item.label, item.check])).toEqual([['모두 보기', true], ['열린 노트 것만', false], ['숨기기', false]])
    list[1]?.onSelect?.()
    expect(onChange).toHaveBeenCalledWith('notes')
    expect(items(displayEntries('hide', false, onChange)).map((item) => [item.label, item.check])).toEqual([['모두 보기', false], ['숨기기', true]])
  })
})
