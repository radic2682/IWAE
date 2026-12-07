import type { PdfSearchMatch } from '../../core/pdfSearch'

/**
 * 끝까지 찾은 PDF 검색 결과 캐시(최근에 쓴 것부터 남기는 LRU).
 * bridge/pdf.ts 가 문서가 바뀔 때 비울 수 있게 usePdfSearch 와 따로 둔다(서로 불러 생기는 순환을 피한다).
 */
export const SEARCH_CACHE_MAX = 20

interface Entry {
  readonly docId: string
  readonly matches: readonly PdfSearchMatch[]
}

const entries = new Map<string, Entry>()
/** 문서마다 캐시를 비운 횟수. 찾는 도중 문서가 바뀌었는지 가르는 데 쓴다 */
const generations = new Map<string, number>()

export function searchCacheGeneration(docId: string): number {
  return generations.get(docId) ?? 0
}

export function getCompletedSearch(key: string): readonly PdfSearchMatch[] | undefined {
  const entry = entries.get(key)
  if (entry === undefined) return undefined
  // 최근에 쓴 것을 뒤로
  entries.delete(key)
  entries.set(key, entry)
  return entry.matches
}

/** `generation` 이 시작할 때와 다르면(찾는 사이 문서가 바뀜) 저장하지 않는다 */
export function putCompletedSearch(key: string, docId: string, matches: readonly PdfSearchMatch[], generation: number): void {
  if (generation !== searchCacheGeneration(docId)) return
  entries.delete(key)
  entries.set(key, { docId, matches })
  while (entries.size > SEARCH_CACHE_MAX) {
    const oldest = entries.keys().next().value
    if (oldest === undefined) break
    entries.delete(oldest)
  }
}

/** 문서의 검색 결과 캐시를 버린다(쪽을 고치거나 원본이 바뀐 뒤) */
export function forgetSearchCache(docId: string): void {
  generations.set(docId, searchCacheGeneration(docId) + 1)
  for (const [key, entry] of [...entries]) if (entry.docId === docId) entries.delete(key)
}
