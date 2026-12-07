import { describe, expect, it } from 'vitest'
import { saveMarkdownImage, type ImageFileIo } from './markdownImages'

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
