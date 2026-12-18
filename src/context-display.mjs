import { budgetFor, INPUT_CAP } from './policy.mjs'
import { resolveTokenizer } from './tokenizers.mjs'
import { measureStep } from './measure.mjs'

const keys = ['contextPressure', 'contextBreakdown']
const displayKeys = [...keys, 'modelSelection']

// Opening an inactive conversation supplies ReadonlySessionData, without a
// running Agent. Read only the positions already priced by tokenMeter; never
// activate a session, append a restore marker or read shadowed messages.
function historyView(data) {
  const state = key => data.getState(key)?.value ?? undefined
  return {
    seq: data.seq,
    readonlyView: () => data,
    requestContext: () => state('requestContext'),
    requestHeader: () => state('requestHeader'),
    eventAt: seq => data.eventAt(seq),
    deriveEventMessage(event) {
      if (event.type === 'user/message') return event.data
      const message = event.data.message
      return event.type === 'tool/result' || message?.content.length ? message : null
    },
    toolHistory() {
      const tools = state('toolHistory')
      if (!tools?.history?.updates.length) return
      const { pool, active, available, history } = tools
      if (active.length !== available.length || active.some(i => !available.includes(pool[i].name))) return
      return {
        tools: history.tools.map(i => pool[i]),
        updates: history.updates.map(({ messageId, additions }) => ({ messageId, additions: additions.map(i => pool[i]) })),
      }
    },
  }
}

function makeReader(ctx, settings) {
  const cache = new WeakMap()
  return (subject, selection) => {
    const session = subject.surface ? subject : historyView(subject)
    const header = session.requestHeader()
    const context = session.requestContext()
    const route = selection ?? header?.config ?? context
    if (!route) return
    const config = settings()
    const tokenizer = resolveTokenizer(route.provider, route.model, config)
    if (!tokenizer) {
      // Keep DSH's own estimate, but use the same local ceiling as /ctx.
      if (context?.contextWindow > INPUT_CAP) return { contextPressure: { contextWindow: INPUT_CAP } }
      return
    }
    const previous = cache.get(subject)
    // Appends grow the list. Replacements (including edits of the same
    // length) and in-place message projections advance contentGeneration.
    const stamp = [header, context, tokenizer, route.provider, route.model,
      route.reasoningEffort, session.surface?.nodes.length ?? session.seq, session.surface?.contentGeneration]
    if (previous && stamp.every((v, i) => v === previous.stamp[i])) return previous.reading

    const same = context?.provider === route.provider && context.model === route.model
    const { window } = budgetFor({ contextWindow: same ? context.contextWindow : undefined, full: true, config })
    const { total, system, tools } = measureStep(ctx, session, route, [], tokenizer)
    const messages = total - system - tools
    if (![total, system, tools, messages].every(n => Number.isSafeInteger(n) && n >= 0)) return
    const reading = {
      contextPressure: { projectedTokens: total, contextWindow: window },
      contextBreakdown: { systemTokens: system, toolsTokens: tools, messageTokens: messages },
    }
    cache.set(subject, { stamp, reading })
    return reading
  }
}

// DSH's ContextMeter subscribes directly to two fixed keys. Duplicate
// projection registrations share the original view. Adapt only the outgoing
// snapshot and event frames, never the stored fold, usage or tokenMeter.
export function installContextDisplay(ctx, settings) {
  const registry = ctx.sessionProjections
  const read = makeReader(ctx, settings)
  const published = new WeakSet()
  let warned = false
  function warn() {
    if (!warned) ctx.logger.warn('无法接管当前 DSH 上下文显示，已回退原生读数。可使用 /ctx 查看插件计数。')
    warned = true
  }
  if (!registry || typeof registry.getProjections !== 'function' ||
      typeof registry.publishView !== 'function' || !(registry.eventListeners instanceof Set) ||
      !Object.isExtensible(registry)) return warn()

  const snapshot = registry.getProjections
  const publish = registry.publishView
  function project(subject, values) {
    if (!keys.some(key => Object.hasOwn(values, key))) return values
    try {
      const modelSelection = values.modelSelection ?? snapshot.call(registry, subject, ['modelSelection']).values.modelSelection
      const reading = read(subject, modelSelection?.next)
      if (!reading) return values
      const result = { ...values }
      for (const key of keys) {
        if (Object.hasOwn(values, key)) result[key] = { ...values[key], ...reading[key] }
      }
      return result
    } catch {
      warn()
      return values
    }
  }
  function getProjections(subject, ...args) {
    const result = snapshot.call(this, subject, ...args)
    const values = project(subject, result.values)
    if (values !== result.values) published.add(subject)
    return values === result.values ? result : { ...result, values }
  }
  function frame(session, changes) {
    // The native heuristic may have changed only one key, or neither for
    // equal-length edits. Always send the two new values at the same seq.
    try {
      const raw = snapshot.call(registry, session, displayKeys).values
      const values = project(session, raw)
      const active = values !== raw
      if (!active && !published.has(session)) return changes
      const next = changes.filter(change => !keys.includes(change.key))
      for (const key of keys) {
        if (values[key]) next.push({ key, val: values[key] })
      }
      if (active) published.add(session)
      else published.delete(session)
      return next
    } catch {
      warn()
      return changes
    }
  }
  function publishView(session, event) {
    const listeners = this.eventListeners
    if (!listeners.size || event.seq !== session.seq - 1) return publish.call(this, session, event)
    // Keep the registry's own listeners and comparison cells intact. Only
    // this synchronous publication sees the forwarding listener.
    const inputChanged = event.surfaceOp || event.type === 'request/header' || event.type === 'request/context'
    let sent = false
    function forward(subject, changes, seq) {
      sent = true
      const changed = inputChanged || changes.some(({ key }) => displayKeys.includes(key))
      const output = changed ? frame(subject, changes) : changes
      if (output.length) for (const listener of listeners) listener(subject, output, seq)
    }
    const scope = Object.create(this, { eventListeners: { value: new Set([forward]) } })
    publish.call(scope, session, event)
    if (!sent && inputChanged) forward(session, [], event.seq)
  }
  ctx.effect(() => {
    const originals = new Map()
    function restore() {
      for (const [key, { old, value }] of originals) {
        if (Object.getOwnPropertyDescriptor(registry, key)?.value !== value) continue
        if (old) Object.defineProperty(registry, key, old)
        else delete registry[key]
      }
    }
    try {
      for (const [key, value] of Object.entries({ getProjections, publishView })) {
        const old = Object.getOwnPropertyDescriptor(registry, key)
        Object.defineProperty(registry, key, { configurable: true, writable: true, value })
        originals.set(key, { old, value })
      }
    } catch {
      restore()
      warn()
    }
    return restore
  })
}
