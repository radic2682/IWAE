// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownSearchPanel } from './MarkdownSearchPanel'
import { requestDocumentSearch, takeRecentSearchRequest } from './searchRequest'

afterEach(() => { vi.useRealTimers() })

describe('문서 검색 요청', () => {
  it('받는 곳이 없어도 최근 요청을 한 번만 꺼낼 수 있다', () => {
    requestDocumentSearch('needle')
    expect(takeRecentSearchRequest()).toEqual({ query: 'needle' })
    expect(takeRecentSearchRequest()).toBeNull()
  })

  it('오래된 요청은 꺼내지 않는다', () => {
    vi.useFakeTimers()
    requestDocumentSearch('old')
    vi.advanceTimersByTime(2000)
    expect(takeRecentSearchRequest()).toBeNull()
  })

  it('Markdown 검색 패널: 떠 있을 때 온 요청은 검색어를 채우고 검색 칸에 초점을 준다', async () => {
    const onQueryChange = vi.fn()
    render(<MarkdownSearchPanel query="" onQueryChange={onQueryChange} hits={[]} activeIndex={-1} onSelect={vi.fn()} />)
    act(() => { requestDocumentSearch('단어') })
    expect(onQueryChange).toHaveBeenCalledWith('단어')
    const field = screen.getByRole('textbox', { name: 'Markdown 검색어' })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)) })
    expect(document.activeElement).toBe(field)
  })

  it('Markdown 검색 패널: 뜨기 전에 온 요청도 받는다', () => {
    const onQueryChange = vi.fn()
    requestDocumentSearch('늦게 뜸')
    render(<MarkdownSearchPanel query="" onQueryChange={onQueryChange} hits={[]} activeIndex={-1} onSelect={vi.fn()} />)
    expect(onQueryChange).toHaveBeenCalledWith('늦게 뜸')
    fireEvent(window, new Event('iwae:pdf-search'))
  })
})
