import { useRef } from 'react'
import { pick, t } from '../../i18n'
import { useDocumentSearchRequests } from './searchRequest'
import { CaretDown, CaretUp, MagnifyingGlass, X } from '@phosphor-icons/react'

export interface MarkdownSearchHit {
  readonly index: number
  readonly before: string
  readonly quote: string
  readonly after: string
}

/** 글에서 검색어가 시작하는 자리들. 대소문자는 가리지 않는다(본문 표시와 같은 규칙) */
export function searchPositions(text: string, rawQuery: string): number[] {
  const needle = rawQuery.trim().toLocaleLowerCase()
  if (needle === '') return []
  const haystack = text.toLocaleLowerCase()
  const positions: number[] = []
  for (let at = haystack.indexOf(needle); at >= 0 && positions.length < 2000; at = haystack.indexOf(needle, at + needle.length)) positions.push(at)
  return positions
}

/** 찾은 자리마다 목록에 보일 앞뒤 글 */
export function hitsAt(text: string, positions: readonly number[], length: number, context = 40): MarkdownSearchHit[] {
  return positions.map((at, index) => ({
    index,
    before: text.slice(Math.max(at - context, 0), at).replace(/\s+/gu, ' '),
    quote: text.slice(at, at + length),
    after: text.slice(at + length, at + length + context).replace(/\s+/gu, ' '),
  }))
}

/** 글(렌더된 본문 글자)에서 검색어 자리들 */
export function markdownSearchHits(text: string, rawQuery: string, context = 40): MarkdownSearchHit[] {
  return hitsAt(text, searchPositions(text, rawQuery), rawQuery.trim().length, context)
}

/**
 * 왼쪽 바 「검색」 보기의 Markdown 판: 검색 칸 · 결과 수 · 앞뒤 단추 · 결과 목록(앞뒤 글과 함께).
 * 누르거나 앞뒤로 옮기면 본문의 그 자리로 간다.
 */
export function MarkdownSearchPanel({ query, onQueryChange, hits, activeIndex, onSelect, autoFocus = true }: {
  readonly query: string
  readonly onQueryChange: (query: string) => void
  /** 본문에 칠한 검색 자리(차례대로) */
  readonly hits: readonly MarkdownSearchHit[]
  readonly activeIndex: number
  readonly onSelect: (index: number) => void
  /** 뜨자마자 검색 칸에 초점을 줄지 */
  readonly autoFocus?: boolean
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  // Ctrl+F: 고른 글자가 오면 검색어로 넣고, 검색 칸에 초점을 주어 글자를 모두 골라 둔다
  useDocumentSearchRequests(true, (picked) => {
    if (picked !== '') onQueryChange(picked)
    window.setTimeout(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    }, 0)
  })
  const step = (direction: 1 | -1) => {
    if (hits.length === 0) return
    onSelect(((activeIndex < 0 ? (direction > 0 ? -1 : 0) : activeIndex) + direction + hits.length) % hits.length)
  }
  return (
    <section className="pdf-search-panel markdown-search-panel" aria-label={t('Markdown 검색')}>
      <div className="markdown-search-row">
        <MagnifyingGlass size={14} aria-hidden="true" />
        <input
          ref={inputRef}
          aria-label={t('Markdown 검색어')}
          placeholder={t('이 문서에서 찾기')}
          value={query}
          autoFocus={autoFocus}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              step(event.shiftKey ? -1 : 1)
            }
          }}
        />
        {query === '' ? null : <button type="button" className="markdown-search-icon" aria-label={t('검색어 지우기')} title={pick({ ko: '지우기', en: 'Clear' })} onClick={() => onQueryChange('')}><X size={12} aria-hidden="true" /></button>}
      </div>
      {query.trim() === '' ? null : (
        <div className="markdown-search-status">
          <span>{hits.length === 0 ? t('결과 없음') : `${activeIndex < 0 ? 0 : activeIndex + 1} / ${hits.length}`}</span>
          <button type="button" className="markdown-search-icon" aria-label={t('이전 결과')} title={t('이전 (Shift+Enter)')} onClick={() => step(-1)}><CaretUp size={13} aria-hidden="true" /></button>
          <button type="button" className="markdown-search-icon" aria-label={t('다음 결과')} title={t('다음 (Enter)')} onClick={() => step(1)}><CaretDown size={13} aria-hidden="true" /></button>
        </div>
      )}
      <ol className="markdown-search-results">
        {hits.slice(0, 400).map((hit) => (
          <li key={hit.index}>
            <button type="button" className={`markdown-search-result${hit.index === activeIndex ? ' markdown-search-result-active' : ''}`} onClick={() => onSelect(hit.index)}>
              <span>…{hit.before}</span><mark>{hit.quote}</mark><span>{hit.after}…</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
