import { atomicWriteText } from './storage'
import { historyFileId } from './vaultHistoryId'
import { MAX_DOCUMENT_BYTES } from '../core/textDecode'
import { t } from '../i18n'

/**
 * 고치는 Markdown 파일의 읽기 · 쓰기. 파일은 UTF-8 일 때만 고친다(CP949 · UTF-16 파일을 UTF-8 로 바꿔 쓰는 일이 없게).
 * 쓸 때는 저널 원자 쓰기이고, 읽은 때의 내용(해시)과 디스크가 달라졌으면 쓰지 않고 충돌 오류를 던진다.
 */

export interface MarkdownDiskText {
  /** 앞의 BOM 을 뗀 글 */
  readonly text: string
  readonly bom: boolean
  /** 디스크 바이트의 sha256(쓸 때 「읽은 뒤 바뀌지 않았다」를 확인하는 값) */
  readonly hash: string
}

export class MarkdownConflictError extends Error {
  override readonly name = 'MarkdownConflictError'
  constructor() { super(t('파일이 다른 곳에서 바뀌었습니다.')) }
}

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** 탭 경로(Vault 상대 경로 · 참조 문서의 절대 경로)를 디스크의 절대 경로로 */
export async function markdownAbsolutePath(vaultRoot: string, tabPath: string): Promise<string> {
  if (/^(?:[a-z]:[\\/]|[\\/])/iu.test(tabPath)) return tabPath
  const parts = tabPath.replaceAll('\\', '/').split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) throw new Error(t('올바른 Vault 문서 경로가 아닙니다.'))
  const { join } = await import('@tauri-apps/api/path')
  return join(vaultRoot, ...parts)
}

/** 파일을 읽는다. UTF-8 이 아니거나 너무 크면 null(고치지 않는다). 파일이 없으면 오류 */
export async function readMarkdownDisk(absolutePath: string): Promise<MarkdownDiskText | null> {
  const { readFile, stat } = await import('@tauri-apps/plugin-fs')
  const info = await stat(absolutePath).catch(() => null)
  if (info !== null && info.size > MAX_DOCUMENT_BYTES) return null
  const bytes = await readFile(absolutePath)
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return null
  }
  const bom = decoded.charCodeAt(0) === 0xfeff
  return { text: bom ? decoded.slice(1) : decoded, bom, hash: await sha256Bytes(bytes) }
}

/**
 * 파일에 쓴다. expectedHash 는 마지막으로 읽거나 쓴 디스크 바이트의 해시다. 디스크가 그와 다르면(다른 프로그램이 고쳤다) 쓰지 않고
 * MarkdownConflictError 를 던진다(force 면 덮어쓴다). 쓴 뒤의 해시를 돌려준다.
 */
export async function writeMarkdownDisk(vaultRoot: string, absolutePath: string, text: string, bom: boolean, expectedHash: string | null, force = false): Promise<string> {
  const { join } = await import('@tauri-apps/api/path')
  const contents = bom ? `﻿${text}` : text
  try {
    const receipt = await atomicWriteText({
      targetPath: absolutePath,
      contents,
      expectedHash: force ? null : expectedHash,
      journalRoot: await join(vaultRoot, '.iwae', 'journal'),
      historyRoot: await join(vaultRoot, '.iwae', 'history'),
      fileId: historyFileId('markdown-edit', absolutePath),
      preserveConflict: false,
    })
    return receipt.contentHash
  } catch (error) {
    if (/conflict|충돌/iu.test(error instanceof Error ? error.message : String(error))) throw new MarkdownConflictError()
    throw error
  }
}
