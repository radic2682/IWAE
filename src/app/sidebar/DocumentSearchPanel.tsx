import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MagnifyingGlass, X } from '@phosphor-icons/react'
import { searchFlowTexts, searchVaultPages, type VaultSearchHit, type VaultSearchRecord } from '../../core/vaultSearch'
import { pick, t } from '../../i18n'
import '../../ui/document-search.css'

/**
 * 문서 검색 화면의 상태. 화면을 닫았다 열어도 질의가 남도록 App 이 갖는다.
 * 검색은 앱이 이미 읽어 둔 PDF 쪽 글과 Markdown 같은 글 문서의 본문에서 한다.
 */
export function useDocumentSearch() {
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')

  const run = useCallback((text: string) => {
    // 빈 검색어(공백만)는 이전 결과를 남기지 않고 비운다
    setSubmitted(text.trim())
  }, [])

  return { query, setQuery, submitted, run }
}

export type DocumentSearchState = ReturnType<typeof useDocumentSearch>

/** 질의 낱말을 굵게 */
function highlightTerms(text: string, terms: readonly string[]): ReactNode {
  const words = terms.map((term) => term.trim()).filter((term) => term.length >= 2)
  if (words.length === 0) return text
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).sort((a, b) => b.length - a.length)
  const pattern = new RegExp(`(${escaped.join('|')})`, 'giu')
  return text.split(pattern).map((part, index) => index % 2 === 1 ? <mark key={index}>{part}</mark> : part)
}

const MAX_HITS = 300

/** PDF 는 쪽마다, 글 문서는 문서마다 결과 하나. 문서 이름순 */
function findHits(records: readonly VaultSearchRecord[], query: string): readonly VaultSearchHit[] {
  if (query === '') return []
  const pages = searchVaultPages(records, query, { kind: 'pdf', limit: MAX_HITS }).filter((hit) => hit.page !== null)
  return [...pages, ...searchFlowTexts(records, query, MAX_HITS)]
    .sort((left, right) => left.record.displayName.localeCompare(right.record.displayName))
    .slice(0, MAX_HITS)
}

interface DocumentSearchPanelProps {
  state: DocumentSearchState
  /** 찾을 본문 글자(앱이 추출해 둔 것) */
  records: readonly VaultSearchRecord[]
  /** 본문 추출이 어디까지 됐나 */
  indexProgress?: { indexed: number; total: number }
  /** 결과를 고르면 그 자리를 연다 */
  onOpenHit: (hit: VaultSearchHit) => void
}

/**
 * 문서 검색 화면의 왼쪽 패널. 검색창과 결과 카드. 카드를 누르면 오른쪽 패널에
 * 그 문서가 찾은 자리로 열리고 그 자리가 칠해진다.
 */
export function DocumentSearchPanel({ state, records, indexProgress, onOpenHit }: DocumentSearchPanelProps) {
  const hits = useMemo(() => findHits(records, state.submitted), [records, state.submitted])
  const [selected, setSelected] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // 질의가 바뀌면 고른 카드를 푼다
  useEffect(() => {
    setSelected(null)
  }, [state.submitted])

  // 치는 대로 찾는다(잠깐 멈추면)
  const { query, submitted, run } = state
  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === submitted) return
    if (trimmed === '') {
      run('')
      return
    }
    const timer = window.setTimeout(() => run(trimmed), 450)
    return () => window.clearTimeout(timer)
  }, [query, run, submitted])

  const open = (index: number) => {
    const hit = hits[index]
    if (hit === undefined) return
    setSelected(index)
    onOpenHit(hit)
  }

  useEffect(() => {
    if (selected === null) return
    listRef.current?.querySelector<HTMLElement>(`[data-hit-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const moveSelection = (delta: number) => {
    if (hits.length === 0) return
    open(Math.max(0, Math.min(hits.length - 1, selected === null ? 0 : selected + delta)))
  }

  return (
    <div
      className="doc-search pdf-search-docked"
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          moveSelection(event.key === 'ArrowDown' ? 1 : -1)
        } else if (event.key === '/') {
          event.preventDefault()
          inputRef.current?.focus()
        }
      }}
    >
      <div className="doc-search-head">
        <form
          className="pdf-search-field doc-search-bar"
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            run(query)
          }}
        >
          <MagnifyingGlass size={15} aria-hidden="true" className="doc-search-icon" />
          <input
            ref={inputRef}
            type="text"
            aria-label={t('문서 검색어')}
            placeholder={t('모든 문서에서 검색')}
            value={query}
            spellCheck={false}
            onChange={(event) => state.setQuery(event.target.value)}
            onKeyDown={(event) => {
              // Esc 는 검색어를 지운다
              if (event.key === 'Escape' && query !== '') {
                event.preventDefault()
                event.stopPropagation()
                state.setQuery('')
              }
            }}
          />
          {query !== '' ? (
            <button
              type="button"
              className="pdf-search-clear doc-search-clear"
              aria-label={t('검색어 지우기')}
              onClick={() => {
                state.setQuery('')
                inputRef.current?.focus()
              }}
            >
              <X size={11} weight="bold" aria-hidden="true" />
            </button>
          ) : null}
        </form>
      </div>

      <div className="doc-search-status" role="status" aria-live="polite">
        <span>
          {submitted === '' ? t('모든 문서의 본문에서 찾습니다') : t('“{query}” {count}건', { query: submitted, count: hits.length })}
        </span>
        {indexProgress !== undefined && indexProgress.indexed < indexProgress.total
          ? <span>{t('PDF 읽는 중 {indexed}/{total}', { indexed: indexProgress.indexed, total: indexProgress.total })}</span> : null}
      </div>

      <div className="doc-results" ref={listRef} role="listbox" aria-label={t('문서 검색 결과')}>
        {hits.map((hit, index) => (
          <button
            key={`${hit.record.id}:${hit.page}:${index}`}
            type="button"
            role="option"
            aria-selected={selected === index}
            data-hit-index={index}
            className={`doc-card${selected === index ? ' doc-card-selected' : ''}`}
            onClick={() => open(index)}
          >
            <span className="doc-card-head">
              <span className="doc-card-doc">{hit.record.displayName}</span>
              <span className="doc-card-page">{hit.inText === undefined ? `p.${(hit.page ?? 0) + 1}` : t('{count}곳', { count: hit.inText })}</span>
            </span>
            <span className="doc-card-text">{highlightTerms(hit.snippet, [hit.query])}</span>
          </button>
        ))}
        {submitted !== '' && hits.length === 0 ? <p className="doc-results-empty">{t('결과가 없습니다')}</p> : null}
        {submitted === '' ? (
          <div className="doc-results-help">
            <p>{pick({
              ko: <>결과를 누르면 문서가 그 자리로 열립니다. <kbd>↑</kbd> <kbd>↓</kbd>로 결과를 이동하고 <kbd>/</kbd>로 검색창으로 돌아갑니다.</>,
              en: <>Click a result to open the document at that place. Use <kbd>↑</kbd> <kbd>↓</kbd> to move between results and <kbd>/</kbd> to jump to the search box.</>,
            })}</p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/**
 * 왼쪽 바 검색 보기 맨 위의 범위 전환: 지금 PDF 만 / Vault 의 모든 문서.
 * 다른 왼쪽 바 보기의 머리 줄(문서·목차·미리보기 …)과 같은 높이·밑선을 쓴다.
 */
export function SearchScopeSwitch({ scope, onChange }: { readonly scope: 'pdf' | 'vault'; readonly onChange: (scope: 'pdf' | 'vault') => void }) {
  const options = [
    { id: 'pdf', label: t('이 문서') },
    { id: 'vault', label: t('모든 문서') },
  ] as const
  return (
    <div className="side-panel-head side-search-scope">
      <div className="side-search-scope-seg" role="radiogroup" aria-label={t('검색 범위')}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={scope === option.id}
          className={`side-search-scope-option${scope === option.id ? ' side-search-scope-option-on' : ''}`}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
      </div>
    </div>
  )
}
