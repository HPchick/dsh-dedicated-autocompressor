export const INPUT_CAP = 384_000

function lower(value, cap) {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, cap) : cap
}

export function budgetFor({ contextWindow, maxTokens, full, undo, config = {} }) {
  // DSH limits what it sends. Completions use the provider's full context.
  const capacity = Number.isSafeInteger(contextWindow) && contextWindow > 0 ? contextWindow : INPUT_CAP
  const window = Math.min(capacity, INPUT_CAP)
  const output = Number.isSafeInteger(maxTokens) && maxTokens > 0 ? maxTokens : undefined
  const reserve = Math.min(4096, Math.ceil(window * 0.02))
  const inputLimit = Math.min(window, capacity - reserve)
  const preferredInput = Math.max(0, Math.min(inputLimit, capacity - reserve - (output ?? 0)))
  const normal = Math.min(lower(config.threshold, 258_000), Math.floor(window * 0.8))
  const target = full && undo ? Math.max(normal, lower(config.undoThreshold, 370_000)) : normal
  return { window, capacity, output, threshold: Math.min(target, preferredInput), inputLimit, preferredInput, reserve }
}

export function outputRoom(budget, input) {
  return Math.max(0, budget.capacity - input - budget.reserve)
}

// Move a UTF-16 cut away from the interior of a surrogate pair.
function cut(text, at, direction) {
  const unit = text.charCodeAt(at)
  return unit >= 0xdc00 && unit <= 0xdfff ? at + direction : at
}

function diagnostic(text) {
  const match = /\b(?:\w*error|fatal|failed|failure|panic|exception|traceback|errno)\b|错误|异常|失败/iu.exec(text)
  if (!match) return ''
  const start = Math.max(text.lastIndexOf('\n', match.index) + 1, match.index - 32)
  const end = text.indexOf('\n', match.index)
  return text.slice(cut(text, start, 1), cut(text, Math.min(end < 0 ? text.length : end, match.index + 128), -1))
}

export function trimToolText(text, maxTokens, count) {
  if (!(maxTokens > 0)) return ''
  const fits = value => count(value) <= maxTokens
  if (fits(text)) return text

  const error = diagnostic(text)
  const marker = '\n[…工具输出已裁剪…]\n'
  const options = error ? [marker + error + '\n…\n', '…' + error + '…', marker, '…'] : [marker, '…']
  const separator = options.find(value => count(value) <= maxTokens * 0.6)
    ?? (fits('…') ? '…' : '')

  // Token boundaries may change at joins. Only retain candidates measured as a whole.
  let best = separator
  let low = 1
  let high = text.length - 1
  while (low <= high) {
    const size = Math.floor((low + high) / 2)
    const head = cut(text, Math.ceil(size / 2), -1)
    const tail = cut(text, text.length - Math.floor(size / 2), 1)
    const candidate = text.slice(0, head) + separator + text.slice(tail)
    if (fits(candidate)) {
      best = candidate
      low = size + 1
    } else {
      high = size - 1
    }
  }
  if (error && separator.includes(error)) {
    const compact = best.replace(separator, marker)
    if (compact.includes(error) && fits(compact)) return compact
  }
  return best
}
