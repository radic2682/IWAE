// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { addTableColumn, addTableRow, deleteTableColumn, deleteTableRow, moveTableCell, redoTableEdit, undoTableEdit } from './memoTableEditing'

let editor: HTMLElement
const caretIn = (cell: Element) => {
  const range = document.createRange()
  range.selectNodeContents(cell)
  range.collapse(true)
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
}
const start = '<div>앞</div><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><br></td></tr></tbody></table><div>뒤</div>'

beforeEach(() => {
  document.body.innerHTML = '<div class="pdf-memo-editor" contenteditable="true"></div>'
  editor = document.querySelector('.pdf-memo-editor')!
  editor.innerHTML = start
})

describe('표 줄·칸 바꾸기 되돌리기', () => {
  it.each([
    ['줄 더하기', addTableRow], ['칸 더하기', addTableColumn], ['줄 빼기', deleteTableRow], ['칸 빼기', deleteTableColumn],
  ] as const)('%s 를 되돌리고 다시 한다', (_name, edit) => {
    caretIn(editor.querySelector('td')!)
    edit(editor)
    const changed = editor.innerHTML
    expect(changed).not.toBe(start)
    expect(undoTableEdit(editor)).toBe(true)
    expect(editor.innerHTML).toBe(start)
    expect(undoTableEdit(editor)).toBe(false)
    expect(redoTableEdit(editor)).toBe(true)
    expect(editor.innerHTML).toBe(changed)
  })

  it('마지막 줄을 빼 표가 없어져도 제자리로 되돌린다', () => {
    editor.innerHTML = '<div>앞</div><table><tbody><tr><td>1</td></tr></tbody></table><div>뒤</div>'
    const before = editor.innerHTML
    caretIn(editor.querySelector('td')!)
    deleteTableRow(editor)
    expect(editor.innerHTML).toBe('<div>앞</div><div>뒤</div>')
    expect(undoTableEdit(editor)).toBe(true)
    expect(editor.innerHTML).toBe(before)
    expect(redoTableEdit(editor)).toBe(true)
    expect(editor.querySelector('table')).toBeNull()
  })

  it('그 뒤에 글을 고쳤으면 브라우저의 되돌리기에 맡긴다', () => {
    caretIn(editor.querySelector('td')!)
    addTableRow(editor)
    editor.querySelector('td')!.textContent = '고침'
    expect(undoTableEdit(editor)).toBe(false)
  })

  it('빈 칸으로 옮기면 커서를 <br> 앞에 둔다(한글 첫 자모가 떨어지지 않게)', () => {
    caretIn(editor.querySelector('td')!)
    expect(moveTableCell(editor, false)).toBe(true)
    const range = window.getSelection()!.getRangeAt(0)
    expect(range.startContainer).toBe(editor.querySelectorAll('td')[1])
    expect(range.startOffset).toBe(0)
  })
})
