// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { buildImageBoxes, imageFilesOf, pageHitAtPoint, PDF_IMAGE_DROP_EVENT, routeImageDrop, useImagePaste } from './pdfImageInput'

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function transfer(files: File[], text = ''): DataTransfer {
  const items: { kind: string; type: string; getAsFile: () => File | null }[] = files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file }))
  if (text !== '') items.push({ kind: 'string', type: 'text/plain', getAsFile: () => null })
  return { items, files, getData: () => text, types: [...(files.length > 0 ? ['Files'] : []), ...(text === '' ? [] : ['text/plain'])] } as unknown as DataTransfer
}

function pasteEvent(data: DataTransfer, target: EventTarget = window): ClipboardEvent {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', { value: data })
  target.dispatchEvent(event)
  return event
}

function Harness({ enabled = true, onImages }: { enabled?: boolean; onImages: (files: File[]) => void }) {
  useImagePaste(enabled, onImages)
  return <div><input aria-label="입력" /><div contentEditable suppressContentEditableWarning data-testid="editable" /></div>
}

describe('그림 붙여 넣기', () => {
  const png = new File([PNG], 'shot.png', { type: 'image/png' })

  it('클립보드에 그림이 있으면 받고 기본 붙여 넣기는 막는다', () => {
    const onImages = vi.fn()
    render(<Harness onImages={onImages} />)
    const event = pasteEvent(transfer([png]))
    expect(onImages).toHaveBeenCalledWith([png])
    expect(event.defaultPrevented).toBe(true)
  })

  it('글만 붙이면 건드리지 않는다', () => {
    const onImages = vi.fn()
    render(<Harness onImages={onImages} />)
    const event = pasteEvent(transfer([], '그냥 글'))
    expect(onImages).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('입력 칸 · 글 상자 편집(contentEditable)에서 붙이면 그림도 가로채지 않는다', () => {
    const onImages = vi.fn()
    const view = render(<Harness onImages={onImages} />)
    const input = view.getByLabelText('입력')
    const editable = view.getByTestId('editable')
    // jsdom 은 isContentEditable 을 구현하지 않아 속성으로 대신한다
    Object.defineProperty(editable, 'isContentEditable', { value: true })
    expect(pasteEvent(transfer([png]), input).defaultPrevented).toBe(false)
    expect(pasteEvent(transfer([png]), editable).defaultPrevented).toBe(false)
    expect(onImages).not.toHaveBeenCalled()
  })

  it('이 칸이 아니거나(enabled 아님) 모달이 떠 있으면 받지 않는다', () => {
    const onImages = vi.fn()
    const view = render(<Harness enabled={false} onImages={onImages} />)
    expect(pasteEvent(transfer([png])).defaultPrevented).toBe(false)
    view.rerender(<Harness enabled onImages={onImages} />)
    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    document.body.appendChild(dialog)
    expect(pasteEvent(transfer([png])).defaultPrevented).toBe(false)
    dialog.remove()
    expect(onImages).not.toHaveBeenCalled()
  })

  it('이미 다른 곳이 처리한 붙여 넣기는 건드리지 않는다', () => {
    const onImages = vi.fn()
    render(<Harness onImages={onImages} />)
    const handled = (event: Event) => event.preventDefault()
    window.addEventListener('paste', handled, true)
    pasteEvent(transfer([png]))
    window.removeEventListener('paste', handled, true)
    expect(onImages).not.toHaveBeenCalled()
  })
})

describe('끌어 놓은 그림 모으기', () => {
  it('그림 파일만 고른다(항목에 없으면 files 에서 이름·형식으로)', () => {
    const png = new File([PNG], 'a.png', { type: 'image/png' })
    const text = new File(['x'], 'a.txt', { type: 'text/plain' })
    expect(imageFilesOf(transfer([png, text]))).toEqual([png])
    expect(imageFilesOf({ items: [] as unknown as DataTransferItemList, files: [new File([PNG], 'b.JPG', { type: '' }), text] as unknown as FileList })).toHaveLength(1)
    expect(imageFilesOf(null)).toEqual([])
  })
})

describe('쪽 위의 자리', () => {
  const boxes = [
    { top: 12, height: 400, left: 0, width: 300 },
    { top: 424, height: 400, left: 0, width: 300 },
  ]
  const sizes = [[600, 800], [600, 800]] as const
  it('문서 안 점이 어느 쪽 어디인지 쪽 좌표로 돌려준다', () => {
    expect(pageHitAtPoint(boxes, 50, sizes, 200, 112)).toEqual({ page: 0, point: { x: 300, y: 200 } })
    expect(pageHitAtPoint(boxes, 50, sizes, 60, 430)).toEqual({ page: 1, point: { x: 20, y: 12 } })
  })
  it('쪽 사이 틈이나 바깥이면 null', () => {
    expect(pageHitAtPoint(boxes, 50, sizes, 200, 418)).toBeNull()
    expect(pageHitAtPoint(boxes, 50, sizes, 10, 100)).toBeNull()
  })
})

describe('그림 상자 만들기', () => {
  const stored = [
    { src: '.iwae/pdf-images/a.png', type: 'png' as const, natural: { w: 400, h: 200 } },
    { src: '.iwae/pdf-images/b.png', type: 'png' as const, natural: { w: 4000, h: 1000 } },
  ]
  it('붙이기: 보이는 부분 가운데에, 원래 크기(96 dpi)로, 85% 안으로 줄여서', () => {
    const boxes = buildImageBoxes(stored, { kind: 'view', page: 3, visible: { top: 100, bottom: 500 } }, { width: 612, height: 792 })
    expect(boxes[0]).toMatchObject({ kind: 'image', page: 3, w: 300, h: 150, src: stored[0]!.src })
    expect(boxes[0]!.x).toBeCloseTo((612 - 300) / 2, 6)
    expect(boxes[0]!.y).toBeCloseTo(300 - 75, 6)
    expect(boxes[1]!.w).toBeCloseTo(612 * 0.85, 6)
  })
  it('끌어 놓기: 놓은 점에 왼쪽 위 모서리를 두고 쪽 안으로 조이며, 여러 장은 어긋나게', () => {
    const boxes = buildImageBoxes(stored.slice(0, 1).concat(stored.slice(0, 1)), { kind: 'point', page: 0, point: { x: 590, y: 100 } }, { width: 612, height: 792 })
    expect(boxes[0]).toMatchObject({ x: 312, y: 100 })
    expect(boxes[1]!.y).toBe(114)
    expect(new Set(boxes.map((box) => box.id)).size).toBe(2)
  })
})

describe('탐색기에서 놓은 그림 보내기', () => {
  it('PDF 칸 위에 놓은 그림만 그 칸에 알리고 나머지 경로를 돌려준다', () => {
    const pane = document.createElement('div')
    pane.setAttribute('data-pdf-pane', 'doc')
    document.body.appendChild(pane)
    const received = vi.fn()
    pane.addEventListener(PDF_IMAGE_DROP_EVENT, (event) => received((event as CustomEvent).detail))
    const root = { elementFromPoint: () => pane } as unknown as Document
    const rest = routeImageDrop(['C:/a/shot.PNG', 'C:/a/doc.pdf', 'C:/a/b.webp'], { x: 5, y: 5 }, root)
    expect(rest).toEqual(['C:/a/doc.pdf'])
    expect(received).toHaveBeenCalledWith({ paths: ['C:/a/shot.PNG', 'C:/a/b.webp'], point: { x: 5, y: 5 } })
    pane.remove()
  })
  it('PDF 칸 밖이거나 그림이 없으면 그대로 돌려준다', () => {
    const outside = { elementFromPoint: () => document.body } as unknown as Document
    const paths = ['C:/a/shot.png']
    expect(routeImageDrop(paths, { x: 1, y: 1 }, outside)).toBe(paths)
    expect(routeImageDrop(paths, undefined)).toBe(paths)
    expect(routeImageDrop(['C:/a/x.pdf'], { x: 1, y: 1 }, outside)).toEqual(['C:/a/x.pdf'])
  })
})

describe('routeImageDrop — Markdown 편집 칸', () => {
  it('편집 칸 위에 놓은 그림은 그 칸에 넘긴다', () => {
    const element = document.createElement('div')
    element.setAttribute('data-md-edit-pane', 'n.md')
    const got = vi.fn()
    element.addEventListener(PDF_IMAGE_DROP_EVENT, got)
    const root = { elementFromPoint: () => element } as unknown as Document
    expect(routeImageDrop(['C:/a/a.png', 'C:/a/b.md'], { x: 1, y: 1 }, root)).toEqual(['C:/a/b.md'])
    expect(got).toHaveBeenCalledOnce()
  })
})
