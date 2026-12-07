/**
 * 나란히 보기의 스크롤 맞춤. 원문 줄 번호(0 부터)를 사이에 두고 두 쪽의 위치를 서로 옮긴다.
 * - 원문 쪽: 줄마다 위에서부터의 높이(lineTops). 긴 줄이 접혀 여러 줄이 되므로 줄 번호와 높이는 비례하지 않는다.
 * - 미리보기 쪽: 맨 위 블록마다 [from, to) 원문 줄과 화면 위치(top · height).
 */

export interface PreviewBlock {
  readonly from: number
  readonly to: number
  readonly top: number
  readonly height: number
}

/** 스크롤 위치(px)에 있는 원문 줄(소수: 그 줄 안의 비율까지) */
export function lineAtScroll(lineTops: readonly number[], scrollTop: number): number {
  if (lineTops.length === 0) return 0
  let low = 0
  let high = lineTops.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (lineTops[mid]! <= scrollTop) low = mid
    else high = mid - 1
  }
  const next = lineTops[low + 1]
  if (next === undefined || next <= lineTops[low]!) return low
  return low + Math.min(Math.max((scrollTop - lineTops[low]!) / (next - lineTops[low]!), 0), 1)
}

/** 원문 줄(소수)이 있는 높이(px) */
export function scrollOfLine(lineTops: readonly number[], line: number, totalHeight: number): number {
  if (lineTops.length === 0) return 0
  const index = Math.min(Math.max(Math.floor(line), 0), lineTops.length - 1)
  const top = lineTops[index]!
  const next = lineTops[index + 1] ?? totalHeight
  return top + (next - top) * Math.min(Math.max(line - index, 0), 1)
}

/** 원문 줄에 해당하는 미리보기 위치(px). 블록 사이의 빈 줄은 앞 블록 끝으로 본다 */
export function previewScrollForLine(blocks: readonly PreviewBlock[], line: number): number {
  if (blocks.length === 0) return 0
  let found = blocks[0]!
  for (const block of blocks) {
    if (block.from <= line) found = block
    else break
  }
  const span = Math.max(found.to - found.from, 1)
  return found.top + found.height * Math.min(Math.max((line - found.from) / span, 0), 1)
}

/** 미리보기 위치(px)에 해당하는 원문 줄(소수) */
export function lineForPreviewScroll(blocks: readonly PreviewBlock[], scrollTop: number): number {
  if (blocks.length === 0) return 0
  let found = blocks[0]!
  for (const block of blocks) {
    if (block.top <= scrollTop) found = block
    else break
  }
  const ratio = found.height > 0 ? Math.min(Math.max((scrollTop - found.top) / found.height, 0), 1) : 0
  return found.from + (found.to - found.from) * ratio
}

/** 미리보기의 data-line="처음-끝" 표시를 읽는다 */
export function parseLineRange(value: string | undefined): { readonly from: number; readonly to: number } | null {
  const match = /^(\d+)-(\d+)$/u.exec(value ?? '')
  return match === null ? null : { from: Number(match[1]), to: Number(match[2]) }
}
