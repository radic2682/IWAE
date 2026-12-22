/**
 * 지금 브라우저 선택(또는 커서)이 들어 있는 글 쓰는 칸. 없으면 null.
 * 바깥을 눌렀다고 선택을 걷을 때, 다른 편집기에서 고른 글까지 지우지 않으려고 본다
 */
export function editableOfSelection(): Element | null {
  const node = window.getSelection()?.anchorNode ?? null
  const element = node instanceof Element ? node : node?.parentElement ?? null
  return element?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])') ?? null
}
