// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { MARKDOWN_MARGIN_WIDTH, markdownFitWidthZoom, markdownPaper, markdownPaperOf } from './MarkdownWriteLayer'

function article(paddingTop: string, firstLeft: number): HTMLElement {
  const root = document.createElement('article')
  root.style.paddingTop = paddingTop
  const first = document.createElement('p')
  root.append(first)
  root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 646, bottom: 878, width: 646, height: 878, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  first.getBoundingClientRect = () => ({ left: firstLeft, top: 0, right: firstLeft + 598, bottom: 20, width: 598, height: 20, x: firstLeft, y: 0, toJSON: () => ({}) }) as DOMRect
  return root
}

describe('markdownPaperOf 위쪽 보정', () => {
  it('배율 1 에서는 보정이 없고(저장한 y 가 그대로), 배율이 달라지면 배율을 따르지 않는 위쪽 여백만큼 보정한다', () => {
    const root = article('40px', 24)
    expect(markdownPaperOf(root, 100).top).toBe(0)
    // 50%: 글은 여백(40px) + 내용×0.5 로 놓이므로 종이 원점은 20px 아래
    expect(markdownPaperOf(root, 50).top).toBeCloseTo(20, 5)
    // 200%: 40px 위로
    expect(markdownPaperOf(root, 200).top).toBeCloseTo(-40, 5)
  })

})

describe('Markdown 종이: 폭이 고정된 종이', () => {
  it('종이는 배율 그대로의 폭이다(창이 좁아도 줄이지 않는다). 창이 넓으면 가운데, 좁으면 왼쪽 여백(24px)에서 시작한다', () => {
    expect(markdownPaper(1600, 100).width).toBe(820)
    expect(markdownPaper(1600, 100).left).toBe(390)
    expect(markdownPaper(300, 100).width).toBe(820)
    expect(markdownPaper(300, 100).left).toBe(24)
    expect(markdownPaper(300, 200).scale).toBe(2)
  })

  it('폭 맞춤은 종이 양옆 24px 만 남기고 창 폭에 꼭 맞춘다(50~300% 안)', () => {
    expect(markdownFitWidthZoom(868)).toBeCloseTo(100, 5)
    expect(markdownFitWidthZoom(100)).toBe(50)
    expect(markdownFitWidthZoom(5000)).toBe(300)
  })

  it('가로로 굴린 만큼 left(화면 기준)가 줄고, scrollLeft 를 더하면 굴림과 상관없는 글 안 자리가 된다', () => {
    const root = article('40px', 24)
    root.scrollLeft = 0
    const still = markdownPaperOf(root, 100)
    expect(still.scrollLeft).toBe(0)
    root.scrollLeft = 30
    // 화면 위 첫 덩어리는 30px 왼쪽으로 가 있다고 하자
    ;(root.firstElementChild as HTMLElement).getBoundingClientRect = () => ({ left: -6, top: 0, right: 592, bottom: 20, width: 598, height: 20, x: -6, y: 0, toJSON: () => ({}) }) as DOMRect
    const moved = markdownPaperOf(root, 100)
    expect(moved.left + moved.scrollLeft).toBeCloseTo(still.left, 5)
  })
})

describe('MarkdownWriteLayer 스크롤 따라가기', () => {
  it('글 영역이 스크롤되면 같은 이벤트 안에서 쓰기 층·형광펜 층이 바로 따라간다(React 상태를 거치지 않는다)', async () => {
    const { render } = await import('@testing-library/react')
    const { MarkdownWriteLayer } = await import('./MarkdownWriteLayer')
    const holder = document.createElement('article')
    document.body.append(holder)
    const articleRef = { current: holder }
    const view = render(
      <MarkdownWriteLayer
        path="a.md" articleRef={articleRef} scrollTop={0} scrollHeight={2000} zoom={100} layoutKey={0} mode="text"
        rectsOf={() => []} boxRequest={null} highlights={[]} overlays={[]}
      />,
    )
    const surface = view.container.querySelector<HTMLElement>('.markdown-write-surface')!
    const marks = view.container.querySelector<SVGElement>('.markdown-box-marks')!
    holder.scrollTop = 321
    holder.dispatchEvent(new Event('scroll'))
    expect(surface.style.transform).toBe('translate(0px, -321px)')
    expect(marks.style.transform).toBe('translate(0px, -321px)')
    holder.scrollLeft = 55
    holder.dispatchEvent(new Event('scroll'))
    expect(surface.style.transform).toBe('translate(-55px, -321px)')
  })
})

describe('Markdown 여백 필기', () => {
  it('여백은 글 칸 폭(708)의 절반이고, 폭 맞춤은 종이 + 양옆 여백을 한 번에 맞춘다', () => {
    expect(MARKDOWN_MARGIN_WIDTH).toBe(354)
    // 종이 820 + 여백 354 × 2 = 1528, 양옆 24px 를 더해 1576 이 100%
    expect(markdownFitWidthZoom(1576, true)).toBeCloseTo(100, 5)
    // 좁은 칸: 여백까지 맞추면 50% 아래도 쓴다(바닥 25%)
    expect(markdownFitWidthZoom(600, true)).toBeCloseTo(36.13, 1)
    expect(markdownFitWidthZoom(100, true)).toBe(25)
  })

  it('여백 필기를 켜면 쓰기 층에 확장된 종이(좌우 여백)가 그려지고, 꺼면 그려지지 않는다', async () => {
    const { render } = await import('@testing-library/react')
    const { MarkdownWriteLayer } = await import('./MarkdownWriteLayer')
    const holder = document.createElement('article')
    document.body.append(holder)
    const mount = (marginWriting: boolean) => render(
      <MarkdownWriteLayer
        path="a.md" articleRef={{ current: holder }} scrollTop={0} scrollHeight={2000} zoom={100} layoutKey={0} mode="text" marginWriting={marginWriting}
        rectsOf={() => []} boxRequest={null} highlights={[]} overlays={[]}
      />,
    )
    const on = mount(true)
    expect(on.container.querySelectorAll('.markdown-margin-paper')).toHaveLength(2)
    on.unmount()
    expect(mount(false).container.querySelectorAll('.markdown-margin-paper')).toHaveLength(0)
  })
})
