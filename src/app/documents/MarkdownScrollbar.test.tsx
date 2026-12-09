// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { createRef, type RefObject } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownScrollbar, placeScrollbarMarks, type ScrollbarHeading } from './MarkdownScrollbar'
import { domHeadings, sourceHeadings } from './markdownEdit/scrollHeadings'
import { wheelZoomTarget } from './markdownEdit/useCtrlWheelZoom'

afterEach(cleanup)

function scroller(height: number, client: number, top = 0): HTMLElement {
  const element = document.createElement('div')
  Object.defineProperty(element, 'scrollHeight', { value: height, configurable: true })
  Object.defineProperty(element, 'clientHeight', { value: client, configurable: true })
  element.scrollTop = top
  element.scrollTo = ((options: ScrollToOptions) => { element.scrollTop = options.top ?? 0 }) as typeof element.scrollTo
  return element
}
const refOf = (element: HTMLElement): RefObject<HTMLElement | null> => Object.assign(createRef<HTMLElement>(), { current: element })

describe('원문 제목 찾기', () => {
  const text = '# 하나\n\n본문\n\n```md\n# 코드 안\n```\n\n## 둘 ##\n\n셋\n===\n\n#해시뿐\n'
  it('# 제목 · 밑줄 제목을 찾고 코드 울타리 안은 건너뛴다', () => {
    const tops = text.split('\n').map((_, index) => index * 20)
    expect(sourceHeadings(text, tops, 10)).toEqual([
      { top: 10, depth: 1, title: '하나' },
      { top: 8 * 20 + 10, depth: 2, title: '둘' },
      { top: 10 * 20 + 10, depth: 1, title: '셋' },
    ])
  })
  it('제목 속 서식 기호는 지운다', () => {
    expect(sourceHeadings('## **굵은** [링크](a.md) `코드`\n', [0], 0)[0]?.title).toBe('굵은 링크 코드')
  })
})

describe('글 칸의 제목 요소 읽기', () => {
  it('h1~h6 를 depth 와 제목으로(빈 제목은 뺀다)', () => {
    const root = document.createElement('div')
    root.innerHTML = '<h1>하나</h1><p>글</p><h3> 셋  셋 </h3><h2></h2>'
    expect(domHeadings(root).map((item) => [item.depth, item.title])).toEqual([[1, '하나'], [3, '셋 셋']])
  })
})

describe('눈금 배치', () => {
  const headings: ScrollbarHeading[] = [
    { top: 0, depth: 1, title: 'A' }, { top: 5, depth: 2, title: 'B' }, { top: 500, depth: 2, title: 'C' }, { top: 900, depth: 4, title: 'D' },
  ]
  it('4단계는 빼고, 같은 자리의 눈금은 하나만 둔다', () => {
    const { marks } = placeScrollbarMarks(headings, 1000, 100)
    expect(marks.map((mark) => mark.heading.title)).toEqual(['A', 'C'])
  })
  it('겹치는 제목 글은 큰 단계부터 남긴다', () => {
    const near: ScrollbarHeading[] = [{ top: 0, depth: 2, title: 'x' }, { top: 100, depth: 1, title: 'y' }, { top: 600, depth: 3, title: 'z' }]
    const { labels } = placeScrollbarMarks(near, 1000, 100)
    expect(labels.map((mark) => mark.heading.title)).toEqual(['y', 'z'])
  })
})

describe('MarkdownScrollbar', () => {
  it('넘치지 않으면 그리지 않는다', () => {
    const { container } = render(<MarkdownScrollbar scrollRef={refOf(scroller(300, 300))} headings={[]} />)
    expect(container.querySelector('.markdown-scrollbar')).toBeNull()
  })

  it('읽기 화면과 같은 클래스의 막대 · 엄지 · 눈금 · 제목 칸을 그린다', async () => {
    const element = scroller(2000, 500)
    const { container } = render(<MarkdownScrollbar scrollRef={refOf(element)} headings={[{ top: 1000, depth: 1, title: '중간 제목' }]} />)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
    expect(container.querySelector('.pdf-scrollbar.markdown-scrollbar')).not.toBeNull()
    expect(container.querySelector('.markdown-scrollbar-thumb')).not.toBeNull()
    expect(container.querySelectorAll('.pdf-scrollbar-mark')).toHaveLength(1)
    expect(container.querySelector('.pdf-scrollbar-label')?.textContent).toBe('중간 제목')
  })

  it('제목 눈금 · 제목 칸을 누르면 그 제목으로 간다', async () => {
    const element = scroller(2000, 500)
    const { container } = render(<MarkdownScrollbar scrollRef={refOf(element)} headings={[{ top: 1000, depth: 1, title: '중간 제목' }]} />)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
    fireEvent.pointerDown(container.querySelector('.pdf-scrollbar-label')!, { button: 0 })
    expect(element.scrollTop).toBe(984)
    element.scrollTop = 0
    fireEvent.pointerDown(container.querySelector('.pdf-scrollbar-mark')!, { button: 0 })
    expect(element.scrollTop).toBe(984)
  })

  it('막대 위 휠은 글을 굴린다(Ctrl+휠은 건드리지 않는다)', async () => {
    const element = scroller(2000, 500)
    const { container } = render(<MarkdownScrollbar scrollRef={refOf(element)} headings={[]} />)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
    const bar = container.querySelector('.markdown-scrollbar')!
    fireEvent.wheel(bar, { deltaY: 120 })
    expect(element.scrollTop).toBe(120)
    fireEvent.wheel(bar, { deltaY: 120, ctrlKey: true })
    expect(element.scrollTop).toBe(120)
  })

  it('줄을 누르면 그 높이로 간다', async () => {
    const element = scroller(2000, 500)
    const { container } = render(<MarkdownScrollbar scrollRef={refOf(element)} headings={[]} />)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
    const bar = container.querySelector('.markdown-scrollbar') as HTMLElement
    bar.getBoundingClientRect = () => ({ top: 0, bottom: 500, height: 500, left: 0, right: 12, width: 12, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(bar, { button: 0, clientY: 500 })
    expect(element.scrollTop).toBe(1500)
  })
})

describe('Ctrl+휠 배율', () => {
  it('위로 굴리면 커지고 아래로 굴리면 작아지며 50~300 안에 머문다', () => {
    expect(wheelZoomTarget(100, -1)).toBe(110)
    expect(wheelZoomTarget(100, 1)).toBe(91)
    expect(wheelZoomTarget(300, -1)).toBe(300)
    expect(wheelZoomTarget(50, 1)).toBe(50)
  })
})

describe('useSectionNav', () => {
  it('지금 절을 알리고 요청이 오면 그 제목으로 간다', async () => {
    const { useSectionNav } = await import('./markdownEdit/scrollHeadings')
    const { renderHook } = await import('@testing-library/react')
    const element = document.createElement('div')
    const scrollTo = vi.fn()
    element.scrollTo = scrollTo as unknown as typeof element.scrollTo
    const ref = { current: element }
    const headings = [{ top: 0, depth: 1, title: 'a' }, { top: 300, depth: 2, title: 'b' }, { top: 900, depth: 2, title: 'c' }]
    const seen: Array<[number, number]> = []
    const onChange = (current: number, count: number) => { seen.push([current, count]) }
    const { rerender } = renderHook((props: { request: { index: number; nonce: number } | null }) => { useSectionNav(ref, headings, onChange, props.request) }, { initialProps: { request: null as { index: number; nonce: number } | null } })
    expect(seen.at(-1)).toEqual([0, 3])
    element.scrollTop = 400
    element.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(seen.at(-1)).toEqual([1, 3]))
    rerender({ request: { index: 2, nonce: 1 } })
    expect(scrollTo).toHaveBeenCalledWith({ top: 884 })
  })
})
