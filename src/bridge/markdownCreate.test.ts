import { beforeEach, describe, expect, it, vi } from 'vitest'

const writes: { path: string; text: string; hash: string | null }[] = []
let existing: string[] = []

vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => ({ readDir: async () => existing.map((name) => ({ name })) }))
vi.mock('./markdownFile', () => ({
  writeMarkdownDisk: async (_root: string, path: string, text: string, _bom: boolean, hash: string | null) => { writes.push({ path, text, hash }); return 'h' },
}))

import { createMarkdownDocument } from './markdownCreate'

beforeEach(() => { writes.length = 0; existing = [] })

describe('새 Markdown 문서 쓰기', () => {
  it('폴더 안에 # 이름 으로 시작하는 문서를 만든다', async () => {
    const path = await createMarkdownDocument('C:/vault', 'A/B', '새 글')
    expect(path).toBe('A/B/새 글.md')
    expect(writes).toEqual([{ path: 'C:/vault/A/B/새 글.md', text: '# 새 글\n\n', hash: null }])
  })
  it('Vault 맨 위에도 만든다', async () => {
    expect(await createMarkdownDocument('C:/vault', '', '글.md')).toBe('글.md')
  })
  it('같은 이름이 있으면 번호를 붙이고 그 이름을 제목으로 쓴다', async () => {
    existing = ['새 글.md']
    expect(await createMarkdownDocument('C:/vault', 'A', '새 글')).toBe('A/새 글 (2).md')
    expect(writes[0]?.text).toBe('# 새 글 (2)\n\n')
  })
  it('쓸 수 없는 이름은 거절하고 파일을 쓰지 않는다', async () => {
    await expect(createMarkdownDocument('C:/vault', '', 'a/b')).rejects.toThrow()
    await expect(createMarkdownDocument('C:/vault', '', '  ')).rejects.toThrow()
    await expect(createMarkdownDocument('C:/vault', '../x', 'a')).rejects.toThrow()
    expect(writes).toEqual([])
  })
})
