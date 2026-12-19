import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import vm from 'node:vm'

const formPath = resolve(process.env.DSH_ROOT ?? resolve(process.env.APPDATA ?? '.', 'npm/node_modules/@deepseek-ai/dsh'),
  'node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/settings-form/form-model.ts')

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
    effect() {}, locale: { bind() {} }, slots: { inject() {} }, configForms: { get() {} },
    uiConversation: { events: { register(item) { definition = item } } },
  })
  const checkpoint = (seq, text, recall = false) => ({ event: { type: 'user/message', seq, data: {
    source: { kind: 'compact-checkpoint', compactionId: 'a' },
    content: (recall ? [text] : ['prefix<compacted-summary>', text, '</compacted-summary>'])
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
  mod.apply({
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
test('native settings card stages edits and saves one revision-fenced patch', { skip: !existsSync(formPath) }, async () => {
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
  vm.runInNewContext(readFileSync(new URL('../src/settings-ui.client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: item => { registration = item } } },
  })
  assert.equal(registration.id, id)
  let open = false
  const mod = registration.factory(key => key === 'react' ? {
    useRef: () => ({ current: null }),
    useState: initial => initial === false ? [open, next => { open = next }] : [{ groups: [{ id: 'local', name: 'Local', models: [
      { id: 'demo', name: 'Demo', reasoning: { efforts: [{ id: 'low' }, { id: 'medium' }], defaultEffort: 'medium' } },
      { id: 'fixed', name: 'Fixed' },
    ] }] }, () => {}],
    useEffect: () => {}, useLayoutEffect: () => {},
    createElement: (type, props, ...children) => ({ type, props, children: children.flat() }),
  } : primitives)
  const t = key => labels[key]
  mod.apply({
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
  const card = render({ ...face, t, useCompressor: state })
  const [intro, , threshold, undo, tool, advanced] = card.children
  function find(node, match) {
    if (node?.props && match(node.props)) return node.props
    for (const child of node?.children ?? []) {
      const result = find(child, match)
      if (result) return result
    }
  }
  const field = key => find(render({ ...face, t, useCompressor: state }), p => p.id === id + '-' + key)
  const slider = () => field('effort')
  assert.equal(field('trigger')['aria-expanded'], false)
  assert.equal(slider(), undefined)
  field('trigger').onClick()
  assert.equal(field('trigger')['aria-expanded'], true)
  const model = field('model')
  assert.equal(model['aria-haspopup'], 'listbox')
  assert.equal(slider().value, 2)
  assert.equal(slider().type, 'range')
  const picker = render({ ...face, t, useCompressor: state }).children[1]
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
  const options = () => buttons(render({ ...face, t, useCompressor: state }).children[1])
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
