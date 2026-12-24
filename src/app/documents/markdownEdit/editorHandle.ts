import type { SourceFormat } from '../../../core/markdownSourceEdit'

/** 서식 단추가 누르는 명령(「편집」과 「원문」이 같은 이름으로 받는다) */
export type FormatCommand = SourceFormat

export type TableOperation = 'rowBefore' | 'rowAfter' | 'columnBefore' | 'columnAfter' | 'deleteRow' | 'deleteColumn' | 'deleteTable'

/** 커서가 놓인 자리의 서식(서식 줄의 눌림 표시) */
export interface FormatState {
  /** 'paragraph' · 'h1' … 'h6' · 'codeBlock' */
  readonly block: FormatCommand
  readonly bold: boolean
  readonly italic: boolean
  readonly strike: boolean
  readonly code: boolean
  readonly link: boolean
  readonly bullet: boolean
  readonly number: boolean
  readonly task: boolean
  readonly quote: boolean
  readonly inTable: boolean
}

export const IDLE_FORMAT_STATE: FormatState = {
  block: 'paragraph', bold: false, italic: false, strike: false, code: false, link: false, bullet: false, number: false, task: false, quote: false, inTable: false,
}

/** 편집 칸(「편집」의 Tiptap · 「원문」의 글 칸)을 서식 줄이 다루는 손잡이 */
export interface EditorHandle {
  focus(): void
  run(command: FormatCommand): void
  /** 고른 글(없으면 주소 자체)에 링크를 건다. 빈 주소면 링크를 뗀다 */
  setLink(url: string): void
  /** 커서가 놓인 링크의 주소(없으면 null) */
  linkAt(): string | null
  insertImage(link: string, alt: string): void
  /** 화면의 한 점(끌어 놓은 자리)에 커서를 놓는다. 자리를 못 구하면 커서를 그대로 둔다 */
  placeCaret(x: number, y: number): void
  table(operation: TableOperation): void
  state(): FormatState
}
