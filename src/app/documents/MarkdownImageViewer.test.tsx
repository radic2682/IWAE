// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownImageViewer, collectViewerImages, type ViewerImage } from './MarkdownImageViewer'

const items: readonly ViewerImage[] = [
  { src: 'blob:a', alt: '첫 그림', width: 400, height: 200 },
  { src: 'blob:b', alt: '', width: 4000, height: 2000 },
  { src: 'blob:c', alt: '', width: 100, height: 100 },
]

function percent(): string { return screen.getByTestId('md-image-viewer-percent').textContent ?? '' }

describe('MarkdownImageViewer', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('이름 붙은 대화상자로 뜨고, 작은 그림은 원래 크기로 시작한다', () => {
    render(<MarkdownImageViewer items={items} index={0} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog', { name: '그림 크게 보기' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.hasAttribute('data-native-wheel')).toBe(true)
    expect(percent()).toBe('100%')
    expect(screen.getByText('1 / 3')).toBeDefined()
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('큰 그림은 창에 맞춰 줄여 시작한다', () => {
    render(<MarkdownImageViewer items={items} index={1} onClose={() => {}} />)
    expect(percent()).toBe('23%')
  })

  it('Esc 는 닫고, 뒤의 문서까지 가지 않는다', () => {
    const onClose = vi.fn()
    const behind = vi.fn()
    document.addEventListener('keydown', behind)
    render(<MarkdownImageViewer items={items} index={0} onClose={onClose} />)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(behind).not.toHaveBeenCalled()
    document.removeEventListener('keydown', behind)
  })

  it('← → 로 그림을 넘긴다', () => {
    render(<MarkdownImageViewer items={items} index={0} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'ArrowRight' })
    expect(screen.getByText('2 / 3')).toBeDefined()
    fireEvent.keyDown(dialog, { key: 'ArrowRight' })
    fireEvent.keyDown(dialog, { key: 'ArrowRight' })
    expect(screen.getByText('3 / 3')).toBeDefined()
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' })
    expect(screen.getByText('2 / 3')).toBeDefined()
  })

  it('단추와 키로 배율이 바뀌고, 맞춤·원래 크기로 돌아간다', () => {
    render(<MarkdownImageViewer items={items} index={1} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: '확대' }))
    expect(percent()).toBe('29%')
    fireEvent.click(screen.getByRole('button', { name: '축소' }))
    expect(percent()).toBe('23%')
    fireEvent.click(screen.getByRole('button', { name: '원래 크기' }))
    expect(percent()).toBe('100%')
    fireEvent.keyDown(dialog, { key: '-' })
    expect(percent()).toBe('80%')
    fireEvent.keyDown(dialog, { key: '+' })
    fireEvent.keyDown(dialog, { key: '+' })
    expect(percent()).toBe('125%')
    fireEvent.keyDown(dialog, { key: '0' })
    expect(percent()).toBe('23%')
    fireEvent.keyDown(dialog, { key: '1' })
    expect(percent()).toBe('100%')
    fireEvent.click(screen.getByRole('button', { name: '창에 맞춤' }))
    expect(percent()).toBe('23%')
  })

  it('휠은 기본 동작을 막고 배율을 바꾸며 10%~800% 를 넘지 않는다', () => {
    render(<MarkdownImageViewer items={items} index={0} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog')
    const up = new WheelEvent('wheel', { deltaY: -100, clientX: 500, clientY: 400, bubbles: true, cancelable: true })
    act(() => { dialog.dispatchEvent(up) })
    expect(up.defaultPrevented).toBe(true)
    expect(Number.parseInt(percent(), 10)).toBeGreaterThan(100)
    for (let i = 0; i < 40; i += 1) act(() => { dialog.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, bubbles: true, cancelable: true })) })
    expect(percent()).toBe('800%')
    for (let i = 0; i < 80; i += 1) act(() => { dialog.dispatchEvent(new WheelEvent('wheel', { deltaY: 240, bubbles: true, cancelable: true })) })
    expect(percent()).toBe('10%')
  })

  it('바깥(어두운 곳)을 누르면 닫히고 그림을 누르면 닫히지 않는다', () => {
    const onClose = vi.fn()
    render(<MarkdownImageViewer items={items} index={0} onClose={onClose} />)
    fireEvent.click(screen.getByAltText('첫 그림'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('끌면 위치만 옮기고 닫지 않는다', () => {
    const onClose = vi.fn()
    render(<MarkdownImageViewer items={items} index={0} onClose={onClose} />)
    const dialog = screen.getByRole('dialog')
    fireEvent.pointerDown(dialog, { button: 0, clientX: 10, clientY: 10 })
    fireEvent(window, new MouseEvent('pointermove', { clientX: 60, clientY: 40 }))
    fireEvent(window, new MouseEvent('pointerup'))
    fireEvent.click(dialog)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('그림이 하나면 쪽 번호가 없고, 닫기 단추가 닫는다', () => {
    const onClose = vi.fn()
    render(<MarkdownImageViewer items={[items[0]!]} index={0} onClose={onClose} />)
    expect(screen.queryByText(/\/ 1/u)).toBeNull()
    expect(screen.queryByRole('button', { name: '다음 그림' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('collectViewerImages 는 불러온 그림만 글 순서대로 모은다', () => {
    const article = document.createElement('article')
    article.innerHTML = '<img src="blob:1"><img data-md-src="x.png"><span class="md-image-blocked">x</span><img src="blob:2" alt="둘">'
    const second = article.querySelectorAll('img')[2]!
    const found = collectViewerImages(article, second)
    expect(found?.items.map((item) => item.src)).toEqual(['blob:1', 'blob:2'])
    expect(found?.index).toBe(1)
    expect(collectViewerImages(article, article.querySelectorAll('img')[1]!)).toBeNull()
  })
})
