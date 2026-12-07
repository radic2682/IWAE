// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PageEditItem } from '../../core/pdfPageEdit'

vi.mock('../../bridge/pdf', () => ({
  openPdf: vi.fn(),
  pageImageUrl: (docId: string, page: number) => `img://${docId}/${page}`,
  pickPdfFile: vi.fn(),
}))

import { PageEditDialog } from './PageEditDialog'
import { forgetPageEditDraft } from './pageDrag'

// 닫을 때 남는 편집 초안이 다음 시험으로 넘어가지 않게 한다
afterEach(() => {
  cleanup()
  forgetPageEditDraft('aaaaaaaaaaaa')
})

const SIZES: readonly (readonly [number, number])[] = [[600, 800], [300, 500], [700, 400]]

function open(onSave = vi.fn().mockResolvedValue(undefined)) {
  render(<PageEditDialog docId="aaaaaaaaaaaa" title="문서" pageCount={3} pageSizes={SIZES} onCancel={vi.fn()} onSave={onSave} />)
  return { onSave }
}

const cards = () => [...document.querySelectorAll<HTMLElement>('.page-edit-card')]
const cardOf = (index: number) => cards()[index]!

describe('쪽 편집: 빈 쪽 넣기', () => {
  it('고른 쪽이 없으면 맨 뒤에 넣고, 마지막 쪽의 크기를 따른다', async () => {
    const { onSave } = open()
    fireEvent.click(screen.getByRole('button', { name: '빈 쪽 넣기' }))
    expect(cards()).toHaveLength(4)
    expect(within(cardOf(3)).getByText('새 쪽')).toBeTruthy()
    expect(cardOf(3).classList.contains('page-edit-card-pending')).toBe(true)
    expect(cardOf(3).querySelector('[data-blank-thumb]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const items = onSave.mock.calls[0]![0] as PageEditItem[]
    expect(items).toHaveLength(4)
    expect(items[3]!.blank).toEqual({ width: 700, height: 400 })
  })

  it('고른 쪽들 가운데 마지막 뒤에 넣고, 그 쪽의 크기를 따르며, 새 쪽이 골라진다', async () => {
    const { onSave } = open()
    fireEvent.click(cardOf(0))
    fireEvent.click(cardOf(1), { ctrlKey: true })
    fireEvent.click(screen.getByRole('button', { name: '빈 쪽 넣기' }))
    expect(cards()).toHaveLength(4)
    expect(within(cardOf(2)).getByText('새 쪽')).toBeTruthy()
    expect(cardOf(2).classList.contains('page-edit-card-selected')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const items = onSave.mock.calls[0]![0] as PageEditItem[]
    expect(items.map((item) => item.blank === undefined ? item.page : 'blank')).toEqual([0, 1, 'blank', 2])
    expect(items[2]!.blank).toEqual({ width: 300, height: 500 })
  })

  it('쪽 오른쪽의 + 는 그 뒤에 넣는다. 돌린 쪽 뒤에서는 돌린 모양의 크기를 따른다', () => {
    open()
    fireEvent.click(cardOf(0))
    fireEvent.click(screen.getByRole('button', { name: '오른쪽으로' }))
    fireEvent.click(within(cardOf(0)).getByRole('button', { name: '이 뒤에 빈 쪽 넣기' }))
    expect(cards()).toHaveLength(4)
    const thumb = cardOf(1).querySelector<HTMLElement>('[data-blank-thumb]')!
    // 600x800 을 90° 돌린 800x600 → 가로로 긴 흰 쪽
    expect(parseInt(thumb.style.width)).toBeGreaterThan(parseInt(thumb.style.height))
  })

  it('+ 를 눌러도 카드가 골라지지는 않고, 새 쪽은 지울 수 있다', () => {
    open()
    fireEvent.click(within(cardOf(1)).getByRole('button', { name: '이 뒤에 빈 쪽 넣기' }))
    expect(cards()).toHaveLength(4)
    // 새 쪽(2번째 뒤)이 골라져 있고 지우면 사라진다
    expect(cardOf(2).classList.contains('page-edit-card-selected')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '빼기' }))
    expect(cards()).toHaveLength(3)
  })

  it('새 쪽만 더한 상태도 저장할 수 있다(바뀐 것으로 센다)', async () => {
    const { onSave } = open()
    fireEvent.click(screen.getByRole('button', { name: '빈 쪽 넣기' }))
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
  })
})
