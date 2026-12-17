import test from 'node:test'
import assert from 'node:assert/strict'
import { Config, registerSettings } from '../src/settings.mjs'

test('DSH exposes volatile fields with defaults and accepts live edits', () => {
  const config = Config({})
  const read = registerSettings({}, config)
  assert.deepEqual(read(), {
    summaryModel: 'deepseek-v4-pro', summaryEffort: 'high',
    threshold: 258000, undoThreshold: 370000, toolTextLimit: 8192,
    tokenizerDir: undefined, tokenizers: {},
  })
  const changes = {
    summaryModel: 'test/model-a', summaryEffort: 'low',
    threshold: 100000, undoThreshold: 320000, toolTextLimit: 0,
    tokenizerDir: 'local', tokenizers: { 'gateway/example': 'some.json', disabled: false },
  }
  const next = Config(changes)
  for (const key of Object.keys(changes)) {
    config[key][Symbol.for('cosmokit.volatile.write')](next[key].get())
  }
  assert.deepEqual(read(), changes)
  assert.deepEqual(registerSettings({}, changes)(), changes)
})

test('old recall settings map to the same two presets as the settings page', () => {
  for (const [legacy, expected] of [[288000, 320000], [320000, 320000], [350000, 370000], [370000, 370000]]) {
    const config = Config({ undoThreshold: legacy })
    assert.equal(registerSettings({}, config)().undoThreshold, expected)
    assert.equal(config.undoThreshold.get(), legacy)
  }
})

test('invalid budgets and mappings fail validation', () => {
  for (const bad of [{ threshold: 0 }, { threshold: 258001 }, { undoThreshold: 370001 },
    { toolTextLimit: -1 }, { toolTextLimit: 1.2 }, { tokenizers: { bad: true } }]) {
    assert.throws(() => Config(bad))
  }
})

test('presentation belongs to the plugin fiber and is disposed by its injection scope', () => {
  const fiber = {}
  let cleanup
  let disposed = false
  registerSettings({
    fiber,
    inject(names, callback) {
      assert.deepEqual(names, ['settings'])
      callback({
        effect(start) { cleanup = start() },
        settings: {
          configure(policy, owner) {
            assert.equal(owner, fiber)
            assert.deepEqual(policy, { auto: false })
            return () => { disposed = true }
          },
        },
      })
    },
  })
  cleanup()
  assert.equal(disposed, true)
})
