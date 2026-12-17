import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveTokenizer } from '../src/tokenizers.mjs'

const sample = '你好 world 123!🙂'

// Literal content vectors from the official tokenizer.json files using
// Hugging Face tokenizers 0.22.2 with added tokens disabled.
test('DeepSeek matches reference IDs, including byte fragments and Unicode whitespace', () => {
  const vectors = [
    [sample, [30594, 2058, 223, 6895, 3, 80300, 227]],
    ['龘𠮷', [2715, 249, 175, 257, 109, 118]],
    ['\ufeffA\u0085B C', [15251, 35, 129, 230, 36, 345]],
    ['<think>hello</think>', [30, 37947, 32, 33310, 1718, 37947, 32]],
    ['👩🏽‍💻你好，世界！', [25730, 105, 40965, 124, 46088, 23903, 122, 30594, 303, 3427, 1175]],
    ['for (let i = 0; i < 42; i++) {\n  你好();\n}',
      [2251, 343, 1775, 1008, 438, 223, 18, 29, 1008, 818, 223, 3180, 29, 1008, 9661, 875, 262, 30594, 2745, 95]],
  ]
  for (const model of ['deepseek-flash', 'deepseek-v4-pro']) {
    const tokenizer = resolveTokenizer('deepseek', model)
    for (const [text, expected] of vectors) {
      assert.deepEqual(tokenizer.ids(text), expected)
      assert.equal(tokenizer.breakdown(text).total, expected.length)
    }
    assert.deepEqual(tokenizer.breakdown('龘𠮷'), { total: 6, chinese: 6, english: 0, other: 0 })
  }
})

test('DeepSeek counts ordinary text without BOS or added control tokens', () => {
  const flash = resolveTokenizer('deepseek', 'deepseek-flash')
  const pro = resolveTokenizer('gateway', 'deepseek-ai/DeepSeek-V4-Pro')
  for (const id of ['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash-1017']) {
    assert.equal(resolveTokenizer('gateway', id), flash)
  }
  for (const tokenizer of [flash, pro]) {
    assert.equal(tokenizer.count(''), 0)
    assert.equal(tokenizer.count(sample), 7)
    assert.equal(tokenizer.count('<｜User｜>'), 5)
    assert.equal(tokenizer.count('<think>'), 3)
    assert.equal(tokenizer.count('<｜begin▁of▁sentence｜>'), 12)
    assert.equal(tokenizer.count('1234567890中国abc中文abc'), 8)
    assert.equal(tokenizer.count('abc 123你好!\n'.repeat(1000)), 5000)
    assert.deepEqual(tokenizer.breakdown(sample), { total: 7, chinese: 1, english: 1, other: 5 })
  }
  assert.equal(flash.count('<｜image｜>'), 5)
  assert.equal(pro.count('<｜image｜>'), 5)
  assert.notEqual(pro.name, flash.name)
})

test('OpenAI encodings count literal special-token text safely', () => {
  for (const [id, count] of [['openai/gpt-4o-2024-08-06', 6], ['gpt-4', 8], ['o3-mini', 6]]) {
    const tokenizer = resolveTokenizer('gateway', id)
    assert.equal(tokenizer.count(sample), count)
    assert.equal(tokenizer.breakdown(sample).total, count)
    assert.equal(tokenizer.count('<|endoftext|>'), 7)
  }
})

test('explicit route overrides model mapping and permits disabling a known model', () => {
  const path = fileURLToPath(new URL('../tokenizers/DeepSeek-V4-Pro/tokenizer.json', import.meta.url))
  const config = { tokenizers: { custom: path, 'a/custom': 'deepseek-flash', 'a/gpt-4': false } }
  assert.equal(resolveTokenizer('a', 'custom', config), resolveTokenizer('a', 'deepseek-flash'))
  assert.equal(resolveTokenizer('b', 'custom', config), resolveTokenizer('a', 'deepseek-v4-pro'))
  assert.equal(resolveTokenizer('a', 'gpt-4', config), undefined)
})

test('automatic discovery accepts only explicit local models and compatibility paths', t => {
  const tokenizerDir = mkdtempSync(join(tmpdir(), 'dsh-tokenizers-'))
  t.after(() => rmSync(tokenizerDir, { recursive: true, force: true }))
  for (const folder of ['Qwen4-35B-A3B/tokenizer-compat', 'GLM-5.3', 'unknown']) {
    const path = join(tokenizerDir, folder)
    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, 'tokenizer.json'), JSON.stringify({
      model: { type: 'WordLevel', vocab: { '[UNK]': 0, hi: 1 }, unk_token: '[UNK]' },
      pre_tokenizer: { type: 'Whitespace' }, added_tokens: [], decoder: null, normalizer: null, post_processor: null,
    }))
  }
  const lookup = model => resolveTokenizer('gateway', model, { tokenizerDir })
  assert.equal(lookup('Qwen/Qwen4-35B-A3B').count('hi hi'), 2)
  assert.equal(lookup('glm-5.3').count('hi'), 1)
  assert.equal(lookup('GLM-5.4'), undefined)
  assert.equal(lookup('unknown'), undefined)
  assert.equal(lookup('x/../GLM-5.3'), undefined)
})

test('unknown versions, unsupported routes and missing files degrade safely', () => {
  for (const id of ['deepseek-v4-flash', 'deepseek-v4.2-flash', 'gpt-6.3', 'gpt-4o-future', 'unknown']) {
    assert.equal(resolveTokenizer('deepseek', id), undefined)
  }
  for (const value of ['missing.json', 'https://example.org/tokenizer.json']) {
    assert.equal(resolveTokenizer('a', 'gpt-4', { tokenizers: { 'gpt-4': value } }), undefined)
  }
})
