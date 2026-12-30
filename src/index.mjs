import { budgetFor, outputRoom } from './policy.mjs'
import { resolveTokenizer } from './tokenizers.mjs'
import { chooseRange, checkRequest, measureStep, recordEstimate } from './measure.mjs'
import { activeCheckpoint, editCheckpoint, latestCheckpoint, pruneTools, recallText, replaceCheckpoint } from './history.mjs'
import { registerSettings } from './settings.mjs'
import { summaryStream } from './summary.mjs'
import { installContextDisplay } from './context-display.mjs'
import { installRecall } from './recall.mjs'
import { openArchive } from './recall-archive.mjs'
export { Config } from './settings.mjs'

export const name = 'dsh-dedicated-autocompressor'
export const inject = ['llm', 'agents', 'tokenMeter', 'compaction', 'commands', 'sessionProjections', 'tools']
const overflow = 'CONTEXT_WINDOW_EXCEEDED'

function routeKey({ provider, model }) {
  return provider + '/' + model
}

function plan(info, full, undo, config, requested) {
  return budgetFor({ contextWindow: info.context?.contextWindow, maxTokens: requested ?? info.defaultMaxTokens,
    full, undo, config })
}

// Pending input counts towards the trigger but is not on the session surface
// yet. With no fresh user input, keep the last answer or tool result intact.
async function compactHistory(ctx, agent, signal, { tokenizer, options, threshold, measure, hasNewInput = false }) {
  const { session } = agent
  let stats = measure()
  if (stats.total >= threshold && tokenizer && pruneTools(ctx, session, tokenizer, options.toolTextLimit ?? 8192)) {
    stats = measure()
  }
  for (let i = 0; i < 2 && stats.total >= threshold; i++) {
    const retain = i === 0 ? Math.floor(threshold * 0.16) : 0
    const nativeCosts = new Map(ctx.tokenMeter.measure(session).nodes.map(node => [node.seq, node.tokens]))
    const range = chooseRange(session, stats.nodes, retain, hasNewInput, nativeCosts)
    if (!range) break
    const before = stats.total
    await ctx.compaction.compactRegion(range.start, range.end, agent, signal)
    signal.throwIfAborted()
    stats = measure()
    if (stats.total >= before) break
  }
  return stats
}

function describe(route, stats, budget, full) {
  const header = route + (full ? ' · 离线分词' : ' · 仅自动压缩')
  const available = outputRoom(budget, stats.total)
  const breakdown = stats.calls === undefined ? '' :
    ' · 工具调用 ' + stats.calls + ' · 工具结果 ' + stats.results + ' · 保留推理 ' + stats.reasoning +
    (stats.media ? ' · 附件 ' + stats.media : '')
  const previous = stats.previous ? '上次输入实测 ' + stats.previous.actual + ' · 本地预估 ' + stats.previous.estimate +
    (stats.overhead ? ' · 本次额外预留 ' + stats.overhead : '') + '\n' : ''
  const details = full ? '汉字 ' + stats.chinese + ' · 英文 ' + stats.english +
    ' · 其他及格式 ' + stats.other + '\n系统 ' + stats.system +
    ' · 消息 ' + (stats.total - stats.system - stats.tools) + ' · 工具定义 ' + stats.tools + breakdown + '\n' + previous +
    '按当前输入可用输出约 ' + Math.min(available, budget.output ?? available) +
    ' · 安全余量 ' + budget.reserve + '\n' : ''
  return header + '\n预计输入 ' + stats.total + ' · 压缩阈值 ' + budget.threshold +
    ' · 输入上限 ' + budget.window +
    (budget.capacity > budget.window ? ' · 模型窗口 ' + budget.capacity : '') +
    '\n' + details +
    (full ? '可使用 /ctx undo 在下一次请求临时展开最近摘要。' : '使用 DSH 计量器。')
}

export async function apply(ctx, config = {}) {
  const settings = registerSettings(ctx, config)
  installContextDisplay(ctx, settings)
  const archive = await openArchive(ctx)
  const states = new WeakMap()
  const running = new Map()
  function stateOf(agent) {
    if (!states.has(agent)) states.set(agent, {})
    return states.get(agent)
  }
  installRecall(ctx, agent => {
    const route = agent.model.current()
    return route && resolveTokenizer(route.provider, route.model, settings())
  }, archive, agent => {
    const step = stateOf(agent).step
    if (!step?.tokenizer) return 4096
    const current = measureStep(ctx, agent.session, agent.model.current(), [], step.tokenizer)
    return step.budget.preferredInput - current.total - 256 - (step.recalled ?? 0)
  }, (agent, tokens) => {
    const step = stateOf(agent).step
    if (step) step.recalled = (step.recalled ?? 0) + tokens
  })
  function restore(agent) {
    const state = stateOf(agent)
    const saved = state.restore
    if (!saved) return
    if (agent.session.surface.nodes.includes(saved.expanded.seq)) {
      replaceCheckpoint(agent.session, saved.expanded, saved.original.data.content, saved.source)
    }
    delete state.restore
  }
  ctx.effect(() => ctx.commands.register({
    name: 'ctx', definitionId: name, description: '查看多模型上下文预算，或用 undo 临时展开最近的摘要',
    // Workspace edits travel through the session-authorized command RPC. Do not
    // duplicate their contents in the command history or the command card.
    recordInput: false,
    async handler({ agent, rawInput, signal }) {
      let action = rawInput.trim()
      const state = stateOf(agent)
      let target
      if (action.startsWith('{')) {
        let request
        try { request = JSON.parse(action) } catch { return { kind: 'error', text: '摘要操作格式有误。' } }
        if (agent.status !== 'idle') return { kind: 'error', text: '请在回答结束后重试。' }
        if (['note', 'forget'].includes(request.action)) return archive.change(agent.session, request)
        target = activeCheckpoint(agent.session, request.seq)
        if (!target) return { kind: 'error', text: '此版本已被编辑或并入后续摘要，无法再修改。' }
        if (request.action === 'edit') {
          try {
            const edited = editCheckpoint(agent.session, target, request.text)
            if (state.undo?.seq === target.seq) state.undo.seq = edited.seq
            return { kind: 'success', text: '已更新压缩摘要。' }
          } catch (error) { return { kind: 'error', text: error.message } }
        }
        if (request.action !== 'undo') return { kind: 'error', text: '未知摘要操作。' }
        action = 'undo'
      }
      if (action === 'cancel') {
        delete state.undo
        return { kind: 'success', text: '已取消临时展开。' }
      }
      const selection = agent.model.current()
      if (!selection) return { kind: 'error', text: '尚未选择模型。' }
      const { provider, model } = selection
      const options = settings()
      const tokenizer = resolveTokenizer(provider, model, options)
      if (action === 'undo') {
        if (!tokenizer) return { kind: 'error', text: '此模型仅支持自动压缩。' }
        if (agent.status !== 'idle') return { kind: 'error', text: '请在回答结束后重试。' }
        const checkpoint = target ?? latestCheckpoint(agent.session)
        if (!checkpoint) return { kind: 'error', text: '没有可展开的摘要。' }
        state.undo = { route: routeKey(selection), seq: checkpoint.seq }
        return { kind: 'success', text: '下一次请求将临时重读原文，随后恢复摘要。可用 /ctx cancel 取消。' }
      }
      if (action) return { kind: 'error', text: '用法 /ctx、/ctx undo、/ctx cancel' }
      const info = await ctx.llm.resolveModelInfo(provider, model, signal)
      const undo = state.undo?.route === routeKey(selection)
      const budget = plan(info, !!tokenizer, undo, options, agent.options.maxTokens)
      const stats = measureStep(ctx, agent.session, selection, [], tokenizer)
      return { kind: 'success', text: describe(routeKey(selection), stats, budget, !!tokenizer) }
    },
  }))

  ctx.on('agent/pre-step', async ({ agent, signal, modelSelection }, next) => {
    const decision = await next()
    if (decision.kind !== 'enter' || signal.aborted) return decision
    const session = agent.session
    const state = stateOf(agent)
    restore(agent)
    const options = settings()
    const { provider, model } = modelSelection
    const route = routeKey(modelSelection)
    const tokenizer = resolveTokenizer(provider, model, options)
    const info = await ctx.llm.resolveModelInfo(provider, model, signal)
    signal.throwIfAborted()
    const pending = decision.messages
    const initialTools = tokenizer && !session.requestHeader()
      ? ctx.tools.getAll(agent).map(({ name, description, parameters, deferLoading }) =>
          ({ name, description, parameters, ...(deferLoading && { deferLoading }) }))
      : undefined
    const measure = () => measureStep(ctx, session, modelSelection, pending, tokenizer, initialTools)
    let recall = false
    if (tokenizer && state.undo?.route === route) {
      const checkpoint = activeCheckpoint(session, state.undo.seq)
      if (checkpoint) {
        const { text, source } = recallText(session, checkpoint)
        const expanded = replaceCheckpoint(session, checkpoint, [{ type: 'text', text }], source)
        state.restore = { expanded, source, original: checkpoint }
        recall = true
      }
    }
    delete state.undo
    const budget = plan(info, !!tokenizer, recall, options, agent.options.maxTokens)
    const stats = recall ? measure() : await compactHistory(ctx, agent, signal, {
      tokenizer, options, threshold: budget.threshold, measure, hasNewInput: pending.some(m => m.source.kind === 'user'),
    })
    if (recall && stats.total >= budget.threshold) {
      restore(agent)
      throw new Error('展开后的上下文超出临时预算，已保留摘要和待发送消息。')
    }
    // Throw before step/start, so DSH returns the claimed input to its inbox.
    if (stats.total >= budget.inputLimit || (!tokenizer && stats.total + (budget.output ?? 0) > budget.capacity)) {
      throw new Error('输入超出安全窗口，已保留待发送消息。请缩短输入或减少工具输出。')
    }
    if (stats.total >= budget.threshold) {
      ctx.logger.warn('没有足够的可压缩历史，已保留当前输入。' + route + ' 预计 ' + stats.total + ' token')
    }
    state.step = { route, session, tokenizer, budget, info, total: stats.total, retried: false, recall }
    running.set(session.id, state)
    return decision
  }, { prepend: true })

  // The answer is durable and the turn is still open, as required by DSH's
  // automatic compactor. Only settled history counts here, not unused output.
  ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
    const step = stateOf(agent).step
    if (!step || signal.aborted) return
    restore(agent)
    const selection = step.session.requestHeader()?.config
    if (!selection || routeKey(selection) !== step.route) return
    try {
      const options = settings()
      const { threshold } = budgetFor({ contextWindow: step.info.context?.contextWindow, config: options })
      const measure = () => measureStep(ctx, step.session, selection, [], step.tokenizer)
      await compactHistory(ctx, agent, signal, { tokenizer: step.tokenizer, options, threshold, measure })
    } catch (error) {
      // A failed summary must not turn a completed answer into a failed turn.
      // DSH records the failed attempt. Pre-step rechecks before the next call.
      signal.throwIfAborted()
      ctx.logger.warn('回答已保存，回合结束时压缩失败。下次请求前会重新检查。', error)
    }
  })

  // Undo the previous clamp before carrying a header to another route.
  // Never raise a caller's explicit cap.
  ctx.on('agent/request', async ({ agent }, next) => {
    const request = await next()
    const state = stateOf(agent)
    const step = state.step
    let original = request.maxTokens
    if (state.clamp && original === state.clamp.value) original = state.clamp.original
    delete state.clamp
    let max = original
    if (step?.tokenizer && step.route === routeKey(request)) {
      const available = outputRoom(step.budget, step.total)
      const requested = original ?? step.info.defaultMaxTokens
      if (requested !== undefined && requested > available) {
        max = Math.max(1, available)
        state.clamp = { original, value: max }
      }
    }
    if (max === request.maxTokens) return request
    const updated = { ...request }
    if (max === undefined) delete updated.maxTokens
    else updated.maxTokens = max
    return updated
  })

  // A refreshed system section or a new tool schema can first appear here.
  // Refuse the over-budget request before entering the adapter, never mid-stream.
  ctx.on('llm/stream', (req, next) => {
    if (req.purpose === 'compaction') {
      const options = settings()
      const pending = archive.pending.get(req.sessionId)
      const route = pending?.session.requestHeader()?.config
      return summaryStream(ctx, req, next, options,
        route && resolveTokenizer(route.provider, route.model, options) ? pending : undefined)
    }
    const step = running.get(req.sessionId)?.step
    if (!step || req.purpose || step.route !== routeKey(req)) return next()
    const actual = step.tokenizer ? checkRequest(ctx, step.session, step.tokenizer, req)
      : { total: ctx.tokenMeter.measure(step.session).totalTokens }
    const output = req.maxTokens ?? step.info.defaultMaxTokens ?? 0
    const limit = step.recall ? step.budget.threshold : step.budget.inputLimit
    if (actual.total + output <= step.budget.capacity && actual.total < limit) {
      if (step.tokenizer?.template) recordEstimate(step.session, req, actual)
      return next()
    }
    return (async function* () {
      const failure = { code: overflow, message: '请求含系统提示和工具后超出安全窗口，未发送到模型。' }
      yield { type: 'finish', reason: { kind: 'error', failure } }
    })()
  }, { prepend: true })

  // DSH 0.4 dispatches this for *every* attempt. Retrying a normal finish
  // would discard the answer, including text stopped at an output limit.
  ctx.on('agent/request-finish', async ({ agent, signal, reason, config }, next) => {
    if (signal.aborted || (reason.kind !== 'error' && reason.kind !== 'aborted')
      || reason.failure.code !== overflow) return next()
    const state = stateOf(agent)
    const step = state.step
    if (!step || step.retried || step.route !== routeKey(config)) return next()
    step.retried = true
    const generation = agent.session.surface.replaceGeneration
    if (step.recall) {
      restore(agent)
      step.recall = false
      step.budget = plan(step.info, true, false, settings(), agent.options.maxTokens)
    } else {
      try {
        await ctx.compaction.compactIfNeeded(agent, 'context-overflow', signal)
      } catch (error) {
        // A tool prune may already have committed. Otherwise keep the
        // original provider error and never resend the same oversized input.
        signal.throwIfAborted()
        ctx.logger.warn('上下文溢出后的压缩失败。', error)
      }
    }
    if (signal.aborted || agent.session.surface.replaceGeneration <= generation) return next()
    step.total = measureStep(ctx, agent.session, config, [], step.tokenizer).total
    return { kind: 'retry' }
  })
  ctx.on('agent/status', ({ agent, status }) => {
    if (status !== 'idle') return
    running.delete(agent.session.id)
    restore(agent)
    delete stateOf(agent).step
  })
}
