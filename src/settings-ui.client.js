// DSH serves this file directly as a browser module through its ./client export.
window.__ModuleLoader__.load({
  id: 'dsh-dedicated-autocompressor',
  factory(require) {
    const { createElement: h, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } = require('react')
    const { SettingsFormModel, SettingsForm, SettingsValueField, settingsTextField, SegmentedControl,
      DisclosureRow, IconApiOutlineRegular } =
      require('@deepseek-ai/dsh-client-ui-primitives/client')
    const id = 'dsh-dedicated-autocompressor'
    const locale = 'settings.autoCompressor'
    const zh = {
      history: '历史摘要', historyHint: '仅限当前窗口。模型可按需查找扩展摘要与原文。连续 6 次压缩未使用的条目会过期。',
      historyEmpty: '压缩完成后，扩展摘要会出现在这里。', findNotes: '搜索标题或内容', noMatch: '没有匹配的摘要',
      noteTitle: '摘要标题', noteText: '扩展摘要', closeHistory: '关闭历史摘要', editNote: '编辑扩展摘要',
      forget: '移除条目', forgetHint: '移除后，模型不能再通过该条目召回原文。原始会话和主摘要会保留。', confirmForget: '确认移除',
      title: '上下文自动压缩', description: '设置压缩阈值、工具输出上限和本地分词器。',
      summary: '压缩摘要', edit: '编辑摘要', remove: '删除', discard: '取消',
      removing: '删除后，下次请求会临时重读原文并放宽压缩上限，随后恢复摘要。',
      failedAction: '操作失败，请重新打开会话后重试。',
      compacting: '正在压缩上下文', stopped: '压缩已中断', completed: '压缩已结束', saved: '摘要已保存。',
      about: '对话变长时，插件会把较早的消息整理成摘要。原文仍在会话记录里，压缩不会打断正在生成的回答。',
      usage: '查看当前对话用了多少空间，以及模型支持哪些功能。',
      recall: '让模型在下一次请求中重读最近一次压缩的文字，之后恢复摘要。',
      cancel: '在发出下一条消息前取消重读。',
      support: '所有模型都能自动压缩。重读原文和裁剪工具输出需要本地分词器。',
      summaryModel: '压缩模型', summaryEffort: '思考强度', currentModel: '跟随对话模型',
      chooseModel: '选择模型', useEffort: '沿用当前对话的思考强度',
      resetModel: '恢复默认模型和思考强度',
      autoRoute: '只用于生成摘要。当前服务没有该模型时，沿用对话模型。',
      fixedRoute: '生成摘要时，会把待压缩的历史消息发送给所选服务。',
      follow: '压缩时沿用当前对话的思考强度，未指定时使用模型默认值。', followEffort: '跟随对话',
      fixed: '不可调节', unavailableModel: '模型不可用',
      offLevel: '关闭', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高',
      catalogError: '暂时无法读取 DSH 模型列表。请重新打开设置页。',
      threshold: '何时自动压缩', thresholdHint: '本地输入上限为 384k。插件优先保留模型的输出额度，空间不足时提前压缩历史。',
      undoThreshold: '重读原文时的临时上限', undoThresholdHint: '370k 可重读更多原文。两档都会为输出预留空间。',
      toolTextLimit: '工具输出裁剪', toolTextLimitHint: '达到压缩阈值时，先缩短过长的工具输出，尽量保留开头、结尾和报错。仍然超限才生成摘要。',
      advanced: '高级设置 · 本地分词器', off: '关闭', tokens: '个 token', current: '当前值',
      tokenizerDir: '本地分词器目录', tokenizerDirHint: '填写 DSH 所在机器上的目录路径。留空使用随插件提供的分词器。',
      tokenizers: '模型分词器映射（JSON）', tokenizersHint: '例如 {"provider/model":"D:/models/tokenizer.json","gpt-4":false}。false 表示禁用该模型的分词器。',
      invalidMap: '请输入 JSON 对象，各项的值应为非空字符串或 false。',
      invalidNumber: '请输入范围内的整数。', overridden: '已自定义', reset: '恢复默认值',
      unavailable: '插件尚未加载。', readOnly: '当前设置为只读。', saveFailed: '保存失败，请检查输入或重新加载设置。',
      save: '保存', saving: '正在保存…',
      checkUpdate: '检查更新', updateHint: '检查并自动安装兼容的正式版', checking: '正在检查…', updating: '正在更新…',
      upToDate: '已是最新兼容版本', updated: '已更新至', restartUpdate: '已安装，重启 DSH Web 后生效。',
      updateFailed: '未能完成更新，请在 DSH 插件管理中查看详情。',
      updateUnavailable: '当前连接无法管理插件。', npmOnly: '自动更新仅适用于通过 npm 安装的插件。请按原安装方式更新。',
      checkFailed: '检查失败，请检查网络和插件管理权限后重试。', restored: '更新失败，已恢复之前的版本。',
      updateSkipped: '未找到兼容的正式版，请在插件管理中查看所有版本。',
      saveBeforeUpdate: '请先保存设置，再检查更新。',
    }
    const en = {
      history: 'Summary history', historyHint: 'Only this conversation. The model can look up notes and sources. Unused entries expire after six compressions.',
      historyEmpty: 'Extended notes will appear here after compression.', findNotes: 'Search titles or notes', noMatch: 'No matching entries',
      noteTitle: 'Title', noteText: 'Extended notes', closeHistory: 'Close summary history', editNote: 'Edit notes',
      forget: 'Remove entry', forgetHint: 'The model will lose this lookup entry. The transcript and primary summary will remain.', confirmForget: 'Confirm removal',
      title: 'Automatic context compression', description: 'Configure compression, tool output limits and local tokenizers.',
      summary: 'Context summary', edit: 'Edit summary', remove: 'Delete', discard: 'Cancel',
      removing: 'Delete rereads the original with a higher limit for one request, then restores the summary.',
      failedAction: 'Action failed. Reopen the session and retry.',
      compacting: 'Compressing context', stopped: 'Compression interrupted', completed: 'Compression finished', saved: 'Summary saved.',
      about: 'As a conversation grows, older messages are summarized. The originals stay in the session log. Compression never interrupts an answer in progress.',
      usage: 'Check how much space the conversation uses and which features are available.',
      recall: 'Missing a detail? Let the model reread the text behind the latest summary for one request. The summary then returns.',
      cancel: 'Cancel the reread before sending your next message.',
      support: 'All models support automatic compression. Rereading and trimming require a local tokenizer.',
      summaryModel: 'Summary model', summaryEffort: 'Reasoning effort', currentModel: 'Conversation model',
      chooseModel: 'Select model', useEffort: 'Use the conversation’s reasoning effort',
      resetModel: 'Reset model and reasoning effort',
      autoRoute: 'For summaries only. Uses the conversation model if this provider lacks the selected model.',
      fixedRoute: 'The selected provider receives the conversation history to summarize.',
      follow: 'Uses the conversation’s reasoning effort, or the model default if none is selected.', followEffort: 'Follow conversation',
      fixed: 'Not adjustable', unavailableModel: 'Unavailable model',
      offLevel: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max',
      catalogError: 'Could not load DSH models. Reopen settings to retry.',
      threshold: 'When to compress', thresholdHint: 'Local input is capped at 384k. History compresses earlier when needed to preserve the model’s output budget.',
      undoThreshold: 'Temporary limit for rereading', undoThresholdHint: '370k fits more original text. Both settings reserve room for the answer.',
      toolTextLimit: 'Tool output trimming', toolTextLimitHint: 'At the threshold, shorten long tool results first, keeping the start, end and errors where possible. Summarize only if still needed.',
      advanced: 'Advanced · Local tokenizers', off: 'Off', tokens: 'tokens', current: 'Current',
      tokenizerDir: 'Local tokenizer directory', tokenizerDirHint: 'Path on the DSH host. Leave blank for bundled tokenizers.',
      tokenizers: 'Model tokenizer mappings (JSON)', tokenizersHint: 'Example {"provider/model":"D:/models/tokenizer.json","gpt-4":false}. Use false to disable a tokenizer.',
      invalidMap: 'Enter a JSON object with nonempty strings or false as values.',
      invalidNumber: 'Enter an integer within range.', overridden: 'Overridden', reset: 'Reset to default',
      unavailable: 'Plugin unavailable.', readOnly: 'Read-only settings.', saveFailed: 'Save failed. Check the values or reload settings.',
      save: 'Save', saving: 'Saving…',
      checkUpdate: 'Check for updates', updateHint: 'Check for and install the latest compatible stable release',
      checking: 'Checking…', updating: 'Updating…', upToDate: 'Latest compatible version', updated: 'Updated to',
      restartUpdate: 'is installed. Restart DSH Web to use it.',
      updateFailed: 'Update failed. See the DSH plugin manager for details.',
      updateUnavailable: 'Plugin management is unavailable on this connection.',
      npmOnly: 'Automatic updates require an npm installation. Update using your original installation method.',
      checkFailed: 'Check failed. Verify your connection and plugin permissions, then retry.',
      restored: 'Update failed. The previous version was restored.',
      updateSkipped: 'No compatible stable release found. See the plugin manager for all versions.',
      saveBeforeUpdate: 'Save your settings before checking for updates.',
    }

    function integer(field, min, max) {
      return {
        field, numeric: true,
        format: value => value == null ? '' : String(value),
        parse(text) {
          const value = Number(text)
          if (!text.trim()) return { kind: 'clear' }
          if (/^\d+$/.test(text.trim()) && value >= min && value <= max) return { kind: 'set', value }
        },
      }
    }

    const fields = [
      settingsTextField('summaryModel'),
      settingsTextField('summaryEffort'),
      integer('threshold', 1, 258000),
      {
        field: 'undoThreshold', numeric: true,
        format: value => value == null ? '' : value <= 320000 ? '320000' : '370000',
        parse: text => presets.undoThreshold.some(n => String(n) === text)
          ? { kind: 'set', value: Number(text) } : undefined,
      },
      integer('toolTextLimit', 0, Number.MAX_SAFE_INTEGER),
      settingsTextField('tokenizerDir'),
      {
        field: 'tokenizers',
        format: value => value == null ? '' : JSON.stringify(value),
        parse(text) {
          if (!text.trim()) return { kind: 'clear' }
          let value
          try { value = JSON.parse(text) } catch { return }
          if (!value || typeof value !== 'object' || Array.isArray(value)) return
          for (const [key, entry] of Object.entries(value)) {
            if (!key.trim() || ['__proto__', 'constructor', 'prototype'].includes(key)) return
            if (entry !== false && !(typeof entry === 'string' && entry.trim())) return
          }
          return { kind: 'set', value }
        },
      },
    ]

    const presets = {
      threshold: [64000, 128000, 192000, 258000],
      undoThreshold: [320000, 370000],
      toolTextLimit: [0, 4096, 8192, 16384],
    }
    const defaults = { threshold: 258000, undoThreshold: 370000, toolTextLimit: 8192 }
    function presetRow(field, state, t, edit, reset) {
      const prefix = id + '-' + field
      const value = state[field].text || String(defaults[field])
      const options = presets[field].map(n => ({
        value: String(n),
        label: !n ? t('off') : field === 'toolTextLimit' ? String(n) : (n / 1000) + 'k',
      }))
      // Preserve existing profile overrides until a preset is explicitly chosen.
      if (!options.some(o => o.value === value)) options.push({ value, label: t('current') })
      const caption = value === '0' ? t('off') : Number(value).toLocaleString('en-US') + ' ' + t('tokens')
      const muted = { color: 'var(--dsw-alias-label-secondary)', fontSize: 12 }
      return h('section', { key: field, style: {
        display: 'grid', gap: 6, padding: '12px 0', minWidth: 0,
        borderBottom: '1px solid var(--dsw-alias-border-l2)',
      } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 } },
          h('span', { style: { fontWeight: 500 } }, t(field)),
          h('span', { style: muted }, caption),
          state[field].overridden && h('button', {
            type: 'button', onClick: () => reset(field), disabled: !state.writable || state.saving,
            style: { ...muted, marginLeft: 'auto', background: 'transparent', border: 0, cursor: 'pointer' },
          }, t('reset'))),
        h('div', { style: { overflowX: 'auto' } },
          h(SegmentedControl, { id: prefix, value, options, label: t(field),
            disabled: !state.writable || state.saving, onChange: next => edit(field, next) })),
        h('div', { role: 'tabpanel', id: prefix + '-' + value + '-panel',
          'aria-labelledby': prefix + '-' + value, style: { ...muted, lineHeight: 1.6 } }, t(field + 'Hint')))
    }

    function introduction(t) {
      const heading = id + '-intro'
      return h('aside', { 'aria-labelledby': heading, style: {
        display: 'grid', gap: 8, background: 'var(--dsw-alias-interactive-bg-hover, #f2f3f5)',
        borderRadius: 'var(--dsw-radius-md, 10px)', padding: '14px 16px',
        color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: 1.55,
      } },
      h('strong', { id: heading, style: { fontSize: 14, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, t('title')),
      h('div', null, t('about')),
      h('div', { style: { display: 'grid', gap: '5px 12px', gridTemplateColumns: 'auto 1fr', alignItems: 'baseline' } },
        ...[['/ctx', 'usage'], ['/ctx undo', 'recall'], ['/ctx cancel', 'cancel']].flatMap(([command, key]) => [
          h('code', { key: command, style: { fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap', color: 'var(--dsw-alias-label-primary)' } }, command),
          h('span', { key }, t(key)),
        ])),
      h('div', { style: { fontSize: 12, borderTop: '1px solid var(--dsw-alias-border-l2)', paddingTop: 8 } }, t('support')))
    }

    const pickerWidth = 264
    const menuHeight = 320
    const pickerGap = 7
    const settingsStyles = `
      .dac-update {
        order:1; align-self:flex-end; display:flex; flex-direction:column; align-items:flex-end;
        max-width:calc(100% - 90px); margin-top:-31.5px; gap:5px;
        font-size:12px; text-align:right; color:var(--dsw-alias-label-secondary,#656970);
      }
      .dac-update button {
        appearance:none; font:inherit; font-size:13px; line-height:1.5; padding:5px 14px; color:inherit;
        border:1px solid transparent; border-radius:var(--dsw-radius-md,9px); cursor:pointer;
        background:var(--dsw-alias-interactive-bg-hover,#f2f3f5);
      }
      .dac-update button:enabled:hover { background:color-mix(in srgb,currentColor 14%,transparent) }
      .dac-update button:disabled { opacity:.55; cursor:default }
      .dac-update button:focus-visible { outline:2px solid var(--dsw-focus-ring-color,#4984ff); outline-offset:2px }
      .dac-picker {
        --muted: var(--dsw-alias-label-secondary, #717478);
        --line: var(--dsw-alias-border-l2, #dedfe1);
        --tint: var(--dsw-alias-interactive-bg-hover, #f1f1f1);
        --blue: #4984ff;
        display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap;
        gap:6px; position:relative; font-size:13px; padding:12px 0; border-bottom:1px solid var(--line);
      }
      /* Keep the thumb and end caps circular under DSH's global corner style. */
      .dac-picker * { corner-shape:round }
      .dac-picker button {
        display:flex; align-items:center; justify-content:center; flex:none; cursor:pointer; border:none;
        background:transparent; color:var(--muted); border-radius:99px; padding:0; font:inherit;
      }
      .dac-picker button:disabled, .dac-picker .dac-rail:has(:disabled) { opacity:.45; cursor:default }
      .dac-picker button:enabled:hover { background:var(--tint) }
      .dac-picker button:focus-visible, .dac-picker .dac-rail:has(:focus-visible) {
        outline:2px solid var(--blue); outline-offset:3px;
      }
      .dac-picker .dac-trigger {
        margin-left:auto; max-width:100%; gap:4px; padding:0 10px; height:30px; background:var(--tint);
        line-height:1.3; color:inherit; position:relative;
      }
      .dac-picker .dac-trigger:hover { box-shadow:inset 0 0 0 1px var(--line) }
      .dac-picker .dac-name { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0 }
      .dac-picker .dac-current { flex:none; max-width:50%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; color:var(--muted); opacity:.8 }
      .dac-picker .dac-anchor { display:flex; justify-content:flex-end; margin-left:auto; max-width:100%; min-width:0 }
      .dac-picker .dac-panel {
        box-sizing:border-box; position:absolute; z-index:10; right:0; bottom:calc(100% - 12px + ${pickerGap}px);
        width:min(${pickerWidth}px, 100%); padding:9px 13px 13px; background:var(--dsw-alias-bg-layer-1, white);
        color:inherit; overflow:auto; margin:0; top:auto; left:auto; overscroll-behavior:contain;
        border:1px solid var(--line); border-radius:17px; box-shadow:0 7px 18px -5px #0002,0 2px 4px #00000005;
        transform-origin:right bottom;
      }
      .dac-picker .dac-panel:popover-open { position:fixed; inset:auto }
      .dac-picker .dac-panel[data-side=below] { transform-origin:right top; --dac-offset:-5px }
      @media (prefers-reduced-motion: no-preference) {
        @keyframes dac-picker-open {
          from { opacity:0; transform:translateY(var(--dac-offset, 5px)) scale(.95) }
          to { opacity:1; transform:none }
        }
        .dac-picker .dac-panel { animation:dac-picker-open 180ms cubic-bezier(.2,.8,.2,1) }
        .dac-picker button { transition:background-color 110ms ease, color 110ms ease, box-shadow 110ms ease }
      }
      .dac-picker .dac-menu {
        padding:5px; max-height:${menuHeight}px; scrollbar-width:thin; scrollbar-color:color-mix(in srgb,currentColor 29%,transparent) transparent;
        font-size:13px; font-weight:400; line-height:1.4; text-align:left;
      }
      .dac-picker .dac-menu-title { padding:5px 8px; color:var(--muted) }
      .dac-picker .dac-provider {
        color:var(--muted); font-size:12px; margin:4px 8px 2px; padding-top:7px;
        border-top:1px solid var(--line); overflow-wrap:anywhere;
      }
      .dac-picker .dac-option {
        width:100%; gap:8px; justify-content:space-between; min-height:32px; padding:6px 9px;
        border-radius:12px; text-align:left; color:inherit; box-sizing:border-box; scroll-margin:5px;
      }
      .dac-picker .dac-option:focus-visible { background:var(--tint); outline-offset:-2px }
      .dac-picker .dac-option svg { flex:none; opacity:.86 }
      .dac-picker .dac-option small { display:block; margin-top:1px; font-size:12px; color:var(--muted) }
      .dac-picker .dac-head { position:relative; padding:1px 20px 0; text-align:center }
      .dac-picker .dac-icon { position:absolute; top:-2px; right:-7px; width:28px; height:28px; opacity:.78 }
      .dac-picker .dac-effort {
        font-size:15px; font-weight:550; color:color-mix(in srgb, var(--blue) 60%, var(--dsw-alias-label-primary, #111));
        line-height:21px;
      }
      .dac-picker .dac-model {
        position:relative; display:flex; width:fit-content; max-width:100%; align-items:center; margin:auto;
        color:var(--muted); font-size:13px; line-height:20px; border-radius:6px;
      }
      .dac-picker .dac-model:hover { color:inherit }
      .dac-picker .dac-model svg { flex:none }
      .dac-picker input {
        position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; margin:0; padding:0;
      }
      .dac-picker .dac-rail {
        --thumb:26px; --radius:calc(var(--thumb) / 2);
        margin:13px 0 1px; position:relative; height:23px; background:color-mix(in srgb, currentColor 9%, transparent);
        border-radius:99px; box-shadow:inset 0 0 0 1px #8881;
      }
      .dac-picker .dac-scale { position:absolute; inset:0 var(--radius) }
      .dac-picker .dac-fill { position:absolute; inset:0 auto 0 calc(-1 * var(--radius)); width:calc(var(--radius) + var(--pos)); border-radius:99px 0 0 99px; background:var(--blue) }
      .dac-picker .dac-dot, .dac-picker .dac-thumb {
        position:absolute; top:50%; transform:translate(-50%,-50%); width:4px; height:4px; border-radius:50%; background:#8888;
      }
      .dac-picker .dac-thumb { width:var(--thumb); height:var(--thumb); left:var(--pos); background:white; box-shadow:0 1px 4px #0002,0 0 0 1px #0001 }
      .dac-picker input[type=range] { appearance:none; touch-action:pan-y; direction:ltr; height:35px; top:-6px; border:0 }
      .dac-picker input[type=range]::-webkit-slider-thumb { appearance:none; width:var(--thumb); height:var(--thumb) }
      .dac-picker input[type=range]::-moz-range-thumb { width:var(--thumb); height:var(--thumb); border:0 }
      .dac-picker input:disabled { cursor:default }
    `
    const paths = {
      reset: 'M3 4v5h5 M3 9a9.5 9.5 0 1 1 .4 7.1',
      next: 'm9 5 7 7-7 7',
      check: 'm3 13 7 7L21 4',
    }
    function icon(key, size = 16) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: paths[key] }))
    }

    const nativeLevels = ['off', 'low', 'high', 'max'].map(id => ({ id }))

    // The DSH settings pane scrolls and can clip absolutely positioned children.
    // A manual popover stays inside the settings focus scope in the DOM.
    function positionPanel(anchor, panel) {
      const rect = anchor.querySelector('.dac-trigger').getBoundingClientRect()
      const width = Math.min(pickerWidth, anchor.parentElement.clientWidth, window.innerWidth - 24)
      const above = rect.top - pickerGap - 12
      const below = window.innerHeight - rect.bottom - pickerGap - 12
      // Keep both views on the same side, even if the catalog arrives late.
      const up = above >= menuHeight || above >= below
      panel.dataset.side = up ? 'above' : 'below'
      Object.assign(panel.style, {
        width: width + 'px',
        left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)) + 'px',
        maxHeight: Math.min(menuHeight, Math.max(0, up ? above : below)) + 'px',
        top: up ? 'auto' : rect.bottom + pickerGap + 'px',
        bottom: up ? window.innerHeight - rect.top + pickerGap + 'px' : 'auto',
      })
    }

    function moveOption(event) {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const options = Array.from(event.currentTarget.querySelectorAll('[role=option]:enabled'))
      if (!options.length) return
      event.preventDefault()
      event.stopPropagation()
      const index = options.indexOf(document.activeElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      options[next].focus({ preventScroll: true })
      options[next].scrollIntoView({ block: 'nearest' })
    }

    function usePicker() {
      const [view, show] = useState(false)
      const root = useRef(null)
      useLayoutEffect(() => {
        if (!view) return
        const anchor = root.current
        const panel = anchor.querySelector('.dac-panel')
        function place(event) {
          if (event?.target !== panel) positionPanel(anchor, panel)
        }
        if (panel.showPopover) {
          panel.showPopover()
          place()
          window.addEventListener('resize', place)
          window.addEventListener('scroll', place, true)
        } else panel.scrollIntoView({ block: 'nearest' })
        const target = view === 'models'
          ? panel.querySelector('[aria-selected=true]:enabled') ?? panel.querySelector('[role=option]:enabled')
          : panel.querySelector('input:enabled') ?? panel.querySelector('.dac-model')
        target?.focus({ preventScroll: true })
        if (view === 'models') target?.scrollIntoView({ block: 'nearest' })
        function outside(event) {
          if (!anchor.contains(event.target)) show(false)
        }
        function escape(event) {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          if (view === 'models') show('effort')
          else {
            show(false)
            anchor.querySelector('.dac-trigger').focus({ preventScroll: true })
          }
        }
        document.addEventListener('pointerdown', outside, true)
        document.addEventListener('focusin', outside, true)
        document.addEventListener('keydown', escape, true)
        return () => {
          document.removeEventListener('pointerdown', outside, true)
          document.removeEventListener('focusin', outside, true)
          document.removeEventListener('keydown', escape, true)
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
          panel.hidePopover?.()
        }
      }, [view])
      return { view, show, root }
    }
    function modelRow(state, t, edit, reset, catalog, { view, show, root }) {
      const selected = state.summaryModel.text || 'deepseek-v4-pro'
      const groups = catalog?.groups ?? []
      function builtIn(model, name) {
        const routes = groups.flatMap(group => group.models.filter(item => item.id === model))
        const reasoning = routes.length === 1 ? routes[0].reasoning : { efforts: nativeLevels, defaultEffort: 'high' }
        return { name, reasoning }
      }
      const choices = new Map([
        ['deepseek-v4-pro', builtIn('deepseek-v4-pro', 'DeepSeek V4 Pro')],
        ['deepseek-flash', builtIn('deepseek-flash', 'DeepSeek Flash')],
        ['current', { name: t('currentModel') }],
      ])
      for (const group of groups) {
        for (const model of group.models) choices.set(group.id + '/' + model.id, model)
      }
      const levels = choices.get(selected)?.reasoning?.efforts ?? []
      function defaultLevel(key) {
        const reasoning = choices.get(key)?.reasoning
        return reasoning?.defaultEffort ?? reasoning?.efforts?.[0]?.id ?? 'auto'
      }
      const wanted = state.summaryEffort.text || 'high'
      const chosen = levels.findIndex(item => item.id === wanted)
      const index = chosen >= 0 ? chosen : Math.max(0, levels.findIndex(item => item.id === defaultLevel(selected)))
      const levelName = level => {
        if (!level) return t('fixed')
        if (level.id === 'off') return t('offLevel')
        return ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(level.id)
          ? t(level.id) : level.name || level.id
      }
      const disabled = !state.writable || state.saving
      const hint = selected === 'current' ? 'follow' : selected.includes('/') ? 'fixedRoute' : 'autoRoute'
      const name = choices.get(selected)?.name || t('unavailableModel')
      const title = selected.includes('/') ? name + ' · ' + selected : name
      const effort = selected === 'current' ? t('followEffort') : levelName(levels[index])
      const adjustable = !disabled && levels.length > 1
      const last = levels.length - 1
      const ratio = last > 0 ? index / last : 0
      function option(key) {
        const current = key === selected
        const label = choices.get(key)?.name || t('unavailableModel') + ' · ' + key
        return h('button', { key, type: 'button', role: 'option', value: key, className: 'dac-option',
          'aria-selected': current, tabIndex: current ? 0 : -1, title: key.includes('/') ? label + ' · ' + key : label,
          disabled: disabled || !choices.has(key),
          onClick: () => {
            if (!current) {
              edit('summaryModel', key)
              edit('summaryEffort', defaultLevel(key))
            }
            show('effort')
          } },
          h('span', { className: 'dac-name' }, label, key === 'current' && h('small', null, t('useEffort'))),
          current && icon('check'))
      }
      return h('section', { className: 'dac-picker' },
        h('style', null, settingsStyles),
        h('span', { style: { fontWeight: 500 } }, t('summaryModel')),
        h('div', { ref: root, className: 'dac-anchor' },
          h('button', { type: 'button', id: id + '-trigger', className: 'dac-trigger', disabled, title,
            'aria-expanded': !!view, 'aria-controls': view ? id + '-panel' : undefined,
            'aria-label': [t('summaryModel'), title, effort].join(' · '), onClick: () => show(view ? false : 'effort') },
            h('span', { className: 'dac-name' }, name),
            levels.length > 0 && h('span', { className: 'dac-current' }, effort)),
          view === 'models' && h('div', { key: 'models', role: 'listbox', id: id + '-panel', popover: 'manual',
            className: 'dac-panel dac-menu', 'aria-label': t('chooseModel'), onKeyDown: moveOption },
            h('div', { className: 'dac-menu-title', 'aria-hidden': true }, t('chooseModel')),
            option('current'), option('deepseek-v4-pro'), option('deepseek-flash'),
            !choices.has(selected) && option(selected),
            ...groups.filter(group => group.models.length).map(group =>
              h('div', { role: 'group', key: group.id, 'aria-label': group.name },
                h('div', { className: 'dac-provider', 'aria-hidden': true }, group.name),
                group.models.map(model => option(group.id + '/' + model.id))))),
          view === 'effort' && h('div', { key: 'effort', role: 'group', id: id + '-panel', popover: 'manual',
            className: 'dac-panel', 'aria-label': t('summaryModel') },
            h('div', { className: 'dac-head' },
              h('div', { style: { minWidth: 0 } },
                h('div', { className: 'dac-effort dac-name', 'aria-live': 'polite' }, effort),
                h('button', { type: 'button', id: id + '-model', className: 'dac-model', title, disabled,
                  'aria-label': t('chooseModel') + ' · ' + title, 'aria-haspopup': 'listbox', onClick: () => show('models') },
                  h('span', { className: 'dac-name' }, name), icon('next', 13))),
              h('button', { type: 'button', className: 'dac-icon', disabled, title: t('resetModel'),
                'aria-label': t('resetModel'), onClick: () => { reset('summaryModel'); reset('summaryEffort') } }, icon('reset'))),
            h('div', { className: 'dac-rail', style: { '--pos': ratio * 100 + '%' } },
              h('div', { className: 'dac-scale', 'aria-hidden': true },
                index > 0 && h('span', { className: 'dac-fill' }),
                levels.map((level, i) => h('span', { key: level.id, className: 'dac-dot', style: {
                  left: (100 * i / Math.max(last, 1)) + '%', background: i < index ? '#ffffff66' : undefined,
                } })),
                h('span', { className: 'dac-thumb' })),
              h('input', { id: id + '-effort', type: 'range', min: 0, max: Math.max(1, last), step: 1,
                value: index, disabled: !adjustable, 'aria-label': t('summaryEffort'), 'aria-valuetext': effort,
                onChange: event => edit('summaryEffort', levels[Number(event.target.value)].id) })))),
        h('div', { style: { width: '100%', color: 'var(--muted)', fontSize: 12, lineHeight: 1.5 } },
          t(catalog?.error ? 'catalogError' : hint)))
    }

    // Updating this bundle can replace the settings component before the RPC
    // settles. Share only the status and version for the lifetime of this tab.
    const updates = window[Symbol.for(id + ':update')] ??= { value: {}, listeners: new Set() }
    const updateSnapshot = () => updates.value
    function subscribeUpdate(listener) {
      updates.listeners.add(listener)
      return () => updates.listeners.delete(listener)
    }
    function report(value) {
      updates.value = value
      for (const listener of updates.listeners) listener()
    }
    function isUpdating({ kind }) {
      return kind === 'checking' || kind === 'updating'
    }
    function canUpdate(state) {
      return state.available && state.writable && !state.dirty && !state.saving
    }

    function updateControl(state, t, progress, check) {
      const { kind, version } = progress
      const busy = isUpdating(progress)
      const status = kind === 'restartUpdate' ? version + ' ' + t(kind) :
        kind && !busy ? t(kind) + (version ? ' ' + version : '') : ''
      return h('div', { className: 'dac-update', style: state.failed ? { marginTop: 8 } : undefined },
        h('button', { type: 'button', title: t(state.dirty ? 'saveBeforeUpdate' : 'updateHint'), disabled: busy || !canUpdate(state),
          onClick: check }, t(busy ? kind : 'checkUpdate')),
        h('span', { role: 'status' }, state.dirty ? t('saveBeforeUpdate') : status))
    }

    function Card(props) {
      const { t, save, discard, edit, resetField } = props
      const state = props.useCompressor(snapshot => snapshot)
      const [catalog, setCatalog] = useState(null)
      const update = useSyncExternalStore(subscribeUpdate, updateSnapshot)
      const picker = usePicker()
      useEffect(() => {
        let active = true
        props.loadCatalog().then(value => { if (active) setCatalog(value) },
          err => { console.warn('Summary model catalog', err.message); if (active) setCatalog({ error: true }) })
        return () => { active = false }
      }, [props.loadCatalog])
      if (props.view === 'summary') return t('description')
      const controls = update.kind === 'updating' ? { ...state, writable: false } : state
      const labels = Object.fromEntries(['unavailable', 'readOnly', 'saveFailed', 'save', 'saving'].map(key => [key, t(key)]))
      return h(SettingsForm, { labels, state, onSave: save, onDiscard: discard },
        introduction(t),
        modelRow(controls, t, edit, resetField, catalog, picker),
        ...Object.keys(presets).map(field => presetRow(field, controls, t, edit, resetField)),
        h('details', { style: { padding: '15px 0 4px', fontSize: 13 } },
          h('summary', { style: { fontWeight: 500, cursor: 'pointer' } }, t('advanced')),
          fields.filter(f => f.field === 'tokenizers' || f.field === 'tokenizerDir').map(({ field }) => h(SettingsValueField, {
          key: field, id: id + '-' + field, label: t(field), hint: t(field + 'Hint'),
          overriddenLabel: t('overridden'), resetLabel: t('reset'),
          invalidLabel: t('invalidMap'),
          disabled: !controls.writable || controls.saving, ...state[field],
          onEdit: text => edit(field, text), onReset: () => resetField(field),
        }))),
        updateControl(state, t, update, props.checkUpdate))
    }

    // Position the summary beside the completed turn, outside its nested step
    // groups. All edits share the original compaction ID and row position.
    const summaryKind = 'dac-summary'
    function summaryState(state, { event }) {
      if (event.type === 'compaction/summary') {
        return { ...state, shadowedTokenCount: event.data.shadowedTokenCount,
          original: event.data.summary.filter(b => b.type === 'text').map(b => b.text).join('') }
      }
      if (event.type !== 'user/message') return state
      const blocks = event.data.content
      const framed = blocks.length >= 3 && blocks[0]?.text?.endsWith('<compacted-summary>')
        && /^<\/compacted-summary>(?:\n\n<recent-messages>\n[\s\S]*\n<\/recent-messages>)?$/.test(blocks.at(-1)?.text)
      // A one-block temporary recall is a transcript, never display it as a summary.
      if (!framed && state.text) return state
      return { ...state, anchor: state.anchor ?? event.seq, seq: event.seq,
        text: framed ? blocks.slice(1, -1).map(block => block.text).join('') : state.original }
    }
    const summaryDefinition = {
      kind: summaryKind, target: 'chat',
      match(event) {
        if (event.type === 'compaction/start' || event.type === 'compaction/summary') {
          return { id: event.data.compactionId, role: event.type === 'compaction/start' ? 'start' : 'update' }
        }
        if (event.type === 'user/message' && event.data.source?.kind === 'compact-checkpoint') {
          return { id: event.data.source.compactionId, role: 'update' }
        }
        return null
      },
      start: () => ({}),
      update: (context, match) => summaryState(context.state, match),
      buildViewNode(context) {
        const data = context.state ?? context.matches.reduce(summaryState, {})
        if (data.seq == null || !data.text) return null
        return { key: context.key, id: context.id, kind: summaryKind, target: 'chat',
          anchorSeq: data.anchor, groupTree: 'turn', visibility: 'visible',
          location: context.start?.location ?? context.matches[0]?.location ?? { kind: 'unresolved' }, data }
      },
    }

    function CompressionProgress({ node, t }) {
      const data = node.data
      const item = 'command' in data ? data.compaction : data
      if (item?.seq != null) return null
      const result = data.command?.outcome
      const running = item ? item.status === 'running' : result == null
      const message = item?.error || result?.text || t(running ? 'compacting' : item?.status === 'interrupted' ? 'stopped' : 'completed')
      return h('div', { role: 'status', style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, whiteSpace: 'pre-wrap' } }, message)
    }

    function SummaryRow({ node, useDisclosure, changeSummary, t }) {
      const { expanded, toggle } = useDisclosure()
      const item = node.data
      const { seq, text } = item
      const [draft, setDraft] = useState(null)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      useEffect(() => { setDraft(null); setNotice(null) }, [seq])
      const muted = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }
      async function submit(action) {
        if (busy) return
        setBusy(true)
        setNotice(null)
        try {
          const result = await changeSummary({ action, seq, ...(action === 'edit' ? { text: draft } : {}) })
          if (result?.kind !== 'success') throw new Error(result?.text || t('failedAction'))
          if (action === 'edit') setDraft(null)
          setNotice({ message: action === 'edit' ? t('saved') : result.text })
        } catch (error) {
          setNotice({ error: true, message: error.message || t('failedAction') })
        } finally { setBusy(false) }
      }
      function button(key, click, disabled = false) {
        const danger = key === 'remove'
        const primary = key === 'save'
        return h('button', { key, type: 'button', disabled: busy || disabled, onClick: click,
          title: danger ? t('removing') : undefined,
          style: { cursor: busy || disabled ? 'default' : 'pointer', opacity: busy || disabled ? .55 : 1,
            border: 0, borderRadius: 9, padding: '6px 13px', fontSize: 13, fontWeight: 500,
            background: danger ? '#d43f18' : primary ? '#3267d9' : 'var(--dsw-alias-interactive-bg-hover, #eee)',
            color: danger || primary ? '#fff' : 'var(--dsw-alias-label-primary)' } }, t(key))
      }
      return h(DisclosureRow, {
        icon: h(IconApiOutlineRegular, { size: 14 }), title: t('summary'), open: expanded,
        expandable: true, expandOnRowClick: true, onToggle: toggle,
        collapsedContent: item.shadowedTokenCount == null ? null : h('span', {
          style: { marginLeft: 8, fontWeight: 400 } }, '· ' + item.shadowedTokenCount.toLocaleString() + ' tokens'),
      }, expanded && h('div', { style: { margin: '5px 0 12px 6px', padding: '2px 0 2px 15px',
        borderLeft: '2px solid var(--dsw-alias-border-l2)', lineHeight: 1.7, ...muted } },
        draft !== null ? h('textarea', { autoFocus: true, value: draft, disabled: busy, 'aria-label': t('edit'),
          onChange: event => setDraft(event.target.value), rows: Math.min(18, Math.max(5, draft.split('\n').length + 1)),
          style: { width: '100%', boxSizing: 'border-box', resize: 'vertical', font: 'inherit',
            background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
            border: '1px solid var(--dsw-alias-border-l2)', padding: 10, borderRadius: 10 } })
          : h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' } },
            text),
        notice && h('div', { role: notice.error ? 'alert' : 'status',
          style: { marginTop: 6, color: notice.error ? 'var(--dsw-alias-label-danger, #d53c22)' : 'inherit' } }, notice.message),
        text && h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'flex-end', marginTop: 12 } },
          draft === null ? [
            h('span', { key: 'hint', style: { flex: '1 1 220px', fontSize: 12 } }, t('removing')),
            button('edit', () => { setDraft(text); setNotice(null) }),
            button('remove', () => submit('undo')),
          ] : [
            button('discard', () => { setDraft(null); setNotice(null) }),
            button('save', () => submit('edit'), !draft.trim() || draft === text),
          ])))
    }

    function HistoryButton({ sessionId, useProjection, changeSummary, t }) {
      const rows = useProjection('dacRecall') ?? []
      const [opened, setOpened] = useState(null)
      const modal = useRef(null)
      const open = opened === sessionId
      useEffect(() => {
        if (open) modal.current?.showModal()
      }, [open])
      return h('div', { style: { display: 'flex' } },
        h('button', { type: 'button', title: t('history'), 'aria-label': t('history'), 'aria-haspopup': 'dialog',
          onClick: () => setOpened(sessionId), style: { display: 'grid', placeItems: 'center', width: 30, height: 30,
            border: 0, background: 'transparent', cursor: 'pointer', color: 'var(--dsw-alias-label-secondary)' } },
          h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
            strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M3 4v5h5 M3.6 9A9 9 0 1 1 4 16 M12 7v5l3.5 2' }))),
        open && h('dialog', { ref: modal, key: sessionId, 'aria-label': t('history'), className: 'dac-history',
          onClose: () => setOpened(null), onClick: e => { if (e.target === e.currentTarget) modal.current.close() } },
          h(HistoryPanel, { rows, t, changeSummary, close: () => modal.current.close() })))
    }

    function HistoryPanel({ rows, t, changeSummary, close }) {
      const [filter, setFilter] = useState('')
      const [draft, setDraft] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const shown = rows.filter(r => draft ? draft.seq === r.seq :
        (r.title + '\n' + r.note).toLowerCase().includes(filter.trim().toLowerCase()))
      async function submit() {
        if (busy) return
        setBusy(true)
        setError('')
        try {
          const reply = await changeSummary({ action: draft.action, entry: draft.seq, version: draft.version,
            ...(draft.action === 'note' && { title: draft.title.trim(), text: draft.note.trim() }) })
          if (reply?.kind !== 'success') throw Error(reply?.text || t('failedAction'))
          setDraft(null)
          setFilter('')
        } catch (e) { setError(e.message || t('failedAction')) }
        finally { setBusy(false) }
      }
      const button = (label, onClick, className = '') => h('button', {
        type: 'button', onClick, disabled: busy, className }, t(label))
      const edit = (item, action) => { setError(''); setDraft({ ...item, action }) }
      const field = (type, prop, label, maxLength) => h(type, { 'aria-label': t(label), placeholder: t(label),
        maxLength, value: draft[prop], disabled: busy, onChange: e => setDraft({ ...draft, [prop]: e.target.value }) })
      return h('div', { className: 'dac-history-body' },
        h('style', null, historyStyle),
        h('header', null, h('strong', null, t('history') + ' · ' + rows.length),
          h('button', { type: 'button', onClick: close, 'aria-label': t('closeHistory') }, '×')),
        h('p', null, t('historyHint')),
        !draft && rows.length > 0 && h('input', { type: 'search', placeholder: t('findNotes'), 'aria-label': t('findNotes'),
          value: filter, onChange: e => setFilter(e.target.value) }),
        h('section', null, !shown.length && h('p', null, t(rows.length ? 'noMatch' : 'historyEmpty')),
          shown.map(item => h('article', { key: item.seq },
            draft?.action === 'note' ? h('div', null, field('input', 'title', 'noteTitle', 80),
              field('textarea', 'note', 'noteText', 3000)) : h('div', null, h('b', null, item.title),
              item.note && h('div', { className: 'dac-note' }, item.note)),
            draft?.action === 'forget' && h('p', null, t('forgetHint')),
            !draft && h('footer', null, button('editNote', () => edit(item, 'note')),
              button('forget', () => edit(item, 'forget'), 'dac-danger'))))),
        error && h('p', { role: 'alert' }, error),
        draft && h('footer', null, button('discard', () => { setError(''); setDraft(null) }),
          draft.action === 'note' ? button('save', submit, 'dac-save') : button('confirmForget', submit, 'dac-danger')))
    }

    const historyStyle = `
      dialog.dac-history{padding:0;margin:auto;width:min(560px,92vw);max-height:86vh;border:1px solid var(--dsw-alias-border-l2,#ddd);
        color:var(--dsw-alias-label-primary,#222);background:var(--dsw-alias-bg-layer-1,#fff);
        border-radius:20px;box-shadow:0 18px 70px #0002;white-space:normal;text-align:left}
      .dac-history::backdrop{background:#10142044}
      .dac-history-body{display:flex;flex-direction:column;max-height:82vh;box-sizing:border-box;padding:20px;gap:12px;font-size:14px;line-height:1.6}
      .dac-history header,.dac-history footer{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:16px}
      .dac-history footer{justify-content:flex-end;margin-top:12px}
      .dac-history p{margin:0;color:var(--dsw-alias-label-secondary,#777);font-size:13px}
      .dac-history section{overflow:auto;min-height:0;overscroll-behavior:contain}
      .dac-history article{padding:14px 2px;overflow-wrap:anywhere;border-bottom:1px solid var(--dsw-alias-border-l2,#ddd)}
      .dac-history article:last-child{border:0}
      .dac-history .dac-note{margin-top:6px;white-space:pre-wrap;user-select:text}
      .dac-history input,.dac-history textarea{box-sizing:border-box;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,#ddd);
        width:100%;background:transparent;color:inherit;padding:9px 12px;font:inherit}
      .dac-history textarea{margin-top:10px;resize:vertical;height:28vh}
      .dac-history button{border:0;border-radius:9px;padding:6px 12px;font:inherit;font-size:13px;color:inherit;
        cursor:pointer;background:var(--dsw-alias-interactive-bg-hover,#eee)}
      .dac-history header button{font-size:19px;line-height:1.1;background:transparent}
      .dac-history .dac-danger{background:#d43f18;color:white}
      .dac-history .dac-save{background:#3267d9;color:white}
      .dac-history button:hover{filter:brightness(.94)} .dac-history button:disabled{opacity:.55}
    `

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(locale, { zh, en }), id + ': translations')
      const t = ctx.locale.bind(locale)
      ctx.uiConversation.events.register(summaryDefinition)
      const actions = sessionId => ({
          async changeSummary(request) {
            const reply = await ctx.remote.commands.execute(sessionId, '/ctx ' + JSON.stringify(request), [])
            if (!reply.ok) throw new Error(reply.error.message)
            return reply.value?.result
          },
        })
      ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
        name: 'conversation.session.header.utilities', id: id + '-history', order: -6, locale, inject: actions,
      }, HistoryButton))
      ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
        name: 'conversation.chat.node', key: summaryKind, locale, inject: actions,
      }, SummaryRow))
      for (const key of ['compaction', 'manual-compaction']) {
        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node', key, locale, priority: -10,
        }, CompressionProgress))
      }
      const loadCatalog = async () => {
        const result = await ctx.remote.models.catalog()
        if (!result.ok) throw new Error(result.error.code + ': ' + result.error.message)
        return result.value
      }
      const form = new SettingsFormModel(ctx.configForms.get(id), fields)
      // Keep the settings page usable on hosts without plugin management.
      let manager
      ctx.inject(['remote', 'remote:pluginManager', 'remoteAccess'], scope => {
        scope.remoteAccess.whenAccess('pluginManager/updateBundle', () => {
          manager = scope.remote.pluginManager
          return () => { manager = undefined }
        })
      })
      async function checkUpdate() {
        if (isUpdating(updateSnapshot()) || !canUpdate(form.shell())) return
        if (!manager) return report({ kind: 'updateUnavailable' })
        const active = manager
        let failure = 'checkFailed'
        report({ kind: 'checking' })
        try {
          const reply = await active.listVersions(id, {})
          if (!reply.ok) return report({ kind: failure })
          if (reply.value.status !== 'listed') {
            return report({ kind: reply.value.problem === 'not-updatable' ? 'npmOnly' : failure })
          }
          // DSH lists only newer versions, in descending semver order.
          const { versions, installed, registry, omitted } = reply.value
          const next = versions.find(v => v.bundle && !v.prerelease && !v.deprecated && !v.incompatible)
          if (!next && omitted) return report({ kind: 'updateSkipped' })
          if (!next) return report({ kind: 'upToDate', version: installed })
          if (manager !== active || !canUpdate(form.shell())) return report({})
          failure = 'updateFailed'
          report({ kind: 'updating' })
          const change = await active.updateBundle(id, next.version, { registry })
          if (!change.ok || change.value.step !== 'install') return report({ kind: failure })
          const { result, restore } = change.value
          if (result.application === 'restart-required') return report({ kind: 'restartUpdate', version: next.version })
          if (result.application === 'applied') return report({ kind: 'updated', version: next.version })
          if (restore?.application === 'applied') return report({ kind: 'restored' })
        } catch { /* The host may disconnect while replacing the plugin. */ }
        report({ kind: failure })
      }
      const compressor = form.bind(() => ({
        ...form.shell(), ...Object.fromEntries(fields.map(({ field }) => [field, form.field(field)])),
      }))
      ctx.effect(() => () => form.dispose(), id + ': subscriptions')
      ctx.effect(() => ctx.configForms.whileServed([id], () =>
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id, order: 35, label: () => t('title'), locale,
          inject: () => ({ hooks: { compressor }, loadCatalog, checkUpdate, ...form.actions() }),
        }, Card))), id + ': settings')
    }
    return { inject: ['slots', 'locale', 'configForms', 'uiConversation', 'remote', 'remote:models', 'remote:commands'], apply }
  },
})
