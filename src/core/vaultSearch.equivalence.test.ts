import { describe, expect, it } from 'vitest'
import {
  buildSearchRecords,
  compileNeedle,
  createSearchRecordBuilder,
  searchVaultPages,
  type VaultSearchHit,
  type VaultSearchOptions,
  type VaultSearchRecord,
} from './vaultSearch'
import type { VaultIndexEntry } from './vaultIndex'

// 예전 구현(쪽마다 정규화·RegExp 를 새로 만들고, 모두 훑은 뒤 자르는 방식). 새 구현과 결과가 같은지 견주는 기준이다
function referenceSearchText(value: string, query: string, caseSensitive: boolean, wholeWord: boolean): number {
  const source = value.normalize('NFKC')
  const needle = query.normalize('NFKC')
  if (needle === '') return 0
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const pattern = wholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped
  return source.search(new RegExp(pattern, caseSensitive ? 'u' : 'iu'))
}

function referenceSnippet(text: string, matchIndex: number, queryLength: number): string {
  const start = Math.max(0, matchIndex - 54)
  const end = Math.min(text.length, matchIndex + Math.max(queryLength, 1) + 76)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/gu, ' ').trim()}${end < text.length ? '…' : ''}`
}

function referenceSearch(records: readonly VaultSearchRecord[], query: string, options: VaultSearchOptions): VaultSearchHit[] {
  const q = query.normalize('NFKC').trim()
  const cs = options.caseSensitive ?? false
  const ww = options.wholeWord ?? false
  type Scored = VaultSearchHit & { score: number }
  const hits = records.flatMap<Scored>((record) => {
    const fields: [string, number][] = [
      [record.displayName, 5], [record.filename.replace(/\.[^.]+$/u, ''), 15], [record.folder, 30], [record.kind, 30],
    ]
    const meta = fields.find(([value]) => referenceSearchText(value, q, cs, ww) >= 0)?.[1] ?? null
    const pageHits = record.pages.flatMap((page) => {
      const at = referenceSearchText(page.text, q, cs, ww)
      return at < 0 ? [] : [{ record, page: page.page, snippet: referenceSnippet(page.text.normalize('NFKC'), at, q.length), query, score: 40 }]
    })
    if (pageHits.length > 0) return pageHits
    return meta === null ? [] : [{ record, page: null, snippet: record.folder || 'Vault 루트', query, score: meta }]
  })
  return hits
    .sort((a, b) => a.score - b.score || a.record.displayName.localeCompare(b.record.displayName) || (a.page ?? -1) - (b.page ?? -1))
    .slice(0, options.limit ?? 40)
    .map(({ score: _score, ...hit }) => hit)
}

function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

const WORDS = ['http', 'HTTP', 'Ｈttp', 'protocol', 'Protocol', 'ﬁle', 'file', 'cache', '한글', '검색', 'İstanbul', 'straße', 'K', 'ſ', 'a.b', 'x+y', 'note_1', '𝒜bc']
const NAMES = ['Alpha', 'alpha', 'Beta', 'beta', 'http spec', 'Notes', 'ÅM', 'Ångström', 'gamma', 'Gamma']

function fixtureRecords(random: () => number, count: number): VaultSearchRecord[] {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
  const entries: VaultIndexEntry[] = []
  const pages: Record<string, { page: number; text: string }[]> = {}
  for (let i = 0; i < count; i += 1) {
    const id = `d${i}`
    const folder = pick(['', 'Specs', 'Notes/sub', 'HTTP'])
    const name = pick(NAMES)
    entries.push({
      id, kind: pick(['pdf', 'markdown', 'image'] as const), storage: 'vault',
      path: `${folder === '' ? '' : `${folder}/`}${name}${i % 3}.pdf`, displayName: name,
      contentHash: null, size: 1, modifiedAt: null, addedAt: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z`, missing: false,
    })
    pages[id] = Array.from({ length: Math.floor(random() * 6) }, (_, p) => ({
      page: p,
      text: Array.from({ length: 4 + Math.floor(random() * 30) }, () => pick(WORDS)).join(' '),
    }))
  }
  return buildSearchRecords(entries, {}, {}, pages)
}

describe('vault search: 새 구현은 예전과 같은 결과를 낸다', () => {
  it('여러 검색어·옵션·limit 조합에서 결과가 같다', () => {
    const random = seeded(7)
    const records = fixtureRecords(random, 120)
    const queries = ['http', 'HTTP', 'ｈｔｔｐ', 'file', 'ﬁle', 'cache', '한글', 'k', 'K', 's', 'straße', 'a.b', 'x+y', 'note_1', 'alpha', 'Gamma', 'spec', 'specs', 'notes', 'pdf', '  protocol  ', '𝒜bc', 'zzz']
    const limits = [undefined, 1, 2, 5, 12, 40, 500, 0, -1]
    for (const query of queries) for (const limit of limits) for (const caseSensitive of [false, true]) for (const wholeWord of [false, true]) {
      const options = { caseSensitive, wholeWord, ...(limit === undefined ? {} : { limit }) }
      const expected = referenceSearch(records.filter((record) => true), query, options)
      expect(searchVaultPages(records, query, options), `${query} ${JSON.stringify(options)}`).toEqual(expected)
    }
  })

  it('이름이 같은 문서가 limit 경계에 걸쳐도 결과가 같다', () => {
    const entries: VaultIndexEntry[] = ['a', 'b', 'c', 'd'].map((id, i) => ({
      id, kind: 'pdf', storage: 'vault', path: `same${i}.pdf`, displayName: 'Same',
      contentHash: null, size: 1, modifiedAt: null, addedAt: '2026-01-01T00:00:00.000Z', missing: false,
    }))
    const records = buildSearchRecords(entries, {}, {}, {
      a: [{ page: 5, text: 'needle' }, { page: 6, text: 'needle' }],
      b: [{ page: 1, text: 'needle' }],
      c: [{ page: 2, text: 'needle' }],
      d: [],
    })
    for (const limit of [1, 2, 3, 4, 5]) {
      expect(searchVaultPages(records, 'needle', { limit })).toEqual(referenceSearch(records, 'needle', { limit }))
    }
  })

  it('이름에만 일치하는 문서는 쪽 일치가 limit 을 채운 뒤에도 앞에 온다', () => {
    const base = { kind: 'pdf', storage: 'vault', contentHash: null, size: 1, modifiedAt: null, addedAt: '2026-01-01T00:00:00.000Z', missing: false } as const
    const entries: VaultIndexEntry[] = [
      { ...base, id: 'a', path: 'a.pdf', displayName: 'A' },
      { ...base, id: 'b', path: 'b.pdf', displayName: 'B' },
      { ...base, id: 'z', path: 'needle-title.pdf', displayName: 'Zed needle' },
    ]
    const records = buildSearchRecords(entries, {}, {}, { a: [{ page: 1, text: 'needle' }], b: [{ page: 1, text: 'needle' }], z: [{ page: 1, text: 'nothing' }] })
    const hits = searchVaultPages(records, 'needle', { limit: 1 })
    expect(hits).toEqual(referenceSearch(records, 'needle', { limit: 1 }))
    expect(hits[0]?.record.id).toBe('z')
  })

  it('필터와 빈 검색어도 같다', () => {
    const records = fixtureRecords(seeded(3), 40)
    for (const options of [{ kind: 'pdf' as const }, { folder: 'Specs' }, { favorite: true }, { limit: 3 }]) {
      expect(searchVaultPages(records, 'http', options).length).toBeLessThanOrEqual(options.limit ?? 40)
    }
    expect(searchVaultPages(records, '   ', { limit: 5 }).every((hit) => hit.page === null)).toBe(true)
  })
})

describe('compileNeedle', () => {
  it('정규식을 한 번 만들어 여러 글에 쓴다', () => {
    const needle = compileNeedle('ＨＴＴＰ', false, false)
    expect(needle.find('see http here')).toBe(4)
    expect(needle.find('nothing')).toBe(-1)
    const whole = compileNeedle('cat', false, true)
    expect(whole.find('concatenate')).toBe(-1)
    expect(whole.find('a cat sat')).toBe(2)
  })

  it('대소문자를 구분하면 includes 로 먼저 거른다', () => {
    const needle = compileNeedle('Abc', true, false)
    expect(needle.find('xx abc')).toBe(-1)
    expect(needle.find('xx Abc')).toBe(3)
  })
})

describe('createSearchRecordBuilder', () => {
  const entry: VaultIndexEntry = {
    id: 'one', kind: 'pdf', storage: 'vault', path: 'A/one.pdf', displayName: 'One',
    contentHash: null, size: 1, modifiedAt: null, addedAt: '2026-01-01T00:00:00.000Z', missing: false,
  }

  it('입력이 같은 레코드는 그대로 다시 쓰고 바뀐 것만 새로 만든다', () => {
    const build = createSearchRecordBuilder()
    const pages = [{ page: 0, text: 'hello' }]
    const first = build([entry], {}, {}, { one: pages })
    const again = build([entry], {}, {}, { one: pages })
    expect(again[0]).toBe(first[0])
    const favorite = build([entry], {}, { one: { favorite: true } }, { one: pages })
    expect(favorite[0]).not.toBe(first[0])
    expect(favorite[0]?.favorite).toBe(true)
    const morePages = build([entry], {}, { one: { favorite: true } }, { one: [...pages, { page: 1, text: 'world' }] })
    expect(morePages[0]).not.toBe(favorite[0])
  })

  it('쪽 글에서 만든 본문은 읽을 때 이어 붙이고, 직렬화에도 실린다', () => {
    const record = buildSearchRecords([entry], {}, {}, { one: [{ page: 0, text: 'a' }, { page: 1, text: 'b' }] })[0]!
    expect(record.extractedText).toBe('a\n\nb')
    expect(JSON.parse(JSON.stringify(record)).extractedText).toBe('a\n\nb')
    expect(buildSearchRecords([entry], { one: 'given' }, {}, { one: [{ page: 0, text: 'a' }] })[0]!.extractedText).toBe('given')
    expect(buildSearchRecords([entry], {})[0]!.extractedText).toBe('')
  })
})
