import { compressionGuide } from './compression-guide.mjs'
import { summaryInput } from './measure.mjs'
import { resolveTokenizer } from './tokenizers.mjs'

// Bare model names stay on the conversation's provider. An explicit choice
// from DSH's model catalog includes a provider and may cross that boundary.
export async function resolveSummary(ctx, request, settings) {
  const { summaryModel: choice, summaryEffort } = settings
  const { provider: origin, model: current, signal } = request
  if (choice === 'current') {
    // Compaction can run before the next header records an effort change.
    // Keep DSH's destination when switching routes. Effort IDs are model-specific.
    if (!request.sessionId) return
    const selection = ctx.agents.get(request.sessionId)?.model.current()
    if (!selection || selection.provider !== origin || selection.model !== current) return
    return selection
  }
  const split = choice.indexOf('/')
  const provider = split < 0 ? origin : choice.slice(0, split)
  const model = choice.slice(split + 1)
  if (!provider || !model) throw new Error('压缩模型配置无效，请在设置中重新选择。')
  signal?.throwIfAborted()
  if (provider !== origin || model !== current) {
    let catalog
    try {
      catalog = await ctx.llm.listModels(provider)
    } catch (error) {
      signal?.throwIfAborted()
      if (split >= 0) throw error
    }
    if (!catalog?.some(item => item.id === model)) {
      if (split >= 0) throw new Error('压缩模型已不可用，请在设置中重新选择 ' + choice)
      ctx.logger.warn('当前服务没有提供 ' + model + '，本次使用对话模型压缩。')
      return
    }
  }
  signal?.throwIfAborted()
  const info = await ctx.llm.resolveModelInfo(provider, model, signal)
  const supported = info.reasoning?.efforts?.some(item => item.id === summaryEffort)
  return {
    provider, model, reasoningEffort: supported ? summaryEffort : undefined,
    ...(info.context && { contextWindow: info.context.contextWindow }),
  }
}

// Only the final compaction instruction changes. The replay prefix, tools
// and the main agent stream are untouched. Accept plain summaries as-is.
async function* splitSummary(chunks, pending) {
  const text = new Map()
  for await (const chunk of chunks) {
    if (chunk.type === 'block-start' && chunk.blockType === 'text') text.set(chunk.index, '')
    else if (chunk.type === 'text-delta') text.set(chunk.index, (text.get(chunk.index) ?? '') + chunk.text)
    else if (chunk.type === 'block-end' && chunk.block.type === 'text') text.set(chunk.index, chunk.block.text)
    else {
      if (chunk.type === 'finish' && text.size) {
        const all = [...text.values()].join('')
        const start = all.search(/^[ \t]*<dsh-recall>/im)
        const main = start > 0 && all.slice(0, start).trim()
        if (main) {
          const extra = all.slice(start).trim().replace(/^<dsh-recall>/i, '')
          const [title, ...lines] = extra.replace(/<\/dsh-recall>\s*$/i, '').trim().split(/\r?\n/)
          pending.title = title.trim()
          pending.note = lines.join('\n').trim()
          if (!/<\/dsh-recall>\s*$/i.test(extra)) pending.note += '\n[未完整生成，需核对原文]'
        }
        const index = text.keys().next().value
        const value = main || all
        yield { type: 'block-start', index, blockType: 'text' }
        yield { type: 'text-delta', index, text: value }
        yield { type: 'block-end', index, block: { type: 'text', text: value } }
      }
      yield chunk
    }
  }
}

export async function* summaryStream(ctx, request, next, settings, pending) {
  const target = await resolveSummary(ctx, request, settings)
  if (target) {
    // DSH's one-shot summarizer dispatches an unprepared, mutable envelope
    // and reads this same route for compaction/summary after streaming. Set
    // it once before dispatch. Never modify an agent's normal request.
    request.provider = target.provider
    request.model = target.model
    if (target.reasoningEffort === undefined) delete request.reasoningEffort
    else request.reasoningEffort = target.reasoningEffort
  }
  const last = request.messages.at(-1)
  if (last?.role !== 'user' || last.content[0]?.type !== 'text') return yield* next()
  // Append to the final instruction only. Keep the provider's cacheable
  // history intact even when the writer differs from the conversation model.
  const guide = { type: 'text', text: compressionGuide(!!pending) }
  request.messages = [...request.messages.slice(0, -1), { ...last, content: [...last.content, guide] }]
  // DSH 0.4 sizes the summary before llm/stream can select our writer.
  // Reapply its margin to the actual destination, including the guide.
  if (target?.contextWindow) {
    const tokenizer = resolveTokenizer(target.provider, target.model, settings)
    const room = target.contextWindow - summaryInput(ctx, tokenizer, request)
    const cap = Math.floor(room - Math.min(32768, room / 4))
    const requested = request.maxTokens ?? 65536
    if (cap < Math.min(1024, requested)) {
      throw new Error('压缩模型 ' + target.provider + '/' + target.model + ' 的窗口不足，未发送历史。请换用更大窗口的模型或跟随对话模型。')
    }
    request.maxTokens = Math.min(requested, cap)
  }
  if (!pending) return yield* next()
  pending.enabled = true
  yield* splitSummary(next(), pending)
}
