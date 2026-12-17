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

test('models without effort control get no unsupported reasoning parameter', async () => {
  const plan = await resolveSummary(ctx, request, { summaryModel: 'local/fixed', summaryEffort: 'max' })
  assert.deepEqual(plan, { provider: 'local', model: 'fixed', reasoningEffort: undefined })
})
