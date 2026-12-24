import { describe, expect, it } from 'vitest'
import { ragDocumentsKey } from './ragDocumentsKey'
import type { VaultSearchRecord } from './vaultSearch'

const record = (extra: Partial<VaultSearchRecord> = {}): VaultSearchRecord => ({
  id: 'm', kind: 'markdown', storage: 'vault', path: 'a.md', folder: '', filename: 'a.md', displayName: 'a', extractedText: '처음', pages: [], missing: false, favorite: false, lastOpenedAt: null, addedAt: 'x', ...extra,
})

describe('ragDocumentsKey', () => {
  it('지워진 파일과 고친 글 문서는 값이 달라지고, 즐겨찾기만 바뀌면 그대로다', () => {
    const before = ragDocumentsKey([record()])
    expect(ragDocumentsKey([record({ missing: true })])).not.toBe(before)
    expect(ragDocumentsKey([record({ extractedText: '나중' })])).not.toBe(before)
    expect(ragDocumentsKey([record({ favorite: true, lastOpenedAt: 'y' })])).toBe(before)
  })
})
