import { beforeEach, describe, expect, it, vi } from 'vitest'
import { relocateMarkdownImages, saveMarkdownImage, type ImageFileIo } from './markdownImages'

const disk = vi.hoisted(() => new Map<string, Uint8Array>())
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => disk.has(path),
  mkdir: async () => undefined,
  readFile: async (path: string) => disk.get(path)!,
  writeFile: async (path: string, bytes: Uint8Array) => { disk.set(path, bytes) },
  writeTextFile: async (path: string, text: string) => { disk.set(path, new TextEncoder().encode(text)) },
}))

function memoryIo(initial: Record<string, Uint8Array> = {}) {
  const files = new Map(Object.entries(initial))
  const made: string[] = []
  const io: ImageFileIo = {
    join: async (...parts) => parts.join('/').replace(/\/{2,}/gu, '/'),
    mkdir: async (path) => { made.push(path) },
    list: async (directory) => [...files].filter(([path]) => path.startsWith(`${directory}/`)).map(([path, bytes]) => ({ name: path.slice(directory.length + 1), size: bytes.length })),
    read: async (path) => files.get(path)!,
    write: async (path, bytes) => { files.set(path, bytes) },
  }
  return { io, files, made }
}

const date = new Date(2026, 11, 7, 9, 5, 3)

describe('Markdown 그림 저장', () => {
  it('문서 옆 images 폴더에 이름 규칙대로 쓴다', async () => {
    const { io, files, made } = memoryIo()
    const saved = await saveMarkdownImage('C:\\Vault\\노트\\글.md', new Uint8Array([1, 2, 3]), 'png', date, io)
    expect(made).toEqual(['C:/Vault/노트/images'])
    expect(saved.link).toBe('images/글-20261207-090503.png')
    expect(saved.reused).toBe(false)
    expect([...files.keys()]).toEqual(['C:/Vault/노트/images/글-20261207-090503.png'])
  })

  it('같은 내용이 이미 있으면 새로 쓰지 않고 그 파일을 가리킨다', async () => {
    const { io, files } = memoryIo({ 'C:/V/images/옛그림.png': new Uint8Array([9, 9]) })
    const saved = await saveMarkdownImage('C:/V/a.md', new Uint8Array([9, 9]), 'png', date, io)
    expect(saved).toMatchObject({ link: 'images/옛그림.png', reused: true })
    expect(files.size).toBe(1)
  })

  it('크기가 같아도 내용이 다르면 새로 쓴다', async () => {
    const { io, files } = memoryIo({ 'C:/V/images/a.png': new Uint8Array([1, 1]) })
    const saved = await saveMarkdownImage('C:/V/a.md', new Uint8Array([2, 2]), 'png', date, io)
    expect(saved.reused).toBe(false)
    expect(files.size).toBe(2)
  })

  it('같은 초에 다른 그림 둘을 붙이면 번호가 붙는다', async () => {
    const { io } = memoryIo()
    const first = await saveMarkdownImage('C:/V/a.md', new Uint8Array([1]), 'png', date, io)
    const second = await saveMarkdownImage('C:/V/a.md', new Uint8Array([2]), 'png', date, io)
    expect(first.link).toBe('images/a-20261207-090503.png')
    expect(second.link).toBe('images/a-20261207-090503-2.png')
  })
})

describe('문서를 옮긴 뒤 그림 옮기기', () => {
  const text = (path: string) => new TextDecoder().decode(disk.get(path)!)
  const put = (path: string, value: string) => disk.set(path, new TextEncoder().encode(value))
  beforeEach(() => disk.clear())

  it('가리키는 그림을 새 폴더에도 두고 옛 그림은 지우지 않는다', async () => {
    put('V/b/a.md', '![](images/only.png) <img src="images/shared.png"> ![](images/없음.png) ![](https://x.test/images/web.png)')
    put('V/n/other.md', '![](images/shared.png)')
    put('V/n/images/only.png', '1')
    put('V/n/images/shared.png', '2')
    await relocateMarkdownImages('V/n', 'V/b/a.md')
    expect(text('V/b/images/only.png')).toBe('1')
    expect(text('V/b/images/shared.png')).toBe('2')
    expect(disk.has('V/n/images/only.png')).toBe(true)
    expect(disk.has('V/n/images/shared.png')).toBe(true)
    expect(disk.has('V/b/images/web.png')).toBe(false)
  })

  it('같은 이름의 다른 그림이 있으면 번호를 붙이고 링크를 고친다', async () => {
    put('V/b/a.md', '﻿![x](images/p.png)\r\n')
    put('V/b/images/p.png', 'theirs')
    put('V/n/images/p.png', 'mine')
    await relocateMarkdownImages('V/n', 'V/b/a.md')
    expect(text('V/b/images/p.png')).toBe('theirs')
    expect(text('V/b/images/p-2.png')).toBe('mine')
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(disk.get('V/b/a.md')!)).toBe('﻿![x](images/p-2.png)\r\n')
  })

  it('같은 파일이 이미 있으면 그대로 쓴다', async () => {
    put('V/b/a.md', '![](images/p.png)')
    put('V/b/images/p.png', 'same')
    put('V/n/images/p.png', 'same')
    await relocateMarkdownImages('V/n', 'V/b/a.md')
    expect(disk.has('V/b/images/p-2.png')).toBe(false)
    expect(text('V/b/a.md')).toBe('![](images/p.png)')
  })
})
