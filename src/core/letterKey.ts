/**
 * 키 입력에서 글자·숫자 키를 읽는다. 한글 입력기가 한글 모드면 WebView2 가 key 를 'ㅊ' 처럼 한글로 주므로
 * (물리 키 code 는 'KeyC' 그대로) key 가 ASCII 한 글자가 아닐 때는 code 에서 읽는다.
 * 글자·숫자를 읽을 수 없으면 null.
 */
export function letterKeyOf(event: Pick<KeyboardEvent, 'key'> & Partial<Pick<KeyboardEvent, 'code'>>): string | null {
  const key = event.key
  if (typeof key === 'string' && /^[\x20-\x7e]$/u.test(key)) return key.toLowerCase()
  const code = event.code
  if (typeof code !== 'string') return null
  const letter = /^Key([A-Z])$/u.exec(code)
  if (letter !== null) return letter[1]?.toLowerCase() ?? null
  const digit = /^Digit([0-9])$/u.exec(code)
  return digit !== null ? digit[1] ?? null : null
}
