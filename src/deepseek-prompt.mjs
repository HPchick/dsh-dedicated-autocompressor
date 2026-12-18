// Prompt accounting for the bundled deepseek-ai/DeepSeek-V4-Pro
// (encoding_dsv4.py) and DeepSeek-V4.1-Flash-1214 (encoding.py) templates.
// Only fixed, model-authored spans have precomputed counts. Tokenize the
// variable parts together with adjacent punctuation and whitespace.
const fixed = (total, english = 0) => ({ total, english, chinese: 0, other: total - english })
const templates = {
  'v4': { max: fixed(79, 69), tools: fixed(203 + 18, 134 + 17), calls: 'tool_calls', space: '' },
  'v4.1': { thinking: fixed(25, 14), tools: fixed(193 + 18, 124 + 17), calls: ' calls', space: ' ' },
}
const caches = new WeakMap()

function add(stats, part) {
  stats.total += part.total
  stats.english += part.english
  stats.chinese += part.chinese
  stats.other += part.other
}

// json.dumps(..., ensure_ascii=False) uses spaces outside quoted strings.
function spacedJson(value) {
  return JSON.stringify(value).replace(/"(?:[^"\\]|\\.)*"|[:,]/g, s => s.length === 1 ? s + ' ' : s)
}

function inputOf(call) {
  try {
    const value = JSON.parse(call.arguments)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch { /* The DSH adapter sends an empty input for malformed arguments. */ }
  return {}
}

// A boundary between elements represents exactly one DSML control token.
// Never interpret a literal DSML spelling in an argument as a delimiter.
function invocationParts(answer, calls, template) {
  const { calls: group, space } = template
  const parts = [answer + '\n\n<', group + '>\n<']
  for (const call of calls) {
    parts.push(space + 'invoke name="' + call.name + '">\n')
    const args = Object.entries(inputOf(call))
    for (const [key, value] of args) {
      const string = typeof value === 'string'
      parts[parts.length - 1] += '<'
      parts.push(space + 'parameter name="' + key + '" string="' + string + '">' +
        (string ? value : spacedJson(value)) + '</', space + 'parameter>\n')
    }
    parts[parts.length - 1] += (args.length ? '' : '\n') + '</'
    parts.push(space + 'invoke>\n<')
  }
  parts[parts.length - 1] += '/'
  parts.push(group + '>')
  return parts
}

function assistantCost(tokenizer, items, keepReasoning) {
  const stats = fixed(1) // end of sentence
  const blocks = items.flatMap(item => item.message.content)
  const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('')
  const calls = blocks.filter(b => b.type === 'tool-call')
  const assistantText = value => {
    if (tokenizer.template !== 'v4.1') return tokenizer.breakdown(value)
    const parts = value.split(/<｜\/?(?:polygon|point|box|ref)｜>/u)
    const cost = fixed(parts.length - 1)
    for (const part of parts) add(cost, tokenizer.breakdown(part))
    return cost
  }
  if (keepReasoning) {
    const reasoning = blocks.filter(b => b.type === 'reasoning').map(b => b.text).join('')
    const part = assistantText(reasoning)
    stats.reasoning = part.total
    add(stats, part)
    add(stats, fixed(1)) // closing think marker, even for an empty span
  }
  if (calls.length) {
    const parts = invocationParts(text, calls, templates[tokenizer.template])
    const rendered = fixed(parts.length - 1)
    for (const part of parts) add(rendered, assistantText(part))
    stats.calls = rendered.total - assistantText(text).total
    add(stats, rendered)
  } else add(stats, assistantText(text))
  return stats
}

function inputCost(tokenizer, items, order, meter, options) {
  const results = [], texts = []
  let media = 0
  for (const { message, index } of items) {
    const content = []
    let fallback = false
    for (const block of message.content) {
      if (block.type === 'text' && block.text) content.push(block.text)
      if (block.type === 'file') {
        if (options.fileText) content.push(options.fileText(block.attachment))
        else fallback = true
      }
      if (block.type === 'image') {
        const price = options.images?.get(block)
        if (!price) fallback = true
        else {
          content.push(price.text)
          media += price.visualTokens
        }
      }
    }
    if (fallback) {
      const estimate = options.nodes?.[index]?.tokens ?? meter.estimateMessage(message)
      media += Math.max(0, estimate - meter.estimateMessage({ ...message,
        content: message.content.filter(b => b.type !== 'image' && b.type !== 'file') }))
    }
    if (message.role === 'tool') {
      results.push({ id: message.toolCallId, text: '<tool_result>' + content.join('\n\n') + '</tool_result>' })
    } else texts.push(...content)
  }
  if (results.length > 1) results.sort((a, b) => order.get(a.id) - order.get(b.id))
  const result = results.map(item => item.text).join('\n\n')
  const stats = tokenizer.breakdown([result, ...texts].filter(Boolean).join('\n\n'))
  stats.results = results.length ? (texts.length ? tokenizer.count(result) : stats.total) : 0
  stats.media = media
  add(stats, fixed(1 + media)) // user marker
  return stats
}

// Flash declares additional tools at their first activation. After a removal
// or an addition to an empty tool set DSH starts a new declaration prefix.
function declarations(messages, tools, history, flash) {
  const changes = new Map()
  if (!flash) return { initial: tools, changes }
  const developers = new Map(messages.filter(m => m?.role === 'developer').map(m => [m.id, m]))
  const complete = history?.updates.every(u => developers.has(u.messageId))
  const baseline = complete ? history.tools : tools
  const active = new Map(baseline.map(tool => [tool.name, tool]))
  let initial = baseline.filter(t => !t.deferLoading)
  const offered = new Set(initial.map(t => t.name))
  for (const update of complete ? history.updates : []) {
    const message = developers.get(update.messageId)
    const additions = []
    let reset = !active.size && update.additions.length > 0
    for (const block of message.content) {
      if (block.type === 'tool-removal') {
        reset = true
        active.delete(block.toolName)
        offered.delete(block.toolName)
      }
      if (block.type !== 'tool-addition' || offered.has(block.toolName)) continue
      const tool = update.additions.find(t => t.name === block.toolName)
      if (!tool) continue
      active.set(tool.name, tool)
      offered.add(tool.name)
      additions.push(tool)
    }
    if (reset) {
      initial = [...active.values()].filter(t => offered.has(t.name))
      changes.clear()
    } else changes.set(message, additions)
  }
  return { initial, changes }
}

// DSH combines adjacent input blocks, moves in-history system updates to
// immediately before the assistant, and folds older Pro systems into one.
function project(messages, tools, flash, { system, toolHistory }) {
  const declared = declarations(messages, tools, toolHistory, flash)
  const initial = { role: 'system', texts: system ? [system] : [], tools: declared.initial }
  const groups = [initial], updates = []
  for (const [index, message] of messages.entries()) {
    if (!message) continue
    const { role, content } = message
    if (role === 'system' || role === 'developer') {
      if (role === 'developer' && !declared.changes.has(message)) continue
      const text = content.filter(b => b.type === 'text').map(b => b.text).join('\n\n').trim()
      const additions = declared.changes.get(message) ?? []
      if (flash && groups.length > 1 && (text || additions.length)) {
        updates.push({ role: 'system', texts: text ? [text] : [], tools: additions, index })
      } else if (text) initial.texts.push(text)
      continue
    }
    const assistant = role === 'assistant'
    if (role !== 'tool' && !content.some(b => b.type === 'text' ? b.text :
      assistant ? b.type === 'tool-call' || b.type === 'reasoning' : b.type === 'file' || b.type === 'image')) continue
    if (assistant) groups.push(...updates.splice(0))
    const wireRole = assistant ? 'assistant' : 'user'
    if (groups.at(-1).role !== wireRole) groups.push({ role: wireRole, items: [] })
    groups.at(-1).items.push({ message, index })
  }
  return groups.concat(updates)
}

function systemCost(tokenizer, group, prefix, marker) {
  const stats = fixed(marker ? 1 : 0)
  if (prefix) add(stats, prefix)
  const text = group.texts.join('\n\n')
  const tools = group.tools
  if (text || !prefix) add(stats, tokenizer.breakdown(text + (tools.length ? '\n\n' : '')))
  if (tools.length) {
    const schema = tools.map(({ name, description, parameters }) => spacedJson({ name, description, parameters })).join('\n')
    const instructions = templates[tokenizer.template].tools
    const dynamic = tokenizer.breakdown(schema + '\n\n')
    add(stats, instructions)
    add(stats, dynamic)
    stats.tools = instructions.total + dynamic.total
  }
  return stats
}

export function countDeepSeek(tokenizer, messages, tools, meter, options) {
  const flash = tokenizer.template === 'v4.1'
  const template = templates[tokenizer.template]
  const thinking = options.reasoningEffort !== 'off'
  const prefix = thinking && (flash ? template.thinking : options.reasoningEffort === 'max' && template.max)
  const groups = project(messages, tools ?? [], flash, options)
  if (options.priceImages) {
    const blocks = messages.flatMap(m => m?.content.filter(b => b.type === 'image') ?? [])
    if (blocks.length) {
      const prices = options.priceImages(blocks)
      options = { ...options, images: new Map(blocks.map((block, i) => [block, prices?.[i]])) }
    }
  }
  const lastTurn = groups.findLastIndex((group, i) =>
    (group.role === 'user' && (!flash || group.items.some(item => item.message.role !== 'tool'))) ||
    (i > 0 && group.role === 'system'))
  const withTools = groups.some(g => g.tools?.length)
  const stats = { ...fixed(1), system: 1, tools: 0, calls: 0, results: 0, reasoning: 0, media: 0 } // BOS
  let cache = caches.get(tokenizer)
  if (!cache) caches.set(tokenizer, cache = new WeakMap())
  let order = new Map()
  for (const [i, group] of groups.entries()) {
    const { role, items } = group
    const before = stats.total
    let part
    if (role === 'system') {
      const marker = flash && (i > 0 || thinking || group.texts.length || group.tools.length)
      part = systemCost(tokenizer, group, i === 0 && prefix, marker)
      stats.system += part.total - (part.tools ?? 0)
    } else {
      const keep = thinking && (withTools || i > lastTurn)
      const message = items[0].message
      const reusable = items.length === 1 && Object.isFrozen(message) &&
        !message.content.some(b => b.type === 'image' || b.type === 'file')
      const saved = reusable && cache.get(message)
      if (saved && (role === 'user' || saved.keep === keep)) part = saved.part
      else {
        part = role === 'assistant' ? assistantCost(tokenizer, items, keep) :
          inputCost(tokenizer, items, order, meter, options)
        if (reusable) cache.set(message, { keep, part })
      }
      if (role === 'assistant') {
        const calls = items.flatMap(item => item.message.content.filter(b => b.type === 'tool-call'))
        order = new Map(calls.map((call, j) => [call.id, j]))
      }
    }
    add(stats, part)
    for (const field of ['tools', 'calls', 'results', 'reasoning', 'media']) stats[field] += part[field] ?? 0
    if (i > 0 && role !== 'assistant' && (!groups[i + 1] || groups[i + 1].role === 'assistant')) {
      add(stats, fixed(2)) // assistant and opening/closed think markers
    }
    // A projected group has shared separators. Charge it once at its end.
    const index = items?.at(-1).index ?? group.index
    if (options.costs && index !== undefined) options.costs[index] = stats.total - before
  }
  return stats
}
