import { MarkdownConflictError, markdownAbsolutePath, readMarkdownDisk, writeMarkdownDisk, type MarkdownDiskText } from '../../../bridge/markdownFile'
import { ConflictSignal, MarkdownEditSession } from '../../../core/markdownEditSession'
import { t } from '../../../i18n'
import { EDITOR_FLUSH_TIMEOUT_MS, settleWithin } from '../../editorFlush'
import { registerSaveFlusher } from '../../notes/useCanvasAutosave'

/**
 * 살아 있는 Markdown 편집 세션의 목록. 칸이 사라져도 저장하지 못한 고침(충돌 · 저장 실패 · 저장 중)이 있는 세션은 버리지 않고
 * 맡아 두었다가(parked) 같은 Vault 의 같은 파일을 다시 열면 그 칸이 이어받는다. 저장이 끝난 세션은 바로 버린다.
 * 창을 닫기 · Vault 를 바꾸기 전(flushCanvasSaves)에는 여기 남은 것까지 저장해 보고, 못 하면 실패로 알린다.
 */
export interface MarkdownSessionEntry {
  readonly vaultRoot: string
  /** 탭 경로(Vault 상대 경로 · 참조 문서의 절대 경로). 앱에서 이름을 바꾸거나 옮기면 따라 바뀐다 */
  path: string
  readonly session: MarkdownEditSession
  /** 저장이 끝났을 때 앱에 알린다(지금 이 세션을 쥔 칸의 것) */
  onSaved: (path: string, text: string) => void
  /** 앱에서 파일을 지웠다: 더는 쓰지 않는다 */
  dropped: boolean
  /** 파일이 밖에서 없어져 저장할 수 없다고 이미 한 번 알렸다 */
  missingReported: boolean
}

/** 저장 등록 이름: Markdown 과 상관없는 저장(PDF 쪽 편집)은 이것을 건너뛴다 */
export const MARKDOWN_SAVE_KEY = 'markdown-edit'

const live = new Set<MarkdownSessionEntry>()
/** live 가운데 칸이 없는 것 */
const parked = new Set<MarkdownSessionEntry>()

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const isUnsaved = ({ state }: MarkdownEditSession): boolean => state.dirty || state.saving || state.conflict !== null

export function createMarkdownSession(vaultRoot: string, path: string, disk: MarkdownDiskText, onSaved: (path: string, text: string) => void): MarkdownSessionEntry {
  const absolute = () => markdownAbsolutePath(vaultRoot, entry.path)
  const session = new MarkdownEditSession({
    initial: disk,
    io: {
      read: async () => readMarkdownDisk(await absolute()),
      write: async (text, bom, expectedHash) => {
        try {
          return await writeMarkdownDisk(vaultRoot, await absolute(), text, bom, expectedHash)
        } catch (error) {
          if (error instanceof MarkdownConflictError) throw new ConflictSignal(error.message)
          throw error
        }
      },
    },
    onSaved: (text) => entry.onSaved(entry.path, text),
    errorText: errorMessage,
  })
  const entry: MarkdownSessionEntry = { vaultRoot, path, session, onSaved, dropped: false, missingReported: false }
  live.add(entry)
  return entry
}

/** 이 파일을 지금 고치는 칸의 글(아직 저장 전인 것까지). 고치는 세션이 없으면 null */
export function markdownSessionText(vaultRoot: string, path: string): string | null {
  const entry = [...live].reverse().find((item) => item.vaultRoot === vaultRoot && item.path === path)
  return entry === undefined ? null : entry.session.text()
}

/** 맡아 둔 세션을 이어받는다. 없으면 null */
export function claimMarkdownSession(vaultRoot: string, path: string): MarkdownSessionEntry | null {
  const entry = [...parked].reverse().find((item) => item.vaultRoot === vaultRoot && item.path === path)
  if (entry === undefined) return null
  parked.delete(entry)
  entry.missingReported = false
  return entry
}

function discard(entry: MarkdownSessionEntry): void {
  parked.delete(entry)
  live.delete(entry)
  entry.session.dispose()
}

/** 지금 저장하고, 쓰는 도중에 더 고친 것까지 내려간 뒤 돌아온다(충돌 · 오류면 거기서 멈춘다) */
async function saveAll(session: MarkdownEditSession): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await session.saveNow()
    const { dirty, conflict, error } = session.state
    if (!dirty || conflict !== null || error !== null) return
  }
}

/** 칸이 사라진다. 저장이 끝나면 버리고, 남은 고침이 있으면 맡아 둔다 */
export function releaseMarkdownSession(entry: MarkdownSessionEntry): void {
  if (entry.dropped) { discard(entry); return }
  const { session } = entry
  // 곧 사라질 편집 칸 대신 지금 글을 세션이 쥔다
  session.adopt(session.text())
  parked.add(entry)
  void saveAll(session).finally(() => {
    // 그 사이 다시 연 칸이 이어받았으면 건드리지 않는다
    if (parked.has(entry) && !isUnsaved(session)) discard(entry)
  })
}

/** 앱에서 파일 · 폴더의 이름을 바꾸거나 옮겼다 */
export function retargetMarkdownSessions(vaultRoot: string, move: (path: string) => string): void {
  for (const entry of live) {
    if (entry.vaultRoot === vaultRoot) entry.path = move(entry.path)
  }
}

/** 앱에서 파일 · 폴더를 휴지통으로 옮겼다: 남은 고침은 버린다(되살리지 않는다) */
export function dropMarkdownSessions(vaultRoot: string, removed: (path: string) => boolean): void {
  for (const entry of [...live]) {
    if (entry.vaultRoot !== vaultRoot || !removed(entry.path)) continue
    entry.dropped = true
    discard(entry)
  }
}

/** 테스트용: 남은 세션을 모두 버린다 */
export function resetMarkdownSessions(): void {
  for (const entry of [...live]) discard(entry)
}

/** 남은 고침을 모두 저장한다. 저장하지 못한 문서가 있으면 던진다 */
async function flushMarkdownSessions(): Promise<void> {
  const failed: string[] = []
  await Promise.all([...live].map(async (entry) => {
    const { session } = entry
    await settleWithin(saveAll(session), EDITOR_FLUSH_TIMEOUT_MS)
    if (entry.dropped) return
    if (!isUnsaved(session)) {
      if (parked.has(entry)) discard(entry)
      return
    }
    // 닫힌 문서의 파일이 밖에서 없어졌으면 다시 열어 풀 길이 없다: 한 번만 알리고 더는 막지 않는다(글은 남겨 둔다)
    if (parked.has(entry) && !session.state.saving) {
      let missing = false
      await settleWithin(markdownAbsolutePath(entry.vaultRoot, entry.path).then(readMarkdownDisk).catch(() => { missing = true }), EDITOR_FLUSH_TIMEOUT_MS)
      if (missing) {
        if (entry.missingReported) return
        entry.missingReported = true
      }
    }
    failed.push(entry.path)
  }))
  if (failed.length > 0) throw new Error(t('저장하지 못한 Markdown 문서가 있습니다: {names}', { names: failed.join(', ') }))
}

registerSaveFlusher(MARKDOWN_SAVE_KEY, flushMarkdownSessions)
