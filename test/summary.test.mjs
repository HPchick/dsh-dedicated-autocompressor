import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSummary } from '../src/summary.mjs'

const request = { provider: 'private', model: 'chat' }
const ctx = {
  logger: { warn() {} },
  llm: {
    listModels: async provider => [{ provider, id: 'fixed' }],
    resolveModelInfo: async () => ({}),
  },
}

test('automatic selection stays with the original provider when V4 Pro is missing', async () => {
  assert.equal(await resolveSummary(ctx, request, { summaryModel: 'deepseek-v4-pro' }), undefined)
  assert.equal(await resolveSummary(ctx, request, { summaryModel: 'current' }), undefined)
})

test('an unavailable explicit route fails without sending history elsewhere', async () => {
  await assert.rejects(resolveSummary(ctx, request, { summaryModel: 'other/missing' }), /重新选择/)
})

test('following effort keeps the DSH destination and never borrows effort from another route', async () => {
  const choices = new Map([
    ['other-provider', { ...request, provider: 'gateway', reasoningEffort: 'max' }],
    ['other-model', { ...request, model: 'fixed', reasoningEffort: 'off' }],
  ])
  const agents = { get: id => choices.has(id) ? { model: { current: () => choices.get(id) } } : undefined }
  for (const sessionId of ['other-provider', 'other-model', 'unloaded']) {
    assert.equal(await resolveSummary({ ...ctx, agents }, { ...request, sessionId }, { summaryModel: 'current' }), undefined)
  }
})

test('models without effort control get no unsupported reasoning parameter', async () => {
  const plan = await resolveSummary(ctx, request, { summaryModel: 'local/fixed', summaryEffort: 'max' })
  assert.deepEqual(plan, { provider: 'local', model: 'fixed', reasoningEffort: undefined })
})
