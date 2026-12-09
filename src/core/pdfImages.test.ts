import { describe, expect, it } from 'vitest'
import { IMAGE_BOX_MIN_SIZE } from './pdfOverlays'
import { centerImageInView, dropImagePosition, fitImageSize, IMAGE_STACK_OFFSET, imageTypeOfName, naturalImageBox, resizeImageBox, sniffImageType } from './pdfImages'

const page = { width: 612, height: 792 }

describe('그림 형식 알아보기', () => {
  it('앞머리 바이트로 PNG·JPEG·WebP·GIF 를 알아본다', () => {
    expect(sniffImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBe('png')
    expect(sniffImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('jpg')
    expect(sniffImageType(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0]))).toBe('gif')
    expect(sniffImageType(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x37, 0x61, 1, 0]))).toBe('gif')
    expect(sniffImageType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))).toBe('webp')
  })
  it('그 밖의 것(글·SVG·AVI·빈 파일)은 그림이 아니다', () => {
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(sniffImageType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20]))).toBeNull()
    expect(sniffImageType(new Uint8Array())).toBeNull()
  })
  it('이름의 확장자로도 본다', () => {
    expect(imageTypeOfName('화면.PNG')).toBe('png')
    expect(imageTypeOfName('a/b.jpeg')).toBe('jpg')
    expect(imageTypeOfName('a.svg')).toBeNull()
    expect(imageTypeOfName('noext')).toBeNull()
  })
})

describe('처음 놓는 크기와 자리', () => {
  it('원래 픽셀을 96 dpi → points(×0.75)로 바꾼다. 작은 그림은 키우지 않는다', () => {
    expect(fitImageSize({ w: 400, h: 200 }, page)).toEqual({ w: 300, h: 150 })
  })
  it('쪽 폭·높이의 85% 안에 들게 비율을 지키며 줄인다', () => {
    const wide = fitImageSize({ w: 4000, h: 1000 }, page)
    expect(wide.w).toBeCloseTo(612 * 0.85, 6)
    expect(wide.h).toBeCloseTo(wide.w / 4, 6)
    const tall = fitImageSize({ w: 1000, h: 4000 }, page)
    expect(tall.h).toBeCloseTo(792 * 0.85, 6)
    expect(tall.w).toBeCloseTo(tall.h / 4, 6)
  })
  it('보이는 부분의 가운데에 놓고, 쪽 밖으로 나가지 않는다', () => {
    const size = { w: 300, h: 100 }
    expect(centerImageInView(size, page, { top: 400, bottom: 700 })).toEqual({ x: 156, y: 500 })
    // 보이는 부분을 모르면 쪽 가운데
    expect(centerImageInView(size, page)).toEqual({ x: 156, y: 346 })
    // 보이는 부분이 쪽 맨 아래에 걸쳐도 안에 든다
    expect(centerImageInView(size, page, { top: 780, bottom: 1500 }).y).toBe(692)
    // 쪽 위로 벗어난 부분(음수)도 쪽 안으로
    expect(centerImageInView(size, page, { top: -500, bottom: 20 }).y).toBe(0)
  })
  it('여러 장은 하나씩 어긋나게 놓는다', () => {
    const size = { w: 100, h: 100 }
    const first = centerImageInView(size, page, { top: 0, bottom: 300 }, 0)
    const third = centerImageInView(size, page, { top: 0, bottom: 300 }, 2)
    expect(third.x - first.x).toBe(2 * IMAGE_STACK_OFFSET)
    expect(third.y - first.y).toBe(2 * IMAGE_STACK_OFFSET)
  })
  it('끌어 놓으면 왼쪽 위 모서리가 놓은 점에 오고 쪽 안으로 조인다', () => {
    const size = { w: 200, h: 100 }
    expect(dropImagePosition(size, page, { x: 50, y: 60 })).toEqual({ x: 50, y: 60 })
    expect(dropImagePosition(size, page, { x: 600, y: 790 })).toEqual({ x: 412, y: 692 })
    expect(dropImagePosition(size, page, { x: -5, y: -5 })).toEqual({ x: 0, y: 0 })
    expect(dropImagePosition(size, page, { x: 50, y: 60 }, 2)).toEqual({ x: 50 + 2 * IMAGE_STACK_OFFSET, y: 60 + 2 * IMAGE_STACK_OFFSET })
  })
})

describe('모서리로 크기 바꾸기', () => {
  const box = { x: 100, y: 100, w: 200, h: 100 }
  it('비율을 지키며 맞은편 모서리를 붙든다', () => {
    // 오른쪽 아래를 오른쪽으로 100 끌면 폭 300, 높이 150
    expect(resizeImageBox(box, 'se', 100, 0, true, page)).toEqual({ x: 100, y: 100, w: 300, h: 150 })
    // 왼쪽 위를 안쪽으로: 오른쪽 아래(300, 200)가 그대로
    const nw = resizeImageBox(box, 'nw', 50, 0, true, page)
    expect(nw.x + nw.w).toBeCloseTo(300, 6)
    expect(nw.y + nw.h).toBeCloseTo(200, 6)
    expect(nw.w / nw.h).toBeCloseTo(2, 6)
    // 더 많이 끈 쪽을 따른다
    const tall = resizeImageBox(box, 'se', 10, 100, true, page)
    expect(tall.h).toBeCloseTo(200, 6)
    expect(tall.w).toBeCloseTo(400, 6)
  })
  it('Shift(비율 풀기)면 가로세로를 따로 바꾼다', () => {
    expect(resizeImageBox(box, 'se', 100, -50, false, page)).toEqual({ x: 100, y: 100, w: 300, h: 50 })
    expect(resizeImageBox(box, 'ne', 0, -40, false, page)).toEqual({ x: 100, y: 60, w: 200, h: 140 })
  })
  it('쪽 밖으로 나가지 않고 너무 작아지지도 뒤집히지도 않는다', () => {
    const big = resizeImageBox(box, 'se', 5000, 5000, true, page)
    expect(big.x + big.w).toBeLessThanOrEqual(612 + 1e-6)
    expect(big.y + big.h).toBeLessThanOrEqual(792 + 1e-6)
    expect(big.w / big.h).toBeCloseTo(2, 6)
    const tiny = resizeImageBox(box, 'se', -5000, -5000, true, page)
    expect(Math.min(tiny.w, tiny.h)).toBeCloseTo(IMAGE_BOX_MIN_SIZE, 6)
    expect(tiny.w / tiny.h).toBeCloseTo(2, 6)
    const free = resizeImageBox(box, 'sw', 5000, -5000, false, page)
    expect(free.w).toBe(IMAGE_BOX_MIN_SIZE)
    expect(free.h).toBe(IMAGE_BOX_MIN_SIZE)
  })
})

describe('원래 크기', () => {
  it('원래 픽셀 크기(×0.75)로 되돌리고 왼쪽 위 자리는 둔다', () => {
    expect(naturalImageBox({ x: 10, y: 20, w: 50, h: 50 }, { w: 400, h: 200 }, page)).toEqual({ x: 10, y: 20, w: 300, h: 150 })
  })
  it('쪽보다 크면 쪽에 맞게만 줄이고, 쪽 밖으로 나가면 안으로 민다', () => {
    const fitted = naturalImageBox({ x: 500, y: 700, w: 50, h: 50 }, { w: 2000, h: 1000 }, page)
    expect(fitted.w).toBe(612)
    expect(fitted.h).toBe(306)
    expect(fitted.x).toBe(0)
    expect(fitted.y).toBe(486)
  })
})

describe('여백 필기: 쪽 밖까지 넓힌 범위', () => {
  it('왼쪽 여백에 놓인 그림도 넓힌 범위 안에서 크기를 바꾼다', () => {
    const box = { x: -80, y: 10, w: 40, h: 40 }
    const grown = resizeImageBox(box, 'se', 30, 30, true, { width: 100, height: 100 }, [-100, 200])
    expect(grown.x).toBe(-80)
    expect(grown.w).toBe(70)
  })
  it('범위를 주지 않으면 예전처럼 쪽 안으로 막는다', () => {
    const box = { x: 60, y: 10, w: 20, h: 20 }
    expect(resizeImageBox(box, 'se', 100, 0, false, { width: 100, height: 100 }).w).toBe(40)
  })
})
