import { useEffect, useRef } from 'react'

/** Ctrl+F 가 문서 검색 칸에 넘기는 요청의 이벤트 이름(예전 이름 그대로) */
export const DOCUMENT_SEARCH_EVENT = 'iwae:pdf-search'

interface SearchRequest { readonly query: string; readonly at: number; readonly nonce: number }

let latest: SearchRequest | null = null
let handledNonce = 0
let counter = 0

/**
 * 검색 칸으로 가는 요청. 이벤트를 보내면서 요청도 잠깐 들고 있는다 —
 * 왼쪽 바가 접혀 있었거나 다른 보기였으면 검색 패널이 요청보다 늦게 떠서 이벤트를 놓치기 때문이다.
 */
export function requestDocumentSearch(query: string): void {
  counter += 1
  latest = { query, at: Date.now(), nonce: counter }
  window.dispatchEvent(new CustomEvent(DOCUMENT_SEARCH_EVENT, { detail: { query, nonce: counter } }))
}

/** 패널이 뜨기 전에 온(아직 아무도 받지 않은) 최근 요청을 한 번만 꺼낸다 */
export function takeRecentSearchRequest(maxAgeMs = 1500): { readonly query: string } | null {
  if (latest === null || latest.nonce === handledNonce || Date.now() - latest.at > maxAgeMs) return null
  handledNonce = latest.nonce
  return { query: latest.query }
}

/**
 * 검색 요청을 받는다: 떠 있는 동안의 이벤트와, 뜨기 전에 온 최근 요청 둘 다.
 * enabled 가 거짓이면(양쪽 패널 중 단축키를 받을 쪽이 아니면) 받지 않는다
 */
export function useDocumentSearchRequests(enabled: boolean, onRequest: (query: string) => void): void {
  const handlerRef = useRef(onRequest)
  handlerRef.current = onRequest
  useEffect(() => {
    if (!enabled) return
    const pending = takeRecentSearchRequest()
    if (pending !== null) handlerRef.current(pending.query)
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ query?: string; nonce?: number } | undefined>).detail
      if (typeof detail?.nonce === 'number') handledNonce = Math.max(handledNonce, detail.nonce)
      handlerRef.current(detail?.query ?? '')
    }
    window.addEventListener(DOCUMENT_SEARCH_EVENT, listener)
    return () => window.removeEventListener(DOCUMENT_SEARCH_EVENT, listener)
  }, [enabled])
}
