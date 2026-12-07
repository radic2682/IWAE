// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createEvent, fireEvent, render, waitFor } from '@testing-library/react'
import { PdfPane } from './PdfPane'
import type { PdfOverlay } from '../core/pdfOverlays'

vi.mock('../bridge/pdf', async (importOriginal) => {
  const original = await importOriginal<typeof import('../bridge/pdf')>()
  return { ...original, pageTextIndex: vi.fn().mockResolvedValue({ text: '', chars: [] }), pdfPageLinks: vi.fn().mockResolvedValue([]) }
})

const stored = vi.hoisted(() => ({ calls: [] as Uint8Array[] }))
vi.mock('../bridge/pdfImages', async (importOriginal) => {
  const original = await importOriginal<typeof import('../bridge/pdfImages')>()
  return {
    ...original,
    // 파일 시스템 대신: 바이트를 기억하고 길이로 이름을 만든다
    storePdfImage: vi.fn(async (_vault: unknown, bytes: Uint8Array) => {
      if (bytes.length > 25 * 1024 * 1024) throw new original.PdfImageError('too-large')
      stored.calls.push(bytes)
      return { src: `.iwae/pdf-images/${'0'.repeat(63)}${bytes.length % 10}.png`, type: 'png' as const }
    }),
    readImageSize: vi.fn(async () => ({ w: 400, h: 200 })),
    loadPdfImageUrl: vi.fn(async () => null),
  }
})

const feedback = vi.hoisted(() => ({ messages: [] as string[] }))
vi.mock('../app/actionFeedback', () => ({ announceAction: (message: string) => { feedback.messages.push(message) }, feedbackGroupOf: () => undefined }))

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

function setViewport(width: number, height: number) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height })
}

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  stored.calls.length = 0
  feedback.messages.length = 0
})

function mount(extra: { vaultRoot?: string | undefined; rotation?: 0 | 90; active?: boolean } = {}) {
  setViewport(800, 600)
  const onOverlayAdd = vi.fn<(overlay: PdfOverlay) => void>()
  const onInteractionModeChange = vi.fn()
  const view = render(
    <PdfPane
      docId="0123456789ab"
      pageSizes={Array.from({ length: 5 }, (): readonly [number, number] => [612, 792])}
      hasText
      vaultRoot={'vaultRoot' in extra ? extra.vaultRoot : 'C:/vault'}
      imagePasteActive={extra.active ?? true}
      rotation={extra.rotation}
      overlays={[]}
      onOverlayAdd={onOverlayAdd}
      onOverlayUpdate={vi.fn()}
      onOverlayRemove={vi.fn()}
      onInteractionModeChange={onInteractionModeChange}
    />,
  )
  return { ...view, onOverlayAdd, onInteractionModeChange }
}

function paste(files: File[], text = '') {
  const items = files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file }))
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', { value: { items, files, getData: () => text, types: [] } })
  act(() => { window.dispatchEvent(event) })
  return event
}

describe('PdfPane — 그림 붙여 넣기', () => {
  it('그림을 붙이면 저장하고 보이는 쪽에 그림 상자로 올리고, 편집 모드로 바꾼다', async () => {
    const { onOverlayAdd, onInteractionModeChange } = mount()
    const event = paste([new File([PNG], 'shot.png', { type: 'image/png' })])
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(onOverlayAdd).toHaveBeenCalledTimes(1))
    const box = onOverlayAdd.mock.calls[0]![0]
    expect(box).toMatchObject({ kind: 'image', page: 0, w: 300, h: 150 })
    expect(/^\.iwae\/pdf-images\/[0-9a-f]{64}\.png$/u.test((box as { src: string }).src)).toBe(true)
    expect(onInteractionModeChange).toHaveBeenCalledWith('edit')
    expect(stored.calls).toHaveLength(1)
  })

  it('글만 붙이면 아무것도 하지 않는다', async () => {
    const { onOverlayAdd } = mount()
    const event = paste([], '그냥 글')
    expect(event.defaultPrevented).toBe(false)
    await Promise.resolve()
    expect(onOverlayAdd).not.toHaveBeenCalled()
  })

  it('이 칸이 마지막으로 만진 칸이 아니면 받지 않는다', () => {
    const { onOverlayAdd } = mount({ active: false })
    const event = paste([new File([PNG], 'shot.png', { type: 'image/png' })])
    expect(event.defaultPrevented).toBe(false)
    expect(onOverlayAdd).not.toHaveBeenCalled()
  })

  it('Vault 가 없으면 넣지 않고 까닭을 알린다', async () => {
    const { onOverlayAdd } = mount({ vaultRoot: undefined })
    paste([new File([PNG], 'shot.png', { type: 'image/png' })])
    await waitFor(() => expect(feedback.messages).toContain('그림을 붙여 넣으려면 Vault 안의 PDF를 여세요.'))
    expect(onOverlayAdd).not.toHaveBeenCalled()
  })

  it('25MB 가 넘는 그림은 넣지 않고 알린다', async () => {
    const { onOverlayAdd } = mount()
    const big = new File([PNG], 'big.png', { type: 'image/png' })
    Object.defineProperty(big, 'size', { value: 26 * 1024 * 1024 })
    paste([big])
    await waitFor(() => expect(feedback.messages).toContain('그림이 너무 큽니다. 25MB 이하만 넣을 수 있습니다.'))
    expect(onOverlayAdd).not.toHaveBeenCalled()
    expect(stored.calls).toHaveLength(0)
  })

  it('여러 장을 한꺼번에 놓으면 장마다 어긋나게 올리고 마지막 것을 고른다', async () => {
    const { onOverlayAdd } = mount()
    paste([new File([PNG], 'a.png', { type: 'image/png' }), new File([PNG, PNG], 'b.png', { type: 'image/png' })])
    await waitFor(() => expect(onOverlayAdd).toHaveBeenCalledTimes(2))
    const [first, second] = onOverlayAdd.mock.calls.map((call) => call[0] as { x: number; y: number })
    expect(second!.x - first!.x).toBe(14)
    expect(second!.y - first!.y).toBe(14)
  })

  it('끌어 놓은 점에 왼쪽 위 모서리를 둔다', async () => {
    const { onOverlayAdd, container } = mount()
    const spacer = container.querySelector('.pdf-spacer')!
    spacer.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 4000, width: 800, height: 4000, toJSON: () => ({}) })
    const pane = container.querySelector('.pdf-pane')!
    const file = new File([PNG], 'drop.png', { type: 'image/png' })
    // 쪽 폭 = 800 - 24 = 776px (612pt)
    // jsdom 에는 DragEvent 가 없어 좌표는 직접 심는다
    const drop = createEvent.drop(pane, { dataTransfer: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], files: [file], types: ['Files'] } })
    Object.defineProperty(drop, 'clientX', { value: 100 + 12.68 * 10 })
    Object.defineProperty(drop, 'clientY', { value: 12 + 12.68 * 20 })
    fireEvent(pane, drop)
    await waitFor(() => expect(onOverlayAdd).toHaveBeenCalledTimes(1))
    const box = onOverlayAdd.mock.calls[0]![0] as { page: number; x: number; y: number }
    expect(box.page).toBe(0)
    // 점 (226.8px, 265.6px) → 쪽 왼쪽 12px · 위 12px, 1pt = 1.268px → 약 (170pt, 200pt)
    expect(box.x).toBeCloseTo(170, -1)
    expect(box.y).toBeCloseTo(200, -1)
  })
})
