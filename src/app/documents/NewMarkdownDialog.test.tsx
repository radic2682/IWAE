// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NewMarkdownDialog } from './NewMarkdownDialog'

afterEach(cleanup)

describe('새 Markdown 만들기 창', () => {
  it('이름만 묻고, 있는 이름과 겹치면 번호가 붙은 이름을 미리 채운다', () => {
    render(<NewMarkdownDialog folderPath="A" existingNames={['제목 없는 Markdown.md']} onCreate={vi.fn()} onClose={vi.fn()} />)
    expect((screen.getByRole('textbox', { name: '이름' }) as HTMLInputElement).value).toBe('제목 없는 Markdown 2')
  })

  it('만들기를 누르면 폴더와 이름(확장자 없이)을 넘기고 창을 닫는다', async () => {
    const onCreate = vi.fn(async () => undefined)
    const onClose = vi.fn()
    render(<NewMarkdownDialog folderPath="A/B" existingNames={[]} onCreate={onCreate} onClose={onClose} />)
    fireEvent.change(screen.getByRole('textbox', { name: '이름' }), { target: { value: '새 글.md' } })
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onCreate).toHaveBeenCalledWith('A/B', '새 글')
  })

  it('쓸 수 없는 이름은 만들지 않고 이유를 보인다', async () => {
    const onCreate = vi.fn()
    render(<NewMarkdownDialog folderPath="" existingNames={[]} onCreate={onCreate} onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: '이름' }), { target: { value: 'a/b' } })
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('만들다 실패하면 창을 닫지 않고 오류를 보인다', async () => {
    const onClose = vi.fn()
    render(<NewMarkdownDialog folderPath="" existingNames={[]} onCreate={async () => { throw new Error('디스크가 가득 찼습니다') }} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    expect(await screen.findByText('디스크가 가득 찼습니다')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })
})
