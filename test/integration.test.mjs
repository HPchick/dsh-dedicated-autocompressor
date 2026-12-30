import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as plugin from '../src/index.mjs'
import { latestCheckpoint } from '../src/history.mjs'
import { resolveTokenizer } from '../src/tokenizers.mjs'
import { countRequest } from '../src/measure.mjs'
import { available, requireDSH, skipHost } from './host.mjs'

const compaction = available && requireDSH('yaml').parse(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
  .find(entry => entry.id === 'compaction-basic').config
const load = name => import(pathToFileURL(requireDSH.resolve('@deepseek-ai/' + name)))
const block = text => ({ type: 'text', text })

async function start(t, model, config = {}, options = {}) {
  const { Context } = await load('cordis')
  const { SessionId } = await load('dsh-session')
  const { LlmAdapter, createUserMessage } = await load('dsh-llm')
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  if (options.storage) {
    const root = mkdtempSync(resolve(tmpdir(), 'dac-recall-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    for (const key of ['dsh-storage', 'dsh-storage-json']) {
      const mod = await load(key)
      await ctx.plugin(mod.default ?? mod, { root })
    }
  }
  for (const key of [
    'session-data-persisted', 'session-store', 'session-projection', 'llm', 'system-prompt',
    'tools', options.ptc ? 'tool-registry-ptc' : 'tool-registry-native', 'agent', 'agent-loop', 'token-meter', 'commands',
    'compaction-tool-result-pruner', 'compaction-basic',
  ]) {
    const mod = await load('dsh-' + key)
    if (key === 'tool-registry-ptc') {
      const { PtcRuntime } = await load('dsh-ptc-runtime')
      // Only the generated SDK is under test. Never execute a program.
      await ctx.plugin(class OfflineRuntime extends PtcRuntime {
        get language() { return 'typescript' }
        async run() { assert.fail('unexpected program execution') }
      })
    }
    const settings = key === 'compaction-basic' ? { ...compaction }
      : key === 'tool-registry-native' && options.allow ? { allow: options.allow } : {}
    await ctx.plugin(mod.default ?? mod, settings)
  }
  const calls = []
  class Fake extends LlmAdapter {
    async listModels(provider) {
      return Object.keys(options.catalog?.[provider] ?? {}).map(id => ({ provider, id, name: id }))
    }
    async resolveModel(provider, id) {
      const reasoning = options.catalog?.[provider]?.[id]
      const contextWindow = options.windows?.[id] ?? options.window ?? 8192
      return { provider, id, name: id, context: { contextWindow }, defaultMaxTokens: options.output ?? 256, reasoning }
    }
    async *stream(req) {
      calls.push(req)
      if (!req.purpose && this.finishes?.length) {
        const reason = this.finishes.shift()
        if (reason.kind === 'max-tokens') {
          yield { type: 'block-start', index: 0, blockType: 'text' }
          yield { type: 'block-end', index: 0, block: block('keep this answer') }
        }
        yield { type: 'finish', reason }
        return
      }
      if (!req.purpose && this.toolCalls?.length) {
        const args = this.toolCalls.shift()
        const block = { type: 'tool-call', id: 'recall-' + calls.length, name: 'recall_context', arguments: JSON.stringify(args) }
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      const text = req.purpose === 'compaction' ? (options.summary ?? 'Checkpoint.') : (options.reply ?? 'OK')
      if (options.reasoning && !req.purpose) {
        yield { type: 'block-start', index: 1, blockType: 'reasoning' }
        yield { type: 'block-end', index: 1, block: { type: 'reasoning', text: options.reasoning } }
      }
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

const run = (title, fn) => test(title, { skip: skipHost }, fn)
const thinking = { efforts: ['off', 'low', 'high', 'max'].map(id => ({ id, name: id })), defaultEffort: 'low' }
const compact = (ctx, agent) => ctx.compaction.compactNow(agent, new AbortController().signal)
run('0.4 Chat allowlist hides recall while standard mode exposes exactly one tool', async t => {
  for (const allow of [['web_search', 'web_fetch'], undefined]) {
    const { send, calls } = await start(t, 'deepseek-flash', {}, { allow })
    await send('first')
    await send('next')
    for (const call of calls) {
      assert.equal((call.tools ?? []).filter(tool => tool.name === 'recall_context').length, allow ? 0 : 1)
    }
  }
})
run('0.4 PTC publishes recall through its SDK without a second root tool', async t => {
  const { send, calls } = await start(t, 'deepseek-flash', {}, { ptc: true, window: 65536 })
  await send('catalog')
  assert.deepEqual(calls[0].tools.map(t => t.name), ['run_code'])
  assert.match(JSON.stringify(calls[0].messages), /tools\.recall_context/)
})
run('plain summaries still have readable history and truncated notes stay out of the prompt', async t => {
  const main = '请继续处理文档。' + '保留版式。'.repeat(24)
  const options = { summary: main, window: 65536 }
  const { ctx, agent, send, snapshot } = await start(t, 'deepseek-v4-pro', {}, options)
  await send('原始资料。'.repeat(240))
  await compact(ctx, agent)
  assert.equal(snapshot().dacRecall[0].note, main)
  options.summary = '主摘要\n<dsh-recall>备选方案\n这段内容没有结束标记'
  await send('第二部分。'.repeat(240))
  await compact(ctx, agent)
  assert.equal(latestCheckpoint(agent.session).data.content[1].text, '主摘要')
  assert.match(snapshot().dacRecall[0].note, /未完整/)
})
if (process.env.DAC_RECALL_SAMPLE) run('offline DSH replay of an opt-in Markdown export survives repeated automatic compression', async t => {
  const { readExport } = await import('../scripts/check-recall.mjs')
  const { messages } = await readExport(process.env.DAC_RECALL_SAMPLE)
  const { send, calls, snapshot, adapter } = await start(t, 'deepseek-flash', {}, { window: 1048576 })
  const tokenizer = resolveTokenizer('local', 'deepseek-flash')
  // Reconstruct batches of quoted material. Never execute exported tool calls
  // or report any of this fixture's text, including on assertion failures.
  let batch = '', batches = 0
  const marker = '离线回放的校验词是雾灯。'
  async function flush() {
    if (!batch) return
    await send((batches ? '' : marker) + batch)
    batches++
    batch = ''
  }
  for (const { role, content } of messages) {
    batch += '\n' + role + '\n' + content[0].text
    if (batch.length > 18000) await flush()
  }
  await flush()
  const compressions = calls.filter(req => req.purpose === 'compaction').length
  assert.ok(compressions >= 2)
  assert.ok(!JSON.stringify(calls.at(-1).messages).includes(marker))
  adapter.toolCalls = [{ query: '离线回放的校验词' }]
  await send('查询首批校验词')
  const result = calls.at(-1).messages.findLast(m => m.role === 'tool')?.content[0].text
  assert.ok(result?.includes(marker))
  assert.ok(tokenizer.count(result) <= 4096)
  t.diagnostic(JSON.stringify({ batches, compressions, retained: snapshot().dacRecall.length, recallTokens: tokenizer.count(result) }))
})
run('recall handles model keyword lists without mixing messages or diluting a literal hit', async t => {
  const { ctx, agent, send, adapter, calls } = await start(t, 'deepseek-v4-pro', {}, { window: 65536 })
  await send('航线上的青雀号正在核实航速。' + '早期记录。'.repeat(20))
  await send('青雀号的夜航记录已更新，航速降至三节。' + '航海日志。'.repeat(20))
  await send('孤立甲只在这条出现。' + '原文。'.repeat(20))
  await send('孤立乙是另一条。' + '资料。'.repeat(20))
  await send('精确 短语在同一行。' + '补充。'.repeat(24))
  await send('精确和短语在这一行分开。' + '再补充。'.repeat(24))
  await compact(ctx, agent)
  async function read(args) {
    adapter.toolCalls = [args]
    await send('核对')
    return JSON.parse(calls.at(-1).messages.findLast(m => m.role === 'tool').content[0].text)
  }
  const results = await read({ query: '青雀号 航速 夜航' })
  assert.equal(results.hits.length, 2)
  assert.deepEqual(results.hits[0].matchedTerms, ['青雀号', '航速', '夜航'])
  assert.match(results.hits[0].text, /三节/)
  assert.deepEqual(results.hits[1].matchedTerms, ['青雀号', '航速'])
  assert.deepEqual((await read({ query: '孤立甲 孤立乙' })).hits, [])
  assert.deepEqual((await read({ query: '孤立乙 孤立乙' })).hits, [])
  const literal = await read({ query: '精确 短语' })
  assert.equal(literal.hits.length, 1)
  assert.equal(literal.hits[0].matchedTerms, undefined)
  assert.match(literal.hits[0].text, /同一行/)
})
run('a keyword focus cursor preserves Unicode and stays in the requested checkpoint', async t => {
  const { ctx, agent, send, adapter, calls, snapshot } = await start(t, 'deepseek-v4-pro', {}, { window: 65536 })
  await send('别处有精确短语：小舟 灯塔。' + '旧记录。'.repeat(240))
  await compact(ctx, agent)
  const logged = '波浪。'.repeat(3500) + '🌊' + '水'.repeat(119) + '小舟在灯塔前抛锚。'
  await send(logged)
  await compact(ctx, agent)
  const args = { entry: snapshot().dacRecall[0].seq, query: '小舟 灯塔' }
  async function read(query) {
    adapter.toolCalls = [query]
    await send('查找')
    const result = calls.at(-1).messages.findLast(m => m.role === 'tool').content[0].text
    assert.ok(resolveTokenizer('local', 'deepseek-v4-pro').count(result) <= 4096)
    return JSON.parse(result).hits[0]
  }
  const first = await read(args)
  assert.ok(first.partial && first.focus)
  const near = await read({ ...args, cursor: first.focus })
  assert.equal(near.entry, args.entry)
  assert.deepEqual(near.matchedTerms, ['小舟', '灯塔'])
  assert.ok(near.text.isWellFormed())
  assert.match(near.text, /小舟在灯塔前抛锚/)
})
run('common hits show their distribution and can be narrowed by checkpoint and match offset', async t => {
  const { ctx, agent, send, adapter, calls } = await start(t, 'deepseek-v4-pro', {}, { window: 65536 })
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 7; j++) await send('相同格式' + i + j + '，' + '记录。'.repeat(44))
    await compact(ctx, agent)
  }
  adapter.toolCalls = [{ query: '相同格式' }]
  await send('查找')
  const result = () => JSON.parse(calls.at(-1).messages.findLast(m => m.role === 'tool').content[0].text)
  const hits = result()
  assert.deepEqual(hits.groups.map(r => r.matches), [7, 7])
  adapter.toolCalls = [{ query: '相同格式', entry: hits.groups[1].entry, offset: 6 }]
  await send('早期记录')
  assert.match(result().hits[0].text, /相同格式06/)
})
run('after six more compressions only used records stay alive and a recall is not indexed again', async t => {
  const { ctx, agent, send, snapshot, adapter, calls } = await start(t, 'deepseek-v4-pro', {}, { window: 64000 })
  async function cycle(i) {
    await send('资料 ' + i + ' ' + '背景内容。'.repeat(200))
    await compact(ctx, agent)
  }
  await cycle(1)
  const first = snapshot().dacRecall[0].seq
  await cycle(2)
  const second = snapshot().dacRecall[0].seq
  await cycle(3)
  adapter.toolCalls = [{ query: '资料 1' }]
  await send('取回记录')
  assert.ok(calls.at(-1).messages.some(m => m.role === 'tool'))
  await cycle(4)
  assert.ok(agent.session.deriveMessages().every(m => m.role !== 'tool'))
  for (let i = 5; i <= 8; i++) await cycle(i)
  assert.ok(snapshot().dacRecall.some(row => row.seq === first))
  assert.ok(!snapshot().dacRecall.some(row => row.seq === second))
  await cycle(9)
  adapter.toolCalls = [{ query: '资料 1' }]
  await send('检查')
  const result = calls.at(-1).messages.findLast(m => m.role === 'tool').content[0].text
  assert.deepEqual(JSON.parse(result).hits, [])
})
run('restarting the plugin restores this window while a DSH fork cannot look up inherited sources', async t => {
  const { ctx, agent, send, calls, fiber, snapshot, adapter } = await start(t, 'deepseek-flash', {}, {
    storage: true, summary: '主摘要\n<dsh-recall>配色\n仅父窗口可读</dsh-recall>',
  })
  await send('私有样本'.repeat(200))
  await compact(ctx, agent)
  const original = snapshot().dacRecall
  assert.equal(original[0].note, '仅父窗口可读')
  await fiber.dispose()
  await ctx.plugin(plugin, {})
  assert.deepEqual(snapshot().dacRecall, original)
  const data = await agent.session.readonlyView().fork('fork-test', { at: agent.session.seq - 1 })
  const child = await ctx.agents.createFromData(data, { agentOptions: { provider: 'local', model: 'deepseek-flash' } })
  t.after(() => child.dispose())
  assert.deepEqual(ctx.sessionProjections.getProjections(child.agent.session).values.dacRecall, [])
  const { createUserMessage } = await load('dsh-llm')
  adapter.toolCalls = [{ query: '私有样本' }, { entry: original[0].seq }]
  child.agent.followup(createUserMessage({ source: { kind: 'user' }, content: [block('检索')] }))
  await child.agent.whenIdle()
  const results = calls.at(-1).messages.filter(m => m.role === 'tool')
  assert.equal(results.length, 2)
  for (const r of results) assert.deepEqual(JSON.parse(r.content[0].text).hits, [])
  adapter.toolCalls = [{ query: '仅父窗口' }]
  await send('读取')
  assert.match(calls.at(-1).messages.findLast(m => m.role === 'tool').content[0].text, /仅父窗口可读/)
})
for (const model of ['deepseek-flash', 'no-tokenizer']) {
  run('the compaction guide only extends DSH’s final instruction for ' + model, async t => {
    const { agent, ctx, calls, send } = await start(t, model, { summaryModel: 'gateway/writer' },
      { window: 64000, catalog: { gateway: { writer: thinking } } })
    await send('原始设定。'.repeat(200))
    const original = calls[0]
    await compact(ctx, agent)
    const req = calls[1]
    assert.equal(req.purpose, 'compaction')
    assert.equal(req.model, 'writer')
    assert.deepEqual(req.tools, original.tools)
    assert.deepEqual(req.messages.slice(0, original.messages.length), original.messages)
    const last = req.messages.at(-1)
    assert.equal(last.role, 'user')
    assert.match(last.content[0].text, /CONTEXT CHECKPOINT COMPACTION/)
    const guide = last.content.at(-1).text
    assert.match(guide, /latest explicit correction/i)
    assert.match(guide, /unverified/i)
    assert.match(guide, /fiction/i)
    assert.equal(guide.includes('<dsh-recall>'), model !== 'no-tokenizer')
    await send('继续')
    assert.doesNotMatch(JSON.stringify([original.messages, calls.at(-1).messages, agent.session.deriveMessages()]),
      /latest explicit correction/i)
  })
}
run('the summary model separates editable notes from the active checkpoint and the next request', async t => {
  const summary = '现在继续绘图。\n<dsh-recall>配色约定\n色号是 FFEEDD，备选薄荷绿。</dsh-recall>'
  const { ctx, agent, send, adapter, calls, snapshot, command } = await start(t, 'deepseek-flash', {}, { summary, window: 64000 })
  await send('原始设定。'.repeat(180))
  await compact(ctx, agent)
  assert.match(calls.at(-1).messages.at(-1).content.at(-1).text, /<dsh-recall>/)
  assert.equal(latestCheckpoint(agent.session).data.content[1].text, '现在继续绘图。')
  const [row] = snapshot().dacRecall
  assert.equal(row.title, '配色约定')
  assert.equal(row.note, '色号是 FFEEDD，备选薄荷绿。')
  const edit = { action: 'note', entry: row.seq, version: row.version, title: row.title, text: '修订色号 223344' }
  assert.equal((await command('/ctx ' + JSON.stringify(edit))).kind, 'success')
  assert.equal((await command('/ctx ' + JSON.stringify(edit))).kind, 'error')
  adapter.toolCalls = [{ query: '色号' }]
  await send('继续画')
  assert.doesNotMatch(JSON.stringify(calls.at(-2).messages), /色号/)
  assert.match(calls.at(-1).messages.findLast(m => m.role === 'tool').content[0].text, /223344/)
  const latest = snapshot().dacRecall[0]
  const remove = { action: 'forget', entry: latest.seq, version: latest.version }
  assert.equal((await command('/ctx ' + JSON.stringify(remove))).kind, 'success')
  assert.deepEqual(snapshot().dacRecall, [])
})
run('a model can list only its own checkpoints and recall a source without exposing private reasoning', async t => {
  const { ctx, agent, send, calls, adapter } = await start(t, 'deepseek-flash', {}, {
    window: 65536, reasoning: '不可见推理片段',
  })
  await send('定稿颜色是琥珀金。' + '项目背景。'.repeat(165) + 'data:image/png;base64,' + 'A'.repeat(1600))
  await ctx.compaction.compactNow(agent, new AbortController().signal)
  adapter.toolCalls = [{}, { query: '琥珀金' }, { query: '不可见推理片段' }]
  await send('之前定的颜色是什么？')
  assert.ok(calls.at(-1).tools?.some(tool => tool.name === 'recall_context'))
  const results = calls.at(-1).messages.filter(message => message.role === 'tool').map(m => m.content[0].text)
  assert.match(results[0], /Checkpoint\./)
  assert.match(results[1], /定稿颜色是琥珀金/)
  assert.doesNotMatch(results[1], /A{64}/)
  assert.deepEqual(JSON.parse(results[2]).hits, [])
  await send('继续')
  assert.ok(JSON.stringify(calls.at(-1).messages).includes('定稿颜色是琥珀金'))
})
run('a recall can grow for a complete passage and paginate a longer one without silent gaps', async t => {
  const { ctx, agent, command, send, calls, adapter } = await start(t, 'deepseek-v4-pro', {}, { window: 65536 })
  const long = '交付范围' + '龘😀甲乙。'.repeat(1150) + '结束'
  await send('完整段落' + '上下文\n'.repeat(950))
  await send(long)
  await ctx.compaction.compactNow(agent, new AbortController().signal)
  async function read(args) {
    adapter.toolCalls = [args]
    await send('查找')
    const result = calls.at(-1).messages.findLast(m => m.role === 'tool').content[0].text
    assert.ok(resolveTokenizer('local', 'deepseek-v4-pro').count(result) <= 4096)
    return JSON.parse(result)
  }
  const complete = await read({ query: '完整段落' })
  assert.equal(complete.hits[0].text, '完整段落' + '上下文\n'.repeat(950))
  assert.equal(complete.more, false)
  let page = await read({ query: '交付范围' })
  assert.ok(page.next && page.hits[0].partial)
  let full = page.hits[0].text
  while (page.more) {
    page = await read({ query: '交付范围', cursor: page.next })
    full += page.hits[0].text
  }
  assert.equal(full, long)
  assert.ok((await command('/ctx')).text.includes('离线分词'))
})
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
  assert.match(text, /压缩阈值 258000 · 输入上限 384000 · 模型窗口 1048576/)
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
  await send('上下文 工具\n'.repeat(240))
  const initial = await verify()
  assert.ok(initial < 1400)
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
  // Keep the first turn and the second turn individually below the trigger,
  // including the 0.4 system, tool and checkpoint wrappers.
  const { calls, send, agent } = await start(t, 'deepseek-flash', { threshold: 1200 }, {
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
run('following the conversation uses the newly selected effort before the next request header exists', async t => {
  const { calls, send, agent } = await start(t, 'deepseek-flash', {
    threshold: 1000, summaryModel: 'current', summaryEffort: 'high',
  }, { catalog: { local: { 'deepseek-flash': thinking } } })
  await send('上下文\n'.repeat(245))
  assert.equal(calls.length, 1)
  agent.model.select({ provider: 'local', model: 'deepseek-flash', reasoningEffort: 'max' })
  await send('工具\n'.repeat(190))
  assert.deepEqual(calls.map(r => [r.purpose ?? 'main', r.reasoningEffort]), [
    ['main', 'low'], ['compaction', 'max'], ['main', 'max'],
  ])
})
run('manual compaction follows off and returns to the conversation default when cleared', async t => {
  const { ctx, calls, send, agent } = await start(t, 'plain', {
    summaryModel: 'current', summaryEffort: 'high',
  }, { catalog: { local: { plain: thinking } }, window: 65536 })
  const route = { provider: 'local', model: 'plain' }
  await send('a'.repeat(3200))
  agent.model.select({ ...route, reasoningEffort: 'off' })
  await compact(ctx, agent)
  await send('b'.repeat(3200))
  agent.model.select(route)
  await compact(ctx, agent)
  assert.deepEqual(calls.filter(r => r.purpose === 'compaction').map(r => r.reasoningEffort), ['off', 'low'])
})
run('a smaller summary model must fit the guided request before any history is sent', async t => {
  const { ctx, calls, send, agent } = await start(t, 'plain', { summaryModel: 'gateway/writer' }, {
    window: 1048576, windows: { writer: 4096 }, catalog: { gateway: { writer: thinking } },
  })
  const original = 'important source '.repeat(1200)
  await send(original)
  await assert.rejects(compact(ctx, agent), /writer|summary/)
  assert.equal(calls.length, 1)
  assert.equal(latestCheckpoint(agent.session), undefined)
  assert.equal(agent.session.deriveMessages().at(-2).content[0].text, original)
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
  const first = '起点' + '上下文 工具\n'.repeat(240)
  await send(first)
  assert.equal(calls.length, 1)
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
  await send('原文标记' + '上下文 工具\n'.repeat(240))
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
  const { send, command, calls, snapshot } = await start(t, 'no-tokenizer', { threshold: 1000 })
  await send('a'.repeat(2900))
  await send('b'.repeat(2500))
  assert.equal(calls.filter(r => r.purpose === 'compaction').length, 1)
  assert.match((await command('/ctx')).text, /仅自动压缩/)
  assert.equal((await command('/ctx undo')).kind, 'error')
  assert.deepEqual(snapshot().dacRecall, [])
  assert.ok(calls.every(call => !call.tools?.some(tool => tool.name === 'recall_context')))
  assert.equal(calls.at(-1).maxTokens, calls[0].maxTokens)
})
run('oversize L1 input never reaches the model and remains queued', async t => {
  const { send, calls, agent, errors } = await start(t, 'deepseek-v4-pro', {}, { window: 1024 })
  await send('上下文\n'.repeat(2000), true)
  assert.equal(calls.length, 0)
  assert.equal(agent.inbox.nextTurn.length, 1)
  assert.match(errors[0].message, /安全窗口/)
})
const overflowReason = { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'simulated' } }
run('provider overflow gets only one retry after durable progress', async t => {
  const { send, calls, adapter } = await start(t, 'unknown')
  await send('a'.repeat(2000))
  adapter.finishes = [overflowReason]
  await send('b'.repeat(1000))
  assert.deepEqual(calls.map(r => r.purpose ?? 'main'), ['main', 'main', 'compaction', 'main'])
  assert.equal(calls[3].messages.at(-1).content[0].text, 'b'.repeat(1000))
  assert.doesNotMatch(JSON.stringify(calls[3].messages), /<recent-messages>|a{20}/)
})
run('0.4 request-finish preserves stopped output and never resends a cancellation', async t => {
  const { send, calls, adapter, agent } = await start(t, 'unknown', {}, { window: 8192, output: 7000 })
  await send('a'.repeat(1000))
  adapter.finishes = [{ kind: 'max-tokens' }, { kind: 'aborted', failure: { code: 'ABORTED', message: 'cancel' } }]
  await send('continue')
  assert.ok(calls[1].maxTokens < 7000)
  assert.equal(agent.session.deriveMessages().at(-1).content[0].text, 'keep this answer')
  await send('cancel this', true)
  assert.deepEqual(calls.map(r => r.purpose ?? 'main'), ['main', 'main', 'main'])
})
run('an overflow with no replacement or a second refusal ends without an extra resend', async t => {
  for (const history of [false, true]) {
    const { send, calls, adapter, errors } = await start(t, 'unknown')
    if (history) await send('old'.repeat(650))
    adapter.finishes = [overflowReason, overflowReason]
    await send('verbatim input', true)
    assert.equal(errors.at(-1)?.code, 'CONTEXT_WINDOW_EXCEEDED')
    assert.deepEqual(calls.map(r => r.purpose ?? 'main'), history
      ? ['main', 'main', 'compaction', 'main'] : ['main'])
  }
})
run('a route switch clears L1-only capabilities and a temporary output limit', async t => {
  const { send, calls, command, agent } = await start(t, 'deepseek-flash', {}, { window: 4096, output: 3500 })
  await send('上下文 工具\n'.repeat(300))
  assert.ok(calls[0].maxTokens < 3500)
  agent.model.select({ provider: 'local', model: 'unknown' })
  assert.match((await command('/ctx')).text, /仅自动压缩/)
  await send('hi')
  // 0.4 fits output again just before dispatch, without changing the header.
  assert.equal(agent.session.requestHeader().config.maxTokens, 3500)
  assert.ok(calls.at(-1).maxTokens > calls[0].maxTokens && calls.at(-1).maxTokens <= 3500)
  assert.equal(calls.at(-1).model, 'unknown')
})
run('a 384k local input cap preserves the full 256k output on a 1M route', async t => {
  const { command, send, calls, agent } = await start(t, 'deepseek-flash', {}, { window: 1048576, output: 256000 })
  assert.match((await command('/ctx')).text, /258000.*384000/)
  await send('上下文\n'.repeat(67000))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].maxTokens, 256000)
  assert.equal(agent.session.requestContext().contextWindow, 1048576)
  assert.match((await command('/ctx')).text, /可用输出约 256000/)
  assert.doesNotMatch(JSON.stringify(calls[0].messages), /384000|258000/)
})
run('a smaller route compacts early to keep its output budget intact', async t => {
  const { command, send, calls } = await start(t, 'deepseek-flash', {}, { window: 8192, output: 4000 })
  assert.match((await command('/ctx')).text, /压缩阈值 4028/)
  await send('上下文\n'.repeat(1200))
  await send('继续\n'.repeat(1050))
  assert.deepEqual(calls.map(r => r.purpose ?? 'main'), ['main', 'compaction', 'main'])
  assert.equal(calls.at(-1).maxTokens, 4000)
})
run('temporary rereading preserves a 256k completion without revealing local limits', async t => {
  const { calls, command, send } = await start(t, 'deepseek-flash', { threshold: 1400 },
    { window: 1048576, output: 256000 })
  await send('old-message ' + '上下文 工具\n'.repeat(240))
  await send('继续' + '上下文 工具\n'.repeat(200))
  assert.equal((await command('/ctx undo')).kind, 'success')
  assert.match((await command('/ctx')).text, /压缩阈值 370000/)
  await send('回顾')
  const last = calls.at(-1)
  assert.equal(last.maxTokens, 256000)
  assert.match(JSON.stringify(last.messages), /old-message/)
  assert.doesNotMatch(JSON.stringify(last.messages), /384000|370000|258000/)
})
run('the input ceiling also holds with the native DSH meter and no local tokenizer', async t => {
  const { send, calls, command, agent, snapshot } = await start(t, 'plain', {}, { window: 1048576, output: 256000 })
  await send('hello')
  assert.equal(snapshot().contextPressure.contextWindow, 384000)
  assert.match((await command('/ctx')).text, /输入上限 384000/)
  await send('x'.repeat(1600000), true)
  assert.equal(calls.filter(r => !r.purpose).length, 1)
  assert.equal(agent.inbox.nextTurn.length, 1)
})
run('an oversized native request stays queued when the remaining window cannot cover output', async t => {
  const { calls, send, agent } = await start(t, 'plain', {}, { window: 4096, output: 3500 })
  await send('a'.repeat(4000), true)
  assert.equal(calls.length, 0)
  assert.equal(agent.inbox.nextTurn.length, 1)
})
// Calibrate the fixed system/tool prefix from an actual request. The first
// reply and second turn add six tokens before the new prompt's text.
const fill = n => '上下文\n'.repeat(Math.floor(n / 2)) + (n % 2 ? '你好' : '')
const wireSize = req => countRequest(resolveTokenizer('local', 'deepseek-v4-pro'), req.messages, req.tools).total
async function nearLimit(t, input, reply = 'OK', earlier = 1024) {
  const options = { window: 1048576, output: 256000, observe: true }
  const fixture = await start(t, 'deepseek-v4-pro', {}, options)
  await fixture.send(fill(earlier))
  options.reply = reply
  const prompt = fill(input - wireSize(fixture.calls[0]) - 6)
  await fixture.send(prompt)
  options.reply = 'OK'
  return { ...fixture, prompt }
}

run('a tiny prefix cannot pay for a 0.4 checkpoint and must not block a large new input', async t => {
  const { calls, prompt, snapshot } = await nearLimit(t, 258000, 'OK', 200)
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'main', 'compaction'])
  assert.equal(calls[1].messages.at(-1).content[0].text, prompt)
  assert.equal(calls[1].maxTokens, 256000)
  assert.ok(snapshot().contextPressure.projectedTokens < 258000)
})

for (const input of [257999, 258000]) {
  run('DeepSeek V4 Pro checks ' + input + ' before dispatch and again after the reply', async t => {
    const { calls, prompt, live, snapshot, command } = await nearLimit(t, input)
    // At 257999 the reply tips it over. At 258000 the pending message does.
    assert.deepEqual(calls.map(c => c.purpose ?? 'main'), input === 257999
      ? ['main', 'main', 'compaction'] : ['main', 'compaction', 'main'])
    const req = calls.findLast(c => !c.purpose)
    assert.equal(req.maxTokens, 256000)
    assert.ok(req.messages.at(-1).content[0].text === prompt)
    assert.ok(wireSize(req) < 258000)
    if (input === 258000) assert.ok(!calls[1].messages.some(m => m.content.some(b => b.text === prompt)))
    assert.ok(assertReading(live, snapshot, (await command('/ctx')).text, 384000) < 258000)
  })
}

run('257k plus a full completion can pass 384k and compact before idle without a third message', async t => {
  const reply = fill(255998)
  const { agent, calls, snapshot } = await nearLimit(t, 257000, reply)
  assert.equal(wireSize(calls[1]), 257000)
  assert.equal(calls[1].maxTokens, 256000)
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'main', 'compaction'])
  const events = (await agent.session.readEvents()).map(e => e.type)
  assert.ok(events.lastIndexOf('assistant/message') < events.lastIndexOf('step/end'))
  assert.ok(events.lastIndexOf('step/end') < events.lastIndexOf('compaction/start'))
  assert.ok(events.lastIndexOf('compaction/end') < events.lastIndexOf('turn/end'))
  assert.ok(agent.session.deriveMessages().at(-1).content[0].text === reply)
  assert.ok(snapshot().contextPressure.projectedTokens < 258000)
})

run('an answer reaching exactly 258000 compacts once with no extra user input', async t => {
  // The closing markers add two more tokens to the 998 text tokens.
  const { calls, frames, snapshot, send } = await nearLimit(t, 257000, fill(998))
  assert.ok(frames.some(f => f.changes.some(c => c.key === 'contextPressure' && c.val.projectedTokens === 258000)))
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'main', 'compaction'])
  assert.ok(snapshot().contextPressure.projectedTokens < 258000)
  await send('继续')
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'main', 'compaction', 'main'])
})

run('the native meter can trigger end-of-turn compression without a local tokenizer', async t => {
  const options = { reply: 'b'.repeat(2000), output: 2000 }
  const { calls, agent, send } = await start(t, 'no-tokenizer', { threshold: 1000 }, options)
  await send('a'.repeat(2900))
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'compaction'])
  assert.equal(agent.session.deriveMessages().at(-1).content[0].text, options.reply)
})

run('a settled 257999 waits for new input, which stays verbatim outside the summary', async t => {
  const { send, calls, snapshot, agent } = await nearLimit(t, 257000, fill(997))
  assert.equal(snapshot().contextPressure.projectedTokens, 257999)
  assert.equal(calls.length, 2)
  const next = '请保留这一条新消息。\n  exact spacing / 例子 😀'
  await send(next)
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'main', 'compaction', 'main'])
  assert.ok(!JSON.stringify(calls[2].messages).includes('请保留这一条新消息'))
  assert.equal(calls[3].messages.at(-1).content[0].text, next)
  assert.equal(agent.session.deriveMessages().at(-2).content[0].text, next)
})

run('a failed end-of-turn summary keeps the answer successful and retries before the next input', async t => {
  const options = { reply: fill(200), summary: fill(2000) }
  const { calls, agent, send, errors } = await start(t, 'deepseek-flash', { threshold: 1000 }, options)
  await send(fill(460))
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'compaction'])
  assert.equal(latestCheckpoint(agent.session), undefined)
  assert.equal(agent.session.deriveMessages().at(-1).content[0].text, options.reply)
  const events = await agent.session.readEvents()
  assert.ok(events.find(e => e.type === 'compaction/end').data.error)
  assert.equal(events.at(-1).data.reason.kind, 'completed')
  options.summary = 'Short summary.'
  options.reply = 'OK'
  await send('请继续')
  assert.deepEqual(calls.map(c => c.purpose ?? 'main'), ['main', 'compaction', 'compaction', 'main'])
  assert.equal(calls.at(-1).messages.at(-1).content[0].text, '请继续')
  assert.ok(latestCheckpoint(agent.session))
  assert.deepEqual(errors, [])
})
