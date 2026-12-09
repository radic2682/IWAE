// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { TranslationCardSettingsContext } from '../../ui/TranslationCard'
import { setTranslationSource } from '../../ui/translationPair'
import { publishReaderSelection } from '../documents/readerSelectionStore'
import { TranslatorPanel } from './TranslatorPanel'
import { normalizeTabKind } from '../workspace/tabs'
import {
  PANEL_MARGIN,
  PANEL_MIN_HEIGHT,
  PANEL_MIN_WIDTH,
  TRANSLATOR_MIGRATED_KEY,
  TRANSLATOR_PANEL_STORAGE_KEY,
  TRANSLATOR_WINDOW_H,
  TRANSLATOR_WINDOW_STORAGE_KEY,
  TOPBAR_HEIGHT_PX,
  TRANSLATOR_WINDOW_W,
  finishLegacyTranslatorMigration,
  getTranslatorWindow,
  isLegacyTranslatorTabId,
  openTranslatorWindow,
  placePanel,
  consumeTranslatorFocus,
  requestTranslatorFocus,
  readLegacyTranslatorPanels,
  reloadTranslatorWindow,
  toggleTranslatorWindow,
  adoptLegacyTranslatorFloat,
  mayAdoptLegacyTranslator,
  resetAdoptedLegacySessions,
  translatorWindowFromFloat,
  translatorWindowFromLegacy,
  updateTranslatorWindow,
} from './translatorPanelState'
import { TranslatorContext, type TranslatorService } from './translatorContext'
import { ruleDecl } from '../cssRules.testutil'

function Harness({ service, target = 'ko' }: { readonly service: TranslatorService; readonly target?: string }) {
  const [targetLanguage, setTargetLanguage] = useState(target)
  return (
    <TranslatorContext.Provider value={service}>
      <TranslationCardSettingsContext.Provider value={{ targetLanguage, providerLabel: 'Azure', onChangeTargetLanguage: setTargetLanguage }}>
        <TranslatorPanel />
      </TranslationCardSettingsContext.Provider>
    </TranslatorContext.Provider>
  )
}

/** 번역기 창을 열어 그린다(창 전체에 떠 있는 창이라 칸 · 탭이 없다) */
function renderOpen(service: TranslatorService) {
  act(() => { updateTranslatorWindow({ open: true }) })
  return render(<Harness service={service} />)
}

function makeService(): TranslatorService & { translate: ReturnType<typeof vi.fn> } {
  return {
    providerLabel: 'Azure',
    translate: vi.fn().mockResolvedValue({ text: '안녕하세요 번역', model: 'azure' }),
  }
}

const input = () => screen.getByLabelText('번역할 글') as HTMLTextAreaElement
const windowEl = () => document.querySelector<HTMLElement>('.translator-window')!
const initialSize = { width: window.innerWidth, height: window.innerHeight }
/** 앱 창 크기를 바꾼다(열려 있는 번역기는 resize 이벤트로 다시 잰다) */
function resizeAppWindow(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
  window.dispatchEvent(new Event('resize'))
}

beforeEach(() => {
  window.localStorage.clear()
  reloadTranslatorWindow()
  setTranslationSource('auto')
  act(() => { publishReaderSelection('test', '') })
})
afterEach(() => {
  resizeAppWindow(initialSize.width, initialSize.height)
  cleanup()
  document.body.innerHTML = ''
})

describe('번역기 창 상태는 같은 저장소를 쓰는 창들이 나눠 갖는다(storage 이벤트)', () => {
  const fromOtherWindow = (value: object | null) => {
    const next = value === null ? null : JSON.stringify(value)
    if (next === null) window.localStorage.removeItem(TRANSLATOR_WINDOW_STORAGE_KEY)
    else window.localStorage.setItem(TRANSLATOR_WINDOW_STORAGE_KEY, next)
    // storage 이벤트는 값을 바꾼 창이 아니라 다른 창에 온다
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: TRANSLATOR_WINDOW_STORAGE_KEY, newValue: next })) })
  }

  it('다른 창이 열고 옮기면 이 창도 다시 읽어 같은 값을 그린다', () => {
    render(<Harness service={makeService()} />)
    expect(document.querySelector('.translator-window')).toBeNull()
    fromOtherWindow({ open: true, x: 200, y: 120, w: 400, h: 320 })
    expect(getTranslatorWindow()).toMatchObject({ open: true, x: 200, y: 120, w: 400, h: 320 })
    expect(windowEl()).not.toBeNull()
    fromOtherWindow({ open: false, x: 200, y: 120, w: 400, h: 320 })
    expect(document.querySelector('.translator-window')).toBeNull()
  })

  it('다른 창이 바꾼 뒤 이 창이 저장해도 낡은 값으로 덮어쓰지 않는다(다시 읽은 값에 이 창의 바뀜만 얹는다)', () => {
    fromOtherWindow({ open: true, x: 50, y: 60, w: 500, h: 400 })
    act(() => { updateTranslatorWindow({ x: 70 }) })
    expect(JSON.parse(window.localStorage.getItem(TRANSLATOR_WINDOW_STORAGE_KEY)!)).toMatchObject({ open: true, x: 70, y: 60, w: 500, h: 400 })
  })

  it('이 번역기 값과 상관없는 키의 storage 이벤트는 무시하고, 저장소를 비웠다(key=null)는 이벤트는 다시 읽는다', () => {
    act(() => { updateTranslatorWindow({ open: true, x: 10, y: 10 }) })
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'iwae:other', newValue: '1' })) })
    expect(getTranslatorWindow()).toMatchObject({ open: true, x: 10 })
    window.localStorage.clear()
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null })) })
    expect(getTranslatorWindow().open).toBe(false)
  })

  it('키 · 명령으로 열면 입력칸이 포커스를 받는다(이미 열려 있어도)', () => {
    render(<Harness service={makeService()} />)
    act(() => { openTranslatorWindow() })
    expect(document.activeElement).toBe(input())
    input().blur()
    act(() => { openTranslatorWindow() })
    expect(document.activeElement).toBe(input())
  })

  it('다른 창의 동기화로 열릴 때는 포커스를 빼앗지 않는다', () => {
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    render(<Harness service={makeService()} />)
    fromOtherWindow({ open: true, x: 20, y: 20, w: 340, h: 300 })
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })
})

describe('상단바 높이 상수는 --bar-h 와 같다', () => {
  it('TOPBAR_HEIGHT_PX 가 tokens.css 의 --bar-h 값이다', () => {
    expect(ruleDecl('tokens.css', ':root', '--bar-h')).toBe(`${TOPBAR_HEIGHT_PX}px`)
  })
})

describe('번역기 창의 내용', () => {
  it('Ctrl+Enter 로 번역하고 결과를 보인다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'hello world, this is a test' } })
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true })
    await screen.findByLabelText('번역 결과')
    expect(service.translate).toHaveBeenCalledWith('hello world, this is a test', undefined, 'ko')
    expect(screen.getByLabelText('번역 결과').textContent).toBe('안녕하세요 번역')
  })

  it('입력기 조합 중의 Ctrl+Enter(isComposing · keyCode 229)는 번역하지 않는다', () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'hello' } })
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true, keyCode: 229 })
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true, isComposing: true })
    expect(service.translate).not.toHaveBeenCalled()
  })

  it('그냥 Enter 는 번역하지 않는다(줄바꿈)', () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'hello' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(service.translate).not.toHaveBeenCalled()
  })

  it('번역 중에는 상태를 보이고, 실패하면 오류를 보인다', async () => {
    const service = makeService()
    let reject!: (error: Error) => void
    service.translate.mockReturnValue(new Promise((_resolve, rejectPromise) => { reject = rejectPromise }))
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'hello world' } })
    fireEvent.click(screen.getByRole('button', { name: '번역' }))
    expect((await screen.findByRole('status')).textContent).toBe('번역 중…')
    await act(async () => { reject(new Error('연결 끊김')) })
    expect((await screen.findByRole('alert')).textContent).toContain('연결 끊김')
  })

  it('복사 단추는 결과를 클립보드에 넣는다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderOpen(makeService())
    fireEvent.change(input(), { target: { value: 'hello world' } })
    fireEvent.click(screen.getByRole('button', { name: '번역' }))
    await screen.findByLabelText('번역 결과')
    fireEvent.click(screen.getByRole('button', { name: '복사' }))
    expect(writeText).toHaveBeenCalledWith('안녕하세요 번역')
  })

  it('언어를 바꾸면 지금 글을 새 쌍으로 다시 번역한다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'hello world, this is a test' } })
    fireEvent.click(screen.getByRole('button', { name: '번역' }))
    await screen.findByLabelText('번역 결과')
    fireEvent.change(screen.getByLabelText('번역할 언어'), { target: { value: 'ja' } })
    await waitFor(() => expect(service.translate).toHaveBeenCalledTimes(2))
    expect(service.translate).toHaveBeenLastCalledWith('hello world, this is a test', undefined, 'ja')
    fireEvent.change(screen.getByLabelText('원문 언어'), { target: { value: 'en' } })
    await waitFor(() => expect(service.translate).toHaveBeenCalledTimes(3))
    expect(service.translate).toHaveBeenLastCalledWith('hello world, this is a test', 'en', 'ja')
  })

  it('⇄ 는 번역 결과를 입력으로 옮기고 거꾸로 번역한다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'hello world, this is a test' } })
    fireEvent.click(screen.getByRole('button', { name: '번역' }))
    await screen.findByLabelText('번역 결과')
    fireEvent.click(screen.getByRole('button', { name: '원문과 번역 언어 바꾸기' }))
    expect(input().value).toBe('안녕하세요 번역')
    await waitFor(() => expect(service.translate).toHaveBeenCalledTimes(2))
    expect(service.translate).toHaveBeenLastCalledWith('안녕하세요 번역', 'ko', 'en')
  })

  it('「선택한 글 넣기」는 문서에서 고른 글이 있을 때만 나오고, 넣기만 한다(번역은 하지 않는다)', () => {
    const service = makeService()
    renderOpen(service)
    expect(screen.queryByRole('button', { name: '선택한 글 넣기' })).toBeNull()
    act(() => { publishReaderSelection('test', 'selected\ntext from the page') })
    fireEvent.click(screen.getByRole('button', { name: '선택한 글 넣기' }))
    expect(input().value).toBe('selected text from the page')
    expect(service.translate).not.toHaveBeenCalled()
    act(() => { publishReaderSelection('test', '') })
    expect(screen.queryByRole('button', { name: '선택한 글 넣기' })).toBeNull()
  })

  it('Esc 는 창을 닫지 않고 글쓰기 칸의 포커스만 뺀다', () => {
    renderOpen(makeService())
    input().focus()
    expect(document.activeElement).toBe(input())
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(document.activeElement).not.toBe(input())
    expect(screen.getByRole('region', { name: '번역기' })).toBeDefined()
    expect(getTranslatorWindow().open).toBe(true)
  })

  it('열 때 포커스가 있던 곳을 기억했다가 Esc · 닫기에서 돌려준다', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    render(<Harness service={makeService()} />)
    opener.focus()
    act(() => { openTranslatorWindow() })
    expect(document.activeElement).toBe(input())
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(document.activeElement).toBe(opener)
    expect(getTranslatorWindow().open).toBe(true)
    // 닫기: 창 안(닫기 단추)에 있던 포커스가 사라져도 열기 전의 자리로
    screen.getByRole('button', { name: '번역기 닫기' }).focus()
    fireEvent.click(screen.getByRole('button', { name: '번역기 닫기' }))
    expect(document.querySelector('.translator-window')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('닫을 때 포커스를 다른 곳으로 옮겨 둔 사용자에게서는 포커스를 빼앗지 않는다', () => {
    const opener = document.createElement('button')
    const other = document.createElement('input')
    document.body.append(opener, other)
    render(<Harness service={makeService()} />)
    opener.focus()
    act(() => { openTranslatorWindow() })
    other.focus()
    act(() => { updateTranslatorWindow({ open: false }) })
    expect(document.activeElement).toBe(other)
  })

  it('포커스 요청은 번호로 구분한다: 먼저 한 요청의 타이머가 새 요청을 지우지 않는다', () => {
    vi.useFakeTimers()
    try {
      requestTranslatorFocus()
      vi.advanceTimersByTime(300)
      requestTranslatorFocus()
      vi.advanceTimersByTime(250)
      expect(consumeTranslatorFocus()).toBe(true)
      requestTranslatorFocus()
      vi.advanceTimersByTime(600)
      expect(consumeTranslatorFocus()).toBe(false)
    } finally { vi.useRealTimers() }
  })

  it('번역기를 설정하지 않았으면(서비스 없음) 입력 전에 안내한다', () => {
    act(() => { updateTranslatorWindow({ open: true }) })
    render(
      <TranslatorContext.Provider value={null}>
        <TranslationCardSettingsContext.Provider value={{ targetLanguage: 'ko', providerLabel: '', onChangeTargetLanguage: () => undefined }}>
          <TranslatorPanel />
        </TranslationCardSettingsContext.Provider>
      </TranslatorContext.Provider>,
    )
    expect(screen.getByRole('alert').textContent).toContain('번역기가 설정되지 않았습니다')
  })
})

describe('번역기는 탭이 아니라 앱 창 전체에 떠 있는 창이다', () => {
  it('닫혀 있으면 아무것도 그리지 않고, 열면 body 에 고정된 창으로 그린다(칸 안이 아니다)', () => {
    const { container } = render(<Harness service={makeService()} />)
    expect(windowEl()).toBeNull()
    act(() => { toggleTranslatorWindow() })
    expect(windowEl()).not.toBeNull()
    expect(windowEl().parentElement).toBe(document.body)
    expect(container.querySelector('.translator-window')).toBeNull()
    expect(screen.getByRole('dialog', { name: '번역기' })).toBeDefined()
    act(() => { toggleTranslatorWindow() })
    expect(windowEl()).toBeNull()
  })

  it('처음 크기는 작은 340×300 이고 기본 자리는 창 오른쪽 아래다(가장자리 12px 안쪽, 상단바 · 칸 머리를 덮지 않는다)', () => {
    expect(TRANSLATOR_WINDOW_W).toBe(340)
    expect(TRANSLATOR_WINDOW_H).toBe(300)
    resizeAppWindow(1600, 1000)
    renderOpen(makeService())
    const el = windowEl()
    expect(el.style.width).toBe('340px')
    expect(el.style.height).toBe('300px')
    expect(PANEL_MARGIN).toBe(12)
    expect(Number.parseFloat(el.style.top) + 300).toBe(window.innerHeight - PANEL_MARGIN)
    expect(Number.parseFloat(el.style.left) + 340).toBe(window.innerWidth - PANEL_MARGIN)
  })

  it('작은 창에서는 그려지는 크기를 줄이고, 저장된 크기는 그대로 두어 창이 커지면 돌아온다', () => {
    resizeAppWindow(1000, 640)
    renderOpen(makeService())
    const el = windowEl()
    expect(Number.parseFloat(el.style.width)).toBeLessThan(TRANSLATOR_WINDOW_W)
    expect(Number.parseFloat(el.style.width)).toBeGreaterThanOrEqual(PANEL_MIN_WIDTH)
    expect(Number.parseFloat(el.style.height)).toBeLessThan(TRANSLATOR_WINDOW_H)
    expect(Number.parseFloat(el.style.height)).toBeGreaterThanOrEqual(PANEL_MIN_HEIGHT)
    expect(getTranslatorWindow()).toMatchObject({ w: TRANSLATOR_WINDOW_W, h: TRANSLATOR_WINDOW_H })
    // 머리 줄을 잡고 옮겨도 저장된 크기는 줄어들지 않는다
    const head = el.querySelector<HTMLElement>('.translator-window-head')!
    fireEvent.pointerDown(head, { button: 0, clientX: 500, clientY: 400, pointerId: 1 })
    fireEvent.pointerMove(head, { clientX: 450, clientY: 380, pointerId: 1 })
    fireEvent.pointerUp(head, { clientX: 450, clientY: 380, pointerId: 1 })
    expect(getTranslatorWindow()).toMatchObject({ w: TRANSLATOR_WINDOW_W, h: TRANSLATOR_WINDOW_H })
    act(() => resizeAppWindow(1600, 1000))
    expect(windowEl().style.width).toBe(`${TRANSLATOR_WINDOW_W}px`)
    expect(windowEl().style.height).toBe(`${TRANSLATOR_WINDOW_H}px`)
  })

  it('머리 줄에 번역기 제목 · 번역기 이름 · 닫기 단추가 있고, 닫기는 창을 닫는다', () => {
    renderOpen(makeService())
    const head = windowEl().querySelector('.translator-window-head')!
    expect(head.textContent).toContain('번역기')
    expect(head.textContent).toContain('Azure')
    fireEvent.click(screen.getByRole('button', { name: '번역기 닫기' }))
    expect(getTranslatorWindow().open).toBe(false)
    expect(windowEl()).toBeNull()
  })

  it('머리 줄을 잡고 끌면 앱 창 안 어디로든 옮겨지고(상단바 아래 · 가장자리 안쪽), 놓은 자리를 기억한다', () => {
    renderOpen(makeService())
    const head = windowEl().querySelector<HTMLElement>('.translator-window-head')!
    const startX = Number.parseFloat(windowEl().style.left)
    const startY = Number.parseFloat(windowEl().style.top)
    fireEvent.pointerDown(head, { button: 0, clientX: 500, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(head, { clientX: 300, clientY: 40, pointerId: 1 })
    fireEvent.pointerUp(head, { pointerId: 1 })
    expect(Number.parseFloat(windowEl().style.left)).toBe(startX - 200)
    expect(Number.parseFloat(windowEl().style.top)).toBe(startY - 60)
    expect(getTranslatorWindow()).toMatchObject({ x: startX - 200, y: startY - 60 })
    // 상단바 위로는 못 올라가고, 창 밖으로 나가지 않는다
    fireEvent.pointerDown(head, { button: 0, clientX: 300, clientY: 220, pointerId: 1 })
    fireEvent.pointerMove(head, { clientX: -9000, clientY: -9000, pointerId: 1 })
    fireEvent.pointerUp(head, { pointerId: 1 })
    expect(Number.parseFloat(windowEl().style.left)).toBe(PANEL_MARGIN)
    expect(Number.parseFloat(windowEl().style.top)).toBe(36 + PANEL_MARGIN)
  })

  it('오른쪽 아래 모서리로 크기를 바꾸되 최소 크기 밑으로는 줄지 않는다', () => {
    renderOpen(makeService())
    const handle = screen.getByRole('separator', { name: '번역기 크기 바꾸기' })
    fireEvent.pointerDown(handle, { button: 0, clientX: 800, clientY: 400, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: 700, clientY: 380, pointerId: 1 })
    fireEvent.pointerUp(handle, { pointerId: 1 })
    expect(windowEl().style.width).toBe('280px')
    expect(windowEl().style.height).toBe('280px')
    expect(getTranslatorWindow()).toMatchObject({ w: 280, h: 280 })
  })

  it('열림 · 자리 · 크기는 localStorage 에 하나만 적히고 다시 읽는다', () => {
    updateTranslatorWindow({ open: true, x: 120, y: 90, w: 360, h: 320 })
    expect(JSON.parse(window.localStorage.getItem(TRANSLATOR_WINDOW_STORAGE_KEY)!)).toEqual({ open: true, x: 120, y: 90, w: 360, h: 320, autoTranslate: false })
    updateTranslatorWindow({ open: false })
    reloadTranslatorWindow()
    expect(getTranslatorWindow()).toEqual({ open: false, x: 120, y: 90, w: 360, h: 320, autoTranslate: false })
  })

  it('translator 는 탭 종류가 아니다: 저장된 탭 종류를 읽을 때 모르는 값이고, 예전 탭 id 만 알아본다', () => {
    expect(normalizeTabKind('translator')).toBeNull()
    expect(isLegacyTranslatorTabId('translator')).toBe(true)
    expect(isLegacyTranslatorTabId('translator:p7')).toBe(true)
    expect(isLegacyTranslatorTabId('translators/notes.md')).toBe(false)
  })

  it('번역기를 탭으로 만드는 코드가 없다(translator 탭 종류 · 번역기 떠 있는 칸 함수)', () => {
    const tabs = readFileSync('src/app/workspace/tabs.ts', 'utf8')
    const floats = readFileSync('src/app/workspace/floatingPanes.ts', 'utf8')
    expect(tabs).not.toMatch(/'translator'/u)
    expect(floats).not.toMatch(/translator/iu)
  })
})

describe('예전 값 옮기기', () => {
  const legacyAt = (state: object) => ({ getItem: (key: string) => (key === TRANSLATOR_PANEL_STORAGE_KEY ? JSON.stringify(state) : null), setItem: vi.fn(), removeItem: vi.fn() })

  it('창이 줄면 번역기도 창 안으로 들어온다', () => {
    const box = placePanel({ x: 700, y: 500, w: 340, h: 380 }, { width: 500, height: 400, top: 36 })
    expect(box.x + box.w).toBeLessThanOrEqual(500 - PANEL_MARGIN)
    expect(box.y + box.h).toBeLessThanOrEqual(400 - PANEL_MARGIN)
    expect(box.x).toBeGreaterThanOrEqual(PANEL_MARGIN)
  })

  it('상단바(top) 아래에만 놓인다', () => {
    const box = placePanel({ x: 100, y: 0, w: 340, h: 380 }, { width: 900, height: 900, top: 36 })
    expect(box.y).toBeGreaterThanOrEqual(36 + PANEL_MARGIN)
    const fresh = placePanel({ x: null, y: null, w: 340, h: 300 }, { width: 1600, height: 900, top: 36 })
    expect(fresh).toMatchObject({ x: 1600 - 340 - PANEL_MARGIN, y: 900 - 300 - PANEL_MARGIN })
    const tall = placePanel({ x: 100, y: 0, w: 340, h: 2000 }, { width: 900, height: 600, top: 36 })
    expect(tall.y + tall.h).toBeLessThanOrEqual(600 - PANEL_MARGIN)
  })

  it('문서 종류별로 저장하던 값을 읽고, 깨진 값 · 값이 없음 · 이미 옮김은 null', () => {
    const read = readLegacyTranslatorPanels(legacyAt({ pdf: { open: true, x: 120, y: 40, w: 360, h: 300 }, markdown: { open: false } }))
    expect(read?.pdf).toEqual({ open: true, x: 120, y: 40, w: 360, h: 300, autoTranslate: false })
    expect(read?.markdown.open).toBe(false)
    expect(readLegacyTranslatorPanels({ getItem: () => '{ not json', setItem: vi.fn(), removeItem: vi.fn() })).toBeNull()
    expect(readLegacyTranslatorPanels({ getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() })).toBeNull()
    expect(readLegacyTranslatorPanels({ getItem: (key) => (key === TRANSLATOR_MIGRATED_KEY ? '1' : '{}'), setItem: vi.fn(), removeItem: vi.fn() })).toBeNull()
    // 크기는 최소 크기 이상으로
    expect(readLegacyTranslatorPanels(legacyAt({ pdf: { open: true, w: 10, h: 10 } }))?.pdf).toMatchObject({ w: 280, h: 240 })
  })

  it('옮겼다고 적고 예전 값은 지운다', () => {
    const storage = legacyAt({})
    finishLegacyTranslatorMigration(storage)
    expect(storage.setItem).toHaveBeenCalledWith(TRANSLATOR_MIGRATED_KEY, '1')
    expect(storage.removeItem).toHaveBeenCalledWith(TRANSLATOR_PANEL_STORAGE_KEY)
  })

  it('하나라도 열어 두었으면 창이 열린 채로 크기만 옮긴다(PDF 쪽 값 먼저, 자리는 기본). 둘 다 닫혀 있었으면 바꿀 것이 없다', () => {
    const open = (pdf: object, markdown: object = { open: false }) => readLegacyTranslatorPanels(legacyAt({ pdf, markdown }))!
    expect(translatorWindowFromLegacy(open({ open: true, x: 100, y: 50, w: 360, h: 300 }))).toEqual({ open: true, x: null, y: null, w: 360, h: 300 })
    expect(translatorWindowFromLegacy(open({ open: false }, { open: true, w: 400, h: 350 }))).toEqual({ open: true, x: null, y: null, w: 400, h: 350 })
    expect(translatorWindowFromLegacy(open({ open: false }))).toBeNull()
  })

  it('번역기 떠 있는 칸은 앱 창 전체에 대한 비율 자리 · 크기로 창에 옮긴다(상단바 아래, 최소 크기 이상)', () => {
    expect(translatorWindowFromFloat({ x: 0.5, y: 0.1, w: 340, h: 300 }, { width: 1600, height: 1000, top: 36 })).toEqual({ open: true, x: 800, y: 36 + 96, w: 340, h: 300 })
    expect(translatorWindowFromFloat({ x: 0.5, y: 0.1, w: 340, h: 300, collapsed: true }, { width: 1600, height: 1000, top: 36 }).open).toBe(false)
    expect(translatorWindowFromFloat({ x: 0.5, y: 0.1, w: 340, h: 300, hidden: true }, { width: 1600, height: 1000, top: 36 }).open).toBe(false)
    expect(translatorWindowFromFloat({ x: 0, y: 0, w: 120, h: 80 }, { width: 1600, height: 1000 })).toMatchObject({ x: 0, y: 0, w: 280, h: 240 })
  })

  describe('예전 번역기 칸 옮기기(adoptLegacyTranslatorFloat)', () => {
    beforeEach(() => { resetAdoptedLegacySessions() })

    it('접어 두었거나 숨겨 둔 칸은 열려 있는 번역기를 닫지 않고 자리 · 크기만 옮긴다', () => {
      act(() => { updateTranslatorWindow({ open: true }) })
      expect(adoptLegacyTranslatorFloat({ x: 0.5, y: 0.1, w: 340, h: 300, collapsed: true }, 'v|A')).toBe(true)
      expect(getTranslatorWindow().open).toBe(true)
      expect(getTranslatorWindow()).toMatchObject({ w: 340, h: 300 })
      act(() => { updateTranslatorWindow({ open: true }) })
      adoptLegacyTranslatorFloat({ x: 0.2, y: 0.2, w: 300, h: 260, hidden: true }, 'v|B')
      expect(getTranslatorWindow().open).toBe(true)
    })

    it('열려 있던 칸은 번역기를 연다', () => {
      act(() => { updateTranslatorWindow({ open: false }) })
      adoptLegacyTranslatorFloat({ x: 0.5, y: 0.1, w: 340, h: 300 }, 'v|A')
      expect(getTranslatorWindow().open).toBe(true)
    })

    it('세션 이름마다 한 번만 옮긴다: 세션을 다시 오가도 사용자가 닫은 번역기를 다시 열지 않는다', () => {
      act(() => { updateTranslatorWindow({ open: false }) })
      expect(adoptLegacyTranslatorFloat({ x: 0.5, y: 0.1, w: 340, h: 300 }, 'v|A')).toBe(true)
      act(() => { toggleTranslatorWindow() })
      expect(getTranslatorWindow().open).toBe(false)
      expect(adoptLegacyTranslatorFloat({ x: 0.5, y: 0.1, w: 340, h: 300 }, 'v|A')).toBe(false)
      expect(getTranslatorWindow().open).toBe(false)
      expect(adoptLegacyTranslatorFloat({ x: 0.5, y: 0.1, w: 340, h: 300 }, 'v|B')).toBe(true)
    })

    it('세션의 소유자가 될 창만 옮긴다: 먼저 붙은 새 앱 창 · 남에게서 받은 상태 · 다른 창이 붙은 세션으로 갈아탄 창은 옮기지 않는다', () => {
      expect(mayAdoptLegacyTranslator({ at: 'start', role: 'main' })).toBe(true)
      expect(mayAdoptLegacyTranslator({ at: 'start', role: 'extra' })).toBe(false)
      expect(mayAdoptLegacyTranslator({ at: 'start', role: 'detached' })).toBe(false)
      expect(mayAdoptLegacyTranslator({ at: 'switch', attachedElsewhere: false })).toBe(true)
      expect(mayAdoptLegacyTranslator({ at: 'switch', attachedElsewhere: true })).toBe(false)
      expect(mayAdoptLegacyTranslator({ at: 'remote' })).toBe(false)
    })
  })
})

describe('번역기 창 — 빈 입력의 번역 단추', () => {
  it('입력이 비면 번역 단추는 aria-disabled 이고, 누르는 것을 막아 고른 글이 풀리지 않게 한다', () => {
    renderOpen(makeService())
    const translate = screen.getByRole('button', { name: '번역' })
    expect(translate.getAttribute('aria-disabled')).toBe('true')
    expect(fireEvent.mouseDown(translate)).toBe(false)
    expect(fireEvent.pointerDown(translate)).toBe(false)
  })
})

describe('번역기 창 — 복사 단추 자리', () => {
  it('번역 단추와 복사 단추는 같은 줄에 있고 아래 칸(footer)은 없다', async () => {
    renderOpen(makeService())
    fireEvent.change(input(), { target: { value: 'hello world' } })
    fireEvent.click(screen.getByRole('button', { name: '번역' }))
    await screen.findByLabelText('번역 결과')
    const translate = screen.getByRole('button', { name: '번역' })
    const copy = screen.getByRole('button', { name: '복사' })
    expect(copy.parentElement).toBe(translate.parentElement)
    expect(translate.parentElement?.classList.contains('translator-panel-actions')).toBe(true)
    // 키보드 순서: 번역 → 복사
    expect(translate.compareDocumentPosition(copy)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    // 보이는 순서(입력 → 결과 → 단추 줄)와 키보드 순서가 같다
    const result = screen.getByLabelText('번역 결과')
    expect(input().compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(result.compareDocumentPosition(translate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelector('.translator-panel-spacer')).toBeNull()
    expect(document.querySelector('.translator-panel-footer')).toBeNull()
  })
})

describe('번역기 창 — 붙여 넣은 글', () => {
  it('직접 쓴 글의 줄바꿈(Enter)은 그대로 번역기에 넘긴다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'first line\r\nsecond line  \n\n\n\nthird paragraph\n' } })
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true })
    await screen.findByLabelText('번역 결과')
    expect(service.translate).toHaveBeenCalledWith('first line\nsecond line\n\nthird paragraph', undefined, 'ko')
  })

  it('Enter 를 직접 치면 입력칸에 줄바꿈이 남는다(막지 않는다)', () => {
    renderOpen(makeService())
    expect(fireEvent.keyDown(input(), { key: 'Enter' })).toBe(true)
    fireEvent.change(input(), { target: { value: 'one\ntwo' } })
    expect(input().value).toBe('one\ntwo')
  })

  const paste = (text: string) => fireEvent.paste(input(), { clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') } })

  it('붙여 넣은 글은 줄바꿈을 이어 한 줄로 넣고 문단 나눔만 남긴다', () => {
    renderOpen(makeService())
    paste('recalled more pairs than\r\nthose who consoli-\ndation\n\nSecond paragraph')
    expect(input().value).toBe('recalled more pairs than those who consolidation\n\nSecond paragraph')
  })

  it('붙여 넣기는 커서 자리(고른 글 대신)에 들어가고 커서는 넣은 글 뒤에 놓인다', () => {
    renderOpen(makeService())
    fireEvent.change(input(), { target: { value: 'ABCDE' } })
    input().setSelectionRange(1, 3)
    paste('x\ny')
    expect(input().value).toBe('Ax yDE')
    expect(input().selectionStart).toBe(4)
  })

  it('글이 아닌 것(빈 붙여 넣기)은 건드리지 않는다', () => {
    renderOpen(makeService())
    expect(paste('')).toBe(true)
  })

  it('「선택한 글 넣기」는 줄바꿈을 이어 넣는다', () => {
    renderOpen(makeService())
    act(() => { publishReaderSelection('test', 'line one of the page\nline two\n\nnext paragraph') })
    fireEvent.click(screen.getByRole('button', { name: '선택한 글 넣기' }))
    expect(input().value).toBe('line one of the page line two\n\nnext paragraph')
  })

  it('번역기 글꼴: 입력칸과 번역 결과가 같은 글자 크기 · 줄 간격 변수를 쓴다', () => {
    const css = readFileSync('src/ui/translator-panel.css', 'utf8')
    const body = (selector: string) => new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'u').exec(css)?.[1] ?? ''
    for (const selector of ['.translator-panel-input', '.translator-panel-translation']) {
      expect(body(selector)).toMatch(/font-size:\s*var\(--translator-text-size\)/u)
      expect(body(selector)).toMatch(/line-height:\s*var\(--translator-text-line\)/u)
    }
    expect(body('.translator-window')).toMatch(/--translator-text-size:\s*13\.5px/u)
  })

  it('번역 중에 글을 고치면 늦게 온 옛 글의 결과를 새 글에 보이지 않는다', async () => {
    const service = makeService()
    let resolve!: (value: { text: string; model: string }) => void
    service.translate.mockReturnValueOnce(new Promise((done) => { resolve = done }))
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'old text here' } })
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true })
    expect((await screen.findByRole('status')).textContent).toBe('번역 중…')
    fireEvent.change(input(), { target: { value: 'brand new text' } })
    expect(screen.queryByRole('status')).toBeNull()
    await act(async () => { resolve({ text: '옛 결과', model: 'azure' }) })
    expect(screen.queryByLabelText('번역 결과')).toBeNull()
    // 새 글은 바로 번역할 수 있다
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true })
    expect((await screen.findByLabelText('번역 결과')).textContent).toBe('안녕하세요 번역')
  })

  it('앞선 요청이 끝나기 전에는 새 요청을 번역기에 보내지 않는다(번역 요청이 이미 진행 중입니다 오류 방지)', async () => {
    const service = makeService()
    let resolve!: (value: { text: string; model: string }) => void
    service.translate.mockReturnValueOnce(new Promise((done) => { resolve = done }))
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'first text' } })
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true })
    await screen.findByRole('status')
    fireEvent.change(input(), { target: { value: 'second text' } })
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true })
    expect(service.translate).toHaveBeenCalledTimes(1)
    await act(async () => { resolve({ text: '첫 결과', model: 'azure' }) })
    await waitFor(() => expect(service.translate).toHaveBeenCalledTimes(2))
    expect(service.translate).toHaveBeenLastCalledWith('second text', undefined, 'ko')
    expect((await screen.findByLabelText('번역 결과')).textContent).toBe('안녕하세요 번역')
  })

  it('다시 단추는 번역 기록을 건너뛰고 새로 받는다', async () => {
    const service = makeService()
    service.translate.mockRejectedValueOnce(new Error('연결 끊김'))
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'hello world' } })
    fireEvent.click(screen.getByRole('button', { name: '번역' }))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: '다시' }))
    await screen.findByLabelText('번역 결과')
    expect(service.translate).toHaveBeenLastCalledWith('hello world', undefined, 'ko', { force: true })
  })

  it('여러 문단 결과는 문단마다 나눠 그린다', async () => {
    const service = makeService()
    service.translate.mockResolvedValue({ text: '첫째 문단\n둘째 줄\n\n둘째 문단', model: 'azure' })
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'a\n\nb' } })
    fireEvent.click(screen.getByRole('button', { name: '번역' }))
    const result = await screen.findByLabelText('번역 결과')
    expect(result.querySelectorAll('p')).toHaveLength(2)
    expect(result.querySelectorAll('p')[0]!.textContent).toBe('첫째 문단\n둘째 줄')
  })
})

describe('번역기 창 — 자동 번역', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const toggle = () => screen.getByRole('button', { name: '자동 번역' })
  const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
  const select = async (text: string) => { act(() => { publishReaderSelection('test', text) }) ; await advance(0) }

  it('토글 단추는 눌림 상태(aria-pressed)와 설명을 갖고, 켜 둔 값을 기억한다', () => {
    renderOpen(makeService())
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    expect(toggle().getAttribute('title')).toBeTruthy()
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    expect(getTranslatorWindow().autoTranslate).toBe(true)
    cleanup()
    reloadTranslatorWindow()
    act(() => { updateTranslatorWindow({ open: true }) })
    render(<Harness service={makeService()} />)
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
  })

  it('꺼 두면 고른 글을 번역하지 않는다', async () => {
    const service = makeService()
    renderOpen(service)
    await select('Hello there my friend')
    await advance(1000)
    expect(service.translate).not.toHaveBeenCalled()
  })

  it('켜 두면 고른 글이 입력칸에 들어가고 잠잠해진 뒤(300ms) 번역된다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.click(toggle())
    await select('Hello there\nmy friend')
    await advance(200)
    expect(service.translate).not.toHaveBeenCalled()
    await advance(150)
    expect(service.translate).toHaveBeenCalledTimes(1)
    expect(service.translate).toHaveBeenCalledWith('Hello there my friend', undefined, 'ko')
    expect(input().value).toBe('Hello there my friend')
    expect(screen.getByLabelText('번역 결과').textContent).toBe('안녕하세요 번역')
  })

  it('자동 번역으로 들어온 고른 글은 줄바꿈이 이어진 채 입력칸에 들어간다', async () => {
    renderOpen(makeService())
    fireEvent.click(toggle())
    await select('first part of a long\nsentence here\n\nnew paragraph')
    await advance(350)
    expect(input().value).toBe('first part of a long sentence here\n\nnew paragraph')
  })

  it('영어 다음에 한국어를 고르면 한국어는 대상 언어와 같으니 영어로 번역한다(앞 글의 언어쌍을 쓰지 않는다)', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.click(toggle())
    await select('Hello there my friend')
    await advance(350)
    expect(service.translate).toHaveBeenLastCalledWith('Hello there my friend', undefined, 'ko')
    await select('첫 문단입니다. 굵게와 기울임이 있습니다')
    await advance(350)
    expect(service.translate).toHaveBeenCalledTimes(2)
    expect(service.translate).toHaveBeenLastCalledWith('첫 문단입니다. 굵게와 기울임이 있습니다', undefined, 'en')
  })

  it('고르는 중(300ms 안에 다시 고름)에는 마지막 글만 번역한다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.click(toggle())
    await select('Hello there my')
    await advance(200)
    await select('Hello there my friend')
    await advance(350)
    expect(service.translate).toHaveBeenCalledTimes(1)
    expect(service.translate).toHaveBeenCalledWith('Hello there my friend', undefined, 'ko')
  })

  it('마우스 단추를 누르고 있는 동안은 번역하지 않고, 놓으면 번역한다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.click(toggle())
    fireEvent.pointerDown(document.body, { button: 0, buttons: 1 })
    await select('Hello there my friend')
    await advance(1500)
    expect(service.translate).not.toHaveBeenCalled()
    fireEvent.pointerUp(document.body, { button: 0 })
    await advance(350)
    expect(service.translate).toHaveBeenCalledTimes(1)
  })

  it('빈 선택 · 공백뿐인 선택 · 같은 글 반복은 번역하지 않는다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.click(toggle())
    await select('   \n  ')
    await advance(500)
    expect(service.translate).not.toHaveBeenCalled()
    await select('Hello there my friend')
    await advance(350)
    expect(service.translate).toHaveBeenCalledTimes(1)
    await select('')
    await select('Hello  there my\nfriend')
    await advance(500)
    expect(service.translate).toHaveBeenCalledTimes(1)
  })

  it('앞의 요청이 끝나기 전에 새 글을 고르면 옛 결과는 버리고 새 글 결과만 보인다', async () => {
    const service = makeService()
    let resolveFirst!: (value: { text: string; model: string }) => void
    service.translate.mockReturnValueOnce(new Promise((done) => { resolveFirst = done }))
    service.translate.mockResolvedValueOnce({ text: '둘째 결과', model: 'azure' })
    renderOpen(service)
    fireEvent.click(toggle())
    await select('First selected sentence')
    await advance(350)
    await select('Second selected sentence')
    await advance(350)
    await act(async () => { resolveFirst({ text: '첫 결과', model: 'azure' }) })
    await advance(0)
    expect(service.translate).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText('번역 결과').textContent).toBe('둘째 결과')
    expect(input().value).toBe('Second selected sentence')
  })

  it('너무 긴 글은 입력칸에만 넣고 자동으로 번역하지 않는다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.click(toggle())
    const long = 'word '.repeat(600).trim()
    await select(long)
    await advance(1500)
    expect(service.translate).not.toHaveBeenCalled()
    expect(input().value).toBe(long)
    expect(screen.getByRole('status').textContent).toContain('길어')
  })

  it('켜 두고 입력칸에 쓰거나 붙여 넣으면 잠시 멈춘 뒤 번역하고, 쓴 글이 다음 선택까지 이긴다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.click(toggle())
    await select('Selected from the page')
    await advance(350)
    fireEvent.change(input(), { target: { value: 'my own typed text' } })
    await advance(300)
    expect(service.translate).toHaveBeenCalledTimes(1)
    await advance(700)
    expect(service.translate).toHaveBeenCalledTimes(2)
    expect(service.translate).toHaveBeenLastCalledWith('my own typed text', undefined, 'ko')
    expect(input().value).toBe('my own typed text')
    // 선택이 풀려도(입력칸을 눌러 문서 선택이 사라진다) 쓴 글은 그대로
    await select('')
    await advance(1000)
    expect(input().value).toBe('my own typed text')
    expect(service.translate).toHaveBeenCalledTimes(2)
  })

  it('켜는 순간 이미 고른 글이 있어도 쓰던 글이 있으면 덮어쓰지 않는다', async () => {
    const service = makeService()
    renderOpen(service)
    fireEvent.change(input(), { target: { value: 'typed before' } })
    await select('Old selection on page')
    fireEvent.click(toggle())
    await advance(300)
    expect(input().value).toBe('typed before')
  })
})
