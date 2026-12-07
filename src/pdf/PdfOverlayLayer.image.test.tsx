// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { PdfOverlayLayer, type OverlayStyle, type OverlayTool } from './PdfOverlayLayer'
import { createImageBox, createLine, createTextBox, type PdfOverlay } from '../core/pdfOverlays'

const style: OverlayStyle = { color: '#d9363e', textSize: 12, lineWidth: 2, bold: false, textFill: 'none', border: false, textBorderColor: '', textFont: '', dash: 'solid', arrowStart: false, arrowEnd: true, fill: false }
const SRC = `.iwae/pdf-images/${'b'.repeat(64)}.png`

function mount(overlays: PdfOverlay[], extra: { tool?: OverlayTool; editMode?: boolean } = {}) {
  const handlers = { onAdd: vi.fn(), onUpdate: vi.fn(), onRemove: vi.fn() }
  const loadImage = vi.fn(async () => 'blob:test-image')
  const view = render(
    <PdfOverlayLayer
      overlays={overlays}
      pageSizes={[[612, 792]]}
      layoutOf={() => ({ top: 0, left: 0, width: 612 })}
      width={612}
      height={792}
      editMode={extra.editMode ?? true}
      tool={extra.tool ?? 'text'}
      style={style}
      loadImage={loadImage}
      {...handlers}
    />,
  )
  const layer = view.container.querySelector<HTMLElement>('.pdf-overlay-layer')!
  layer.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 612, bottom: 792, width: 612, height: 792, toJSON: () => ({}) })
  return { view, layer, loadImage, ...handlers }
}

const imageBox = createImageBox(0, 100, 100, 200, 100, SRC, '화면')

function select(view: ReturnType<typeof mount>['view']) {
  const element = view.container.querySelector<HTMLElement>('.pdf-overlay-image')!
  fireEvent.pointerDown(element, { button: 0, clientX: 150, clientY: 150, pointerId: 1 })
  fireEvent.pointerUp(window, { clientX: 150, clientY: 150, pointerId: 1 })
  return element
}

describe('PdfOverlayLayer — 그림 상자', () => {
  it('쪽 좌표 자리·크기로 그리고, 선·글 상자보다 먼저(아래에) 놓는다', async () => {
    const line = createLine(0, { x: 0, y: 0 }, { x: 10, y: 10 })
    const text = createTextBox(0, 20, 20, { text: '메모' })
    const { view, loadImage } = mount([text, line, imageBox])
    const element = view.container.querySelector<HTMLElement>('.pdf-overlay-image')!
    expect(element.style.left).toBe('100px')
    expect(element.style.top).toBe('100px')
    expect(element.style.width).toBe('200px')
    expect(element.style.height).toBe('100px')
    expect(element.getAttribute('aria-label')).toBe('화면')
    const svg = view.container.querySelector('svg.pdf-overlay-lines')!
    const textElement = view.container.querySelector('.pdf-overlay-text')!
    expect(element.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(element.compareDocumentPosition(textElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await act(async () => { await Promise.resolve() })
    expect(loadImage).toHaveBeenCalledWith(SRC)
    expect(element.querySelector('img')?.getAttribute('src')).toBe('blob:test-image')
  })

  it('보기 모드에서는 그리기만 하고 고를 수 없다', () => {
    const { view } = mount([imageBox], { editMode: false })
    fireEvent.pointerDown(view.container.querySelector('.pdf-overlay-image')!, { button: 0, clientX: 150, clientY: 150, pointerId: 1 })
    expect(view.container.querySelector('.pdf-overlay-image-selected')).toBeNull()
    expect(view.container.querySelector('.pdf-overlay-image-corner')).toBeNull()
  })

  it('누르면 고르고 네 모서리 손잡이와 작은 막대(원래 크기·지우기)가 뜬다', () => {
    const { view } = mount([imageBox])
    select(view)
    expect(view.container.querySelector('.pdf-overlay-image-selected')).not.toBeNull()
    expect(view.container.querySelectorAll('.pdf-overlay-image-corner')).toHaveLength(4)
    expect(view.getByRole('button', { name: '원래 크기' })).toBeTruthy()
    expect(view.getByRole('button', { name: '고른 것 지우기' })).toBeTruthy()
    // 서식 단추(굵게·점선 …)는 없다
    expect(view.queryByRole('button', { name: '굵게' })).toBeNull()
  })

  it('끌면 옮기고 놓을 때 한 번 저장한다. 쪽 밖으로 나가지 않는다', () => {
    const { view, onUpdate } = mount([imageBox])
    const element = view.container.querySelector<HTMLElement>('.pdf-overlay-image')!
    fireEvent.pointerDown(element, { button: 0, clientX: 150, clientY: 150, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 180, clientY: 130, pointerId: 1 })
    expect(onUpdate).not.toHaveBeenCalled()
    fireEvent.pointerUp(window, { clientX: 180, clientY: 130, pointerId: 1 })
    expect(onUpdate).toHaveBeenCalledWith(imageBox.id, { x: 130, y: 80 })
    onUpdate.mockClear()
    fireEvent.pointerDown(element, { button: 0, clientX: 150, clientY: 150, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 5000, clientY: -5000, pointerId: 1 })
    fireEvent.pointerUp(window, { clientX: 5000, clientY: -5000, pointerId: 1 })
    expect(onUpdate).toHaveBeenCalledWith(imageBox.id, { x: 412, y: 0 })
  })

  it('모서리를 끌면 비율을 지키며 크기를 바꾸고, Shift 면 자유롭게 바꾼다', () => {
    const { view, onUpdate } = mount([imageBox])
    select(view)
    const corner = view.container.querySelector('.pdf-overlay-image-corner-se')!
    fireEvent.pointerDown(corner, { button: 0, clientX: 300, clientY: 200, pointerId: 2 })
    fireEvent.pointerMove(window, { clientX: 400, clientY: 210, pointerId: 2 })
    fireEvent.pointerUp(window, { clientX: 400, clientY: 210, pointerId: 2 })
    expect(onUpdate).toHaveBeenLastCalledWith(imageBox.id, { x: 100, y: 100, w: 300, h: 150 })
    fireEvent.pointerDown(view.container.querySelector('.pdf-overlay-image-corner-se')!, { button: 0, clientX: 300, clientY: 200, pointerId: 3 })
    fireEvent.pointerMove(window, { clientX: 400, clientY: 210, pointerId: 3, shiftKey: true })
    fireEvent.pointerUp(window, { clientX: 400, clientY: 210, pointerId: 3, shiftKey: true })
    expect(onUpdate).toHaveBeenLastCalledWith(imageBox.id, { x: 100, y: 100, w: 300, h: 110 })
  })

  it('왼쪽 위 모서리는 오른쪽 아래를 붙든다', () => {
    const { view, onUpdate } = mount([imageBox])
    select(view)
    fireEvent.pointerDown(view.container.querySelector('.pdf-overlay-image-corner-nw')!, { button: 0, clientX: 100, clientY: 100, pointerId: 2 })
    fireEvent.pointerMove(window, { clientX: 150, clientY: 100, pointerId: 2 })
    fireEvent.pointerUp(window, { clientX: 150, clientY: 100, pointerId: 2 })
    const patch = onUpdate.mock.calls.at(-1)![1] as { x: number; y: number; w: number; h: number }
    expect(patch.x + patch.w).toBeCloseTo(300, 6)
    expect(patch.y + patch.h).toBeCloseTo(200, 6)
    expect(patch.w / patch.h).toBeCloseTo(2, 6)
  })

  it('Delete 로 지우고, 작은 막대의 지우기도 지운다', () => {
    const first = mount([imageBox])
    select(first.view)
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(first.onRemove).toHaveBeenCalledWith(imageBox.id)
    first.view.unmount()
    const second = mount([imageBox])
    select(second.view)
    fireEvent.click(second.view.getByRole('button', { name: '고른 것 지우기' }))
    expect(second.onRemove).toHaveBeenCalledWith(imageBox.id)
  })

  it('「원래 크기」는 그림의 원래 크기(96 dpi → pt)로 되돌린다', async () => {
    const { view, onUpdate } = mount([imageBox])
    // 그림을 읽으면 원래 크기를 알게 된다
    await act(async () => { await Promise.resolve() })
    const image = view.container.querySelector('.pdf-overlay-image img')!
    Object.defineProperty(image, 'naturalWidth', { value: 800 })
    Object.defineProperty(image, 'naturalHeight', { value: 400 })
    fireEvent.load(image)
    select(view)
    fireEvent.click(view.getByRole('button', { name: '원래 크기' }))
    // 600pt 폭이 오른쪽 쪽 끝(612)을 넘으므로 안으로 민다
    expect(onUpdate).toHaveBeenCalledWith(imageBox.id, { x: 12, y: 100, w: 600, h: 300 })
  })

  it('지우개는 그림 상자를 지운다(지나가는 자리의 덮개)', () => {
    const { view, layer, onRemove } = mount([imageBox], { tool: 'eraser' })
    const element = view.container.querySelector<HTMLElement>('.pdf-overlay-image')!
    const original = document.elementsFromPoint
    document.elementsFromPoint = () => [element]
    try {
      fireEvent.pointerDown(layer, { button: 0, clientX: 150, clientY: 150, pointerId: 1 })
      fireEvent.pointerUp(window, { clientX: 150, clientY: 150, pointerId: 1 })
    } finally {
      document.elementsFromPoint = original
    }
    expect(onRemove).toHaveBeenCalledWith(imageBox.id)
  })

  it('그리기 도구에서는 그림 위를 눌러도 그림을 옮기지 않는다(CSS 로 비켜 주고, 눌러도 고르지 않는다)', () => {
    const { view, layer } = mount([imageBox], { tool: 'pen' })
    expect(layer.getAttribute('data-overlay-tool')).toBe('pen')
    // 손잡이가 없는 한 그림은 고른 상태가 아니다
    expect(view.container.querySelector('.pdf-overlay-image-corner')).toBeNull()
  })

  it('글 도구로 이미 고른 그림을 끌지 않고 한 번 더 누르면 그 자리에 글 상자가 열린다', () => {
    const { view } = mount([imageBox])
    select(view)
    const element = view.container.querySelector<HTMLElement>('.pdf-overlay-image')!
    fireEvent.pointerDown(element, { button: 0, clientX: 200, clientY: 130, pointerId: 5 })
    fireEvent.pointerUp(window, { clientX: 200, clientY: 130, pointerId: 5 })
    expect(view.getByRole('textbox', { name: '글 상자' })).toBeTruthy()
  })
})
