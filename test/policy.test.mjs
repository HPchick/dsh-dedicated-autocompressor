import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetFor, outputRoom, trimToolText } from '../src/policy.mjs'

test('global cap, output and margin', () => {
  assert.deepEqual(budgetFor({ contextWindow: 1_000_000, maxTokens: 8192 }), {
    window: 384000, capacity: 1000000, output: 8192, threshold: 258000,
    inputLimit: 384000, preferredInput: 384000, reserve: 4096,
  })
})

test('undo relaxation is exclusive to full mode and bounded by available input', () => {
  for (const full of [true, false]) {
    for (const undo of [true, false]) {
      assert.equal(budgetFor({ full, undo }).threshold, full && undo ? 370000 : 258000)
    }
  }
  assert.equal(budgetFor({ full: true, undo: true, maxTokens: 32000 }).threshold, 347904)
  const large = budgetFor({ contextWindow: 1048576, full: true, undo: true, maxTokens: 256000 })
  assert.equal(large.threshold, 370000)
  assert.ok(outputRoom(large, 369999) >= 256000)
})

test('config can lower thresholds', () => {
  const config = { threshold: 3000, undoThreshold: 5000 }
  assert.equal(budgetFor({ config }).threshold, 3000)
  assert.equal(budgetFor({ config, full: true, undo: true }).threshold, 5000)
  for (const threshold of [-1, 0, 0.1, Infinity, NaN, 900000]) {
    assert.equal(budgetFor({ config: { threshold } }).threshold, 258000)
  }
})

test('small windows scale down and exhausted windows have zero input', () => {
  assert.equal(budgetFor({ contextWindow: 4096 }).threshold, 3276)
  assert.deepEqual(budgetFor({ contextWindow: 4096, maxTokens: 1024 }), {
    window: 4096, capacity: 4096, output: 1024, threshold: 2990, inputLimit: 4014,
    preferredInput: 2990, reserve: 82,
  })
  assert.equal(budgetFor({ contextWindow: 1024, maxTokens: 2048 }).preferredInput, 0)
})

const chars = value => value.length
test('exact fit and tiny budgets', () => {
  assert.equal(trimToolText('abc', 3, chars), 'abc')
  assert.equal(trimToolText('abc', 0, chars), '')
  assert.equal(trimToolText('abc', 1, chars), '…')
  assert.equal(trimToolText('abcdef', 3, chars), 'a…f')
})

test('preserve diagnostic and both ends', () => {
  for (const line of ['TypeError: missing field', '执行失败']) {
    const text = 'start'.repeat(100) + '\n' + line + '\n' + 'end'.repeat(100)
    const result = trimToolText(text, 120, chars)
    assert.ok(result.startsWith('start') && result.endsWith('end'))
    assert.ok(result.includes(line) && result.includes('裁剪'))
    assert.ok(result.length <= 120)
  }
})

test('whole candidate fits byte counter without broken emoji', () => {
  const text = '😀你好🧩'.repeat(100)
  for (let limit = 1; limit < 200; limit++) {
    const result = trimToolText(text, limit, Buffer.byteLength)
    assert.ok(Buffer.byteLength(result) <= limit)
    assert.equal(Buffer.from(result).toString(), result)
  }
})
