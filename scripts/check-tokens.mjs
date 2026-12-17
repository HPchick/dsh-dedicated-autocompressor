// node scripts/check-tokens.mjs [file.txt | request.json | requests.jsonl ...]
// With no arguments, read samples/ locally. A JSON record contains messages,
// optional model, tools, reasoning_effort and usage for that exact request.
// Never log filenames, sample text, tool arguments, or parser diagnostics.
import { readFileSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { countRequest } from '../src/measure.mjs'
import { resolveTokenizer } from '../src/tokenizers.mjs'

function requireSample(valid) {
  if (!valid) throw new Error('Unsupported sample')
}

function blocks(value) {
  if (typeof value === 'string') return [{ type: 'text', text: value }]
  requireSample(value == null || Array.isArray(value))
  return value ?? []
}

function normalize(message) {
  const { role, reasoning_content: reasoning, tool_calls: calls } = message
  requireSample(['user', 'assistant', 'system', 'developer', 'tool'].includes(role))
  const content = [], results = []
  if (reasoning) content.push({ type: 'reasoning', text: reasoning })
  for (const block of blocks(message.content)) {
    if (block.type === 'tool_use') {
      content.push({ type: 'tool-call', id: block.id, name: block.name, arguments: JSON.stringify(block.input) })
    } else if (block.type === 'thinking') {
      content.push({ type: 'reasoning', text: block.thinking })
    } else if (block.type === 'tool_result') {
      const parts = blocks(block.content)
      requireSample(parts.every(b => b.type === 'text'))
      results.push({ role: 'tool', toolCallId: block.tool_use_id, content: parts })
    } else {
      requireSample(['text', 'reasoning', 'tool-call', 'tool-addition', 'tool-removal'].includes(block.type))
      content.push(block)
    }
  }
  for (const call of calls ?? []) {
    content.push({ type: 'tool-call', id: call.id, name: call.function.name, arguments: call.function.arguments })
  }
  if (content.length || role === 'tool') results.push({
    role, id: message.id, content, toolCallId: message.toolCallId ?? message.tool_call_id,
  })
  return results
}

function actualInput(usage) {
  if (!usage) return
  if (usage.prompt_tokens != null) return usage.prompt_tokens
  if (usage.inputTokens != null) return usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
  if (usage.input_tokens != null) return usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
}

function measure(record) {
  const tokenizer = resolveTokenizer('deepseek', record.model ?? 'deepseek-flash')
  requireSample(tokenizer?.template)
  if (typeof record === 'string') return { mode: 'text', ...tokenizer.breakdown(record) }
  const messages = (record.messages ?? record).flatMap(normalize)
  const tools = record.tools?.map(t => t.function ?? { ...t, parameters: t.parameters ?? t.input_schema,
    deferLoading: t.deferLoading ?? t.defer_loading })
  const effort = record.thinking?.type === 'disabled' ? 'off' :
    record.reasoningEffort ?? record.reasoning_effort ?? record.output_config?.effort ?? 'high'
  requireSample(['off', 'low', 'high', 'max'].includes(effort))
  const stats = countRequest(tokenizer, messages, tools, null, {
    reasoningEffort: effort, system: blocks(record.system).map(b => b.text).join('\n\n'), toolHistory: record.toolHistory,
  })
  const actual = actualInput(record.usage)
  const row = { mode: tokenizer.name, effort, ...stats }
  if (Number.isSafeInteger(actual) && actual > 0) {
    row.actual = actual
    row.error = stats.total - actual
    row.errorPercent = +(100 * row.error / actual).toFixed(4)
  }
  return row
}

const directory = fileURLToPath(new URL('../samples/', import.meta.url))
let paths = process.argv.slice(2)
if (!paths.length) {
  try {
    paths = readdirSync(directory).filter(s => /\.(txt|json|jsonl)$/i.test(s)).sort().map(s => join(directory, s))
  } catch { /* Print usage for a missing local samples directory. */ }
}
if (!paths.length) {
  console.error('请将 .txt、.json 或 .jsonl 放入 samples/，或在命令后指定文件。')
  process.exitCode = 1
}
let count = 0, compared = 0, absolute = 0, largest = 0
for (const [file, path] of paths.entries()) {
  let data
  try { data = readFileSync(path, 'utf8') } catch {
    console.error(JSON.stringify({ file: file + 1, error: '文件读取失败' }))
    process.exitCode = 1
    continue
  }
  const type = extname(path).toLowerCase()
  const rows = type === '.jsonl' ? data.split(/\r?\n/) : [data]
  for (const [line, raw] of rows.entries()) {
    if (type === '.jsonl' && !raw.trim()) continue
    const id = { file: file + 1, line: line + 1 }
    try {
      const result = measure(type === '.txt' ? raw : JSON.parse(raw.replace(/^\uFEFF/, '')))
      count++
      if (result.actual) {
        compared++
        absolute += Math.abs(result.error)
        largest = Math.max(largest, Math.abs(result.error))
      }
      console.log(JSON.stringify({ ...id, ...result }))
    } catch {
      console.error(JSON.stringify({ ...id, error: '格式不支持或数据不完整，请提供纯文本或 DeepSeek 文本请求。' }))
      process.exitCode = 1
    }
  }
}
if (count) console.log(JSON.stringify({ count, compared,
  meanAbsoluteError: compared ? absolute / compared : null, maxAbsoluteError: compared ? largest : null }))
