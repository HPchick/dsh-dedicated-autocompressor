import test from 'node:test'
import assert from 'node:assert/strict'
import { countRequest, measureStep, checkRequest, recordEstimate } from '../src/measure.mjs'
import { resolveTokenizer } from '../src/tokenizers.mjs'

const flash = resolveTokenizer('deepseek', 'deepseek-flash')
const pro = resolveTokenizer('deepseek', 'deepseek-v4-pro')
const block = text => ({ type: 'text', text })
const user = text => ({ role: 'user', content: [block(text)] })
const reply = (text, ...calls) => Object.freeze({ role: 'assistant',
  content: [{ type: 'reasoning', text: '分析一下' }, block(text), ...calls] })
const call = (id, name, input) => ({ type: 'tool-call', id, name, arguments: JSON.stringify(input) })
const result = (toolCallId, text) => ({ role: 'tool', toolCallId, content: [block(text)] })
const read = { name: 'read', description: '读文件', parameters: { type: 'object', properties: { path: { type: 'string' } } } }
const search = { name: 'search', description: '查找 "x": y, z', parameters: { type: 'object',
  properties: { 中文: { type: 'string' }, b: { type: 'boolean' } } } }
const hi = user('你好')

// Golden totals from DeepSeek-V4-Pro/encoding/encoding_dsv4.py and
// DeepSeek-V4.1-Flash-1214/encoding/encoding.py, with the bundled vocabulary.
function verify(tokenizer, messages, tools, totals, options = {}) {
  for (const [index, total] of totals.entries()) {
    const reasoningEffort = ['high', 'off', 'max', 'low'][index]
    const stats = countRequest(tokenizer, messages, tools, null, { ...options, reasoningEffort })
    assert.equal(stats.total, total, tokenizer.name + ' ' + reasoningEffort)
    assert.equal(stats.chinese + stats.english + stats.other, total)
  }
}

test('model-specific reasoning, initial system and schema spans are charged once', () => {
  verify(flash, [hi], [], [31, 5, 31, 31])
  verify(pro, [hi], [], [5, 5, 84])
  verify(flash, [hi], [read], [278, 254, 278, 278])
  verify(pro, [hi], [read], [263, 263, 341])
  verify(flash, [hi], [read], [280, 255, 280], { system: 'abc' })
  verify(pro, [hi], [read], [264, 264, 343], { system: 'abc' })
})

test('thinking retention follows later user input, tool availability and changes of effort', () => {
  const turns = [hi, reply('好的。'), user('下一条消息')]
  verify(flash, turns, [], [40, 14, 40])
  verify(flash, turns, [read], [290, 263, 290])
  verify(pro, turns, [read], [275, 272, 353])
  verify(pro, turns, [], [14, 14, 93])
  assert.equal(countRequest(flash, turns).reasoning, 0)
  assert.equal(countRequest(flash, turns, [read]).reasoning, flash.count('分析一下'))
  const grounded = { role: 'assistant', content: [
    { type: 'reasoning', text: '<｜box｜>123<｜/box｜>' }, block('<｜ref｜>图表<｜/ref｜>'),
  ] }
  verify(flash, [hi, grounded, hi], [read], [290, 262, 290, 290])
})

test('DSML, parallel calls, argument types, result ordering and internal IDs match the wire format', () => {
  const turns = [hi, reply('', call('internal', 'read', { path: 'src/index.mjs' })), result('internal', 'file')]
  verify(flash, turns, [read], [333, 306, 333])
  verify(pro, turns, [read], [324, 321, 402])
  const multi = [hi, reply('OK!', call('1', 'read', { path: 'D:\\你好\nEnglish' }),
    call('long-internal-id', 'search', { 中文: 'a,b: "x"', b: true, test: [1, null, { X: false }] })),
  result('long-internal-id', 'Y'), result('1', 'X'), user('继续')]
  verify(flash, multi, [read, search], [470, 442, 470], { system: 'abc' })
  verify(pro, multi, [read, search], [462, 459, 541], { system: 'abc' })
  const empty = [hi, reply('请稍等。', call('1', 'read', {})), result('1', '!'), reply('好的。'), user('done')]
  verify(flash, empty, [read], [328, 297, 328], { system: 'abc' })
  verify(pro, empty, [read], [318, 312, 397], { system: 'abc' })
})

test('DSH orders system updates and activates deferred tools without duplicating schemas', () => {
  const update = { role: 'system', content: [block('修改了系统提示')] }
  verify(flash, [hi, update], [], [36, 10, 36])
  const developer = { role: 'developer', id: 'd', content: [block('new'), { type: 'tool-addition', toolName: 'read' }] }
  const toolHistory = { tools: [{ ...read, deferLoading: true }], updates: [{ messageId: 'd', additions: [read] }] }
  const messages = [hi, reply('好的。'), developer, hi]
  verify(flash, messages, [read], [291, 262, 291], { toolHistory })
  // Adding the first tool to an empty baseline starts a new prefix.
  const reset = { ...developer, content: developer.content.slice(1) }
  verify(flash, [hi, reset], [read], [278, 254, 278], { toolHistory: { ...toolHistory, tools: [] } })
})

test('image visual tokens, model-facing handles and files use the same counting path', () => {
  const options = { priceImages: () => [{ text: 'image', visualTokens: 342 }], fileText: () => 'file' }
  const messages = [{ role: 'user', content: [block('a'), { type: 'image' }, { type: 'file' }] }]
  const stats = countRequest(flash, messages, [], null, options)
  assert.equal(stats.total, countRequest(flash, [user('a\n\nimage\n\nfile')]).total + 342)
  assert.equal(stats.media, 342)
})

test('a matching receipt counts cache reads and writes once, excludes output and expires on replacement', () => {
  const selection = { provider: 'local', model: 'deepseek-flash' }
  const header = { config: selection, tools: [read] }
  const usage = { inputTokens: 60, cacheReadTokens: 230, cacheWriteTokens: 10, outputTokens: 800 }
  const events = [{ type: 'user/message', message: hi },
    { type: 'assistant/message', message: reply('好的。'), data: { usage } }]
  const session = {
    surface: { nodes: [0], replaceGeneration: 0 }, requestHeader: () => header,
    eventAt: i => events[i], deriveEventMessage: event => event.message,
  }
  const ctx = { tokenMeter: { measure: () => ({ nodes: session.surface.nodes.map(seq => ({ seq, tokens: 99 })) }) } }
  const first = { ...selection, tools: [read], messages: [hi] }
  recordEstimate(session, first, checkRequest(ctx, session, flash, first))
  session.surface.nodes.push(1)
  const pending = user('下一条消息')
  const stats = measureStep(ctx, session, selection, [pending], flash)
  assert.equal(stats.previous.actual, 300)
  assert.equal(stats.overhead, 22)
  assert.equal(stats.total, 290 + 22)
  const request = { ...first, messages: [hi, events[1].message, pending] }
  assert.equal(checkRequest(ctx, session, flash, request).total, stats.total)
  assert.equal(checkRequest(ctx, session, flash, { ...request, tools: [] }).total, 40)
  session.surface.replaceGeneration++
  assert.equal(measureStep(ctx, session, selection, [pending], flash).total, 290)
})
