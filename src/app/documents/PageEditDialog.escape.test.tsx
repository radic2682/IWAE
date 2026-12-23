// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../bridge/pdf', () => ({ openPdf: vi.fn(), pageImageUrl: () => 'img://x', pickPdfFile: vi.fn() }))

import { PageEditDialog } from './PageEditDialog'
import { forgetPageEditDraft } from './pageDrag'

afterEach(() => { cleanup(); forgetPageEditDraft('aaaaaaaaaaaa') })

function open({ active = true } = {}) {
  const onCancel = vi.fn()
  render(
    <>
      <div className="pane-focus-scope" data-pane-active={active ? undefined : ''}><input aria-label="옆 칸" /></div>
      <div className="pane-focus-scope"><PageEditDialog docId="aaaaaaaaaaaa" title="문서" pageCount={3} onCancel={onCancel} onSave={vi.fn()} /></div>
    </>,
  )
  return { onCancel }
}
const change = () => fireEvent.click(screen.getByRole('button', { name: '빈 쪽 넣기' }))
const back = () => screen.getByRole('button', { name: 'PDF로 돌아가기' })

describe('쪽 편집: Esc', () => {
  it('바꾼 것이 없으면 편집기 안의 Esc 로 바로 닫는다', () => {
    const { onCancel } = open()
    fireEvent.keyDown(back(), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('다른 칸의 입력 칸, 이미 처리된 Esc, 한글 조합 중 Esc 는 지나친다', () => {
    const { onCancel } = open()
    fireEvent.keyDown(screen.getByRole('textbox', { name: '옆 칸' }), { key: 'Escape' })
    fireEvent.keyDown(back(), { key: 'Escape', isComposing: true })
    fireEvent.keyDown(back(), { key: 'Escape', keyCode: 229 })
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    handled.preventDefault()
    fireEvent(back(), handled)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('body 의 Esc 는 지금 만지는 칸이 다른 칸이면 지나친다', () => {
    const { onCancel } = open({ active: false })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('바꾼 것이 있으면 먼저 묻고, 버리기를 눌러야 닫는다', () => {
    const { onCancel } = open()
    change()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onCancel).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '버리기' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
