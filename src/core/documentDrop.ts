import { isOpenableDocumentPath } from './documentFormat'

// .ppt·.pptx 는 그대로 넣지 않고, 물어본 뒤 PDF 로 바꿔 넣는다(App)
const CONVERTIBLE_EXTENSIONS = ['.ppt', '.pptx'] as const

function isSupportedDocumentPath(path: string) {
  const normalized = path.toLocaleLowerCase()
  return isOpenableDocumentPath(path) || CONVERTIBLE_EXTENSIONS.some((extension) => normalized.endsWith(extension))
}

export function partitionDroppedDocumentPaths(paths: readonly string[]) {
  const accepted: string[] = []
  const rejected: string[] = []
  const seen = new Set<string>()

  for (const path of paths) {
    const normalized = path.toLocaleLowerCase()
    if (seen.has(normalized)) continue
    seen.add(normalized)

    if (!path.trim() || /[\\/]$/.test(path) || !isSupportedDocumentPath(path)) {
      rejected.push(path)
      continue
    }

    accepted.push(path)
  }

  return { accepted, rejected }
}

/** PowerPoint 마다 만들 PDF 의 이름. 이름이 같은 파일(deck.ppt · deck.pptx, 다른 폴더의 같은 이름)은 번호를 붙여 서로 덮지 않게 한다 */
export function convertedPdfNames(paths: readonly string[]): { readonly path: string; readonly name: string }[] {
  const taken = new Set<string>()
  return paths.map((path) => {
    const stem = (path.split(/[\\/]/u).at(-1) ?? 'slides').replace(/\.pptx?$/iu, '')
    let name = `${stem}.pdf`
    for (let copy = 2; taken.has(name.toLocaleLowerCase()); copy += 1) name = `${stem} (${copy}).pdf`
    taken.add(name.toLocaleLowerCase())
    return { path, name }
  })
}
