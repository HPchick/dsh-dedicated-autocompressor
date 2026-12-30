import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

// Both global and prefix installs are supported. Resolve dependencies from
// DSH, since npm may place them next to the CLI or under its own node_modules.
const root = process.env.DSH_ROOT ?? resolve(process.env.APPDATA ?? '.', 'npm/node_modules/@deepseek-ai/dsh')
const manifest = resolve(root, 'package.json')
export const requireDSH = createRequire(manifest)
export const available = existsSync(manifest) && /^0\.4\./.test(requireDSH(manifest).version)
if (process.env.DSH_ROOT && !available) throw new Error('DSH_ROOT must point to a DSH 0.4 installation')
export const skipHost = !available && 'Set DSH_ROOT to a DSH 0.4 installation to run host tests'
