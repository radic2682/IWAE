/** 그림 크게 보기: 배율·위치 계산(화면과 상관없는 순수 함수) */
export const MIN_SCALE = 0.1
export const MAX_SCALE = 8
export const VIEWER_MARGIN = 32

export interface ViewTransform {
  readonly scale: number
  /** 그림 왼쪽 위가 창 왼쪽 위에서 떨어진 거리(px) */
  readonly x: number
  readonly y: number
}

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1
  return Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE)
}

/** 창에 맞춘 배율: 여백을 남기고 꼭 맞추되, 작은 그림은 원래 크기보다 키우지 않는다 */
export function fitScale(width: number, height: number, viewWidth: number, viewHeight: number, margin = VIEWER_MARGIN): number {
  if (width <= 0 || height <= 0) return 1
  const room = Math.min((viewWidth - margin * 2) / width, (viewHeight - margin * 2) / height)
  if (!(room > 0)) return MIN_SCALE
  return clampScale(Math.min(1, room))
}

/** 그림을 창 가운데에 놓는다 */
export function centerTransform(scale: number, width: number, height: number, viewWidth: number, viewHeight: number): ViewTransform {
  return { scale, x: (viewWidth - width * scale) / 2, y: (viewHeight - height * scale) / 2 }
}

/** 창 안의 한 점(px,py)이 가리키는 그림 자리를 그대로 두고 배율만 바꾼다 */
export function zoomAround(view: ViewTransform, nextScale: number, px: number, py: number): ViewTransform {
  const scale = clampScale(nextScale)
  const ratio = scale / view.scale
  return { scale, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }
}

/** 휠 한 번(deltaY)이 바꾸는 배율. 위로 굴리면 커진다 */
export function wheelFactor(deltaY: number): number {
  return Math.pow(1.0018, -Math.max(-240, Math.min(240, deltaY)))
}

export function percentOf(scale: number): number {
  return Math.round(scale * 100)
}
