// Bare model names stay on the conversation's provider. An explicit choice
// from DSH's model catalog includes a provider and may cross that boundary.
export async function resolveSummary(ctx, request, settings) {
  const { summaryModel: choice, summaryEffort } = settings
  const { provider: origin, model: current, signal } = request
  if (choice === 'current') return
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
  return { provider, model, reasoningEffort: supported ? summaryEffort : undefined }
}

export async function* summaryStream(ctx, request, next, settings) {
  const target = await resolveSummary(ctx, request, settings)
  if (target) {
    // rc.2's one-shot summarizer dispatches an unprepared, mutable envelope
    // and reads this same route for compaction/summary after streaming. Set
    // it once before dispatch. Do not rewrite the prompt or an agent request.
    request.provider = target.provider
    request.model = target.model
    if (target.reasoningEffort === undefined) delete request.reasoningEffort
    else request.reasoningEffort = target.reasoningEffort
  }
  yield* next()
}
