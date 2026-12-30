import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { name as pluginName } from '../src/index.mjs'
import { requireDSH, skipHost } from './host.mjs'

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const pkg = read('package.json')
const market = read('dsh-index.json')

test('0.4 RCs and stable builds use the new bundle while 0.3 stays on beta.2', { skip: skipHost }, () => {
  const { satisfies } = requireDSH('semver')
  const legacy = market.plugins.find(p => p.name === pkg.name).versions.find(v => v.version === '0.1.0-beta.2')
  for (const version of ['0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.1']) {
    assert.ok(satisfies(version, pkg.engines.dsh), version)
    assert.ok(!satisfies(version, legacy.engines.dsh), version)
  }
  for (const version of ['0.3.0-rc.4', '0.3.0-rc.5', '0.3.0']) {
    assert.ok(satisfies(version, legacy.engines.dsh), version)
    assert.ok(!satisfies(version, pkg.engines.dsh), version)
  }
  for (const version of ['0.2.2-rc.5', '0.4.0-alpha.3', '0.5.0-rc.1', '0.5.0']) {
    assert.ok(!satisfies(version, pkg.engines.dsh), version)
  }
})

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

test('DSH can resolve the published index to a pinned installation', { skip: skipHost }, () => {
  const { parseMarketIndex, marketInstallTarget } = requireDSH('@deepseek-ai/dsh-plugin-market-index')
  const index = parseMarketIndex(market, 'https://raw.githubusercontent.com/HPchick/dsh-dedicated-autocompressor/main/dsh-index.json')
  const [plugin] = index.plugins
  assert.ok(plugin.versions.length)
  for (const version of plugin.versions) {
    const { spec } = marketInstallTarget(plugin.name, version)
    if (version.source.type === 'npm') assert.equal(spec, pkg.name + '@' + version.version)
    else assert.equal(spec, pkg.repository.url + '#' + version.source.commit)
  }
})
