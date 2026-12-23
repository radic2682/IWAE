// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { PdfOverlayLayer, type OverlayStyle, type OverlayTool } from './PdfOverlayLayer'
import { createTextBox, type PdfOverlay } from '../core/pdfOverlays'

const style: OverlayStyle = { color: '#111111', textSize: 12, lineWidth: 2, bold: false, textFill: 'none', border: false, textBorderColor: '', textFont: '', dash: 'solid', arrowStart: false, arrowEnd: true, fill: false }

afterEach(() => { cleanup(); document.body.innerHTML = ''; Reflect.deleteProperty(document, 'elementsFromPoint') })

interface Extra { tool?: OverlayTool; style?: OverlayStyle; onErasePoint?: (page: number, point: { x: number; y: number }) => void }

function mount(overlays: PdfOverlay[] = [], extra: Extra = {}) {
  const handlers = { onAdd: vi.fn(), onUpdate: vi.fn(), onRemove: vi.fn() }
  const element = (next: Extra) => (
    <div>
      <div className="pane-frame" data-testid="home">
        <PdfOverlayLayer
          overlays={overlays}
          pageSizes={[[612, 792]]}
          layoutOf={() => ({ top: 0, left: 0, width: 612 })}
          width={612}
          height={792}
          editMode
          tool={next.tool ?? 'text'}
          style={next.style ?? style}
          onErasePoint={next.onErasePoint}
          {...handlers}
        />
      </div>
      <div className="pane-frame"><div data-testid="other" tabIndex={-1}>note</div></div>
    </div>
  )
  const view = render(element(extra))
  const layer = view.container.querySelector<HTMLElement>('.pdf-overlay-layer')!
  layer.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 612, bottom: 792, width: 612, height: 792, toJSON: () => ({}) })
  return { view, layer, rerender: (next: Extra) => view.rerender(element({ ...extra, ...next })), ...handlers }
}

function newBox(layer: HTMLElement) {
  fireEvent.pointerDown(layer, { button: 0, clientX: 120, clientY: 200, pointerId: 1 })
  fireEvent.pointerUp(window, { clientX: 120, clientY: 200, pointerId: 1 })
}

describe('PdfOverlayLayer — Esc', () => {
  it('새 글 상자에서 Esc 를 누르면 쓴 글을 저장한다', () => {
    const { view, layer, onAdd } = mount()
    newBox(layer)
    const editor = view.getByRole('textbox', { name: '글 상자' })
    editor.innerText = '긴 문단'
    fireEvent.input(editor)
    fireEvent.keyDown(editor, { key: 'Escape' })
    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ text: '긴 문단' })
  })

  it('한글 조합 중의 Esc 는 조합만 끝낸다(상자를 닫지 않는다)', () => {
    const { view, layer, onAdd } = mount()
    newBox(layer)
    const editor = view.getByRole('textbox', { name: '글 상자' })
    editor.innerText = '한'
    fireEvent.input(editor)
    fireEvent.keyDown(editor, { key: 'Escape', isComposing: true })
    expect(onAdd).not.toHaveBeenCalled()
    expect(view.queryByRole('textbox', { name: '글 상자' })).not.toBeNull()
  })

  it('빈 새 상자는 Esc 로 사라진다', () => {
    const { view, layer, onAdd } = mount()
    newBox(layer)
    fireEvent.keyDown(view.getByRole('textbox', { name: '글 상자' }), { key: 'Escape' })
    expect(onAdd).not.toHaveBeenCalled()
    expect(view.container.querySelectorAll('.pdf-overlay-text')).toHaveLength(0)
  })
})

describe('PdfOverlayLayer — 쓰는 중인 새 상자의 서식', () => {
  it('서식을 바꾸면 쓰던 새 상자에도 적용해 저장한다', () => {
    const { view, layer, rerender, onAdd } = mount()
    newBox(layer)
    const editor = view.getByRole('textbox', { name: '글 상자' })
    editor.innerText = '빨간 글'
    fireEvent.input(editor)
    rerender({ style: { ...style, textSize: 24, color: '#d9363e', bold: true } })
    fireEvent.pointerDown(layer, { button: 0, clientX: 400, clientY: 400, pointerId: 2 })
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ text: '빨간 글', size: 24, color: '#d9363e', bold: true, x: 120, y: 200 })
  })
})

describe('PdfOverlayLayer — Delete 는 이 창에서만', () => {
  const box = createTextBox(0, 10, 10, { color: '#111111', size: 12 })
  const text = { ...box, text: 'a' }
  const select = (view: ReturnType<typeof mount>['view']) => {
    const element = view.container.querySelector<HTMLElement>('.pdf-overlay-text')!
    fireEvent.pointerDown(element, { button: 0, clientX: 15, clientY: 15, pointerId: 1 })
    fireEvent.pointerUp(window, { clientX: 15, clientY: 15, pointerId: 1 })
  }

  it('고른 뒤 그대로 Delete 를 누르면 지운다', () => {
    const { view, onRemove } = mount([text])
    select(view)
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(onRemove).toHaveBeenCalledWith(text.id)
  })

  it('다른 창을 누른 뒤의 Delete 는 받지 않는다', () => {
    const { view, onRemove } = mount([text])
    select(view)
    fireEvent.pointerDown(view.getByTestId('other'), { button: 0 })
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(onRemove).not.toHaveBeenCalled()
  })

  it('초점이 다른 창으로 옮겨 가면 받지 않는다', () => {
    const { view, onRemove } = mount([text])
    select(view)
    view.getByTestId('other').focus()
    fireEvent.keyDown(view.getByTestId('other'), { key: 'Backspace' })
    expect(onRemove).not.toHaveBeenCalled()
  })

  it('모달이 떠 있거나 이미 처리한 키면 받지 않는다', () => {
    const { view, onRemove } = mount([text])
    select(view)
    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    document.body.append(dialog)
    fireEvent.keyDown(window, { key: 'Delete' })
    dialog.remove()
    const handled = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })
    handled.preventDefault()
    window.dispatchEvent(handled)
    expect(onRemove).not.toHaveBeenCalled()
  })
})

describe('PdfOverlayLayer — 지우개', () => {
  it('끄는 동안에도 가장 새 지우기 함수를 부른다(지운 것을 다시 지우지 않게)', () => {
    Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [] })
    const first = vi.fn()
    const next = vi.fn()
    const { layer, rerender } = mount([], { tool: 'eraser', onErasePoint: first })
    fireEvent.pointerDown(layer, { button: 0, clientX: 50, clientY: 50, pointerId: 1 })
    rerender({ onErasePoint: next })
    fireEvent.pointerMove(window, { clientX: 60, clientY: 50, pointerId: 1 })
    fireEvent.pointerUp(window, { clientX: 60, clientY: 50, pointerId: 1 })
    expect(first).toHaveBeenCalledTimes(1)
    expect(next).toHaveBeenCalledTimes(1)
  })
})
