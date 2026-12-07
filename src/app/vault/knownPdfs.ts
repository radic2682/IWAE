import type { VaultLibraryEntry } from '../../bridge/vault'

/** 드라이브 문자(C:\, C:/)·UNC(\\)·유닉스 루트(/)로 시작하면 절대 경로 */
function isAbsolutePath(path: string): boolean {
  return /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(path)
}

/**
 * 라이브러리 항목을 PDF 스레드에 알릴 (문서 id, 절대 경로) 목록으로 바꾼다.
 * Vault 에 둔 PDF 는 Vault 기준 상대 경로라 Vault 뿌리에 이어 붙이고(뿌리와 같은 구분자로), Vault 밖 PDF 는 이미 절대 경로다.
 */
export function knownPdfEntries(root: string, entries: readonly VaultLibraryEntry[]): { docId: string; path: string }[] {
  const separator = root.includes('\\') ? '\\' : '/'
  const base = root.replace(/[\\/]+$/, '')
  return entries
    .filter((entry) => entry.docId !== '' && entry.path !== '')
    .map((entry) => ({
      docId: entry.docId,
      path: isAbsolutePath(entry.path) ? entry.path : `${base}${separator}${entry.path.split(/[\\/]/).join(separator)}`,
    }))
}
