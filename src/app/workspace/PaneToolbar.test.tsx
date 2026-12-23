// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { HighlighterStrip } from '../../pdf/HighlighterTool'
import { PaneToolbar, useOverlayToolShortcuts, type ReaderPaneToolMode } from './PaneToolbar'
import { getOverlayTool, setOverlayTool } from '../../pdf/overlayToolStore'
import { freshPaneToolbarMemory, paneToolbarMemoryKeys, prunePaneToolbarMemory, readPaneToolbarMemory, resetPaneToolbarMemory, writePaneToolbarMemory } from './paneToolbarMemory'
import { PaneIdContext } from './workspaceContext'
import { TopBarToolbarContext } from '../topBarToolbar'
import { PdfBottomBar } from '../documents/PdfBottomBar'

describe('PaneToolbar — 칸을 옮겨 만져도 칸마다 상태를 이어 받는다', () => {
  const toolbar = (pane: string | null) => (
    <PaneIdContext.Provider value={pane}>
      <PaneToolbar kind="markdown" mode="text" onModeChange={vi.fn()} query="" onQueryChange={vi.fn()} />
    </PaneIdContext.Provider>
  )
  beforeEach(() => resetPaneToolbarMemory())

  it('검색 단추를 눌러 고정하고 도구줄이 사라졌다 다시 그려져도 같은 칸이면 고정이 남는다', () => {
    const first = render(toolbar('a'))
    fireEvent.click(screen.getByRole('button', { name: '검색' }))
    expect(screen.getByRole('button', { name: '검색' }).getAttribute('aria-pressed')).toBe('true')
    first.unmount()
    render(toolbar('a'))
    expect(screen.getByRole('button', { name: '검색' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('다른 칸의 도구줄은 그 칸의 상태를 따로 가진다(칸 b 는 고정 없음, 칸 a 로 돌아오면 고정)', () => {
    const first = render(toolbar('a'))
    fireEvent.click(screen.getByRole('button', { name: '검색' }))
    first.unmount()
    const second = render(toolbar('b'))
    expect(screen.getByRole('button', { name: '검색' }).getAttribute('aria-pressed')).toBe('false')
    second.unmount()
    render(toolbar('a'))
    expect(screen.getByRole('button', { name: '검색' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('같은 칸이어도 문서 종류가 다르면 기억이 따로다(PDF 도구줄의 상태가 Markdown 도구줄로 새지 않는다)', () => {
    const make = (kind: 'pdf' | 'markdown') => (
      <PaneIdContext.Provider value="a">
        <PaneToolbar key={kind} kind={kind} mode="text" onModeChange={vi.fn()} query="" onQueryChange={vi.fn()} />
      </PaneIdContext.Provider>
    )
    const view = render(make('markdown'))
    fireEvent.click(screen.getByRole('button', { name: '검색' }))
    expect(screen.getByRole('button', { name: '검색' }).getAttribute('aria-pressed')).toBe('true')
    view.rerender(make('pdf'))
    expect(screen.queryByRole('button', { name: '검색' })?.getAttribute('aria-pressed') ?? 'false').toBe('false')
    view.rerender(make('markdown'))
    expect(screen.getByRole('button', { name: '검색' }).getAttribute('aria-pressed')).toBe('true')
    expect(paneToolbarMemoryKeys()).toContain('a:markdown')
  })

  it('기억된 넘침 단계는 되살리지 않는다: 지금 모자라지 않으면 「⋯」 없이 다 펼쳐 시작한다', () => {
    writePaneToolbarMemory('a', 'markdown', { ...freshPaneToolbarMemory(), overflowLevel: 3, needWidth: [900, 800, 700] })
    render(toolbar('a'))
    expect(screen.queryByRole('button', { name: '도구 더 보기' })).toBeNull()
  })

  it('닫힌 칸의 기억은 prune 으로 버려진다', () => {
    writePaneToolbarMemory('a', 'pdf', { ...freshPaneToolbarMemory(), overflowLevel: 2, needWidth: [300, 280] })
    writePaneToolbarMemory('a', 'markdown', freshPaneToolbarMemory())
    writePaneToolbarMemory('gone:1', 'pdf', freshPaneToolbarMemory())
    prunePaneToolbarMemory(['a'])
    expect(paneToolbarMemoryKeys().sort()).toEqual(['a:markdown', 'a:pdf'])
    expect(readPaneToolbarMemory('a', 'pdf')).toMatchObject({ overflowLevel: 2, needWidth: [300, 280] })
    expect(readPaneToolbarMemory('gone:1', 'pdf').overflowLevel).toBe(0)
  })

  it('칸 id 가 없는(시험 · 단독) 도구줄은 이어 받지 않는다', () => {
    const first = render(toolbar(null))
    fireEvent.click(screen.getByRole('button', { name: '검색' }))
    first.unmount()
    render(toolbar(null))
    expect(screen.getByRole('button', { name: '검색' }).getAttribute('aria-pressed')).toBe('false')
  })
})

describe('PaneToolbar', () => {
  it('형광펜은 도구줄 단추: 누르면 형광펜 모드. 색 넷과 지우개는 도구줄 아래 서식 띠에(PDF·Markdown 같다)', () => {
    for (const kind of ['pdf', 'markdown'] as const) {
      const onModeChange = vi.fn()
      const { rerender, unmount } = render(<PaneToolbar kind={kind} mode="text" onModeChange={onModeChange} />)
      fireEvent.click(screen.getByRole('button', { name: '형광펜' }))
      expect(onModeChange).toHaveBeenLastCalledWith('highlight')
      rerender(<PaneToolbar kind={kind} mode="highlight" onModeChange={onModeChange} />)
      expect(screen.getByRole('button', { name: '형광펜' }).getAttribute('aria-pressed')).toBe('true')
      // 도구줄에는 색이 떠 있지 않다(띠는 문서 칸이 그린다)
      expect(screen.queryByRole('button', { name: '초록 형광펜' })).toBeNull()
      unmount()
    }
  })

  it('형광펜 서식 띠: 색 넷과 지우개, 닫기', () => {
    const onDone = vi.fn()
    render(<HighlighterStrip onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: '초록 형광펜' }))
    expect(screen.getByRole('button', { name: '초록 형광펜' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '형광펜 지우개' }))
    expect(screen.getByRole('button', { name: '형광펜 지우개' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '형광펜 지우개' }))
    fireEvent.click(screen.getByRole('button', { name: '형광펜 닫기' }))
    expect(onDone).toHaveBeenCalled()
  })

  it('「표시 ▾」 메뉴: PDF 는 모두 보기 · 열린 노트 것만 · 숨기기, Markdown 은 열린 노트 것만 없이 둘', () => {
    const onOnlyOpenNotesChange = vi.fn()
    const onCleanViewChange = vi.fn()
    const { unmount } = render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} pageLayout={{ spread: 'single', continuous: true }} onPageLayoutChange={vi.fn()} cleanView={false} onCleanViewChange={onCleanViewChange} onlyOpenNotes={false} onOnlyOpenNotesChange={onOnlyOpenNotesChange} />)
    // 눈 · 깔때기 단추는 따로 없고 「표시」 하나뿐
    expect(screen.queryByRole('button', { name: '표시 모두 숨기기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '열린 노트 표시만 보기' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '표시' }))
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['모두 보기', '열린 노트 것만', '숨기기'])
    expect(screen.getByRole('menuitemradio', { name: '모두 보기' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: '열린 노트 것만' }))
    expect(onOnlyOpenNotesChange).toHaveBeenCalledWith(true)
    expect(onCleanViewChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '표시' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: '숨기기' }))
    expect(onCleanViewChange).toHaveBeenCalledWith(true)
    unmount()
    render(<PaneToolbar kind="markdown" mode="text" onModeChange={vi.fn()} cleanView={false} onCleanViewChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '표시' }))
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['모두 보기', '숨기기'])
  })

  it('「표시 ▾」: 지금 값에 체크가 서고, onDisplayChange 가 있으면 한 번에 알린다', () => {
    const onDisplayChange = vi.fn()
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} cleanView onCleanViewChange={vi.fn()} onlyOpenNotes onOnlyOpenNotesChange={vi.fn()} onDisplayChange={onDisplayChange} />)
    fireEvent.click(screen.getByRole('button', { name: '표시' }))
    expect(screen.getByRole('menuitemradio', { name: '숨기기' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: '모두 보기' }))
    expect(onDisplayChange).toHaveBeenCalledWith({ clean: false, onlyOpenNotes: false })
  })

  it('버전 칩은 도구줄 안이 아니라 상단바 자리가 없을 때만 칸 안에 그려지고, 누르면 버전 목록을 연다', () => {
    const onOpenVersions = vi.fn()
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} versionLabel="4.1.4 Draft" onOpenVersions={onOpenVersions} />)
    fireEvent.click(screen.getByRole('button', { name: /버전 고르기/u }))
    expect(onOpenVersions).toHaveBeenCalled()
  })

  it('상단바 자리가 있으면 버전 칩은 주인 칩 뒤 버전 칩 자리(.topbar-version-slot)로 옮겨 그려진다', () => {
    const host = document.createElement('div')
    host.innerHTML = '<span class="topbar-owner-chip"></span><div class="topbar-version-slot"></div><div class="topbar-toolbar-slot"></div>'
    document.body.appendChild(host)
    const slot = host.querySelector('.topbar-toolbar-slot') as HTMLElement
    const { container } = render(
      <TopBarToolbarContext.Provider value={{ element: slot, activePane: null }}>
        <PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} versionLabel="4.1.4 Draft" onOpenVersions={vi.fn()} />
      </TopBarToolbarContext.Provider>,
    )
    const chip = host.querySelector('.topbar-version-slot .pane-version-chip')
    expect(chip?.textContent).toBe('4.1.4 Draft')
    expect(container.querySelector('.pane-version-chip')).toBeNull()
    host.remove()
  })

  it('현재 도구는 꽉 찬 칸(tb-current). 메뉴 안에 켜 둔 여백 필기 · 화면 나누기는 메뉴 단추에 점(tb-toggle-on)으로 보인다', () => {
    const props = { kind: 'pdf' as const, onModeChange: vi.fn(), pageLayout: { spread: 'double' as const, continuous: true }, onPageLayoutChange: vi.fn(), onInsertImages: vi.fn(), onMarginWritingChange: vi.fn(), onSplitLayoutChange: vi.fn() }
    const { rerender } = render(<PaneToolbar {...props} mode="text" splitLayout="single" />)
    const dot = (name: string) => screen.getByRole('button', { name }).classList.contains('tb-toggle-on')
    expect([dot('넣기'), dot('보기')]).toEqual([false, false])
    fireEvent.click(screen.getByRole('button', { name: '펜' }))
    rerender(<PaneToolbar {...props} mode="edit" marginWriting splitLayout="cols2" />)
    expect(screen.getByRole('button', { name: '펜' }).classList.contains('tb-current')).toBe(true)
    expect(screen.getByRole('button', { name: '글 상자' }).classList.contains('tb-current')).toBe(false)
    expect([dot('넣기'), dot('보기')]).toEqual([true, true])
  })

  it('도구 순서: 손 · 선택 · 캡처 | 형광펜 · 메모 · 글 상자 · 펜 · 지우개 | 넣기 · 표시 · 보기 · ⋯. 쓰는 도구와 메뉴에는 이름이 보인다', () => {
    const { container } = render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} onPrint={vi.fn()} onOpenSources={vi.fn()} sourceCount={2} onCopyFile={vi.fn()} onEditPages={vi.fn()} onInsertImages={vi.fn()} onMarginWritingChange={vi.fn()} cleanView onCleanViewChange={vi.fn()} pageLayout={{ spread: 'single', continuous: true }} onPageLayoutChange={vi.fn()} splitLayout="single" onSplitLayoutChange={vi.fn()} />)
    expect([...container.querySelectorAll('button')].map((element) => [element.getAttribute('aria-label'), element.textContent])).toEqual([
      ['손 도구', ''], ['텍스트 선택', ''], ['영역 캡처', ''],
      ['형광펜', '형광펜'], ['박스 메모', '메모'], ['글 상자', '글 상자'], ['펜', '펜'], ['그리기 도구 고르기', ''], ['지우개', '지우개'],
      ['넣기', '넣기'], ['표시', '표시'], ['보기', '보기'], ['도구 더 보기', ''],
    ])
    fireEvent.click(screen.getByRole('button', { name: '도구 더 보기' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.querySelector('.app-context-label')?.textContent)).toEqual(['쪽 편집', '원본 출처 (2)', 'PDF 파일 복사', '인쇄'])
  })

  it('메뉴 단추를 다시 누르면 메뉴가 닫힌다(닫혔다가 그 누름으로 다시 열리지 않는다)', () => {
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} cleanView={false} onCleanViewChange={vi.fn()} />)
    const button = screen.getByRole('button', { name: '표시' })
    fireEvent.click(button)
    expect(screen.getByRole('menu', { name: '표시' })).toBeDefined()
    fireEvent.pointerDown(button)
    fireEvent.click(button)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('「보기 ▾」: 쪽 배치를 고르고, 「화면 나누기」 는 배치 그림 목록을 연다', () => {
    const onPageLayoutChange = vi.fn()
    const onSplitLayoutChange = vi.fn()
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} pageLayout={{ spread: 'single', continuous: true }} onPageLayoutChange={onPageLayoutChange} splitLayout="single" onSplitLayoutChange={onSplitLayoutChange} />)
    fireEvent.click(screen.getByRole('button', { name: '보기' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: '두 장 보기' }))
    expect(onPageLayoutChange).toHaveBeenCalledWith({ spread: 'double', continuous: true })
    fireEvent.click(screen.getByRole('button', { name: '보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '화면 나누기' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /위 둘/u }))
    expect(onSplitLayoutChange).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('「넣기 ▾」 의 그림 넣기는 파일 고르기를 열고, 고른 그림을 넘긴다', () => {
    const onInsertImages = vi.fn()
    const { container } = render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} onInsertImages={onInsertImages} />)
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const open = vi.spyOn(input, 'click')
    fireEvent.click(screen.getByRole('button', { name: '넣기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '그림 넣기' }))
    expect(open).toHaveBeenCalledTimes(1)
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [file] } })
    expect(onInsertImages).toHaveBeenCalledWith([file])
  })

  it('편집 도구 이름은 title 에 이름만, 단축키는 aria-keyshortcuts 로(말풍선이 키 모양으로 그린다)', () => {
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} />)
    const pen = screen.getByRole('button', { name: '펜' })
    expect(pen.getAttribute('title')).toBe('펜')
    expect(pen.getAttribute('aria-keyshortcuts')).toBe('P')
  })

  it('편집 도구: 글 상자 · 그리기(마지막 도구) ▾ · 지우개. 다시 누르면 텍스트로. 쪽 편집은 「⋯」 에', () => {
    const onModeChange = vi.fn()
    const onEditPages = vi.fn()
    const { rerender } = render(<PaneToolbar kind="pdf" mode="text" onModeChange={onModeChange} onEditPages={onEditPages} />)
    fireEvent.click(screen.getByRole('button', { name: '펜' }))
    expect(onModeChange).toHaveBeenLastCalledWith('edit')
    rerender(<PaneToolbar kind="pdf" mode="edit" onModeChange={onModeChange} onEditPages={onEditPages} />)
    expect(screen.getByRole('button', { name: '펜' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '글 상자' }).getAttribute('aria-pressed')).toBe('false')
    // ▾ 로 다른 그리기 도구를 고르면 그 도구가 그리기 단추에 남는다
    fireEvent.click(screen.getByRole('button', { name: '그리기 도구 고르기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /네모/u }))
    expect(screen.getByRole('button', { name: '네모' })).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: '네모' }))
    expect(onModeChange).toHaveBeenLastCalledWith('text')
    fireEvent.click(screen.getByRole('button', { name: '도구 더 보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '쪽 편집' }))
    expect(onEditPages).toHaveBeenCalledTimes(1)
  })

  it('문서 전체 화면 버튼은 없다(지웠다)', () => {
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} fullscreen={false} onToggleFullscreen={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '문서 전체 화면' })).toBeNull()
  })

  it('Markdown 검색 입력을 확장하고 검색어를 전달한다', () => {
    const onQueryChange = vi.fn()
    render(
      <PaneToolbar
        kind="markdown"
        mode="text"
        onModeChange={vi.fn()}
        query=""
        onQueryChange={onQueryChange}
      />,
    )

    fireEvent.mouseEnter(screen.getByRole('button', { name: '검색' }).parentElement!)
    fireEvent.change(screen.getByRole('searchbox', { name: '문서 검색' }), { target: { value: 'anchor' } })
    expect(onQueryChange).toHaveBeenCalledWith('anchor')
  })

  it('검색·형광펜과 중복되지 않는 손 도구·텍스트 선택·올가미 모드만 보여준다(손 도구는 T 왼쪽)', () => {
    const { container } = render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} />)

    expect(screen.queryByRole('searchbox', { name: 'PDF 검색' })).toBeNull()
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['손 도구', '텍스트 선택', '영역 캡처', '형광펜', '박스 메모', '글 상자', expect.any(String), '그리기 도구 고르기', '지우개'])
    expect(screen.getByRole('button', { name: '텍스트 선택' }).textContent).toBe('')
    expect(screen.getByRole('button', { name: '영역 캡처' }).textContent).toBe('')
    expect(container.querySelector('.pdf-mode-toggle-row')).not.toBeNull()
  })

  it('박스 메모 도구를 누르면 box 모드로, 다시 누르면 text 로 돌아온다', () => {
    const onModeChange = vi.fn()
    const { rerender } = render(<PaneToolbar kind="pdf" mode="text" onModeChange={onModeChange} />)
    fireEvent.click(screen.getByRole('button', { name: '박스 메모' }))
    expect(onModeChange).toHaveBeenLastCalledWith('box')
    rerender(<PaneToolbar kind="pdf" mode="box" onModeChange={onModeChange} />)
    expect(screen.getByRole('button', { name: '박스 메모' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '박스 메모' }))
    expect(onModeChange).toHaveBeenLastCalledWith('text')
  })

  it('손 도구를 누르면 hand 모드로 바꾸고, 그 모드면 손 도구가 눌린 모양이다', () => {
    const onModeChange = vi.fn()
    const { rerender } = render(<PaneToolbar kind="pdf" mode="text" onModeChange={onModeChange} />)
    fireEvent.click(screen.getByRole('button', { name: '손 도구' }))
    expect(onModeChange).toHaveBeenCalledWith('hand')
    rerender(<PaneToolbar kind="pdf" mode="hand" onModeChange={onModeChange} />)
    expect(screen.getByRole('button', { name: '손 도구' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '텍스트 선택' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('도구 모드 전환을 위로 전달한다', () => {
    const onModeChange = vi.fn()
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={onModeChange} />)

    fireEvent.click(screen.getByRole('button', { name: '영역 캡처' }))
    expect(onModeChange).toHaveBeenCalledWith('lasso')
  })

  it('Markdown 읽기 화면에도 같은 텍스트 선택·영역 캡처 도구를 제공한다', () => {
    render(<PaneToolbar kind="markdown" mode="text" onModeChange={vi.fn()} />)

    expect(screen.getAllByRole('toolbar', { name: '문서 읽기 도구' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '텍스트 선택' })).toBeDefined()
    expect(screen.getByRole('button', { name: '영역 캡처' })).toBeDefined()
    // PDF 와 같은 손 도구·박스 메모·편집
    for (const name of ['손 도구', '박스 메모', '글 상자', '그리기 도구 고르기', '지우개']) expect(screen.getByRole('button', { name })).toBeDefined()
  })

  it('PDF 하단 조작을 하나의 오버레이 표면으로 묶는다', () => {
    const { container } = render(
      <PdfBottomBar
        zoomPercent={100}
        page={1}
        pageCount={12}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onZoomChange={vi.fn()}
        onPageChange={vi.fn()}
        onFitWidth={vi.fn()}
        onFitPage={vi.fn()}
      />,
    )

    const surface = container.querySelector('.pdf-bottom-bar-surface')
    expect(surface).not.toBeNull()
    expect(surface?.children).toHaveLength(2)
  })

  it('막대가 넘치면 덜 쓰는 단추부터 「…」 메뉴로 옮기고, 메뉴에서 그대로 쓴다', () => {
    // jsdom 에는 배치가 없으니 언제나 넘치는 막대(내용 600 > 칸 300)로 만든다
    const widths = { scrollWidth: 600, clientWidth: 300 } as const
    for (const [key, value] of Object.entries(widths)) {
      Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => value })
    }
    try {
      const onPageChange = vi.fn()
      render(
        <PdfBottomBar
          zoomPercent={100} page={5} pageCount={12}
          onZoomIn={vi.fn()} onZoomOut={vi.fn()} onZoomChange={vi.fn()} onPageChange={onPageChange}
          onFitWidth={vi.fn()} onFitPage={vi.fn()}
        />,
      )
      expect(screen.queryByRole('button', { name: '첫 쪽' })).toBeNull()
      // 쪽 번호는 늘 막대에 남는다. 배율 입력 · 확대/축소는 320px 칸에서도 잘리지 않게 맨 마지막으로 메뉴에 들어간다
      expect(screen.getByRole('textbox', { name: '쪽' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: '확대' })).toBeNull()
      expect(screen.queryByRole('spinbutton', { name: '배율 직접 입력' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
      expect(screen.getByRole('menuitem', { name: /확대/ })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: /축소/ })).toBeTruthy()
      fireEvent.click(screen.getByRole('menuitem', { name: /첫 쪽/ }))
      expect(onPageChange).toHaveBeenCalledWith(1)
      expect(screen.queryByRole('menu', { name: '접힌 단추' })).toBeNull()
    } finally {
      for (const key of Object.keys(widths)) Reflect.deleteProperty(HTMLElement.prototype, key)
    }
  })

  it('뒤로·앞으로 버튼은 갈 곳이 있을 때만 눌린다', () => {
    const onBack = vi.fn()
    const onForward = vi.fn()
    render(
      <PdfBottomBar
        zoomPercent={100}
        page={3}
        pageCount={12}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onZoomChange={vi.fn()}
        onPageChange={vi.fn()}
        onFitWidth={vi.fn()}
        onFitPage={vi.fn()}
        canGoBack
        canGoForward={false}
        onBack={onBack}
        onForward={onForward}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '뒤로' }))
    expect(onBack).toHaveBeenCalled()
    expect((screen.getByRole('button', { name: '앞으로' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('PaneToolbar — 떠 있는 도구줄 카드 안에서의 접기', () => {
  const widths = { scrollWidth: 600, clientWidth: 300 } as const
  const tree = (floating: boolean, onModeChange: (mode: ReaderPaneToolMode) => void = vi.fn()) => (
    <div className="topbar-toolbar-host" data-testid="card" data-floating={floating ? '' : undefined}>
      <div className="pane-toolbar topbar-toolbar-slot">
        <PaneToolbar kind="markdown" mode="text" onModeChange={onModeChange} query="" onQueryChange={vi.fn()} />
      </div>
    </div>
  )
  beforeEach(() => {
    resetPaneToolbarMemory()
    for (const [key, value] of Object.entries(widths)) Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => value })
  })
  afterEach(() => {
    for (const key of Object.keys(widths)) Reflect.deleteProperty(HTMLElement.prototype, key)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('아무리 좁아도 단추가 반쯤 잘려 보이지 않는다: 읽기 도구(손 · 글 · 영역 · 형광펜)까지 통째로 「⋯」 로 접히고 메뉴에서 이름과 함께 그대로 쓴다', () => {
    const onModeChange = vi.fn()
    render(tree(false, onModeChange))
    expect(screen.queryByRole('button', { name: '손 도구' })).toBeNull()
    expect(screen.queryByRole('button', { name: '형광펜' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '도구 더 보기' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.querySelector('.app-context-label')?.textContent)).toEqual(['손 도구', '텍스트 선택', '영역 캡처', '형광펜', '박스 메모', '글 상자', '펜', '선', '화살표', '네모', '동그라미', '가리기', '지우개'])
    fireEvent.click(screen.getByRole('menuitem', { name: '형광펜' }))
    expect(onModeChange).toHaveBeenCalledWith('highlight')
  })

  it('붙어 있으면 넘치는 만큼 「⋯」 로 접는다', () => {
    render(tree(false))
    expect(screen.getByRole('button', { name: '도구 더 보기' })).toBeTruthy()
  })

  it('떠 있는 카드는 내용 폭만큼 차지하므로 카드가 더 커질 수 있는 만큼(창 − 16px − 카드 폭)까지는 접지 않는다 — 창이 넓으면 모두 펼친다', () => {
    vi.stubGlobal('innerWidth', 1024)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) {
      const width = this.classList.contains('topbar-toolbar-host') ? 400 : 0
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, width, height: 0, toJSON: () => ({}) } as DOMRect
    })
    render(tree(true))
    expect(screen.queryByRole('button', { name: '도구 더 보기' })).toBeNull()
  })

  it('떠 있어도 창이 좁아 카드가 더 커질 수 없으면(카드 폭 ≈ 창 − 16px) 접는다', () => {
    vi.stubGlobal('innerWidth', 416)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) {
      const width = this.classList.contains('topbar-toolbar-host') ? 400 : 0
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, width, height: 0, toJSON: () => ({}) } as DOMRect
    })
    render(tree(true))
    expect(screen.getByRole('button', { name: '도구 더 보기' })).toBeTruthy()
  })
})

describe('PaneToolbar — GitHub 와 이어진 Markdown', () => {
  it('받을 것 수를 배지로 보이고, 메뉴에서 최신으로 받기를 부른다', () => {
    const onAction = vi.fn()
    render(<PaneToolbar kind="markdown" mode="text" onModeChange={vi.fn()} github={{ name: 'docs', behind: 3, onAction }} />)
    fireEvent.click(screen.getByRole('button', { name: 'GitHub: 받을 변경 3개' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '최신으로 받기 (3)' }))
    expect(onAction).toHaveBeenCalledWith('pull')
  })

  it('번역기 단추는 도구줄에 없다(앱 전체 단추라 상단바 오른쪽 앱 묶음에 늘 있다) — 두 번 나오지 않는다', () => {
    for (const kind of ['pdf', 'markdown'] as const) {
      const { unmount } = render(<PaneToolbar kind={kind} mode="text" onModeChange={vi.fn()} />)
      expect(screen.queryByRole('button', { name: '번역기' })).toBeNull()
      unmount()
    }
  })
})

describe('PaneToolbar 파일 복사 단추 이름', () => {
  const toolbar = (kind: 'pdf' | 'markdown') => (
    <PaneIdContext.Provider value="copy">
      <PaneToolbar kind={kind} mode="text" onModeChange={vi.fn()} query="" onQueryChange={vi.fn()} onCopyFile={vi.fn()} />
    </PaneIdContext.Provider>
  )

  it('PDF 는 「PDF 파일 복사」, 그 밖의 문서는 형식과 상관없는 「파일 복사」', () => {
    const names = () => {
      fireEvent.click(screen.getByRole('button', { name: '도구 더 보기' }))
      return screen.getAllByRole('menuitem').map((item) => item.textContent)
    }
    const pdf = render(toolbar('pdf'))
    expect(names()).toEqual(['PDF 파일 복사'])
    pdf.unmount()
    render(toolbar('markdown'))
    expect(names()).toEqual(['파일 복사'])
  })
})

describe('PaneToolbar — 여백 필기', () => {
  it('PDF 는 「넣기 ▾」 안에서 켜고 끈다', () => {
    const onChange = vi.fn()
    render(<PaneToolbar kind="pdf" mode="text" onModeChange={vi.fn()} onInsertImages={vi.fn()} marginWriting onMarginWritingChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '넣기' }))
    const item = screen.getByRole('menuitemcheckbox', { name: '여백 필기' })
    expect(item.getAttribute('aria-checked')).toBe('true')
    expect(item.getAttribute('title')).toContain('앱 안에서만')
    fireEvent.click(item)
    expect(onChange).toHaveBeenCalledWith(false)
  })
  it('그림을 넣을 수 없는 문서(Markdown)는 단추로 바로 켜고 끈다(aria-pressed)', () => {
    const onChange = vi.fn()
    const view = render(<PaneToolbar kind="markdown" mode="text" onModeChange={vi.fn()} marginWriting={false} onMarginWritingChange={onChange} />)
    const button = screen.getByRole('button', { name: '여백 필기' })
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(button.getAttribute('title')).toContain('앱 안에서만')
    fireEvent.click(button)
    expect(onChange).toHaveBeenCalledWith(true)
    view.rerender(<PaneToolbar kind="markdown" mode="text" onModeChange={vi.fn()} marginWriting onMarginWritingChange={onChange} />)
    expect(screen.getByRole('button', { name: '여백 필기' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '여백 필기' }))
    expect(onChange).toHaveBeenLastCalledWith(false)
  })
  it('처리기를 주지 않으면(아직 지원하지 않는 문서) 단추가 없다', () => {
    render(<PaneToolbar kind="markdown" mode="text" onModeChange={vi.fn()} />)
    expect(screen.queryByRole('button', { name: '여백 필기' })).toBeNull()
  })
})

describe('useOverlayToolShortcuts — 한글 입력기', () => {
  it('한글 모드라 key 가 한글이어도 물리 키로 도구를 고른다', () => {
    const onMode = vi.fn()
    const Keys = () => { useOverlayToolShortcuts(true, onMode); return null }
    setOverlayTool('text')
    render(<Keys />)
    fireEvent.keyDown(window, { key: 'ㄷ', code: 'KeyE' })
    expect(getOverlayTool()).toBe('eraser')
    expect(onMode).toHaveBeenCalledWith('edit')
    setOverlayTool('text')
  })
})
