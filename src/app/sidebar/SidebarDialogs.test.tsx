// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AddPdfDialog, DeleteEntryDialog } from './SidebarDialogs'

describe('sidebar dialogs focus', () => {
  it('문서 추가: 열리면 고른 폴더로 초점이 가고 Tab 이 밖으로 나가지 않으며 닫으면 연 단추로 돌아간다', () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const view = render(<AddPdfDialog currentFolder="" folderChoices={['A', 'B']} onChoose={vi.fn()} onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: '문서 추가' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: '닫기' }))
    // 마지막 단추에서 Tab 하면 처음으로 돈다
    const primary = screen.getByRole('button', { name: '파일을 골라 복사' })
    primary.focus()
    const wrapped = fireEvent.keyDown(primary, { key: 'Tab' })
    expect(wrapped).toBe(false)
    expect(dialog.contains(document.activeElement)).toBe(true)
    view.unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

})

describe('문서 추가: 빈 PDF 만들기', () => {
  it('onCreateBlank 가 있을 때만 단추가 보이고, 고른 폴더를 넘기며 창을 닫는다', () => {
    const none = render(<AddPdfDialog currentFolder="" folderChoices={['A']} onChoose={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '빈 PDF 만들기…' })).toBeNull()
    none.unmount()
    const onCreateBlank = vi.fn()
    const onClose = vi.fn()
    render(<AddPdfDialog currentFolder="" folderChoices={['A', 'B']} onChoose={vi.fn()} onCreateBlank={onCreateBlank} onClose={onClose} />)
    fireEvent.click(screen.getByRole('radio', { name: 'B' }))
    fireEvent.click(screen.getByRole('button', { name: '빈 PDF 만들기…' }))
    expect(onCreateBlank).toHaveBeenCalledWith('B')
    expect(onClose).toHaveBeenCalled()
  })
})

describe('문서 추가: 새 Markdown 만들기', () => {
  it('onCreateMarkdown 이 있을 때만 단추가 보이고, 고른 폴더를 넘기며 창을 닫는다', () => {
    const none = render(<AddPdfDialog currentFolder="" folderChoices={['A']} onChoose={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '새 Markdown 만들기…' })).toBeNull()
    none.unmount()
    const onCreateMarkdown = vi.fn()
    const onClose = vi.fn()
    render(<AddPdfDialog currentFolder="" folderChoices={['A', 'B']} onChoose={vi.fn()} onCreateMarkdown={onCreateMarkdown} onClose={onClose} />)
    fireEvent.click(screen.getByRole('radio', { name: 'B' }))
    fireEvent.click(screen.getByRole('button', { name: '새 Markdown 만들기…' }))
    expect(onCreateMarkdown).toHaveBeenCalledWith('B')
    expect(onClose).toHaveBeenCalled()
  })
})

describe('문서 삭제 확인: 참조 문서', () => {
  it('목록에서만 뺀다고 말하고 휴지통을 약속하지 않는다', () => {
    render(<DeleteEntryDialog name="spec" path="D:/Docs" reference onConfirm={vi.fn()} onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('원본 파일은 그대로')
    expect(dialog.textContent).not.toContain('휴지통')
    expect(screen.getByRole('button', { name: '목록에서 빼기' })).toBeDefined()
  })
})
