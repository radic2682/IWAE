import { isFlowVaultEntry, type VaultFileKind, type VaultIndexEntry, type VaultStorageKind } from './vaultIndex'
import { isFlowDocumentPath, shownDocumentName } from './documentFormat'
import { t } from '../i18n'

export interface VaultSearchMetadata {
  favorite?: boolean
  lastOpenedAt?: string | null
}

export interface VaultSearchRecord {
  id: string
  kind: VaultFileKind
  storage: VaultStorageKind
  path: string
  folder: string
  filename: string
  displayName: string
  extractedText: string
  pages: readonly VaultSearchPage[]
  missing: boolean
  favorite: boolean
  lastOpenedAt: string | null
  addedAt: string
}

export interface VaultSearchPage {
  readonly page: number
  readonly text: string
}

export interface VaultSearchHit {
  readonly record: VaultSearchRecord
  readonly page: number | null
  readonly snippet: string
  readonly query: string
  /** 쪽이 없는 글 문서(Markdown 등)의 본문에서 찾은 결과면 몇 군데인가 */
  readonly inText?: number
}

export interface VaultSearchOptions extends VaultSearchFilters {
  caseSensitive?: boolean
  wholeWord?: boolean
}

export interface VaultSearchFilters {
  kind?: VaultFileKind | readonly VaultFileKind[]
  /** true 면 글 문서(Markdown·텍스트·HTML·XML)만 */
  flow?: boolean
  folder?: string
  favorite?: boolean
  recent?: boolean
  missing?: boolean
  limit?: number
}

function normalize(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().trim()
}

function pathParts(path: string): string[] {
  return path.replaceAll('\\', '/').split('/').filter(Boolean)
}

interface BuiltRecord {
  readonly entry: VaultIndexEntry
  readonly text: string | undefined
  readonly pages: readonly VaultSearchPage[] | undefined
  readonly favorite: boolean
  readonly lastOpenedAt: string | null
  readonly record: VaultSearchRecord
}

function makeRecord(
  entry: VaultIndexEntry,
  text: string | undefined,
  pages: readonly VaultSearchPage[] | undefined,
  favorite: boolean,
  lastOpenedAt: string | null,
): VaultSearchRecord {
  const parts = pathParts(entry.path)
  const record: VaultSearchRecord = {
    id: entry.id,
    kind: entry.kind,
    storage: entry.storage,
    path: entry.path,
    folder: parts.slice(0, -1).join('/'),
    filename: parts.at(-1) ?? entry.path,
    displayName: shownDocumentName(entry.path, entry.displayName),
    extractedText: text ?? '',
    pages: pages ?? [],
    missing: entry.missing,
    favorite,
    lastOpenedAt,
    addedAt: entry.addedAt,
  }
  if (text === undefined && pages !== undefined && pages.length > 0) {
    // 쪽 글을 이어 붙인 본문은 쓸 때 만든다(쪽 글과 같은 내용을 한 벌 더 들고 있지 않게)
    Object.defineProperty(record, 'extractedText', {
      enumerable: true,
      configurable: true,
      get() {
        const joined = pages.map((page) => page.text).join('\n\n')
        Object.defineProperty(record, 'extractedText', { value: joined, enumerable: true, writable: true, configurable: true })
        return joined
      },
      set(value: string) {
        Object.defineProperty(record, 'extractedText', { value, enumerable: true, writable: true, configurable: true })
      },
    })
  }
  return record
}

/**
 * 검색 레코드를 만든다. 지난번과 입력(항목·본문·쪽 글·즐겨찾기·마지막으로 연 때)이 같은 레코드는 그대로 다시 쓴다 —
 * 쪽 글이 1초마다 들어오는 색인 중에도 바뀐 문서만 새로 만든다.
 */
export function createSearchRecordBuilder() {
  let previous = new Map<string, BuiltRecord>()
  return (
    index: readonly VaultIndexEntry[],
    extractedText: Readonly<Record<string, string>>,
    metadata: Readonly<Record<string, VaultSearchMetadata>> = {},
    pages: Readonly<Record<string, readonly VaultSearchPage[]>> = {},
  ): VaultSearchRecord[] => {
    const next = new Map<string, BuiltRecord>()
    const records = index.map((entry) => {
      const text = extractedText[entry.id]
      const entryPages = pages[entry.id]
      const favorite = metadata[entry.id]?.favorite ?? false
      const lastOpenedAt = metadata[entry.id]?.lastOpenedAt ?? null
      const before = previous.get(entry.id)
      const reuse = before !== undefined && before.entry === entry && before.text === text
        && before.pages === entryPages && before.favorite === favorite && before.lastOpenedAt === lastOpenedAt
      const record = reuse ? before.record : makeRecord(entry, text, entryPages, favorite, lastOpenedAt)
      next.set(entry.id, reuse ? before : { entry, text, pages: entryPages, favorite, lastOpenedAt, record })
      return record
    })
    previous = next
    return records
  }
}

export function buildSearchRecords(
  index: readonly VaultIndexEntry[],
  extractedText: Readonly<Record<string, string>>,
  metadata: Readonly<Record<string, VaultSearchMetadata>> = {},
  pages: Readonly<Record<string, readonly VaultSearchPage[]>> = {},
): VaultSearchRecord[] {
  return createSearchRecordBuilder()(index, extractedText, metadata, pages)
}

/** 검색어 하나를 한 번만 다듬어 만든 찾개. find 는 NFKC 로 바꾼 글 기준의 일치 위치(없으면 -1) */
export interface CompiledNeedle {
  readonly needle: string
  find(value: string): number
  /** 쪽 글: 정규화한 글을 쪽 객체별로 기억해 두고 쓴다 */
  findInPage(page: VaultSearchPage): number
  normalizedPage(page: VaultSearchPage): string
}

const normalizedPages = new WeakMap<VaultSearchPage, string>()

function normalizedPageText(page: VaultSearchPage): string {
  let value = normalizedPages.get(page)
  if (value === undefined) {
    // 이미 정규화된 글은 같은 문자열이 돌아오므로 메모리를 더 쓰지 않는다
    value = page.text.normalize('NFKC')
    normalizedPages.set(page, value)
  }
  return value
}

export function compileNeedle(query: string, caseSensitive: boolean, wholeWord: boolean): CompiledNeedle {
  const needle = query.normalize('NFKC')
  if (needle === '') {
    return { needle, find: () => 0, findInPage: () => 0, normalizedPage: normalizedPageText }
  }
  // 일치 위치는 NFKC 로 바꾼 글 기준이다(snippet 도 그 글에서 자른다). 소문자 변환은 길이를 바꿀 수 있어 iu 플래그를 쓴다
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const pattern = wholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped
  const regex = new RegExp(pattern, caseSensitive ? 'u' : 'iu')
  // 대소문자를 구분하면 검색어가 글에 그대로 들어 있어야 한다: 싼 includes 로 먼저 거른다(짝 없는 서로게이트가 있으면 건너뛴다)
  const prefilter = caseSensitive && !/[\ud800-\udfff]/u.test(needle)
  const search = (source: string) => (prefilter && !source.includes(needle) ? -1 : source.search(regex))
  return {
    needle,
    find: (value) => search(value.normalize('NFKC')),
    findInPage: (page) => search(normalizedPageText(page)),
    normalizedPage: normalizedPageText,
  }
}

function snippetAround(text: string, matchIndex: number, queryLength: number): string {
  const start = Math.max(0, matchIndex - 54)
  const end = Math.min(text.length, matchIndex + Math.max(queryLength, 1) + 76)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/gu, ' ').trim()}${end < text.length ? '…' : ''}`
}

function metadataScore(record: VaultSearchRecord, needle: CompiledNeedle): number | null {
  const fields: readonly [string, number][] = [
    [record.displayName, 5],
    [record.filename.replace(/\.[^.]+$/u, ''), 15],
    [record.folder, 30],
    [record.kind, 30],
  ]
  for (const [value, score] of fields) {
    if (needle.find(value) >= 0) return score
  }
  return null
}

const byNameCache = new WeakMap<readonly VaultSearchRecord[], VaultSearchRecord[]>()

/** 표시 이름순(같으면 원래 차례). 같은 레코드 목록이면 한 번만 정렬한다 */
function recordsByName(records: readonly VaultSearchRecord[]): readonly VaultSearchRecord[] {
  let sorted = byNameCache.get(records)
  if (sorted === undefined) {
    sorted = [...records].sort((left, right) => left.displayName.localeCompare(right.displayName))
    byNameCache.set(records, sorted)
  }
  return sorted
}

export function searchVaultPages(
  records: readonly VaultSearchRecord[],
  query: string,
  options: VaultSearchOptions = {},
): VaultSearchHit[] {
  const normalizedQuery = query.normalize('NFKC').trim()
  if (normalizedQuery === '') {
    return searchVault(records.filter((record) => matchesFilters(record, options)), '', options).map((record) => ({
      record,
      page: null,
      snippet: record.folder || t('Vault 루트'),
      query,
    }))
  }

  const needle = compileNeedle(normalizedQuery, options.caseSensitive ?? false, options.wholeWord ?? false)
  const limit = options.limit ?? 40
  // 결과는 (점수, 이름, 쪽) 순이고 앞에서 limit 개만 쓴다. 이름순으로 훑다가 쪽 일치가 limit 개 찼으면,
  // 뒤 문서는 「이름·본문 어디에도 일치가 없는 것」은 건너뛰고 「이름에 일치하지만 쪽에는 없는 것」(점수가 더 앞선다)만 따로 찾는다
  const earlyStop = Number.isInteger(limit) && limit > 0
  const ordered = (earlyStop ? recordsByName(records) : records).filter((record) => matchesFilters(record, options))

  type ScoredHit = VaultSearchHit & { readonly score: number }
  const metadataHits: ScoredHit[] = []
  const pageHits: ScoredHit[] = []
  let fullAtName: string | null = null
  for (const record of ordered) {
    const matchedMetadataScore = metadataScore(record, needle)
    if (fullAtName !== null && record.displayName.localeCompare(fullAtName) !== 0) {
      if (matchedMetadataScore !== null && !record.pages.some((page) => needle.findInPage(page) >= 0)) {
        metadataHits.push({ record, page: null, snippet: record.folder || t('Vault 루트'), query, score: matchedMetadataScore })
      }
      continue
    }
    let found = false
    for (const page of record.pages) {
      const matchIndex = needle.findInPage(page)
      if (matchIndex < 0) continue
      found = true
      pageHits.push({
        record,
        page: page.page,
        snippet: snippetAround(needle.normalizedPage(page), matchIndex, normalizedQuery.length),
        query,
        score: 40,
      })
    }
    if (!found && matchedMetadataScore !== null) {
      metadataHits.push({ record, page: null, snippet: record.folder || t('Vault 루트'), query, score: matchedMetadataScore })
    }
    if (earlyStop && fullAtName === null && pageHits.length >= limit) fullAtName = record.displayName
  }

  return [...metadataHits, ...pageHits]
    .sort((left, right) => left.score - right.score
      || left.record.displayName.localeCompare(right.record.displayName)
      || (left.page ?? -1) - (right.page ?? -1))
    .slice(0, limit)
    .map(({ score: _score, ...hit }) => hit)
}

const flowPages = new WeakMap<VaultSearchRecord, VaultSearchPage>()

/** 쪽이 없는 글 문서의 본문에서 찾는다. 문서마다 결과 하나(처음 찾은 자리와 개수) */
export function searchFlowTexts(records: readonly VaultSearchRecord[], query: string, limit: number): VaultSearchHit[] {
  const normalizedQuery = query.normalize('NFKC').trim()
  if (normalizedQuery === '') return []
  const needle = compileNeedle(normalizedQuery, false, false)
  const hits: VaultSearchHit[] = []
  for (const record of recordsByName(records)) {
    if (hits.length >= limit) break
    if (record.missing || !isFlowVaultEntry(record) || record.extractedText === '') continue
    // 정규화한 글을 문서마다 한 번만 만들도록 쪽 하나처럼 다룬다
    let page = flowPages.get(record)
    if (page === undefined) flowPages.set(record, page = { page: 0, text: record.extractedText })
    const at = needle.findInPage(page)
    if (at < 0) continue
    const text = needle.normalizedPage(page)
    const all = new RegExp(normalizedQuery.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'giu')
    hits.push({
      record,
      page: null,
      // 제목(#)과 굵게(**)·코드(`) 표시는 읽는 데 방해만 된다
      snippet: snippetAround(text, at, normalizedQuery.length).replace(/(^|…|\s)#{1,6}(?=\s)/gu, '$1').replace(/\*\*|`/gu, '').replace(/\s+/gu, ' ').trim(),
      query,
      inText: text.match(all)?.length ?? 1,
    })
  }
  return hits
}

function matchScore(record: VaultSearchRecord, query: string): number | null {
  if (query === '') return 100
  const displayName = normalize(record.displayName)
  const filename = normalize(record.filename.replace(/\.[^.]+$/u, ''))
  if (displayName === query) return 0
  if (displayName.startsWith(query)) return 5
  if (displayName.includes(query)) return 10
  if (filename === query) return 15
  if (filename.includes(query)) return 20
  if (normalize(record.folder).includes(query) || normalize(record.kind).includes(query)) return 30
  if (normalize(record.extractedText).includes(query)) return 40
  return null
}

function matchesFilters(record: VaultSearchRecord, filters: VaultSearchFilters): boolean {
  const kinds = filters.kind === undefined
    ? null
    : Array.isArray(filters.kind) ? filters.kind : [filters.kind]
  // 텍스트·HTML·XML 은 색인 종류가 'other' 이지만 문서다: 「기타」 필터에 섞이지 않고 flow 필터로 찾는다
  const flowOther = record.kind === 'other' && isFlowDocumentPath(record.path)
  if (kinds !== null && (flowOther || !kinds.includes(record.kind))) return false
  if (filters.flow === true && record.kind !== 'markdown' && !flowOther) return false
  if (filters.folder !== undefined && normalize(record.folder) !== normalize(filters.folder)) return false
  if (filters.favorite !== undefined && record.favorite !== filters.favorite) return false
  if (filters.recent === true && record.lastOpenedAt === null) return false
  if (filters.missing !== undefined && record.missing !== filters.missing) return false
  return true
}

export function searchVault(
  records: readonly VaultSearchRecord[],
  query: string,
  filters: VaultSearchFilters = {},
): VaultSearchRecord[] {
  const normalizedQuery = normalize(query)
  return records
    .flatMap((record) => {
      if (!matchesFilters(record, filters)) return []
      const score = matchScore(record, normalizedQuery)
      return score === null ? [] : [{ record, score }]
    })
    .sort((left, right) => left.score - right.score
      || (filters.recent === true
        ? (right.record.lastOpenedAt ?? '').localeCompare(left.record.lastOpenedAt ?? '')
        : 0)
      || Number(right.record.favorite) - Number(left.record.favorite)
      || right.record.addedAt.localeCompare(left.record.addedAt)
      || left.record.displayName.localeCompare(right.record.displayName))
    .slice(0, filters.limit ?? 20)
    .map(({ record }) => record)
}

export function serializeSearchRecords(records: readonly VaultSearchRecord[]): string {
  return `${JSON.stringify({ version: 1, records }, null, 2)}\n`
}

export function parseSearchRecords(serialized: string): VaultSearchRecord[] {
  const value: unknown = JSON.parse(serialized)
  if (typeof value !== 'object' || value === null || !('version' in value) || value.version !== 1
    || !('records' in value) || !Array.isArray(value.records)) {
    throw new Error(t('Vault 검색 인덱스 형식이 올바르지 않습니다.'))
  }
  return value.records.map((candidate) => {
    if (typeof candidate !== 'object' || candidate === null) {
      throw new Error(t('Vault 검색 레코드 형식이 올바르지 않습니다.'))
    }
    const record = candidate as Omit<VaultSearchRecord, 'pages'> & { pages?: readonly VaultSearchPage[] }
    return { ...record, pages: Array.isArray(record.pages) ? record.pages : [] }
  })
}
