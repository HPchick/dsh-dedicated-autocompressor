import z from '@deepseek-ai/schemastery'

const defaults = { threshold: 258000, undoThreshold: 370000, toolTextLimit: 8192 }
const limit = (key, min, max) => z.number().min(min).max(max).step(1).default(defaults[key]).volatile()

// DSH derives settings descriptors from volatile fields on the entry's Config.
export const Config = z.object({
  summaryModel: z.string().default('deepseek-v4-pro').volatile(),
  summaryEffort: z.string().default('high').volatile(),
  threshold: limit('threshold', 1, defaults.threshold),
  undoThreshold: limit('undoThreshold', 1, defaults.undoThreshold),
  toolTextLimit: limit('toolTextLimit', 0, Number.MAX_SAFE_INTEGER),
  tokenizerDir: z.string().volatile(),
  tokenizers: z.dict(z.union([z.string(), z.const(false)])).default({}).volatile(),
})

function read(field) {
  return typeof field?.get === 'function' ? field.get() : field
}

export function registerSettings(ctx, config = {}) {
  // The client contributes a dedicated page. Hide only the generated duplicate.
  ctx.inject?.(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
  })
  return () => ({
    summaryModel: read(config.summaryModel) || 'deepseek-v4-pro',
    summaryEffort: read(config.summaryEffort) || 'high',
    threshold: read(config.threshold) ?? defaults.threshold,
    // Keep old profiles loadable. The previous 288k / 350k choices now use
    // the next available preset, without rewriting the user's settings file.
    undoThreshold: (read(config.undoThreshold) ?? defaults.undoThreshold) <= 320000 ? 320000 : 370000,
    toolTextLimit: read(config.toolTextLimit) ?? defaults.toolTextLimit,
    tokenizerDir: read(config.tokenizerDir) || undefined,
    tokenizers: read(config.tokenizers) ?? {},
  })
}
