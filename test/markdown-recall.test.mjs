import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('the offline harness export check searches visible text and strips encoded media and hidden steps', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dac-export-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'sensitive-name.txt')
  writeFileSync(path, ['# Title', '> sensitive-goal', '', '<details><summary>2 previous messages</summary>',
    '> sensitive-hidden-reasoning', '> ' + '\x60'.repeat(3) + 'text',
    '> {"text":"sensitive-tool","data":"' + 'A'.repeat(2400) + '"}', '> ' + '\x60'.repeat(3),
    '</details>', '', 'sensitive-conclusion', ''].join('\r\n'))
  const result = spawnSync(process.execPath, ['scripts/check-recall.mjs', path], { encoding: 'utf8' })
  assert.equal(result.status, 0)
  assert.doesNotMatch(result.stdout + result.stderr, /sensitive|AAAA/)
  const report = JSON.parse(result.stdout)
  assert.deepEqual(report.roles, { user: 1, assistant: 1, tool: 1 })
  assert.equal(report.payloadChars, 2400)
  assert.equal(report.found, 3)
})
