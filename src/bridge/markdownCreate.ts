import { cleanEntryName } from './vaultFiles'
import { writeMarkdownDisk } from './markdownFile'
import { newMarkdownContent, stripMarkdownExtension, uniqueMarkdownBase } from '../core/newMarkdown'
import { t } from '../i18n'

/**
 * Vault 폴더(여러 단계 가능)에 새 Markdown 문서를 만든다. 같은 이름이 있으면 「이름 (2)」 로 피한다.
 * 파일 이름은 cleanEntryName 으로 검사하고, 쓰기는 다른 Markdown 저장과 같은 원자 쓰기다. Vault 기준 상대 경로를 돌려준다.
 */
export async function createMarkdownDocument(vaultRoot: string, folderPath: string, name: string): Promise<string> {
  const requested = cleanEntryName(stripMarkdownExtension(name))
  const parts = folderPath === '' ? [] : folderPath.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) throw new Error(t('올바른 Vault 문서 경로가 아닙니다.'))
  const { join } = await import('@tauri-apps/api/path')
  const { readDir } = await import('@tauri-apps/plugin-fs')
  const directory = await join(vaultRoot, ...parts)
  const existing = (await readDir(directory)).map((entry) => entry.name)
  const base = uniqueMarkdownBase(existing, requested)
  const fileName = `${base}.md`
  await writeMarkdownDisk(vaultRoot, await join(directory, fileName), newMarkdownContent(base), false, null)
  return [...parts, fileName].join('/')
}
