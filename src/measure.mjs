// Message objects in the DSH surface are immutable. Never retain the transcript
// after DSH has released it, and never reuse counts across tokenizers.
const caches = new WeakMap()
const empty = () => ({ total: 0, chinese: 0, english: 0, other: 0 })
function add(to, from) {
  for (const key of ['total', 'chinese', 'english', 'other']) to[key] += from[key]
}

function measureMessage(tokenizer, message, meter) {
  let cache = caches.get(tokenizer)
  if (!cache) caches.set(tokenizer, cache = new WeakMap())
  const saved = cache.get(message)
  if (saved) return saved
  const result = empty()
  let media = false
  for (const block of message.content) {
    if (block.type === 'image' || block.type === 'file') {
      media = true
      continue
    }
    const text = block.type === 'text' || block.type === 'reasoning'
      ? block.text : JSON.stringify(block)
    add(result, tokenizer.breakdown(text))
  }
  // Approximate role delimiters, never encode DSH's internal IDs and replay state.
  const overhead = 5 + (message.toolCallId ? tokenizer.count(message.toolCallId) : 0)
  result.total += overhead
  result.other += overhead
  if (media) {
    const extra = Math.max(0, meter.estimateMessage(message) - result.total)
    result.total += extra
    result.other += extra
  }
  if (Object.isFrozen(message)) cache.set(message, result)
  return result
}

export function countRequest(tokenizer, messages, tools, meter) {
  const stats = empty()
  for (const message of messages) add(stats, measureMessage(tokenizer, message, meter))
  const schema = tools?.length ? tokenizer.breakdown(JSON.stringify(tools)) : empty()
  add(stats, schema)
  return { ...stats, tools: schema.total }
}

export function measureStep(ctx, session, selection, pending, tokenizer) {
  const meter = ctx.tokenMeter
  const header = session.requestHeader()
  const same = header?.config.provider === selection.provider && header?.config.model === selection.model
  const measured = meter.measure(session, !header || same ? header : {
    ...header, config: { ...selection },
  })
  if (!tokenizer) {
    const added = pending.reduce((n, m) => n + meter.estimateMessage(m), 0)
    return { total: measured.totalTokens + added, nodes: measured.nodes }
  }
  const stats = countRequest(tokenizer, pending, header?.tools, meter)
  const pendingTokens = stats.total - stats.tools
  const nodes = measured.nodes.map(node => {
    const message = session.deriveEventMessage(session.eventAt(node.seq))
    if (!message) return { seq: node.seq, tokens: 0 }
    const part = measureMessage(tokenizer, message, meter)
    add(stats, part)
    const extra = message.content.some(b => b.type === 'image' || b.type === 'file')
      ? Math.max(0, node.tokens - part.total) : 0
    stats.total += extra
    stats.other += extra
    return { seq: node.seq, tokens: part.total + extra }
  })
  // A previous, route-matched receipt can reveal overhead absent from the
  // projected text. Only use it as a floor, never add cache reads twice.
  if (same && measured.baseline.kind === 'usage') {
    const floor = measured.totalTokens + pendingTokens
    const extra = Math.max(0, floor - stats.total)
    stats.total += extra
    stats.other += extra
  }
  return { ...stats, nodes }
}

// Keep a recent tail and the initial system message. Only end a prefix after
// all its tool calls have answers. DSH revalidates the range on commit.
export function chooseRange(session, nodes, retain, hasNewInput) {
  let first = 0
  if (nodes.length && session.eventAt(nodes[0].seq).type === 'system/message') first++
  let tail = nodes.reduce((sum, node, i) => sum + (i < first ? 0 : node.tokens), 0)
  let open = 0
  let best, smallest
  for (let i = first; i < nodes.length; i++) {
    const { seq, tokens } = nodes[i]
    const event = session.eventAt(seq)
    if (event.type === 'assistant/message') {
      open += event.data.message.content.filter(b => b.type === 'tool-call').length
    }
    if (event.type === 'tool/result') open--
    if (open < 0) throw new Error('工具结果缺少对应调用，已停止自动压缩')
    tail -= tokens
    if (open || (!hasNewInput && i === nodes.length - 1)) continue
    if (i === first && event.data.source?.kind === 'compact-checkpoint') continue
    const range = { start: nodes[first].seq, end: seq }
    smallest ??= range
    if (tail >= retain) best = range
  }
  return best ?? smallest
}
