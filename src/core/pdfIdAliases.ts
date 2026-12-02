/**
 * Vault 밖 PDF 를 제자리에서 고친 뒤에도 같은 문서로 알아보게 하는 이 PC 의 대응표(내용 해시 → 문서 id).
 *
 * Vault 밖 PDF 의 문서 id 는 파일 내용 해시에서 나온다. 쪽 편집·OCR 로 파일이 바뀌면 해시도 바뀌어,
 * 다시 열 때 새 id 를 받아 그 문서의 형광펜·메모·책갈피(Vault 안에 문서 id 로 저장됨)가 고아가 된다.
 * 그래서 고친 직후 「새 해시 → 원래 id」를 적어 두고, 열 때 먼저 이 표를 본다.
 * 이 PC 의 경로·해시라 Vault 가 아니라 이 PC 저장소(최근 연 PDF 와 같은 방식)에 둔다.
 * 새로 적은 것이 앞, 같은 해시는 하나만, 최대 MAX 개.
 */
export interface PdfIdAlias {
  /** 고친 뒤 파일 내용의 sha256(소문자 16진 64자) */
  readonly sha256: string
  /** 그 파일을 열 때 써야 할 문서 id(처음 열었을 때의 id) */
  readonly docId: string
  /** ISO 시각 */
  readonly at: string
}

const KEY = 'iwae:pdf-id-aliases:v1'
/** 편집 한 번에 하나씩 쌓이므로 넉넉히 두되 저장소가 부풀지 않게 자른다 */
export const MAX_PDF_ID_ALIASES = 300

const SHA256 = /^[0-9a-f]{64}$/u

export function parsePdfIdAliases(value: unknown): PdfIdAlias[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: PdfIdAlias[] = []
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null) continue
    const { sha256, docId, at } = item as Record<string, unknown>
    if (typeof sha256 !== 'string' || typeof docId !== 'string' || typeof at !== 'string') continue
    const hash = sha256.toLowerCase()
    if (!SHA256.test(hash) || docId === '' || docId.length > 64 || seen.has(hash)) continue
    seen.add(hash)
    out.push({ sha256: hash, docId, at })
  }
  return out.slice(0, MAX_PDF_ID_ALIASES)
}

export function readPdfIdAliases(): PdfIdAlias[] {
  try {
    return parsePdfIdAliases(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  } catch {
    return []
  }
}

export function writePdfIdAliases(list: readonly PdfIdAlias[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // 저장이 막힌 환경에서는 이번 실행 동안만
  }
}

/** `sha256` 내용의 파일을 열 때 쓸 문서 id. 적어 둔 것이 없으면 null */
export function aliasDocIdFor(list: readonly PdfIdAlias[], sha256: string): string | null {
  const hash = sha256.toLowerCase()
  return list.find((alias) => alias.sha256 === hash)?.docId ?? null
}

/**
 * 고친 파일의 새 해시가 `docId` 를 가리키게 적는다. 같은 해시를 다시 적으면 앞으로 옮기고 id 를 새로 한다.
 * 해시가 올바르지 않거나 id 가 비면 그대로 돌려준다.
 */
export function recordPdfIdAlias(list: readonly PdfIdAlias[], alias: PdfIdAlias): PdfIdAlias[] {
  const hash = alias.sha256.toLowerCase()
  if (!SHA256.test(hash) || alias.docId === '' || alias.docId.length > 64) return [...list]
  return [{ ...alias, sha256: hash }, ...list.filter((item) => item.sha256 !== hash)].slice(0, MAX_PDF_ID_ALIASES)
}
