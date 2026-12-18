import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import * as plugin from '../src/index.mjs'
import { latestCheckpoint } from '../src/history.mjs'
import { resolveTokenizer } from '../src/tokenizers.mjs'

const root = process.env.DSH_ROOT ?? resolve(process.env.APPDATA ?? '.', 'npm/node_modules/@deepseek-ai/dsh')
const available = existsSync(resolve(root, 'package.json'))
const requireDSH = createRequire(resolve(root, 'package.json'))
const load = name => import(pathToFileURL(requireDSH.resolve('@deepseek-ai/' + name)))
const block = text => ({ type: 'text', text })

async function start(t, model, config = {}, options = {}) {
  const { Context } = await load('cordis')
  const { SessionId } = await load('dsh-session')
  const { LlmAdapter, createUserMessage } = await load('dsh-llm')
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  for (const key of [
    'session-data-persisted', 'session-store', 'session-projection', 'llm', 'system-prompt',
    'tools', 'tool-registry-native', 'agent', 'agent-loop', 'token-meter', 'commands',
    'compaction-tool-result-pruner', 'compaction-basic',
  ]) {
    const mod = await load('dsh-' + key)
    await ctx.plugin(mod.default ?? mod, key === 'compaction-basic' ? { auto: false } : {})
  }
  const calls = []
  class Fake extends LlmAdapter {
    async listModels(provider) {
      return Object.keys(options.catalog?.[provider] ?? {}).map(id => ({ provider, id, name: id }))
    }
    async resolveModel(provider, id) {
      const reasoning = options.catalog?.[provider]?.[id]
      return { provider, id, name: id, context: { contextWindow: options.window ?? 8192 }, defaultMaxTokens: options.output ?? 256, reasoning }
    }
    async *stream(req) {
      calls.push(req)
      if (this.fail && !req.purpose) {
        this.fail = false
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'simulated' } } }
        return
      }
      const text = req.purpose === 'compaction' ? 'Checkpoint.' : 'OK'
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: block(text) }
      if (options.usage) yield { type: 'usage', usage: options.usage }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  const adapter = new Fake()
  ctx.llm.registerAdapter(['local', 'gateway'], adapter)
  // DSH's existing control stream subscribes before third-party plugins load.
  const live = {}
  const frames = []
  if (options.observe) ctx.sessionProjections.onEventChanged((session, changes, seq) => {
    frames.push({ seq, changes })
    for (const { key, val } of changes) live[key] = val
  })
  const fiber = await ctx.plugin(plugin, config)
  const handle = await ctx.agents.create({ sessionId: SessionId('offline'), agentOptions: { provider: 'local', model } })
  t.after(() => handle.dispose())
  const agent = handle.agent
  const errors = []
  ctx.on('agent/error', e => errors.push(e.error))
  async function send(text, expectFailure = false) {
    agent.followup(createUserMessage({ source: { kind: 'user' }, content: [block(text)] }))
    await agent.whenIdle()
    if (errors.length && !expectFailure) throw errors[0]
  }
  const command = async line => (await ctx.commands.execute(agent, line, [], new AbortController().signal))?.result
  const snapshot = keys => ctx.sessionProjections.getProjections(agent.session, keys).values
  return { ctx, agent, calls, send, command, adapter, errors, live, snapshot, frames, fiber }
}

const run = (title, fn) => test(title, { skip: !available && 'Set DSH_ROOT to run DSH integration tests' }, fn)
const thinking = { efforts: ['off', 'low', 'high', 'max'].map(id => ({ id, name: id })), defaultEffort: 'low' }
function assertReading(live, snapshot, text, window) {
  const measured = Number(text.match(/预计输入 (\d+)/)[1])
  const { contextPressure, contextBreakdown } = snapshot()
  assert.equal(contextPressure.projectedTokens, measured)
  assert.equal(contextPressure.contextWindow, window)
  assert.deepEqual(live.contextPressure, contextPressure)
  assert.deepEqual(live.contextBreakdown, contextBreakdown)
  const { systemTokens, toolsTokens, messageTokens } = contextBreakdown
  assert.equal(systemTokens + toolsTokens + messageTokens, measured)
  assert.match(text, new RegExp('系统 ' + systemTokens + ' · 消息 ' + messageTokens + ' · 工具定义 ' + toolsTokens))
  return measured
}

run('the DSH live meter and reconnect baseline use /ctx, preserving actual usage and native state', async t => {
  const { ctx, command, send, live, agent, snapshot, fiber } = await start(t, 'deepseek-v4-pro', {}, {
    window: 1048576, observe: true,
    usage: { inputTokens: 2000, outputTokens: 11, cacheReadTokens: 200, cacheWriteTokens: 2, totalTokens: 2213 },
  })
  await send('请作答\n'.repeat(100))
  const { text } = await command('/ctx')
  assert.match(text, /压缩阈值 258000 · 窗口上限 384000 · 模型窗口 1048576/)
  assert.ok(assertReading(live, snapshot, text, 384000) > 2202)
  assert.equal(live.contextPressure.pressureTokens, 2202)
  assert.deepEqual(ctx.tokenMeter.contextPressure(agent.session), { pressureTokens: 2202, contextWindow: 1048576 })
  assert.deepEqual(snapshot(['contextBreakdown']), { contextBreakdown: live.contextBreakdown })
  const usage = snapshot(['tokenUsage'])
  assert.deepEqual(usage.tokenUsage, live.tokenUsage)
  await fiber.dispose()
  assert.equal(snapshot().contextPressure.contextWindow, 1048576)
  assert.deepEqual(snapshot(['tokenUsage']), usage)
})

run('without usage, edits, compaction and model switches update the native meter', async t => {
  const { ctx, agent, send, command, live, snapshot } = await start(t, 'deepseek-flash', { threshold: 1400 }, { observe: true })
  const verify = async () => assertReading(live, snapshot, (await command('/ctx')).text, 8192)
  await send('上下文 工具\n'.repeat(290))
  const initial = await verify()
  await send('继续' + '上下文 工具\n'.repeat(200))
  assert.ok(await verify() < initial)
  async function edit(text) {
    const seq = latestCheckpoint(agent.session).seq
    assert.equal((await command('/ctx ' + JSON.stringify({ action: 'edit', seq, text }))).kind, 'success')
    return verify()
  }
  assert.notEqual(await edit('a'.repeat(32)), await edit('龘'.repeat(32)))
  assert.equal((await command('/ctx undo')).kind, 'success')
  await send('回顾')
  await verify()
  const data = agent.session.readonlyView()
  const seq = data.seq
  const keys = ['contextPressure', 'contextBreakdown']
  assert.deepEqual(ctx.sessionProjections.getProjections(data, keys).values, snapshot(keys))
  assert.equal(data.seq, seq)
  agent.model.select({ provider: 'local', model: 'no-tokenizer' })
  assert.equal(live.contextPressure.projectedTokens, undefined)
  assert.deepEqual(live.contextPressure, snapshot().contextPressure)
  assert.deepEqual(live.contextBreakdown, snapshot().contextBreakdown)
})

run('other offline tokenizers use the model window, with no refresh for an unrelated command', async t => {
  const { send, command, live, snapshot, frames } = await start(t, 'gpt-4o', {}, { window: 32768, observe: true })
  await send('中文 English 123\n'.repeat(400))
  const previous = frames.length
  const { text } = await command('/ctx')
  assertReading(live, snapshot, text, 32768)
  assert.ok(frames.slice(previous).every(f => f.changes.every(c => !c.key.startsWith('context'))))
})
run('/ctx compares the matching DeepSeek request with the settled DSH receipt', async t => {
  const { command, send } = await start(t, 'deepseek-flash', {}, {
    usage: { inputTokens: 40, outputTokens: 11, cacheReadTokens: 200, cacheWriteTokens: 2, totalTokens: 253 },
  })
  await send('你好')
  const { text } = await command('/ctx')
  assert.match(text, /上次输入实测 242 · 本地预估 \d+/)
  assert.match(text, /工具定义 \d+ · 工具调用 0 · 工具结果 0 · 保留推理 0/)
})
run('V4 Pro and high reasoning are the summary defaults, leaving the conversation unchanged', async t => {
  const { calls, send, agent } = await start(t, 'deepseek-flash', { threshold: 1000 }, {
    catalog: { local: { 'deepseek-v4-pro': thinking, 'deepseek-flash': thinking } },
  })
  await send('上下文\n'.repeat(370))
  await send('工具\n'.repeat(260))
  assert.deepEqual(calls.map(r => [r.model, r.reasoningEffort]), [
    ['deepseek-flash', 'low'], ['deepseek-v4-pro', 'high'], ['deepseek-flash', 'low'],
  ])
  const receipt = (await agent.session.readEvents()).find(e => e.type === 'compaction/summary')
  assert.equal(receipt.data.model, 'deepseek-v4-pro')
})
run('an explicitly selected provider and effort apply only to compaction', async t => {
  const { calls, send } = await start(t, 'plain', { threshold: 1000, summaryModel: 'gateway/org/other', summaryEffort: 'max' },
    { catalog: { gateway: { 'org/other': thinking } } })
  await send('a'.repeat(2900))
  await send('b'.repeat(2500))
  assert.deepEqual(calls.map(r => [r.provider, r.model, r.reasoningEffort]), [
    ['local', 'plain', undefined], ['gateway', 'org/other', 'max'], ['local', 'plain', undefined],
  ])
})
run('L1 includes incoming Chinese text, summarizes and recalls once', async t => {
  const { send, calls, command, agent } = await start(t, 'deepseek-flash', { threshold: 1400, undoThreshold: 4200 })
  const first = '起点' + '上下文 工具\n'.repeat(290)
  await send(first)
  await send('继续' + '上下文 工具\n'.repeat(200))
  assert.deepEqual(calls.map(r => r.purpose ?? 'main'), ['main', 'compaction', 'main'])
  const status = await command('/ctx')
  assert.match(status.text, /离线分词/)
  assert.equal((await command('/ctx undo')).kind, 'success')
  await send('回顾')
  assert.ok(JSON.stringify(calls.at(-1).messages).includes('起点'))
  assert.ok(!JSON.stringify(agent.session.deriveMessages()).includes('起点'))
  await send('继续')
  assert.ok(!JSON.stringify(calls.at(-1).messages).includes('起点'))
})
run('workspace edits preserve framing, reject stale actions and survive temporary recall', async t => {
  const { send, calls, command, agent } = await start(t, 'deepseek-flash', { threshold: 1400, undoThreshold: 4200 })
  await send('原文标记' + '上下文 工具\n'.repeat(290))
  await send('继续' + '上下文 工具\n'.repeat(200))
  const original = latestCheckpoint(agent.session)
  const action = (action, seq, text) => command('/ctx ' + JSON.stringify({ action, seq, text }))
  const text = '编辑后的约定\n保留配置。'
  for (const invalid of ['', '   ', '</compacted-summary>']) {
    assert.equal((await action('edit', original.seq, invalid)).kind, 'error')
  }
  assert.equal((await action('edit', original.seq, text)).kind, 'success')
  const edited = latestCheckpoint(agent.session)
  assert.deepEqual(edited.data.content, [original.data.content[0], block(text), original.data.content.at(-1)])
  assert.equal((await action('edit', original.seq, '过时的编辑')).kind, 'error')
  assert.equal((await action('undo', original.seq)).kind, 'error')
  assert.equal((await action('undo', edited.seq)).kind, 'success')
  assert.equal((await command('/ctx cancel')).kind, 'success')
  await send('继续')
  assert.match(JSON.stringify(calls.at(-1).messages), /编辑后的约定/)
  assert.equal((await action('undo', edited.seq)).kind, 'success')
  await send('临时召回')
  assert.match(JSON.stringify(calls.at(-1).messages), /原文标记/)
  assert.deepEqual(latestCheckpoint(agent.session).data.content, edited.data.content)
  await send('恢复')
  assert.doesNotMatch(JSON.stringify(calls.at(-1).messages), /原文标记/)
  assert.match(JSON.stringify(calls.at(-1).messages), /编辑后的约定/)
  const commands = (await agent.session.readEvents()).filter(e => e.type === 'command/run')
  assert.ok(commands.every(e => e.data.args === undefined))
})
run('unknown routes only compact, never change output controls or enable recall', async t => {
  const { send, command, calls } = await start(t, 'no-tokenizer', { threshold: 1000 })
  await send('a'.repeat(2900))
  await send('b'.repeat(2500))
  assert.equal(calls.filter(r => r.purpose === 'compaction').length, 1)
  assert.match((await command('/ctx')).text, /仅自动压缩/)
  assert.equal((await command('/ctx undo')).kind, 'error')
  assert.equal(calls.at(-1).maxTokens, calls[0].maxTokens)
})
run('oversize L1 input never reaches the model and remains queued', async t => {
  const { send, calls, agent, errors } = await start(t, 'deepseek-v4-pro', {}, { window: 1024 })
  await send('上下文\n'.repeat(2000), true)
  assert.equal(calls.length, 0)
  assert.equal(agent.inbox.nextTurn.length, 1)
  assert.match(errors[0].message, /安全窗口/)
})
run('provider overflow gets only one retry after durable progress', async t => {
  const { send, calls, adapter } = await start(t, 'unknown')
  await send('a'.repeat(2000))
  adapter.fail = true
  await send('b'.repeat(1000))
  assert.deepEqual(calls.map(r => r.purpose ?? 'main'), ['main', 'main', 'compaction', 'main'])
})
run('a route switch clears L1-only capabilities and a temporary output limit', async t => {
  const { send, calls, command, agent } = await start(t, 'deepseek-flash', {}, { window: 4096, output: 3500 })
  await send('上下文 工具\n'.repeat(300))
  assert.ok(calls[0].maxTokens < 3500)
  agent.model.select({ provider: 'local', model: 'unknown' })
  assert.match((await command('/ctx')).text, /仅自动压缩/)
  await send('hi')
  assert.ok(calls.at(-1).maxTokens === undefined || calls.at(-1).maxTokens === 3500)
  assert.equal(calls.at(-1).model, 'unknown')
})
run('a 256k provider output default does not move the 258k trigger down to 124k', async t => {
  const { command, send, calls } = await start(t, 'deepseek-flash', {}, { window: 1000000, output: 256000 })
  assert.match((await command('/ctx')).text, /258000.*384000/)
  await send('上下文\n'.repeat(67000))
  assert.equal(calls.length, 1)
  assert.ok(calls[0].maxTokens < 256000 && calls[0].maxTokens > 200000)
})
for (const total of [257999, 258000]) {
  run('DeepSeek V4 Pro automatic compression boundary at ' + total + ' input tokens', async t => {
    const { send, calls, live, snapshot, command } = await start(t, 'deepseek-v4-pro', {}, {
      window: 1000000, observe: true,
    })
    // Account for the system prompt supplied by the installed DSH build,
    // 201 user tokens, the "OK" reply and 8 control tokens across both turns.
    await send('上下文\n'.repeat(100) + '你好')
    const system = calls[0].messages.find(m => m.role === 'system')
    const prefix = system?.content.map(b => b.text).join('\n\n').trim() ?? ''
    const n = total - 210 - resolveTokenizer('local', 'deepseek-v4-pro').count(prefix)
    await send('上下文\n'.repeat(Math.floor(n / 2)) + (n % 2 ? '你好' : ''))
    assert.equal(calls.filter(call => call.purpose === 'compaction').length, total === 258000 ? 1 : 0)
    assertReading(live, snapshot, (await command('/ctx')).text, 384000)
  })
}
