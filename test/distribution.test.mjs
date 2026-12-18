import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import test from 'node:test'
import { name as pluginName } from '../src/index.mjs'

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const pkg = read('package.json')
const market = read('dsh-index.json')
const root = process.env.DSH_ROOT ?? resolve(process.env.APPDATA ?? '.', 'npm/node_modules/@deepseek-ai/dsh')

test('plugin discovery and npm metadata agree with the DSH bundle', () => {
  const plugin = market.plugins.find(item => item.name === pkg.name)
  assert.equal(pluginName, pkg.name)
  const lock = read('package-lock.json')
  assert.equal(lock.packages[''].name, pkg.name)
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].version, pkg.version)
  assert.deepEqual(lock.packages[''].engines, pkg.engines)
  const patch = readFileSync(new URL('../' + pkg.dsh.bundle.patch, import.meta.url), 'utf8')
  assert.ok(patch.includes('id: ' + pkg.name + '\n'))
  assert.ok(patch.includes('name: ' + pkg.name + '\n'))
  // The index lists installable releases. A prerelease in Git may precede npm.
  const published = plugin.versions.find(v => v.version === pkg.version)
  if (published) assert.equal(published.engines.dsh, pkg.engines.dsh)
  else assert.match(pkg.version, /-(alpha|beta|rc)\.\d+/)
  assert.deepEqual(plugin.metadata.keywords, pkg.keywords)
  assert.equal(plugin.icon, pkg.icon)
  for (const lang of ['zh', 'en']) {
    const { meta } = read('locale/' + lang + '.json')
    assert.equal(plugin.title[lang], meta.title)
    assert.equal(plugin.description[lang], meta.description)
  }
  for (const path of [pkg.main, pkg.exports['./client'], pkg.icon, pkg.dsh.bundle.patch]) {
    assert.ok(existsSync(new URL('../' + path, import.meta.url)), path)
  }
})

test('DSH can resolve the published index to a pinned installation', { skip: !existsSync(resolve(root, 'package.json')) }, () => {
  const host = createRequire(resolve(root, 'package.json'))
  const { parseMarketIndex, marketInstallTarget } = host('@deepseek-ai/dsh-plugin-market-index')
  const index = parseMarketIndex(market, 'https://raw.githubusercontent.com/HPchick/dsh-dedicated-autocompressor/main/dsh-index.json')
  const [plugin] = index.plugins
  assert.ok(plugin.versions.length)
  for (const version of plugin.versions) {
    const { spec } = marketInstallTarget(plugin.name, version)
    if (version.source.type === 'npm') assert.equal(spec, pkg.name + '@' + version.version)
    else assert.equal(spec, pkg.repository.url + '#' + version.source.commit)
  }
})
