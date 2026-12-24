import { isValidSourceTarget, normalizeSourceTarget, type DocSource } from '../../core/docSources'
import { t } from '../../i18n'
import { recordUndo } from '../undoStack'
import { op, type McpDeps, type OpContext, type OpDef } from './types'

type Sources = NonNullable<McpDeps['docSources']>

function requireSources(ctx: OpContext): Sources {
  if (ctx.deps.docSources === undefined) throw new Error('문서 출처를 다룰 수 없습니다(Vault가 열려 있지 않습니다).')
  return ctx.deps.docSources
}

/** 알약·변경 목록에 보일 대상 이름(문서 id 대신 제목) */
export function docTitleOf(ctx: OpContext, docId: string): string {
  return ctx.deps.app?.docs.find((doc) => doc.docId === docId)?.title ?? ''
}

const sourceList = (args: Record<string, unknown>, ctx: OpContext) => {
  const store = requireSources(ctx)
  const docId = typeof args.doc_id === 'string' ? args.doc_id : undefined
  const entries = Object.entries(store.all()).filter(([id]) => docId === undefined || id === docId)
  return {
    documents: entries.map(([id, list]) => ({ doc_id: id, sources: list })),
    sources: entries.flatMap(([id, list]) => list.map((source) => ({ doc_id: id, ...source }))),
  }
}

/** 없는 문서에 출처를 달지 않는다: 서재 목록에 없으면 열어 본다 */
async function requireDoc(ctx: OpContext, docId: string): Promise<void> {
  if (ctx.deps.app?.docs.some((doc) => doc.docId === docId) === true) return
  await ctx.deps.loadPdfById(docId).catch(() => { throw new Error(`doc_id not found: ${docId}. list_documents로 doc_id를 확인하세요.`) })
}

const sourceAdd = async (args: Record<string, unknown>, ctx: OpContext) => {
  const store = requireSources(ctx)
  if (typeof args.doc_id !== 'string') throw new Error('doc_id가 필요합니다.')
  const docId = args.doc_id
  if (!Array.isArray(args.sources) || args.sources.length === 0) throw new Error('sources 배열이 필요합니다.')
  await requireDoc(ctx, docId)
  const added: string[] = []
  const skipped: { target: string; reason: string }[] = []
  for (const input of args.sources as Record<string, unknown>[]) {
    const target = typeof input.target === 'string' ? normalizeSourceTarget(input.target) : ''
    if (!isValidSourceTarget(target)) { skipped.push({ target, reason: '주소(https://…)나 경로가 올바르지 않습니다.' }); continue }
    const ok = store.add(docId, { target, label: typeof input.label === 'string' ? input.label : '', note: typeof input.note === 'string' ? input.note : '' })
    if (!ok) { skipped.push({ target, reason: '이미 있습니다.' }); continue }
    added.push(target)
    // all() 은 다시 그리기 전까지 옛 목록일 수 있다. 새 id 는 되돌릴 때 주소로 찾는다
    let made: DocSource | undefined
    recordUndo({
      key: `source:${docId}:${target}`,
      undo: () => {
        made = (store.all()[docId] ?? []).find((item) => item.target === target)
        if (made !== undefined) store.remove(docId, made.id)
      },
      redo: () => { if (made !== undefined) store.restore(docId, made) },
    })
  }
  ctx.change.target = docTitleOf(ctx, docId)
  ctx.change.count += added.length
  ctx.change.summary = t('출처 {count}개 추가', { count: added.length })
  return { added, ...(skipped.length > 0 ? { skipped } : {}) }
}

const sourceUpdate = (args: Record<string, unknown>, ctx: OpContext) => {
  const store = requireSources(ctx)
  if (typeof args.doc_id !== 'string' || typeof args.id !== 'string') throw new Error('doc_id와 id가 필요합니다.')
  const docId = args.doc_id
  const id = args.id
  const previous = (store.all()[docId] ?? []).find((item) => item.id === id)
  if (previous === undefined) throw new Error(`없는 출처입니다: ${id}`)
  const target = typeof args.target === 'string' ? normalizeSourceTarget(args.target) : undefined
  if (target !== undefined && !isValidSourceTarget(target)) throw new Error('target이 올바르지 않습니다.')
  const patch = {
    ...(target === undefined ? {} : { target }),
    ...(typeof args.label === 'string' ? { label: args.label } : {}),
    ...(typeof args.note === 'string' ? { note: args.note } : {}),
  }
  store.update(docId, id, patch)
  recordUndo({
    key: `source:${docId}:${id}`,
    // note 를 비워 주어야 새로 적은 설명이 지워진다(undefined 는 「그대로」)
    undo: () => store.update(docId, id, { target: previous.target, label: previous.label, note: previous.note ?? '' }),
    redo: () => store.update(docId, id, patch),
  })
  ctx.change.target = docTitleOf(ctx, docId)
  ctx.change.count += 1
  ctx.change.summary = t('출처 고침')
  return { updated: id }
}

const sourceRemove = (args: Record<string, unknown>, ctx: OpContext) => {
  const store = requireSources(ctx)
  if (typeof args.doc_id !== 'string' || !Array.isArray(args.ids)) throw new Error('doc_id와 ids 배열이 필요합니다.')
  const docId = args.doc_id
  const have = new Map<string, DocSource>((store.all()[docId] ?? []).map((item) => [item.id, item]))
  const removed = (args.ids as unknown[]).filter((id): id is string => typeof id === 'string' && have.has(id))
  for (const id of removed) {
    const snapshot = have.get(id)!
    store.remove(docId, id)
    // 지운 출처는 기록에 남기고, 되돌리면 같은 id 로 되살린다(앞선 고침의 되돌리기가 id 로 찾는다)
    recordUndo({
      key: `source:${docId}:${id}`,
      undo: () => store.restore(docId, snapshot),
      redo: () => store.remove(docId, id),
    })
  }
  ctx.change.target = docTitleOf(ctx, docId)
  ctx.change.count += removed.length
  ctx.change.summary = t('출처 {count}개 뺌', { count: removed.length })
  return { removed, note: 'Soft delete: ai_undo restores them.' }
}

export const sourceOps: Record<string, OpDef> = {
  source_list: op('read', sourceList),
  source_add: op('write', sourceAdd),
  source_update: op('write', sourceUpdate),
  source_remove: op('write', sourceRemove),
}
