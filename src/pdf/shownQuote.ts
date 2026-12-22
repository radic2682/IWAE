/**
 * 화면에 고른 채로 보이는 문서 글. PDF 선택은 브라우저 선택이 아니고, Markdown 은 새 메모 칸이 포커스를 가져가면
 * 브라우저 선택이 사라져서 Ctrl+F 가 읽을 곳이 따로 필요하다. useShownQuote 가 올리고 거둔다.
 */
const shown: { readonly quote: string }[] = []

/** 고른 글을 올린다. 돌려주는 함수를 부르면 거둔다 */
export function showQuote(quote: string): () => void {
  const entry = { quote }
  shown.push(entry)
  return () => {
    const at = shown.indexOf(entry)
    if (at >= 0) shown.splice(at, 1)
  }
}

/** 가장 나중에 고른 글(없으면 빈 글) */
export function shownQuote(): string {
  return shown[shown.length - 1]?.quote ?? ''
}
