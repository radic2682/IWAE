import { describe, expect, it } from 'vitest'
import { pdfOverlaysCodec } from '../bridge/vault'
import { overlayFontCss, isOverlayFont } from './overlayFonts'
import {
  serializePdfOverlays, TEXT_BOX_TEXT_LIMIT,
  addOverlay, createInk, inkPath, createLine, createTextBox, isMeaningfulLine, parsePdfOverlays, remapOverlayPages, removeOverlay, snapLineEnd, updateOverlay, normalizeTextSize, textFillColor, TEXT_SIZE_MAX, TEXT_SIZE_MIN,
} from './pdfOverlays'

describe('PDF 덮개(글 상자·선)', () => {
  it('더하고 고치고 지운다. 문서의 마지막 덮개를 지우면 문서 항목도 사라진다', () => {
    const text = createTextBox(0, 10, 20, { text: '검토 필요' })
    const line = createLine(0, { x: 0, y: 0 }, { x: 50, y: 0 }, { arrow: true })
    let all = addOverlay(addOverlay({}, 'doc', text), 'doc', line)
    expect(all.doc).toHaveLength(2)
    all = updateOverlay(all, 'doc', text.id, { text: '고침', size: 18 })
    expect((all.doc![0] as { text: string }).text).toBe('고침')
    all = removeOverlay(all, 'doc', text.id)
    expect(removeOverlay(all, 'doc', 'none')).toBe(all)
    expect(removeOverlay(all, 'doc', line.id)).toEqual({})
  })

  it('선 그리기: 짧은 선은 만들지 않고, Shift 면 45° 단위로 맞춘다', () => {
    expect(isMeaningfulLine({ x: 0, y: 0 }, { x: 2, y: 2 })).toBe(false)
    expect(isMeaningfulLine({ x: 0, y: 0 }, { x: 30, y: 0 })).toBe(true)
    const snapped = snapLineEnd({ x: 0, y: 0 }, { x: 100, y: 7 })
    expect(snapped.x).toBeCloseTo(100.2, 0)
    expect(snapped.y).toBeCloseTo(0, 5)
    const diagonal = snapLineEnd({ x: 0, y: 0 }, { x: 50, y: 44 })
    expect(Math.abs(diagonal.x - diagonal.y)).toBeLessThan(1e-6)
  })

  it('쪽을 옮기면 덮개도 같이 옮기고, 없어진 쪽의 덮개는 뺀다', () => {
    const a = createTextBox(0, 0, 0, { text: 'a' })
    const b = createTextBox(2, 0, 0, { text: 'b' })
    const all = addOverlay(addOverlay({}, 'doc', a), 'doc', b)
    const moved = remapOverlayPages(all, 'doc', new Map([[0, 3]]))
    expect(moved.doc!.map((item) => item.page)).toEqual([3])
    expect(remapOverlayPages(all, 'doc', new Map())).toEqual({})
  })

  it('저장 파일을 읽을 때 나쁜 항목은 버리고 값은 범위로 자른다', () => {
    const file = parsePdfOverlays({
      version: 1,
      overlays: {
        d: [
          { id: '1', kind: 'text', page: 0, x: 1, y: 2, w: 5, text: 'ok', size: 500, color: 'tomato' },
          { id: '2', kind: 'line', page: 1, x1: 0, y1: 0, x2: 9, y2: 9, color: '#1a73e8', width: 99 },
          { id: '3', kind: 'text', page: -1, x: 1, y: 2, text: 'neg' },
          { id: '1', kind: 'text', page: 0, x: 1, y: 2, text: 'dup' },
          { id: '4', kind: 'blob' },
        ],
        e: 'nope',
      },
    })
    expect(Object.keys(file.overlays)).toEqual(['d'])
    const [text, line] = file.overlays.d!
    expect(text).toMatchObject({ w: 40, size: 144, color: '#d9363e' })
    expect(line).toMatchObject({ width: 20, color: '#1a73e8' })
    expect(file.overlays.d).toHaveLength(2)
  })
})

describe('펜 획', () => {
  it('가까운 점은 줄이고 끝점은 남기며, 저장했다 읽어도 같다', () => {
    const ink = createInk(2, [[0, 0], [0.2, 0.1], [5, 5], [5.3, 5.1]], { width: 3 })
    expect(ink.kind).toBe('ink')
    expect(ink.points).toEqual([[0, 0], [5, 5], [5.3, 5.1]])
    const parsed = parsePdfOverlays({ overlays: { d: [ink] } })
    expect(parsed.overlays.d?.[0]).toEqual(ink)
    expect(inkPath([[1, 2], [3, 4]])).toBe('M 1 2 L 3 4')
  })
  it('점이 없는 획은 버린다', () => {
    expect(parsePdfOverlays({ overlays: { d: [{ id: 'x', kind: 'ink', page: 0, points: [], color: '#111111', width: 2 }] } }).overlays.d).toBeUndefined()
  })
})

describe('글 상자 서식(글꼴·크기·색)', () => {
  it('크기는 4~144 로 묶고 0.5 단위로 맞춘다', () => {
    expect(normalizeTextSize(9.5)).toBe(9.5)
    expect(normalizeTextSize(9.26)).toBe(9.5)
    expect(normalizeTextSize(9.2)).toBe(9)
    expect(normalizeTextSize(1)).toBe(TEXT_SIZE_MIN)
    expect(normalizeTextSize(999)).toBe(TEXT_SIZE_MAX)
    expect(createTextBox(0, 0, 0, { text: 'a', size: 7.5 }).size).toBe(7.5)
  })

  it('글꼴·배경색·테두리색은 저장했다 읽어도 남고, 나쁜 값은 버린다', () => {
    const box = createTextBox(0, 5, 6, { text: '원문처럼', size: 9.5, font: 'batang', fill: '#ffeecc', border: true, borderColor: '#336699', color: '#222222' })
    expect(box).toMatchObject({ font: 'batang', fill: '#ffeecc', border: true, borderColor: '#336699', size: 9.5 })
    const parsed = pdfOverlaysCodec.parse(pdfOverlaysCodec.serialize({ version: 1, overlays: { d: [box] } }))
    expect(parsed.overlays.d![0]).toEqual(box)
    const bad = parsePdfOverlays({ overlays: { d: [{ id: 'x', kind: 'text', page: 0, x: 1, y: 1, w: 100, text: 'a', size: 10, color: '#111111', font: '<script>', fill: 'pink', border: true, borderColor: 'red' }] } })
    const [item] = bad.overlays.d!
    expect(item).not.toHaveProperty('font')
    expect(item).not.toHaveProperty('fill')
    expect(item).not.toHaveProperty('borderColor')
  })

  it('예전 파일(글꼴·테두리색 없음, white/yellow 바탕)도 그대로 읽는다', () => {
    const old = parsePdfOverlays({ overlays: { d: [{ id: 'x', kind: 'text', page: 0, x: 1, y: 1, w: 100, text: 'a', size: 12, color: '#111111', fill: 'yellow', border: true }] } })
    expect(old.overlays.d![0]).toMatchObject({ fill: 'yellow', border: true, size: 12 })
    expect(old.overlays.d![0]).not.toHaveProperty('font')
    expect(textFillColor('yellow')).toBe('#fff3a8')
    expect(textFillColor('#abcdef')).toBe('#abcdef')
  })

  it('글꼴 값: 알려진 id 와 설치 글꼴 이름만 받고 CSS 로 바꾼다', () => {
    expect(isOverlayFont('batang')).toBe(true)
    expect(isOverlayFont('Noto Serif KR')).toBe(true)
    expect(isOverlayFont('a;b{}')).toBe(false)
    expect(isOverlayFont('')).toBe(false)
    expect(overlayFontCss(undefined)).toContain('--font-ui')
    expect(overlayFontCss('times')).toContain("'Times New Roman'")
    expect(overlayFontCss('Noto Serif KR')).toMatch(/^'Noto Serif KR', /u)
  })
})

describe('덮개 저장 파일: 모르는 것은 지우지 않는다', () => {
  it('긴 글 상자는 저장했다 읽어도 잘리지 않고, 상한을 넘는 글만 같은 상한으로 자른다', () => {
    const long = '가'.repeat(12_000)
    const box = createTextBox(0, 1, 2, { text: long })
    const reloaded = parsePdfOverlays(JSON.parse(JSON.stringify(serializePdfOverlays({ version: 1, overlays: { doc: [box] } }))))
    expect((reloaded.overlays.doc![0] as { text: string }).text).toBe(long)
    const edited = updateOverlay({ doc: [box] }, 'doc', box.id, { text: 'x'.repeat(TEXT_BOX_TEXT_LIMIT + 5) })
    expect((edited.doc![0] as { text: string }).text).toHaveLength(TEXT_BOX_TEXT_LIMIT)
  })

  it('모르는 종류의 항목과 모르는 값은 읽었다가 그대로 다시 쓴다', () => {
    const stamp = { id: 's1', kind: 'stamp', page: 0, label: 'OK' }
    const text = { id: 't1', kind: 'text', page: 0, x: 1, y: 2, w: 100, text: '안녕', size: 12, color: '#111111', rotation: 15 }
    const parsed = parsePdfOverlays({ version: 1, overlays: { doc: [text, stamp], other: [{ id: 'z', kind: 'future' }] } })
    expect(parsed.overlays.doc).toHaveLength(1)
    expect(parsed.overlays.other).toBeUndefined()
    const written = serializePdfOverlays(parsed)
    expect(written.overlays.doc).toContainEqual(expect.objectContaining({ id: 't1', rotation: 15 }))
    expect(written.overlays.doc).toContainEqual(stamp)
    expect(written.overlays.other).toEqual([{ id: 'z', kind: 'future' }])
    // 고친 뒤에도 모르는 값은 남는다
    const edited = updateOverlay(parsed.overlays, 'doc', 't1', { text: '고침' })
    expect(serializePdfOverlays({ ...parsed, overlays: edited }).overlays.doc).toContainEqual(expect.objectContaining({ id: 't1', rotation: 15, text: '고침' }))
  })
})

import { createImageBox, isSafeImageSrc } from './pdfOverlays'

describe('그림 상자(image)', () => {
  const src = `.iwae/pdf-images/${'a'.repeat(64)}.png`
  const entry = { id: 'i1', kind: 'image', page: 2, x: 10, y: 20, w: 200, h: 100, src, alt: '화면' }

  it('만들면 종류·자리·그림 경로를 그대로 담고, 빈 설명은 뺀다', () => {
    const box = createImageBox(1, 5, 6, 120, 80, src)
    expect(box).toMatchObject({ kind: 'image', page: 1, x: 5, y: 6, w: 120, h: 80, src })
    expect('alt' in box).toBe(false)
    expect(createImageBox(0, 0, 0, 10, 10, src, '설명').alt).toBe('설명')
    expect(new Set([createImageBox(0, 0, 0, 1, 1, src).id, createImageBox(0, 0, 0, 1, 1, src).id]).size).toBe(2)
  })

  it('읽고 다시 쓰면 같다', () => {
    const parsed = parsePdfOverlays({ version: 1, overlays: { doc: [entry] } })
    expect(parsed.overlays.doc).toEqual([entry])
    expect(serializePdfOverlays(parsed).overlays.doc).toEqual([entry])
  })

  it('안전한 그림 경로만 받는다(.iwae/pdf-images 바로 아래, .. · 절대 경로 · 다른 확장자는 안 된다)', () => {
    for (const good of [src, '.iwae/pdf-images/shot.jpg', '.iwae/pdf-images/a-b_c.1.JPEG', '.iwae/pdf-images/x.webp', '.iwae/pdf-images/x.gif']) expect(isSafeImageSrc(good)).toBe(true)
    for (const bad of [
      '.iwae/pdf-images/../../secret.png', '../.iwae/pdf-images/x.png', '/etc/passwd.png', 'C:/x.png', '.iwae\\pdf-images\\x.png',
      '.iwae/pdf-images/sub/x.png', '.iwae/other/x.png', '.iwae/pdf-images/x.svg', '.iwae/pdf-images/x.png.exe', '.iwae/pdf-images/.png', 'x.png', '', 3, null,
    ]) expect(isSafeImageSrc(bad)).toBe(false)
  })

  it('크기가 0 이하·숫자가 아니거나 경로가 안전하지 않은 항목은 버리지 않고 따로 들고 있다가 다시 쓴다', () => {
    const broken = [
      { ...entry, id: 'b1', w: 0 },
      { ...entry, id: 'b2', h: -4 },
      { ...entry, id: 'b3', x: Number.NaN },
      { ...entry, id: 'b4', y: 'a' },
      { ...entry, id: 'b5', src: '.iwae/pdf-images/../x.png' },
      { ...entry, id: 'b6', src: 'https://example.com/x.png' },
    ]
    const parsed = parsePdfOverlays({ version: 1, overlays: { doc: [entry, ...broken] } })
    expect(parsed.overlays.doc).toHaveLength(1)
    expect(serializePdfOverlays(parsed).overlays.doc).toHaveLength(7)
  })

  it('모르는 값은 그대로 두고, 쪽이 옮겨지면 같이 옮겨진다', () => {
    const parsed = parsePdfOverlays({ version: 1, overlays: { doc: [{ ...entry, crop: [1, 2] }] } })
    expect(serializePdfOverlays(parsed).overlays.doc?.[0]).toMatchObject({ crop: [1, 2] })
    const moved = remapOverlayPages(parsed.overlays, 'doc', new Map([[2, 0]]))
    expect(moved.doc?.[0]).toMatchObject({ kind: 'image', page: 0 })
    // 쪽이 없어지면 그림도 같이 빠진다
    expect(remapOverlayPages(parsed.overlays, 'doc', new Map([[0, 0]])).doc).toBeUndefined()
  })

  it('고치기·지우기는 다른 덮개와 같게 된다', () => {
    const box = createImageBox(0, 1, 2, 30, 40, src)
    const all = addOverlay({}, 'doc', box)
    expect(updateOverlay(all, 'doc', box.id, { x: 9, w: 99 }).doc?.[0]).toMatchObject({ x: 9, w: 99, h: 40 })
    expect(removeOverlay(all, 'doc', box.id).doc).toBeUndefined()
  })
})
