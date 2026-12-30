import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import vm from 'node:vm'
import { requireDSH, skipHost } from './host.mjs'

test('chat summaries keep their location across edits, recall and history replay', () => {
  let registration, definition
  vm.runInNewContext(readFileSync(new URL('../src/settings-ui.client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: item => { registration = item } } },
  })
  const mod = registration.factory(() => ({
    settingsTextField: field => ({ field }),
    SettingsFormModel: class { bind() {} },
  }))
  mod.apply({
    inject() {},
    effect() {}, locale: { bind() {} }, slots: { inject() {} }, configForms: { get() {} },
    uiConversation: { events: { register(item) { definition = item } } },
  })
  const checkpoint = (seq, text, recall = false) => ({ event: { type: 'user/message', seq, data: {
    source: { kind: 'compact-checkpoint', compactionId: 'a' },
    content: (recall ? [text] : ['prefix<compacted-summary>', text, '</compacted-summary>' +
      (seq === 3 ? '' : '\n\n<recent-messages>\nquoted dialogue\n</recent-messages>')])
      .map(text => ({ type: 'text', text })),
  } } })
  const matches = [
    { event: { type: 'compaction/summary', data: { compactionId: 'a', summary: [{ type: 'text', text: 'initial' }] } } },
    checkpoint(3, 'initial'), checkpoint(10, 'edited'), checkpoint(12, 'raw transcript', true), checkpoint(17, 'edited'),
  ]
  let state = definition.start()
  for (const match of matches) {
    assert.equal(definition.match(match.event).id, 'a')
    state = definition.update({ state }, match)
    assert.notEqual(state.text, 'raw transcript')
  }
  for (const view of [definition.buildViewNode({ state, matches }), definition.buildViewNode({ matches })]) {
    assert.equal(view.anchorSeq, 3)
    assert.equal(view.groupTree, 'turn')
    assert.equal(view.data.seq, 17)
    assert.equal(view.data.text, 'edited')
  }
})

test('the history button uses the current session for reads and edits', async () => {
  let registration, entry, component, request, labels
  vm.runInNewContext(readFileSync(new URL('../src/settings-ui.client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: item => { registration = item } } },
  })
  const mod = registration.factory(() => ({
    settingsTextField: field => ({ field }), SettingsFormModel: class { bind() {} },
    useRef: () => ({ current: null }), useState: initial => [initial, () => {}], useEffect: () => {},
    createElement: (type, props, ...children) => ({ type, props, children }),
  }))
  assert.ok(mod.inject.includes('remote:commands'))
  assert.ok(mod.inject.includes('remote:models'))
  mod.apply({
    inject() {},
    effect: cb => cb(), locale: { register: (_, data) => { labels = data.zh }, bind: () => key => labels[key] },
    configForms: { get() {}, whileServed() {} }, uiConversation: { events: { register() {} } },
    remote: { commands: { execute: async (...args) => { request = args; return { ok: true, value: {} } } } },
    slots: { inject: (name, mount) => { if (name === 'conversation.session.header.utilities') mount() },
      register: (item, render) => { entry = item; component = render } },
  })
  assert.equal(entry.name, 'conversation.session.header.utilities')
  const face = entry.inject('one-window')
  let key
  component({ ...face, sessionId: 'one-window', useProjection: k => { key = k; return [] }, t: k => labels[k] })
  assert.equal(key, 'dacRecall')
  await face.changeSummary({ action: 'note', entry: 12, version: 'one', title: '颜色', text: '蓝' })
  assert.equal(request[0], 'one-window')
  assert.equal(JSON.parse(request[1].slice(5)).action, 'note')
})

// Exercise DSH's shipped form model, replacing only its in-browser snapshot store.
async function settingsPage(pluginManager, window = {}) {
  const formPath = resolve(dirname(requireDSH.resolve('@deepseek-ai/dsh-client-ui-primitives')),
    '../src/client/settings-form/form-model.ts')
  const source = readFileSync(formPath, 'utf8').replace(/^import .*createSnapshotStore.*$/m,
    'const createSnapshotStore = value => ({ getSnapshot: () => value, set: next => { value = next } })')
  // Node's strip-only TS support requires an explicit constructor assignment.
  const js = stripTypeScriptTypes(source.replace('private readonly scope:', 'scope:')
    .replace('this.specs =', 'this.scope = scope; this.specs ='))
  const primitives = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  let registration, entry, render, labels
  const writes = []
  const id = 'dsh-dedicated-autocompressor'
  const scope = {
    subscribe: () => () => {},
    getSnapshot: () => ({ revision: 6, status: 'ready', writable: true, value: { threshold: 258000 }, user: { threshold: 258000 } }),
    mutate: async (ops, revision) => { writes.push({ ops, revision }); return true },
  }
  window.__ModuleLoader__ = { load: item => { registration = item } }
  vm.runInNewContext(readFileSync(new URL('../src/settings-ui.client.js', import.meta.url), 'utf8'), { window })
  assert.equal(registration.id, id)
  let open = false
  const mod = registration.factory(key => key === 'react' ? {
    useRef: () => ({ current: null }),
    useSyncExternalStore: (_, get) => get(),
    useState: initial => initial === false ? [open, next => { open = next }] : [{ groups: [{ id: 'local', name: 'Local', models: [
      { id: 'demo', name: 'Demo', reasoning: { efforts: [{ id: 'low' }, { id: 'medium' }], defaultEffort: 'medium' } },
      { id: 'fixed', name: 'Fixed' },
    ] }] }, () => {}],
    useEffect: () => {}, useLayoutEffect: () => {},
    createElement: (type, props, ...children) => ({ type, props, children: children.flat() }),
  } : primitives)
  const t = key => labels[key]
  mod.apply({
    inject: (keys, mount) => {
      if (pluginManager && keys.includes('remote:pluginManager')) {
        mount({ remote: { pluginManager }, remoteAccess: { whenAccess: (_, run) => run() }, effect: run => run() })
      }
    },
    uiConversation: { events: { register() {} } },
    effect: run => run(),
    locale: { register: (_, locales) => { labels = locales.zh }, bind: () => t },
    configForms: { get: key => { assert.equal(key, id); return scope }, whileServed: (_, mount) => mount() },
    slots: { inject: (_, mount) => mount(), register: (meta, card) => { entry = meta; render = card } },
  })
  assert.equal(entry.name, 'settings.section')
  assert.equal(entry.label(), '上下文自动压缩')
  const face = entry.inject()
  const state = () => face.hooks.compressor.getSnapshot()
  const view = () => render({ ...face, t, useCompressor: state })
  return { view, face, state, id, writes, labels }
}

test('checking for updates installs only this plugin’s newest compatible stable bundle', { skip: skipHost }, async () => {
  const requests = []
  const { view, id } = await settingsPage({
    async listVersions(name) {
      requests.push(name)
      const candidate = { bundle: true, prerelease: false }
      return { ok: true, value: { status: 'listed', installed: '0.1.0', registry: 'https://registry.npmjs.org/', versions: [
        { ...candidate, version: '1.1.0-beta.1', prerelease: true },
        { ...candidate, version: '1.0.0', incompatible: { runtimeVersion: '0.4.0-rc.2' } },
        { ...candidate, version: '0.9.0', deprecated: 'obsolete' },
        { ...candidate, version: '0.8.0', bundle: false },
        { ...candidate, version: '0.1.2' }, { ...candidate, version: '0.1.1' },
      ] } }
    },
    async updateBundle(name, version, options) {
      requests.push([name, version, options.registry, options.approvedBuilds])
      return { ok: true, value: { step: 'install', to: version, result: { application: 'restart-required', changed: true } } }
    },
  })
  const footer = () => view().children.at(-1)
  const button = () => footer().children.find(item => item?.type === 'button')
  assert.deepEqual(requests, [])
  assert.equal(button()?.children[0], '检查更新')
  await button().props.onClick()
  assert.deepEqual(requests, [id, [id, '0.1.2', 'https://registry.npmjs.org/', undefined]])
  const status = footer().children.find(item => item?.props?.role === 'status')
  assert.match(status.children.join(''), /0\.1\.2/)
  assert.match(status.children.join(''), /重启/)
})

test('a pending version check never replaces unsaved settings or starts a second update', { skip: skipHost }, async () => {
  let resolve, checks = 0, installs = 0
  const pending = new Promise(done => { resolve = done })
  const { view, face } = await settingsPage({
    listVersions() { checks++; return pending },
    updateBundle() { installs++ },
  })
  const button = () => view().children.at(-1).children.find(item => item?.type === 'button')
  const click = button().props.onClick
  const reading = click()
  assert.ok(button().props.disabled)
  const repeat = click()
  face.edit('threshold', '64000')
  resolve({ ok: true, value: { status: 'listed', versions: [{ version: '0.1.1', bundle: true, prerelease: false }] } })
  await Promise.all([reading, repeat])
  assert.equal(checks, 1)
  assert.equal(installs, 0)
  assert.ok(button().props.disabled)
  face.discard()
  assert.equal(button().props.disabled, false)
})

test('update feedback distinguishes current, local, offline and failed installations', { skip: skipHost }, async () => {
  let installs = 0
  const answers = [
    { status: 'listed', installed: '0.1.0', versions: [] },
    { status: 'refused', problem: 'not-updatable' },
    { status: 'refused', problem: 'network' },
    { status: 'listed', installed: '0.1.0', versions: [{ version: '0.1.1', bundle: true, prerelease: false }] },
  ]
  const { view } = await settingsPage({
    async listVersions() { return { ok: true, value: answers.shift() } },
    async updateBundle() {
      installs++
      return { ok: true, value: { step: 'install', result: { application: 'failed' }, restore: { application: 'applied' } } }
    },
  })
  async function check() {
    const row = () => view().children.at(-1).children
    await row().find(item => item.type === 'button').props.onClick()
    return row().find(item => item.props.role === 'status').children.join('')
  }
  assert.match(await check(), /最新兼容版本 0\.1\.0/)
  assert.match(await check(), /npm/)
  assert.match(await check(), /检查失败/)
  assert.match(await check(), /已恢复/)
  assert.equal(installs, 1)
})

test('the reloaded settings page shows the result of its own hot update only in this tab', { skip: skipHost }, async () => {
  const tab = {}
  let finish
  const manager = {
    async listVersions() {
      return { ok: true, value: { status: 'listed', versions: [{ version: '0.1.1', bundle: true, prerelease: false }] } }
    },
    updateBundle() { return new Promise(resolve => { finish = resolve }) },
  }
  const first = await settingsPage(manager, tab)
  const action = first.view().children.at(-1).children.find(item => item.type === 'button').props.onClick()
  await new Promise(setImmediate)
  const replacement = await settingsPage(manager, tab)
  const button = page => page.view().children.at(-1).children.find(item => item.type === 'button')
  const status = page => page.view().children.at(-1).children.find(item => item.props.role === 'status').children.join('')
  assert.equal(button(replacement).props.disabled, true)
  finish({ ok: true, value: { step: 'install', result: { application: 'applied', changed: true } } })
  await action
  assert.equal(button(replacement).props.disabled, false)
  assert.equal(status(replacement), '已更新至 0.1.1')
  assert.equal(status(await settingsPage(manager)), '')
})

test('native settings card stages edits and saves one revision-fenced patch', { skip: skipHost }, async () => {
  const { view, face, state, id, writes, labels } = await settingsPage()
  const card = view()
  const [intro, , threshold, undo, tool, advanced] = card.children
  function find(node, match) {
    if (node?.props && match(node.props)) return node.props
    for (const child of node?.children ?? []) {
      const result = find(child, match)
      if (result) return result
    }
  }
  const field = key => find(view(), p => p.id === id + '-' + key)
  const slider = () => field('effort')
  assert.equal(field('trigger')['aria-expanded'], false)
  assert.equal(slider(), undefined)
  field('trigger').onClick()
  assert.equal(field('trigger')['aria-expanded'], true)
  const model = field('model')
  assert.equal(model['aria-haspopup'], 'listbox')
  assert.equal(slider().value, 2)
  assert.equal(slider().type, 'range')
  const picker = view().children[1]
  assert.equal(find(picker, p => p.className === 'dac-ring'), undefined)
  function buttons(node) {
    return node?.type === 'button' ? [node.props] : node?.children?.flatMap(buttons) ?? []
  }
  const [trigger, toggle, reset] = buttons(picker)
  assert.equal(buttons(picker).length, 3)
  assert.equal(toggle.id, id + '-model')
  assert.equal(trigger.id, id + '-trigger')
  assert.equal(reset.title, labels.resetModel)
  slider().onChange({ target: { value: '3' } })
  assert.equal(state().summaryEffort.text, 'max')
  slider().onChange({ target: { value: '1' } })
  assert.equal(state().summaryEffort.text, 'low')
  const options = () => buttons(view().children[1])
    .filter(p => p.role === 'option')
  function choose(value) {
    field('model').onClick()
    assert.equal(field('panel').role, 'listbox')
    assert.equal(field('panel')['aria-label'], '选择模型')
    const rows = options()
    assert.deepEqual(rows.filter(p => p['aria-selected']).map(p => p.value),
      [state().summaryModel.text || 'deepseek-v4-pro'])
    rows.find(p => p.value === value).onClick()
    assert.equal(field('panel').role, 'group')
  }
  choose('deepseek-v4-pro')
  assert.equal(state().summaryEffort.text, 'low')
  choose('local/fixed')
  assert.equal(slider().disabled, true)
  choose('current')
  assert.equal(slider().disabled, true)
  assert.equal(slider()['aria-valuetext'], '跟随对话')
  reset.onClick()
  assert.equal(field('model').title, 'DeepSeek V4 Pro')
  assert.equal(slider().value, 2)
  choose('local/demo')
  assert.equal(slider().max, 1)
  assert.equal(slider()['aria-valuetext'], '中')
  slider().onChange({ target: { value: '0' } })
  assert.equal(state().summaryEffort.text, 'low')
  face.discard()
  assert.equal(intro.type, 'aside')
  assert.deepEqual(intro.children[2].children.filter(c => c.type === 'code').map(c => c.children[0]),
    ['/ctx', '/ctx undo', '/ctx cancel'])
  const control = i => [threshold, undo, tool][i].children[1].children[0].props
  assert.equal(control(0).value, '258000')
  assert.deepEqual(Array.from(control(0).options, o => o.label), ['64k','128k','192k','258k'])
  assert.equal(control(1).value, '370000')
  assert.deepEqual(Array.from(control(1).options, o => o.label), ['320k', '370k'])
  assert.equal(advanced.type, 'details')
  for (const [field, text] of [['threshold', '258001'], ['undoThreshold', '-1'], ['toolTextLimit', '2.1'],
    ['undoThreshold', '350000'], ['tokenizers', '[]'], ['tokenizers', '{"test":true}'], ['tokenizers', '{']]) {
    face.edit(field, text)
    assert.ok(state().invalid)
    face.save()
    face.discard()
  }
  threshold.children[0].children[2].props.onClick()
  control(1).onChange('320000')
  control(2).onChange('0')
  advanced.children[1].props.onEdit('D:/models')
  advanced.children[2].props.onEdit('{"a":false,"b":"o200k_base"}')
  assert.equal(writes.length, 0)
  card.props.onSave()
  await new Promise(setImmediate)
  assert.deepEqual(JSON.parse(JSON.stringify(writes)), [{ revision: 6, ops: [
    { op: 'unset', path: ['threshold'] },
    { op: 'set', path: ['undoThreshold'], value: 320000 },
    { op: 'set', path: ['toolTextLimit'], value: 0 },
    { op: 'set', path: ['tokenizerDir'], value: 'D:/models' },
    { op: 'set', path: ['tokenizers'], value: { a: false, b: 'o200k_base' } },
  ] }])
  assert.equal(state().dirty, false)
})
