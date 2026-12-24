import { isFlowVaultEntry } from './vaultIndex'
import type { VaultSearchRecord } from './vaultSearch'

/** 같은 레코드 객체는 다시 훑지 않는다(검색 레코드는 바뀐 문서만 새로 만들어진다) */
const stamps = new WeakMap<VaultSearchRecord, string>()

function textStamp(text: string): string {
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at += 1) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193)
  return `${text.length}:${(hash >>> 0).toString(36)}`
}

/**
 * AI 검색 색인을 다시 돌려야 하는지 가리는 값: 문서가 늘거나 없어지거나(지운 파일은 missing), 이름·자리가 바뀌거나,
 * 글 문서(Markdown·텍스트·HTML·XML)의 본문이 바뀌면 달라진다. PDF 본문은 색인 진행 수가 따로 알려 준다
 */
export function ragDocumentsKey(records: readonly VaultSearchRecord[]): string {
  return records.map((record) => {
    let stamp = stamps.get(record)
    if (stamp === undefined) {
      const body = isFlowVaultEntry(record) ? textStamp(record.extractedText) : ''
      stamp = `${record.id}|${record.missing ? 1 : 0}|${record.path}|${record.displayName}|${body}`
      stamps.set(record, stamp)
    }
    return stamp
  }).join('\n')
}
