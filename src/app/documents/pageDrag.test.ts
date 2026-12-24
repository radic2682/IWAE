// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SPRING_LOAD_MS, setPageDragHost, startPageDrag, type DraggedPage, type PageDragHost } from './pageDrag'

vi.mock('../../bridge/pdf', () => ({ pageImageUrl: () => '/page.png' }))

const PAGE: DraggedPage = { source: 'own.pdf', page: 1, rotate: 0, sourceTitle: 'own', thumbDocId: 'own' }
const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect

let tab: HTMLElement
const announce = vi.fn<(message: string) => void>()
const activateTab = vi.fn<(pane: string, tabId: string) => void>()
const openEditor = vi.fn<(docId: string) => void>()

function move(x: number, y: number, type: 'pointermove' | 'pointerup' = 'pointermove') {
  window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }))
}

function setup(editable: boolean, pages: readonly DraggedPage[] | null = [PAGE]) {
  document.body.innerHTML = `
    <div class="panes"><div class="pane-grid-cell">
      <div class="pane-card" data-card-pane="left"></div>
      <div class="pane-grid-tabs"><div class="pane-tabs-strip"><div class="pane-top-tab pane-top-tab-pdf" data-tab-id="other"></div></div></div>
    </div></div>
    <div id="src"></div>`
  const cell = document.querySelector<HTMLElement>('.pane-grid-cell')!
  const head = document.querySelector<HTMLElement>('.pane-grid-tabs')!
  tab = document.querySelector<HTMLElement>('.pane-top-tab')!
  cell.getBoundingClientRect = () => box(0, 0, 400, 300)
  head.getBoundingClientRect = () => box(0, 0, 400, 40)
  document.elementFromPoint = (x: number, y: number) => (y < 40 && x >= 100 ? tab : document.body)
  const host: PageDragHost = {
    docInfo: (docId: string) => (docId === 'other' ? { docId, title: 'other', editable } : null),
    activateTab,
    openEditor,
    announce,
  }
  setPageDragHost(host)
  startPageDrag({ clientX: 500, clientY: 500 }, document.getElementById('src')!, { docId: 'own', pages, onReorder: vi.fn() })
}

describe('startPageDrag 탭 위에서', () => {
  beforeEach(() => { vi.useFakeTimers(); announce.mockClear(); activateTab.mockClear(); openEditor.mockClear() })
  afterEach(() => {
    move(500, 500, 'pointerup')
    vi.useRealTimers()
    setPageDragHost(null)
    document.body.innerHTML = ''
  })

  it('받을 수 없는 탭 위에 머물면 이유를 한 번만 알리고, 놓을 때 다시 알리지 않는다', () => {
    setup(false)
    move(500, 520) // 문턱(6px)을 넘어 끌기 시작
    expect(announce).not.toHaveBeenCalled()
    move(150, 20)
    move(152, 21)
    expect(announce).toHaveBeenCalledTimes(1)
    expect(announce).toHaveBeenCalledWith('Vault에 없는 PDF에는 쪽을 끌어 넣을 수 없습니다')
    move(152, 21, 'pointerup')
    expect(announce).toHaveBeenCalledTimes(1)
  })

  it('받을 수 있는 탭은 알리지 않고 머물면 그 PDF 의 쪽 편집 화면을 연다', () => {
    setup(true)
    move(500, 520)
    move(150, 20)
    move(152, 21)
    vi.advanceTimersByTime(SPRING_LOAD_MS)
    expect(announce).not.toHaveBeenCalled()
    expect(activateTab).toHaveBeenCalledWith('left', 'other')
    expect(openEditor).toHaveBeenCalledWith('other')
  })
})

describe('startPageDrag 빈 쪽', () => {
  beforeEach(() => { vi.useFakeTimers(); announce.mockClear(); activateTab.mockClear(); openEditor.mockClear() })
  afterEach(() => {
    move(500, 500, 'pointerup')
    vi.useRealTimers()
    setPageDragHost(null)
    document.body.innerHTML = ''
  })

  it('다른 PDF 로 갈 수 없는 쪽은 탭에 머물러도 화면을 바꾸지 않고 이유를 알린다', () => {
    setup(true, null)
    move(500, 520)
    move(150, 20)
    vi.advanceTimersByTime(SPRING_LOAD_MS)
    expect(activateTab).not.toHaveBeenCalled()
    expect(openEditor).not.toHaveBeenCalled()
    expect(announce).toHaveBeenCalledWith('빈 쪽은 다른 PDF로 끌어 넣을 수 없습니다')
  })
})
