import { describe, expect, it } from 'vitest'
import type { VaultLibraryEntry } from '../../bridge/vault'
import { knownPdfEntries } from './knownPdfs'

const entry = (docId: string, path: string): VaultLibraryEntry => ({
  docId, path, sha256: '', size: 0, pages: 1, title: docId, addedAt: '',
})

describe('knownPdfEntries', () => {
  it('Vault 안 PDF(상대 경로)는 Vault 뿌리에 이어 붙이고, Vault 밖 PDF(절대 경로)는 그대로 둔다', () => {
    expect(knownPdfEntries('C:\\Vault', [entry('a', 'Specs/a.pdf'), entry('b', 'D:\\Books\\b.pdf'), entry('c', 'C:/x/c.pdf')])).toEqual([
      { docId: 'a', path: 'C:\\Vault\\Specs\\a.pdf' },
      { docId: 'b', path: 'D:\\Books\\b.pdf' },
      { docId: 'c', path: 'C:/x/c.pdf' },
    ])
    expect(knownPdfEntries('/home/me/Vault/', [entry('a', 'a.pdf'), entry('b', '/data/b.pdf')])).toEqual([
      { docId: 'a', path: '/home/me/Vault/a.pdf' },
      { docId: 'b', path: '/data/b.pdf' },
    ])
  })

  it('id 나 경로가 빈 항목은 뺀다', () => {
    expect(knownPdfEntries('C:/Vault', [entry('', 'a.pdf'), entry('b', '')])).toEqual([])
  })
})
