import { describe, expect, it } from 'vitest'
import { chooseImageName, imageBaseName, imageExtensionFor, imageFileName, imageLink, imageStamp, isImageFile } from './markdownImage'

const date = new Date(2026, 11, 7, 9, 5, 3)

describe('Markdown 그림 이름', () => {
  it('시각은 YYYYMMDD-HHmmss', () => {
    expect(imageStamp(date)).toBe('20261207-090503')
  })
  it('<문서이름>-시각.확장자', () => {
    expect(imageFileName('노트 모음.md', date, 'png')).toBe('노트-모음-20261207-090503.png')
    expect(imageFileName('a.md', date, 'png', 2)).toBe('a-20261207-090503-2.png')
    expect(imageLink('a-1.png')).toBe('images/a-1.png')
  })
  it('이름에 곤란한 글자는 뗀다', () => {
    expect(imageBaseName('a (1) [x]#%.md')).toBe('a-1-x')
    expect(imageBaseName('.md')).toBe('image')
  })
  it('확장자는 파일 이름, 없으면 형식에서 정한다', () => {
    expect(imageExtensionFor('사진.JPEG', 'image/jpeg')).toBe('jpg')
    expect(imageExtensionFor('image.png', 'image/png')).toBe('png')
    expect(imageExtensionFor('', 'image/webp')).toBe('webp')
    expect(imageExtensionFor('이상한.xyz', '')).toBe('png')
  })
  it('같은 그림이 있으면 그 이름을 다시 쓴다', () => {
    expect(chooseImageName('a.md', date, 'png', ['x.png'], 'x.png')).toEqual({ name: 'x.png', reused: true })
  })
  it('같은 이름이 있으면 번호를 붙인다(대소문자 무시)', () => {
    expect(chooseImageName('a.md', date, 'png', ['A-20261207-090503.PNG'], null)).toEqual({ name: 'a-20261207-090503-2.png', reused: false })
    expect(chooseImageName('a.md', date, 'png', [], null).name).toBe('a-20261207-090503.png')
  })
  it('그림 파일만 고른다', () => {
    expect(isImageFile({ name: 'a.png', type: 'image/png' })).toBe(true)
    expect(isImageFile({ name: 'a.webp', type: '' })).toBe(true)
    expect(isImageFile({ name: 'a.pdf', type: 'application/pdf' })).toBe(false)
  })
})
