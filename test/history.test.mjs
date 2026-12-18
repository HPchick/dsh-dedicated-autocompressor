import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseRange } from '../src/measure.mjs'
import { pruneTools } from '../src/history.mjs'

test('recall results survive pruning and leave with their whole batch at the next compression', () => {
  const call = { type: 'tool-call', id: 'query', name: 'recall_context' }
  const events = [
    { type: 'user/message', data: { source: { kind: 'user' } } },
    { type: 'assistant/message', data: { message: { content: [call] } } },
    { type: 'tool/result', data: { message: { toolCallId: call.id, content: [{ type: 'text', text: 'a'.repeat(300) }] } } },
    { type: 'assistant/message', data: { message: { content: [] } } },
  ]
  const nodes = events.map((_, seq) => ({ seq, tokens: 80 }))
  const session = { eventAt: seq => events[seq], surface: { nodes: nodes.map(n => n.seq) },
    deriveEventMessage: e => e.data.message, append() { assert.fail('recall was pruned') } }
  assert.equal(pruneTools({ tokenMeter: { estimateMessage: () => 80 } }, session, { count: s => s.length }, 10), 0)
  assert.deepEqual(chooseRange(session, nodes, 160, true), { start: 0, end: 2 })
})

test('a retained tool result keeps the initiating call outside the summary', () => {
  const events = [
    { type: 'system/message' },
    { type: 'user/message', data: { source: { kind: 'user' } } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'tool-call' }, { type: 'tool-call' }] } } },
    { type: 'tool/result' }, { type: 'tool/result' },
  ]
  const nodes = events.map((_, seq) => ({ seq, tokens: 20 }))
  const session = { eventAt: seq => events[seq] }
  assert.deepEqual(chooseRange(session, nodes, 20, false), { start: 1, end: 1 })
  assert.deepEqual(chooseRange(session, nodes, 0, true), { start: 1, end: 4 })
})

test('tool pruning retains non-text blocks and citations without mutating the original', () => {
  const message = { content: [{ type: 'text', text: '0123456789'.repeat(100) }, { type: 'image' }] }
  const events = [{ type: 'tool/result', data: { message } }]
  const session = {
    eventAt: seq => events[seq], surface: { nodes: [0] },
    deriveEventMessage: e => e.data.message,
    append(type, data, intent) { events.push({ type, data, ...intent }) },
  }
  const meter = { estimateMessage: () => 250 }
  assert.equal(pruneTools({ tokenMeter: meter }, session, { count: s => s.length }, 80), 1)
  assert.equal(events[1].type, 'compaction/prune')
  assert.deepEqual(events[2].sourceEventSeqs, [0])
  assert.equal(events[2].data.message.content[1], message.content[1])
  assert.ok(events[2].data.message.content[0].text.length <= 80)
  assert.equal(message.content[0].text.length, 1000)
})
