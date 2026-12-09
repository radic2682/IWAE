// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, it } from 'vitest'
import { useReaderScrollKeys } from './useReaderScrollKeys'

function Reader({ id }: { id: string }) {
  const host = useRef<HTMLDivElement | null>(null)
  const article = useRef<HTMLElement | null>(null)
  useReaderScrollKeys(host, article)
  const place = (element: HTMLElement | null) => {
    article.current = element
    if (element === null) return
    // jsdom 은 배치를 하지 않으니 크기를 정해 준다: 화면 400, 전체 2000
    Object.defineProperty(element, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(element, 'scrollHeight', { configurable: true, value: 2000 })
    element.scrollTo = ((options: ScrollToOptions) => { element.scrollTop = options.top ?? 0 }) as typeof element.scrollTo
  }
  return (
    <div className="pane-doc">
      <div ref={host} data-testid={`host-${id}`}>
        <article ref={place} data-testid={`article-${id}`} tabIndex={-1}>
          <p>글</p>
          <button type="button" data-testid={`inner-button-${id}`}>안쪽 단추</button>
          <input data-testid={`inner-input-${id}`} />
        </article>
      </div>
      <button type="button" data-testid={`bar-button-${id}`}>확대</button>
      <div contentEditable suppressContentEditableWarning data-testid={`editor-${id}`} />
      <button type="button" role="menuitem" data-testid={`menu-item-${id}`}>항목</button>
    </div>
  )
}

function scrollOf(id = 'a'): number {
  return (document.querySelector(`[data-testid="article-${id}"]`) as HTMLElement).scrollTop
}

describe('useReaderScrollKeys', () => {
  it('아무 데도 포커스가 없을 때(body) 마우스가 올라온 읽기 화면을 방향키로 굴린다', () => {
    const view = render(<Reader id="a" />)
    fireEvent.pointerEnter(view.getByTestId('host-a'))
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(scrollOf()).toBe(40)
    fireEvent.keyDown(document.body, { key: 'ArrowUp' })
    expect(scrollOf()).toBe(0)
  })

  it('PageDown·PageUp·Space·Shift+Space·End·Home 도 굴린다', () => {
    const view = render(<Reader id="a" />)
    fireEvent.pointerEnter(view.getByTestId('host-a'))
    fireEvent.keyDown(document.body, { key: 'PageDown' })
    expect(scrollOf()).toBe(350)
    fireEvent.keyDown(document.body, { key: ' ' })
    expect(scrollOf()).toBe(700)
    fireEvent.keyDown(document.body, { key: ' ', shiftKey: true })
    expect(scrollOf()).toBe(350)
    fireEvent.keyDown(document.body, { key: 'PageUp' })
    expect(scrollOf()).toBe(0)
    fireEvent.keyDown(document.body, { key: 'End' })
    expect(scrollOf()).toBe(1600)
    fireEvent.keyDown(document.body, { key: 'Home' })
    expect(scrollOf()).toBe(0)
  })

  it('읽기 화면 안에 포커스가 있어도 굴리고, 키를 가로채(preventDefault) 두 번 굴지 않게 한다', () => {
    const view = render(<Reader id="a" />)
    const article = view.getByTestId('article-a')
    article.focus()
    const notPrevented = fireEvent.keyDown(article, { key: 'ArrowDown' })
    expect(scrollOf()).toBe(40)
    expect(notPrevented).toBe(false)
  })

  it('− + 같은 막대 단추에 포커스가 있어도 같은 칸의 읽기 화면을 굴린다', () => {
    const view = render(<Reader id="a" />)
    fireEvent.pointerEnter(view.getByTestId('host-a'))
    fireEvent.pointerLeave(view.getByTestId('host-a'))
    // 마우스가 읽기 화면에 있었다가(눌렀다가) 막대로 간 상황
    fireEvent.pointerDown(view.getByTestId('article-a'))
    fireEvent.keyDown(view.getByTestId('bar-button-a'), { key: 'ArrowDown' })
    expect(scrollOf()).toBe(40)
    // 단추의 Space 는 누름이다
    fireEvent.keyDown(view.getByTestId('bar-button-a'), { key: ' ' })
    expect(scrollOf()).toBe(40)
  })

  it('글 쓰는 칸·메뉴·창에서는 키를 빼앗지 않는다', () => {
    const view = render(<Reader id="a" />)
    fireEvent.pointerEnter(view.getByTestId('host-a'))
    for (const id of ['inner-input-a', 'editor-a', 'menu-item-a']) {
      const notPrevented = fireEvent.keyDown(view.getByTestId(id), { key: 'ArrowDown' })
      expect(notPrevented).toBe(true)
    }
    expect(scrollOf()).toBe(0)
    // 열린 창이 있으면 body 의 키도 받지 않는다
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(scrollOf()).toBe(0)
    dialog.remove()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(scrollOf()).toBe(40)
  })

  it('종이가 창보다 넓어 가로로 굴러갈 때만 좌우 방향키가 굴린다', () => {
    const view = render(<Reader id="a" />)
    fireEvent.pointerEnter(view.getByTestId('host-a'))
    const article = view.getByTestId('article-a')
    // 넓지 않으면 키를 건드리지 않는다
    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true)
    Object.defineProperty(article, 'scrollWidth', { configurable: true, value: 1200 })
    Object.defineProperty(article, 'clientWidth', { configurable: true, value: 500 })
    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(false)
    expect(article.scrollLeft).toBe(40)
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(article.scrollLeft).toBe(0)
  })

  it('Ctrl·Alt 조합, 이미 처리된 키, 읽기 화면과 상관없는 곳의 키는 건드리지 않는다', () => {
    const view = render(<Reader id="a" />)
    fireEvent.pointerEnter(view.getByTestId('host-a'))
    fireEvent.keyDown(document.body, { key: 'ArrowDown', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'ArrowDown', altKey: true })
    expect(scrollOf()).toBe(0)
    const handled = (event: KeyboardEvent) => event.preventDefault()
    window.addEventListener('keydown', handled, { capture: true })
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    window.removeEventListener('keydown', handled, { capture: true })
    expect(scrollOf()).toBe(0)
    // 마우스가 읽기 화면을 떠났고 누른 적도 없으면 body 의 키는 아무도 받지 않는다
    fireEvent.pointerLeave(view.getByTestId('host-a'))
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(scrollOf()).toBe(0)
  })

  it('읽기 화면이 둘이면 마우스가 올라온 쪽만 굴린다', () => {
    const view = render(<><Reader id="a" /><Reader id="b" /></>)
    fireEvent.pointerEnter(view.getByTestId('host-b'))
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(scrollOf('a')).toBe(0)
    expect(scrollOf('b')).toBe(40)
  })
})
