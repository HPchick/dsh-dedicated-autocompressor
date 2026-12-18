import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'

const row = z.object({
  seq: z.int().nonnegative(), id: z.string().min(1), title: z.string().max(80),
  note: z.string().max(3000), version: z.string(), used: z.int().nonnegative(),
})
const visible = row.omit({ id: true, used: true })
const stored = z.object({ clock: z.int().nonnegative(), rows: z.array(row) })
function bounded({ clock, rows }) {
  // Reads refresh the age but never change the order or the prompt prefix.
  const keep = rows.filter(item => item.used <= clock && clock - item.used < 6)
  while (keep.length > 12 || Buffer.byteLength(JSON.stringify(keep)) > 64 * 1024) {
    const oldest = Math.min(...keep.map(row => row.used))
    keep.splice(keep.findLastIndex(row => row.used === oldest), 1)
  }
  return { clock, rows: keep }
}
const identity = (header, inherited) => createHash('sha256').update(JSON.stringify([
  header.id, header.createdAt, header.parentSession, header.cwd, inherited,
])).digest('hex')
const sessionKey = session => identity(session.header, session.inheritedEventCount)

// Only summaries and stable pointers are kept here. A source text lookup
// always revalidates the pointer against the calling agent's own journal.
export async function openArchive(ctx) {
  const state = new Map()
  const pending = new Map()
  const rows = session => (state.get(sessionKey(session))?.rows ?? []).filter(item =>
    item.seq >= session.inheritedEventCount && item.seq < session.seq &&
    session.eventAt(item.seq)?.data.compactionId === item.id)
  let unit, writes = Promise.resolve()
  const backend = ctx.get('storage.backend.json')
  if (backend?.kv) {
    try {
      const store = await backend.kv.open({ name: 'dac_recall', layout: 'per-record',
        version: 1, tables: ['windows'], hasGlobal: false })
      ctx.effect(() => async () => { await writes; await store.close() })
      const { tables } = await store.loadAll()
      for (const [key, value] of Object.entries(tables.windows)) {
        const parsed = stored.safeParse(value)
        if (parsed.success) state.set(key, bounded(parsed.data))
      }
      unit = store
    } catch {
      ctx.logger.warn('无法加载召回记录，本次仅在内存中保留。')
    }
  }
  function save(key, value) {
    value = bounded(value)
    if (value.rows.length) state.set(key, value)
    else state.delete(key)
    if (!unit) return
    const task = writes.then(() => value.rows.length
      ? unit.putRecord('windows', key, value) : unit.deleteRecord('windows', key))
    writes = task.catch(() => ctx.logger.warn('召回记录写入失败，本次更新只在内存中生效。'))
    return task
  }
  ctx.on('session/flush', () => writes)

  await ctx.sessionProjections.register({
    key: 'dacRecall', stateVersion: 1,
    stateSchema: z.object({ key: z.string(), seq: z.number() }),
    init: (header, inherited) => ({ key: identity(header, inherited), seq: -1 }),
    apply: (before, event) => ['compaction/end', 'command/done'].includes(event.type)
      ? { key: before.key, seq: event.seq } : before,
    wire: {
      summary: false, viewSchema: z.array(visible),
      view: ({ key }) => state.get(key)?.rows ?? [],
    },
  })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'compaction/start') {
      pending.set(session.id, { session, id: event.data.compactionId })
      return
    }
    const active = pending.get(session.id)
    if (active?.session !== session) return
    if (event.type === 'compaction/end') pending.delete(session.id)
    if (!active.enabled) return
    if (event.type === 'compaction/summary' && event.data.compactionId === active.id) active.source = event
    if (event.type !== 'user/message' || event.data.source.kind !== 'compact-checkpoint' ||
        event.data.source.compactionId !== active.id || !active.source) return
    const source = active.source
    if (!event.sourceEventSeqs?.includes(source.seq)) return
    const key = sessionKey(session)
    const clock = (state.get(key)?.clock ?? 0) + 1
    const main = source.data.summary.map(b => b.text).join('').trim()
    const title = (active.title || main.replace(/\s+/g, ' ')).slice(0, 80).toWellFormed()
    const full = active.note || (main === title ? '' : main)
    const note = full.length > 3000 ? full.slice(0, 2960).toWellFormed() + '\n[…详见原文]' : full
    const record = { seq: source.seq, id: active.id, title, note, version: randomUUID(), used: clock }
    save(key, { clock, rows: [record, ...rows(session)] })
    delete active.source
  })
  ctx.on('session/disposed', session => pending.delete(session.id))
  async function change(session, request) {
    const key = sessionKey(session)
    const data = state.get(key)
    const previous = data?.rows.find(item => item.seq === request.entry)
    if (!previous || previous.version !== request.version) return { kind: 'error', text: '记录已更新或过期，请重新打开历史摘要。' }
    if (request.action === 'forget') {
      await save(key, { ...data, rows: data.rows.filter(item => item !== previous) })
      return { kind: 'success', text: '已移除本窗口的召回条目。' }
    }
    const edit = visible.safeParse({ ...previous, title: request.title, note: request.text })
    if (!edit.success || !edit.data.title.trim()) return { kind: 'error', text: '标题需为 1–80 个字符，扩展摘要最多 3000 个字符。' }
    await save(key, { ...data, rows: data.rows.map(item => item === previous
      ? { ...previous, ...edit.data, version: randomUUID(), used: data.clock } : item) })
    return { kind: 'success', text: '已更新扩展摘要。' }
  }
  function touch(session, ids) {
    const key = sessionKey(session)
    const data = state.get(key)
    if (!data?.rows.some(row => ids.has(row.seq) && row.used !== data.clock)) return
    save(key, { ...data, rows: data.rows.map(row => ids.has(row.seq) ? { ...row, used: data.clock } : row) })
  }
  return { rows, change, pending, touch }
}
