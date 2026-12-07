import { describe, expect, it } from 'vitest'
import { lineAtScroll, lineForPreviewScroll, parseLineRange, previewScrollForLine, scrollOfLine, type PreviewBlock } from './markdownScrollSync'

// 원문: 0번 줄(높이 20) · 1번 줄은 세 줄로 접힘(높이 60) · 2번 줄(20) · 3번 줄(20)
const tops = [0, 20, 80, 100]

describe('나란히 보기 스크롤 맞춤', () => {
  it('원문 스크롤 위치 → 줄', () => {
    expect(lineAtScroll(tops, 0)).toBe(0)
    expect(lineAtScroll(tops, 50)).toBeCloseTo(1.5)
    expect(lineAtScroll(tops, 80)).toBe(2)
    expect(lineAtScroll([], 10)).toBe(0)
  })
  it('줄 → 원문 스크롤 위치', () => {
    expect(scrollOfLine(tops, 1.5, 120)).toBe(50)
    expect(scrollOfLine(tops, 3.5, 120)).toBe(110)
    expect(scrollOfLine(tops, 99, 120)).toBe(120)
  })
  const blocks: PreviewBlock[] = [
    { from: 0, to: 1, top: 0, height: 40 },
    { from: 2, to: 6, top: 60, height: 200 },
  ]
  it('줄 → 미리보기 위치', () => {
    expect(previewScrollForLine(blocks, 0)).toBe(0)
    expect(previewScrollForLine(blocks, 4)).toBe(60 + 100)
    // 블록 사이의 빈 줄: 앞 블록 끝
    expect(previewScrollForLine(blocks, 1)).toBe(40)
    expect(previewScrollForLine([], 5)).toBe(0)
  })
  it('미리보기 위치 → 줄', () => {
    expect(lineForPreviewScroll(blocks, 160)).toBe(4)
    expect(lineForPreviewScroll(blocks, 20)).toBe(0.5)
  })
  it('data-line 읽기', () => {
    expect(parseLineRange('3-7')).toEqual({ from: 3, to: 7 })
    expect(parseLineRange('x')).toBeNull()
    expect(parseLineRange(undefined)).toBeNull()
  })
})
