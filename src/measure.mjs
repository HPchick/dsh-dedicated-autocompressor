import { countDeepSeek } from './deepseek-prompt.mjs'
import { createHash } from 'node:crypto'
import { recallName } from './recall.mjs'

// A successful DSH settlement follows its request on the surface. Keep only
// numbers and a header fingerprint, never a second copy of the conversation.
const estimates = new WeakMap()
function fingerprint(route, tools) {
  return createHash('sha256').update(JSON.stringify([
    route.provider, route.model, route.reasoningEffort ?? 'high', tools ?? [],
  ])).digest('hex')
}

export function recordEstimate(session, route, stats) {
  const { nodes, replaceGeneration } = session.surface
  estimates.set(session, {
    index: nodes.length, last: nodes.at(-1), generation: replaceGeneration,
    header: fingerprint(route, route.tools), total: stats.total - (stats.overhead ?? 0), media: stats.media,
  })
}

function receipt(session, route, tools) {
  const prior = estimates.get(session)
  if (!prior || prior.generation !== session.surface.replaceGeneration) return
  const nodes = session.surface.nodes
  if (prior.index >= nodes.length || nodes[prior.index - 1] !== prior.last ||
      prior.header !== fingerprint(route, tools)) return
  const event = session.eventAt(nodes[prior.index])
  if (event.type !== 'assistant/message') return
  const usage = event.data.usage ?? event.data.stream?.findLast(r => r.type === 'chunk' && r.chunk.type === 'usage')?.chunk.usage
  if (!usage) return
  const actual = usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
  if (!Number.isSafeInteger(actual) || actual <= 0) return
  return { actual, estimate: prior.total, media: prior.media }
}

function requestOptions(ctx, route) {
  return {
    reasoningEffort: route.reasoningEffort, system: route.system, toolHistory: route.toolHistory,
    fileText: ctx.llm?.fileRequestText?.bind(ctx.llm),
    priceImages: images => ctx.llm?.imageRequestPricing?.(route.provider, route.model)?.priceImages(images),
  }
}

// A provider may inject additional instructions. Preserve positive overhead
// only on an unchanged request prefix. Never discount the local safety check.
function includeReceipt(stats, session, route, tools) {
  const previous = receipt(session, route, tools)
  if (!previous) return
  stats.previous = previous
  if (previous.media || stats.media) return
  stats.overhead = Math.max(0, previous.actual - previous.estimate)
  stats.total += stats.overhead
  stats.other += stats.overhead
}

export function checkRequest(ctx, session, tokenizer, req) {
  const stats = countRequest(tokenizer, req.messages, req.tools, ctx.tokenMeter, requestOptions(ctx, req))
  if (tokenizer.template) includeReceipt(stats, session, req, req.tools)
  return stats
}

// The summary writer may have a different tokenizer and window. Its input
// includes the final instruction and guide, never the conversation's receipt.
export function summaryInput(ctx, tokenizer, req) {
  if (tokenizer) return countRequest(tokenizer, req.messages, req.tools, ctx.tokenMeter, requestOptions(ctx, req)).total
  const tools = req.tools?.length ? Math.ceil(JSON.stringify(req.tools).length / 4) + 4 : 0
  return req.messages.reduce((n, message) => n + ctx.tokenMeter.estimateMessage(message), tools)
}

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

export function countRequest(tokenizer, messages, tools, meter, options = {}) {
  if (tokenizer.template) return countDeepSeek(tokenizer, messages, tools, meter, options)
  const stats = { ...empty(), system: 0 }
  for (const message of messages) {
    const part = measureMessage(tokenizer, message, meter)
    add(stats, part)
    if (message.role === 'system') stats.system += part.total
  }
  const schema = tools?.length ? tokenizer.breakdown(JSON.stringify(tools)) : empty()
  add(stats, schema)
  return { ...stats, tools: schema.total }
}

export function measureStep(ctx, session, selection, pending, tokenizer, initialTools) {
  const meter = ctx.tokenMeter
  const header = session.requestHeader()
  const tools = header ? header.tools : initialTools
  const same = header?.config.provider === selection.provider && header?.config.model === selection.model
  const measured = meter.measure(session, !header || same ? header : {
    ...header, config: { ...selection },
  })
  if (!tokenizer) {
    const added = pending.reduce((n, m) => n + meter.estimateMessage(m), 0)
    return { total: measured.totalTokens + added, nodes: measured.nodes }
  }
  if (tokenizer.template) {
    const messages = measured.nodes.map(node => session.deriveEventMessage(session.eventAt(node.seq)))
    const costs = new Array(messages.length).fill(0)
    const route = {
      ...selection, reasoningEffort: selection.reasoningEffort ?? (same ? header.config.reasoningEffort : undefined),
      toolHistory: header ? session.toolHistory?.() : undefined,
    }
    const stats = countRequest(tokenizer, messages.concat(pending), tools, meter, {
      ...requestOptions(ctx, route),
      nodes: measured.nodes, costs,
    })
    if (same) includeReceipt(stats, session, route, header.tools)
    const nodes = measured.nodes.map(({ seq }, i) => ({ seq, tokens: costs[i] }))
    return { ...stats, nodes }
  }
  const stats = countRequest(tokenizer, pending, tools, meter)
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
    if (message.role === 'system') stats.system += part.total + extra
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
export function chooseRange(session, nodes, retain, hasNewInput, nativeCosts) {
  let first = 0
  if (nodes.length && session.eventAt(nodes[0].seq).type === 'system/message') first++
  let tail = nodes.reduce((sum, node, i) => sum + (i < first ? 0 : node.tokens), 0)
  let open = 0
  let prefixCost = 0
  let recallBatch = false
  let best, smallest
  for (let i = first; i < nodes.length; i++) {
    const { seq, tokens } = nodes[i]
    if (nativeCosts) prefixCost += nativeCosts.get(seq) ?? 0
    const event = session.eventAt(seq)
    if (event.type === 'assistant/message') {
      for (const block of event.data.message.content) {
        if (block.type !== 'tool-call') continue
        open++
        if (block.name === recallName) recallBatch = true
      }
    }
    if (event.type === 'tool/result') open--
    if (open < 0) throw new Error('工具结果缺少对应调用，已停止自动压缩')
    tail -= tokens
    if (open || (!hasNewInput && i === nodes.length - 1)) continue
    // DSH rejects replacements that don't shrink by its own meter. Even
    // a one-line summary with the 0.4 wrapper costs about 120 native tokens.
    if (nativeCosts && prefixCost < 128) continue
    if (i === first && event.data.source?.kind === 'compact-checkpoint') continue
    const range = { start: nodes[first].seq, end: seq }
    smallest ??= range
    // Keep the newest tool response available until the agent can read it.
    // After that, include a recalled batch even if it crosses the tail target.
    if (tail >= retain || recallBatch) best = range
    recallBatch = false
  }
  return best ?? smallest
}
