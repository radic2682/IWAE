// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoLinkChip, type TopBarMemoLink } from './MemoLinkChip'
import { memoLinkRingOf, resetMemoLink } from '../workspace/memoLink'
import { paneReactionOf, resetPaneReaction } from '../workspace/paneReaction'

afterEach(() => {
  cleanup()
  resetMemoLink()
  resetPaneReaction()
})

const base: TopBarMemoLink = { docPane: 'doc', notePane: 'note', number: 1, channel: 'blue', title: '회의 노트' }

describe('MemoLinkChip — 주인 칩 뒤 「→ 노트 칩」', () => {
  it('화살표 + 주인 칩과 같은 모양의 칩(색 점 · 칸 번호 · 노트 아이콘). 이름과 풍선 도움말은 노트 이름', () => {
    const { container } = render(<MemoLinkChip link={base} />)
    expect(container.querySelector('.topbar-link-arrow svg')).not.toBeNull()
    const chip = screen.getByRole('button', { name: '메모가 가는 노트: 1번 칸' })
    expect(chip.classList.contains('topbar-owner-chip')).toBe(true)
    expect(chip.getAttribute('data-channel')).toBe('blue')
    expect(chip.querySelector('.topbar-owner-number')?.textContent).toBe('1')
    expect(chip.querySelector('svg')?.getAttribute('width')).toBe('16')
    expect(chip.getAttribute('title')).toBe('새 메모가 갈 노트: 회의 노트')
    // 글자 이름은 칩에 없다
    expect(chip.textContent).toBe('1')
  })

  it('떠 있는 칸이라 번호를 모르면 번호 없이 그린다', () => {
    render(<MemoLinkChip link={{ ...base, number: null }} />)
    const chip = screen.getByRole('button', { name: '메모가 가는 노트' })
    expect(chip.querySelector('.topbar-owner-number')).toBeNull()
  })

  it('누르면 그 노트 칸이 채널 색으로 깜빡인다', () => {
    render(<MemoLinkChip link={base} />)
    expect(paneReactionOf('note')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /메모가 가는 노트/u }))
    expect(paneReactionOf('note')).toBe('blue')
  })

  it('마우스를 올린 동안 두 칸에 윤곽, 떠나면 거둔다. 사라질 때도 거둔다', () => {
    const { unmount } = render(<MemoLinkChip link={base} />)
    const chip = screen.getByRole('button', { name: /메모가 가는 노트/u })
    fireEvent.pointerEnter(chip)
    expect(memoLinkRingOf('doc')).toBe('hover')
    expect(memoLinkRingOf('note')).toBe('hover')
    fireEvent.pointerLeave(chip)
    expect(memoLinkRingOf('doc')).toBeNull()
    fireEvent.pointerEnter(chip)
    unmount()
    expect(memoLinkRingOf('note')).toBeNull()
  })
})
