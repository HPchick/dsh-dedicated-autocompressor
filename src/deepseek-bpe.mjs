// DeepSeek V4 and V4.1 use the same byte-level BPE. The ordered merge list
// assigns consecutive vocabulary IDs, so the smaller new ID wins a conflict.
// Keep added tokens out of ordinary content (including literal "<think>").
const stride = 131072
const han = /\p{Script=Han}/u
const encoder = new TextEncoder()

function byteIds(vocab) {
  const ids = new Uint32Array(256)
  let escaped = 256
  for (let b = 0; b < 256; b++) {
    const visible = (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174
    const id = vocab[String.fromCharCode(visible ? b : escaped++)]
    if (!Number.isInteger(id)) throw new Error('Incomplete DeepSeek byte vocabulary')
    ids[b] = id
  }
  return ids
}

// A single Chinese paragraph can be one pre-token. Use a linked list of
// positions and a min-heap of (rank, left offset) instead of rescanning it.
function merge(bytes, alphabet, pairs) {
  const n = bytes.length
  const ids = new Uint32Array(n)
  const next = new Uint32Array(n)
  const prev = new Int32Array(n)
  const heap = new Float64Array(2 * n)
  let size = 0
  function offer(i) {
    if (i < 0 || next[i] >= n) return
    const rank = pairs.get(ids[i] * stride + ids[next[i]])
    if (rank === undefined) return
    const value = rank * n + i
    let j = size++
    while (j > 0) {
      const parent = (j - 1) >>> 1
      if (heap[parent] <= value) break
      heap[j] = heap[parent]
      j = parent
    }
    heap[j] = value
  }
  function pop() {
    const first = heap[0], value = heap[--size]
    let j = 0
    while (2 * j + 1 < size) {
      let child = 2 * j + 1
      if (child + 1 < size && heap[child + 1] < heap[child]) child++
      if (heap[child] >= value) break
      heap[j] = heap[child]
      j = child
    }
    heap[j] = value
    return first
  }
  for (let i = n - 1; i >= 0; i--) {
    ids[i] = alphabet[bytes[i]]
    next[i] = i + 1
    prev[i] = i - 1
    offer(i)
  }
  while (size) {
    const entry = pop()
    const left = entry % n, right = next[left]
    const rank = Math.floor(entry / n)
    if (right >= n || pairs.get(ids[left] * stride + ids[right]) !== rank) continue
    ids[left] = rank
    next[left] = next[right]
    if (next[right] < n) prev[next[right]] = left
    next[right] = n
    offer(prev[left])
    offer(left)
  }
  let count = 0
  for (let i = 0; i < n; i = next[i]) ids[count++] = ids[i]
  return ids.subarray(0, count)
}

// Classify the original characters covered by an ID. Decoding one ID at a
// time would lose Han characters split across two or more UTF-8 fragments.
function classify(text, ids, widths, stats) {
  let offset = 0, char = 0, remaining = 0, code = 0
  for (const id of ids) {
    const stop = offset + widths[id]
    let kind = 0
    while (offset < stop) {
      if (!remaining) {
        code = text.codePointAt(char)
        char += code > 0xffff ? 2 : 1
        remaining = code > 0xffff ? 4 : code > 0x7ff ? 3 : code > 0x7f ? 2 : 1
      }
      if (code < 128) {
        if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) kind |= 2
      } else if (han.test(String.fromCodePoint(code))) kind |= 1
      const used = Math.min(stop - offset, remaining)
      remaining -= used
      offset += used
    }
    if (kind === 1) stats.chinese++
    if (kind === 2) stats.english++
  }
}

export function deepSeekBpe(data) {
  const { vocab, merges } = data.model
  const alphabet = byteIds(vocab)
  const widths = new Uint16Array(stride)
  for (const id of alphabet) widths[id] = 1
  const pairs = new Map()
  for (let i = 0; i < merges.length; i++) {
    const pair = merges[i], space = pair.indexOf(' ')
    const a = pair.slice(0, space), b = pair.slice(space + 1)
    const left = vocab[a], right = vocab[b], id = vocab[a + b]
    if (id !== i + 259 || !widths[left] || !widths[right]) throw new Error('Unexpected DeepSeek BPE order')
    widths[id] = widths[left] + widths[right]
    pairs.set(left * stride + right, id)
  }
  const [numbers, cjk, words] = data.pre_tokenizer.pretokenizers
  // The first two isolated split patterns are disjoint. Apply the final
  // split within each run, preserving unmatched characters as byte input.
  const runs = new RegExp('(' + numbers.pattern.Regex + '|' + cjk.pattern.Regex + ')', 'u')
  // Oniguruma uses Unicode White_Space (NEL included, BOM excluded).
  const pattern = words.pattern.Regex.replaceAll('\\s', '\\p{White_Space}').replaceAll('\\S', '\\P{White_Space}')
  const parts = new RegExp('(' + pattern + ')', 'u')
  function visit(text, stats, output) {
    let total = 0
    const cache = new Map()
    for (const run of text.split(runs)) {
      if (!run) continue
      for (const part of run.split(parts)) {
        if (!part) continue
        let ids = cache.get(part)
        if (!ids) {
          ids = merge(encoder.encode(part), alphabet, pairs)
          if (part.length <= 64 && cache.size < 4096) cache.set(part, ids)
        }
        total += ids.length
        if (output) for (const id of ids) output.push(id)
        if (stats) classify(part, ids, widths, stats)
      }
    }
    return total
  }
  return {
    count: text => visit(text),
    ids(text) {
      const ids = []
      visit(text, null, ids)
      return ids
    },
    breakdown(text) {
      const stats = { chinese: 0, english: 0 }
      const total = visit(text, stats)
      return { total, ...stats, other: total - stats.chinese - stats.english }
    },
  }
}
