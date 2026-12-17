import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deepSeekBpe } from './deepseek-bpe.mjs'

const require = createRequire(import.meta.url)
const cache = new Map()
const flash = 'DeepSeek-V4.1-Flash-1214'
const deepSeek = new Map([
  ['deepseek-flash', flash], ['deepseek-v4.1-flash', flash],
  ['deepseek-v4.1-flash-1214', flash], ['deepseek-v4.1-flash-1017', flash],
  ['deepseek-v4-pro', 'DeepSeek-V4-Pro'],
])

// Paths come only from this manifest or explicit, trusted configuration.
const root = fileURLToPath(new URL('../tokenizers/', import.meta.url))
const localModels = new Map()
for (const [owner, ...models] of [
  ['Qwen', 'Qwen3.8-27B', 'Qwen3.8-2.4T-A95B', 'Qwen3.8-Flash-Next', 'Qwen4-35B-A3B'],
  ['zai-org', 'GLM-5.3', 'GLM-5.3-Flash'],
  ['MiniMaxAI', 'MiniMax-M3', 'MiniMax-M3.1-Flash'],
  ['XiaomiMiMo', 'MiMo-V2.6-Pro-RL', 'MiMo-V2.6-Flash-RL', 'MiMo-V2.6-Pro-MOPD', 'MiMo-V2.6-Flash-MOPD'],
  ['inclusionAI', 'Ling-3.1-flash', 'Ling-3.2-flash'],
  ['stepfun-ai', 'Step-5-Preview'], ['google', 'gemma-4-E4B-it'],
  ['meta-llama', 'Llama-4-Scout-17B-16E-Instruct', 'Llama-4-Maverick-17B-128E-Instruct'],
  ['tencent', 'Hy3-preview'], ['baidu', 'ERNIE-5.5-Flash-Preview'],
  ['openai', 'gpt-oss-120b'], ['nvidia', 'NVIDIA-Nemotron-3-Super-120B-A12B-BF16'],
  ['mistralai', 'Mistral-Large-3-675B-Instruct-2512'], ['CohereLabs', 'command-a-plus-05-2026'],
]) {
  for (const model of models) {
    const folder = model === 'Qwen4-35B-A3B' ? join(model, 'tokenizer-compat') : model
    localModels.set(model.toLowerCase(), folder)
    localModels.set(`${owner}/${model}`.toLowerCase(), folder)
  }
}

function builtin(model, directory = root) {
  const local = localModels.get(model.toLowerCase())
  if (local) return join(directory, local, 'tokenizer.json')
  const id = model.toLowerCase().replace(/^(deepseek-ai|openai|deepseek)\//, '')
  const folder = deepSeek.get(id)
  if (folder) {
    const candidate = join(directory, folder, 'tokenizer.json')
    return directory !== root && !existsSync(candidate) ? join(root, folder, 'tokenizer.json') : candidate
  }
  const base = id.replace(/-\d{4}-\d{2}-\d{2}$/, '')
  if (/^(gpt-4o(-mini)?|gpt-4\.1(-mini|-nano)?|gpt-5(-mini|-nano|-pro|-codex|-chat-latest)?|o1(-mini|-preview|-pro)?|o3(-mini|-pro)?|o4-mini)$/.test(base)) return 'o200k_base'
  if (/^(gpt-4(-turbo|-32k)?|gpt-3\.5-turbo(-16k)?)$/.test(base)) return 'cl100k_base'
}

// Classify whole token IDs after encoding the original string once. A mixed
// Han/ASCII-letter token, isolated byte fragment or special marker is "other".
function counter(name, encode, decode, specials = new Set()) {
  const classes = new Map()
  function classify(id) {
    if (specials.has(id)) return 'other'
    const piece = decode([id])
    const han = /\p{Script=Han}/u.test(piece)
    const latin = /[a-zA-Z]/.test(piece)
    return han === latin ? 'other' : han ? 'chinese' : 'english'
  }
  return {
    name,
    count: text => encode(text).length,
    breakdown(text) {
      const ids = encode(text)
      const result = { total: ids.length, chinese: 0, english: 0, other: 0 }
      for (const id of ids) {
        if (!classes.has(id)) classes.set(id, classify(id))
        result[classes.get(id)]++
      }
      return result
    },
  }
}

function load(key) {
  if (key === 'cl100k_base' || key === 'o200k_base') {
    const { Tiktoken } = require('js-tiktoken/lite')
    const tokenizer = new Tiktoken(require(`js-tiktoken/ranks/${key}`))
    return counter(key, text => tokenizer.encode(text, [], []), ids => tokenizer.decode(ids))
  }
  const config = join(dirname(key), 'tokenizer_config.json')
  const data = JSON.parse(readFileSync(key, 'utf8'))
  const name = [flash, 'DeepSeek-V4-Pro'].find(folder => builtin(folder) === key)
  if (name) {
    return { name, template: name === flash ? 'v4.1' : 'v4', ...deepSeekBpe(data) }
  }
  const { Tokenizer } = require('@huggingface/tokenizers')
  // DeepSeek also marks some control strings (including <think>) as
  // non-special added tokens. Ordinary message content must bypass both sets.
  if (data.model?.vocab?.['<｜begin▁of▁sentence｜>'] === 0 &&
      data.added_tokens?.some(t => t.content === '<｜User｜>')) data.added_tokens = []
  const tokenizer = new Tokenizer(data, existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')) : {})
  const specials = new Set(data.added_tokens?.filter(t => t.special).map(t => t.id))
  return counter(key, text => tokenizer.encode(text, { add_special_tokens: false }).ids,
    ids => tokenizer.decode(ids), specials)
}

export function resolveTokenizer(provider, model, config = {}) {
  if (typeof model !== 'string' || !model) return
  const mappings = config.tokenizers ?? {}
  const route = `${provider}/${model}`
  try {
    const directory = config.tokenizerDir ?? root
    const value = Object.hasOwn(mappings, route) ? mappings[route]
      : Object.hasOwn(mappings, model) ? mappings[model] : builtin(model, directory)
    if (typeof value !== 'string' || !value || /^(?:[a-z]+:\/\/|[\\/]{2})/i.test(value)) return
    const known = builtin(value, directory)
    let key = known ?? value
    if (key !== 'o200k_base' && key !== 'cl100k_base') {
      key = resolve(key)
      if (!key.endsWith('.json') && statSync(key).isDirectory()) key = join(key, 'tokenizer.json')
      if (!key.endsWith('.json')) return
    }
    if (!cache.has(key)) cache.set(key, load(key))
    return cache.get(key)
  } catch {
    // Missing files or unsupported JSON must leave automatic compaction usable.
    return undefined
  }
}
