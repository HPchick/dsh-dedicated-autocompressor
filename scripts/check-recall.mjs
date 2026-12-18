// Offline only. Markdown exports lose message IDs and boundaries, so build
// synthetic compaction spans for retrieval checks, not billing comparisons.
import { createReadStream, readdirSync, statSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { search } from '../src/recall.mjs'
import { resolveTokenizer } from '../src/tokenizers.mjs'

async function parse(path, report) {
  const messages = []
  let detail = false, role, toolFence, answerFence
  let lines = []
  function flush() {
    const text = lines.join('\n').trim()
    if (text && role) {
      report.roles[role]++
      messages.push({ role, content: [{ type: 'text', text }] })
    }
    lines = []
    role = undefined
  }
  const file = createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })
  for await (let line of file) {
    report.lines++
    if (report.lines === 1 && /^\uFEFF?# /.test(line)) continue
    line = line.replace(/[A-Za-z0-9+/=_-]{512,}/g, data => {
      report.payloadChars += data.length
      return '[encoded payload omitted]'
    }).replace(/!\[[^\]]*\]\([^)]*\)/g, '[image]')
    if (!detail && !answerFence && /^<details><summary>\d+ previous messages?<\/summary>/.test(line)) {
      flush()
      detail = true
      report.folds++
      continue
    }
    if (detail) {
      // Earlier exports quote nested tool output. Only explicit result
      // fences are accepted. Never import reasoning or executable calls.
      if (line === '</details>') {
        flush()
        detail = false
        toolFence = undefined
        continue
      }
      const body = line.replace(/^> ?/, '')
      if (toolFence) {
        if (body.trim() === toolFence) { flush(); toolFence = undefined }
        else lines.push(body)
      } else {
        const marker = /^(\x60{3,}|~{3,})text\s*$/.exec(body)
        if (marker) { toolFence = marker[1]; role = 'tool' }
      }
      continue
    }
    const quoted = !answerFence && /^>( |$)/.test(line)
    if (!line.trim() && !role) continue
    if (!line.trim() && role === 'user') { flush(); continue }
    const current = quoted ? 'user' : 'assistant'
    if (role !== current) flush()
    role = current
    if (!quoted) {
      const marker = /^(\x60{3,}|~{3,})/.exec(line)?.[1]
      if (marker && (!answerFence || line.trim() === answerFence)) answerFence = answerFence ? undefined : marker
    }
    lines.push(quoted ? line.replace(/^> ?/, '') : line)
  }
  flush()
  return messages
}

export async function readExport(path) {
  const report = { bytes: statSync(path).size, lines: 0, payloadChars: 0, folds: 0,
    roles: { user: 0, assistant: 0, tool: 0 }, visibleTextTokens: 0, probes: 0, found: 0,
    firstPage: 0, over40Pages: 0, maxPages: 0, maxPageTokens: 0 }
  return { messages: await parse(path, report), report }
}

async function main() {
  const path = process.argv[2] ?? join('samples', readdirSync('samples').find(name => /\.txt$/i.test(name)))
  const { messages, report } = await readExport(path)
  const tokenizer = resolveTokenizer('local', 'deepseek-flash')
  const events = messages.map(message => ({ type: message.role === 'tool' ? 'tool/result' : message.role + '/message',
    data: { source: { kind: message.role } }, message }))
  const session = { id: 'offline', inheritedEventCount: 0, eventAt: i => events[i], deriveEventMessage: e => e.message }
  const records = []
  const buckets = { user: [], assistant: [], tool: [] }
  for (const [seq, message] of messages.entries()) {
    const text = message.content[0].text
    report.visibleTextTokens += tokenizer.count(text)
    if (text.length >= 8) buckets[message.role].push(seq)
  }
  const size = Math.max(1, Math.ceil(messages.length / 6))
  for (let start = 0; start < messages.length; start += size) {
    const seq = events.length
    const shadowedSeqs = Array.from({ length: Math.min(size, messages.length - start) }, (_, i) => start + i)
    events.push({ type: 'compaction/summary', data: { compactionId: String(seq), shadowedSeqs } })
    records.unshift({ seq, id: String(seq), title: 'Sample' })
  }
  for (const bucket of Object.values(buckets)) {
    const count = Math.min(12, bucket.length)
    for (let i = 0; i < count; i++) {
      const seq = bucket[Math.floor(i * (bucket.length - 1) / Math.max(1, count - 1))]
      const text = messages[seq].content[0].text
      const at = Math.max(0, Math.floor(text.length / 2) - 16)
      const query = text.slice(at, at + 32).trim()
      if (!query) continue
      report.probes++
      let cursor
      for (let page = 1; page <= 512; page++) {
        const output = search(session, records, { query, cursor }, tokenizer)
        report.maxPageTokens = Math.max(report.maxPageTokens, tokenizer.count(output))
        const { hits, next } = JSON.parse(output)
        if (hits.some(hit => hit.seq === seq && hit.text.includes(query))) {
          report.found++
          if (page === 1) report.firstPage++
          if (page > 40) report.over40Pages++
          report.maxPages = Math.max(report.maxPages, page)
          break
        }
        if (!next) break
        cursor = next
      }
    }
  }
  console.log(JSON.stringify(report))
  if (!report.probes || report.found < report.probes || report.maxPageTokens > 4096) process.exitCode = 1
}
if (import.meta.main) main().catch(() => { console.error('Offline export check failed. No conversation text was written.'); process.exitCode = 1 })
