// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { aliasDocIdFor, MAX_PDF_ID_ALIASES, parsePdfIdAliases, readPdfIdAliases, recordPdfIdAlias, writePdfIdAliases } from './pdfIdAliases'

const sha = (n: number) => n.toString(16).padStart(64, '0')

describe('pdfIdAliases', () => {
  beforeEach(() => localStorage.clear())

  it('모양이 틀린 줄과 같은 해시의 겹침은 버리고 해시는 소문자로 맞춘다', () => {
    const good = { sha256: sha(1), docId: 'abc123def456', at: '2026-12-02T00:00:00Z' }
    expect(parsePdfIdAliases('x')).toEqual([])
    expect(parsePdfIdAliases([
      null,
      { sha256: 'short', docId: 'a', at: 'x' },
      { sha256: sha(2), docId: '', at: 'x' },
      { sha256: sha(3), docId: 'a'.repeat(65), at: 'x' },
      { sha256: sha(4), docId: 'a', at: 5 },
      good,
      { ...good, docId: 'second' },
      { sha256: sha(5).toUpperCase().replace('X', 'x'), docId: 'up', at: 'x' },
    ])).toEqual([good, { sha256: sha(5), docId: 'up', at: 'x' }])
  })

  it('적은 것이 앞이고 같은 해시는 하나만 남고 찾으면 그 문서 id 가 나온다', () => {
    let list = recordPdfIdAlias([], { sha256: sha(1), docId: 'orig', at: 't1' })
    list = recordPdfIdAlias(list, { sha256: sha(2), docId: 'other', at: 't2' })
    list = recordPdfIdAlias(list, { sha256: sha(1), docId: 'orig2', at: 't3' })
    expect(list.map((item) => item.docId)).toEqual(['orig2', 'other'])
    expect(aliasDocIdFor(list, sha(1))).toBe('orig2')
    expect(aliasDocIdFor(list, sha(1).toUpperCase())).toBe('orig2')
    expect(aliasDocIdFor(list, sha(9))).toBeNull()
  })

  it('올바르지 않은 해시나 빈 id 는 적지 않는다', () => {
    const list = [{ sha256: sha(1), docId: 'a', at: 't' }]
    expect(recordPdfIdAlias(list, { sha256: 'zz', docId: 'a', at: 't' })).toEqual(list)
    expect(recordPdfIdAlias(list, { sha256: sha(2), docId: '', at: 't' })).toEqual(list)
  })

  it('오래된 것부터 잘라 최대 개수를 지킨다', () => {
    let list = [] as ReturnType<typeof recordPdfIdAlias>
    for (let n = 1; n <= MAX_PDF_ID_ALIASES + 5; n += 1) list = recordPdfIdAlias(list, { sha256: sha(n), docId: `d${n}`, at: 't' })
    expect(list).toHaveLength(MAX_PDF_ID_ALIASES)
    expect(aliasDocIdFor(list, sha(MAX_PDF_ID_ALIASES + 5))).toBe(`d${MAX_PDF_ID_ALIASES + 5}`)
    expect(aliasDocIdFor(list, sha(1))).toBeNull()
  })

  it('저장소에 쓰고 읽으며 깨진 값은 빈 목록으로 읽는다', () => {
    const list = recordPdfIdAlias([], { sha256: sha(7), docId: 'seven', at: 't' })
    writePdfIdAliases(list)
    expect(readPdfIdAliases()).toEqual(list)
    localStorage.setItem('iwae:pdf-id-aliases:v1', '{not json')
    expect(readPdfIdAliases()).toEqual([])
  })
})
