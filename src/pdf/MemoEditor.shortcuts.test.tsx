// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MemoEditor } from './MemoEditor'

afterEach(cleanup)

describe('MemoEditor: 앱 단축키', () => {
  it('Ctrl+F 는 document 까지 올라가고, 글자·Ctrl+B·Esc 는 칸에서 멈춘다', () => {
    const listener = vi.fn()
    document.execCommand = vi.fn(() => true)
    document.addEventListener('keydown', listener)
    const { getByRole } = render(<MemoEditor initialText="가" onSave={vi.fn()} onCancel={vi.fn()} />)
    const editor = getByRole('textbox')
    fireEvent.keyDown(editor, { key: 'a', code: 'KeyA' })
    fireEvent.keyDown(editor, { key: 'b', code: 'KeyB', ctrlKey: true })
    fireEvent.keyDown(editor, { key: 'e', code: 'KeyE', ctrlKey: true })
    expect(listener).not.toHaveBeenCalled()
    fireEvent.keyDown(editor, { key: 'f', code: 'KeyF', ctrlKey: true })
    fireEvent.keyDown(editor, { key: 'ㄹ', code: 'KeyF', ctrlKey: true })
    expect(listener).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(editor, { key: 'Escape' })
    expect(listener).toHaveBeenCalledTimes(2)
    document.removeEventListener('keydown', listener)
  })
})
