import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

test('offline samples report only metrics, omit invalid records and distinguish usage formats', t => {
  const folder = mkdtempSync(join(tmpdir(), 'dsh-count-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const path = join(folder, 'private-name.jsonl')
  const messages = [{ role: 'user', content: '你好' }]
  writeFileSync(path, [
    JSON.stringify({ model: 'deepseek-v4-pro', messages, usage: { prompt_tokens: 6, prompt_cache_hit_tokens: 4 } }),
    JSON.stringify({ messages, usage: { input_tokens: 21, cache_read_input_tokens: 10, output_tokens: 500 } }),
    JSON.stringify({ messages, usage: { inputTokens: 11, cacheReadTokens: 18, cacheWriteTokens: 1 } }),
    JSON.stringify({ messages: [{ role: 'user', content: 'private-data' }] }),
    'broken private-json',
  ].join('\n'))
  const cli = fileURLToPath(new URL('../scripts/check-tokens.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [cli, path], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.doesNotMatch(result.stdout + result.stderr, /private-|你好/)
  const rows = result.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(rows.slice(0, 3).map(row => row.error), [-1, 0, 1])
  assert.deepEqual(rows.at(-1), { count: 4, compared: 3, meanAbsoluteError: 2 / 3, maxAbsoluteError: 1 })
  assert.equal(JSON.parse(result.stderr).line, 5)
})
