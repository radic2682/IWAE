import { describe, expect, it } from 'vitest'
import { letterKeyOf } from './letterKey'

describe('letterKeyOf', () => {
  it('ASCII 한 글자는 소문자로 돌려준다', () => {
    expect(letterKeyOf({ key: 'C', code: 'KeyC' })).toBe('c')
    expect(letterKeyOf({ key: '1', code: 'Digit1' })).toBe('1')
  })
  it('한글 모드의 key 는 물리 키 code 에서 읽는다', () => {
    expect(letterKeyOf({ key: 'ㅊ', code: 'KeyC' })).toBe('c')
    expect(letterKeyOf({ key: 'ㄹ', code: 'KeyF' })).toBe('f')
    expect(letterKeyOf({ key: 'ㅁ', code: 'KeyA' })).toBe('a')
    expect(letterKeyOf({ key: '１', code: 'Digit1' })).toBe('1')
  })
  it('다른 자판 배열은 key 가 우선한다', () => {
    expect(letterKeyOf({ key: 'j', code: 'KeyC' })).toBe('j')
  })
  it('읽을 수 없으면 null', () => {
    expect(letterKeyOf({ key: 'Process', code: 'Space' })).toBeNull()
    expect(letterKeyOf({ key: 'ㅊ' })).toBeNull()
  })
})
