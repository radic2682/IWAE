/**
 * 저장할 때 Rust(storage.rs)에 넘기는 fileId 와 버전 기록 폴더 이름.
 * Rust 는 fileId 에서 영문·숫자·-_. 밖의 글자를 모두 _ 로 바꿔 폴더 이름을 만든다. 경로를 그대로 쓰면
 * 「가.md」와 「나.md」가 한 폴더를 쓰므로 경로 해시를 넣는다.
 */

export type HistoryKind = 'markdown-edit' | 'markdown' | 'vault' | 'canvas'

/** storage.rs 의 safe_component 와 같은 규칙 */
export function safeComponent(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9_.-]/gu, '_')
  return cleaned === '' ? 'file' : cleaned
}

/** FNV-1a 64비트. 저장 순서를 지키려면 fileId 를 기다림 없이 만들어야 한다 */
function pathHash(path: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(path.replaceAll('\\', '/').toLowerCase())) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  }
  return hash.toString(16).padStart(16, '0')
}

export function historyFileId(kind: HistoryKind, path: string): string {
  // 뒤쪽 일부만 붙인다(폴더·임시 파일 이름의 길이 제한)
  return `${kind}:${pathHash(path)}:${[...path].slice(-60).join('')}`
}

/** 해시를 넣기 전에 쓰던 모양. 그때 남긴 기록을 찾을 때만 쓴다 */
export function legacyHistoryFileId(kind: HistoryKind, path: string): string {
  return `${kind}:${path}`
}
