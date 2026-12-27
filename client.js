window.__ModuleLoader__.load({
  id: 'dsh-config-workbench',
  factory(require) {
    'use strict';
    const React = require('react');
    const h = React.createElement;
    const NS = 'dsh-config-workbench';
    const API_BASE = '/api/dsh-config-workbench';
    const DEFAULT_MAX_TASKS = 256;
    const EXPERIMENTAL_KEYS = ['history-search', 'node-runtime', 'web-search'];
    const HISTORY_OPEN_MODES = ['startup', 'first-search', 'never'];
    const NODE_MODES = ['persistent-in-memory', 'vm-script', 'per-call'];

    const TOOLBOX_REGISTRY_KEY = "__dshWioaaToolboxV1";
    function toolPanelRegistry() {
      let existing = globalThis[TOOLBOX_REGISTRY_KEY]
      if (existing) return existing
      const tools = new Map()
      const hubs = new Set()
      const listeners = new Set()
      let snapshot = []
      let registrations = 0

      const notify = () => {
        snapshot = Array.from(tools.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
        for (const listener of Array.from(listeners)) {
          try {
            listener()
          } catch (error) {
            console.error('[wioaa-toolbox] panel listener failed', error)
          }
        }
      }

      const unmountStandalone = (entry) => {
        if (!entry.standaloneDispose) return
        const dispose = entry.standaloneDispose
        entry.standaloneDispose = null
        dispose()
      }

      const sync = (entry) => {
        if (!tools.has(entry.id)) return
        try {
          if (hubs.size > 0) {
            unmountStandalone(entry)
          } else if (!entry.standaloneDispose) {
            const dispose = entry.mountStandalone()
            entry.standaloneDispose = typeof dispose === 'function' ? dispose : () => {}
          }
        } catch (error) {
          console.error('[wioaa-toolbox] panel registration failed', entry.id, error)
        }
      }

      const created = {
        version: 1,
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        getSnapshot() {
          return snapshot
        },
        hasHub() {
          return hubs.size > 0
        },
        registerTool(entry) {
          if (!entry || typeof entry.id !== 'string' || typeof entry.render !== 'function' || typeof entry.mountStandalone !== 'function') {
            throw new TypeError('Invalid tool panel entry')
          }
          if (tools.has(entry.id)) throw new Error('Duplicate tool panel: ' + entry.id)
          const registered = { ...entry, registrationId: ++registrations, standaloneDispose: null }
          tools.set(entry.id, registered)
          sync(registered)
          notify()
          let active = true
          return () => {
            if (!active) return
            active = false
            if (tools.get(entry.id) === registered) tools.delete(entry.id)
            try {
              unmountStandalone(registered)
            } catch (error) {
              console.error('[wioaa-toolbox] standalone cleanup failed', entry.id, error)
            } finally {
              notify()
            }
          }
        },
        registerHub(id) {
          if (typeof id !== 'string' || id === '') throw new TypeError('Hub id is required')
          if (hubs.has(id)) throw new Error('Duplicate tool hub: ' + id)
          hubs.add(id)
          for (const entry of tools.values()) sync(entry)
          notify()
          let active = true
          return () => {
            if (!active) return
            active = false
            hubs.delete(id)
            if (hubs.size === 0) {
              for (const entry of tools.values()) sync(entry)
            }
            notify()
          }
        },
      }
      Object.defineProperty(globalThis, TOOLBOX_REGISTRY_KEY, { value: created, configurable: true, enumerable: false, writable: false })
      return created
    }

    const MESSAGES = {
      zh: {
        'nav.label': '配置工坊',
        'page.eyebrow': '原生配置管理',
        'page.title': '配置工坊',
        'page.lede': '在设置里管理 DSH 原生配置：为已知功能提供清晰表单，也为愿意探索的用户提供可选的实验性、进阶选项。更改由原生配置服务校验并应用。',
        'card.title': '智能体团队',
        'card.badge': '原生插件',
        'card.description': '设置之后新建根对话的默认行为。已有对话保留各自的选择。',
        'toggle.label': '默认启用智能体团队',
        'toggle.description': '新建根对话时自动开启团队协作；开启并保存后，也会为尚无团队选择的空白根对话补上默认值，避免复用旧空白对话时漏开。',
        'number.label': '任务板最大任务数',
        'number.description': '限制一条根对话的任务板上最多保留多少个未删除任务，包括待处理、进行中与已完成的任务；不是同时运行的成员数上限。',
        'number.hint': '原生默认值为 256，最小值为 1。',
        'number.invalid': '请输入大于 0 的整数（最大 9007199254740991）。',
        'status.loading': '正在读取原生配置…',
        'status.unavailableTitle': '暂时无法读取原生配置',
        'status.unavailableBody': '请确认 DSH 与智能体团队插件已启用，然后重试。',
        'reason.target_unavailable': '原生配置服务或目标配置行当前不可用。',
        'reason.target_missing': '没有找到对应的原生配置行，相关插件可能未启用或版本不匹配。',
        'reason.editor_unavailable': '宿主没有提供原生配置编辑服务。',
        'reason.read_failed': '读取原生配置时发生错误。',
        'reason.unavailable': '当前无法读取原生配置。',
        'sync.clean': '与原生配置一致',
        'sync.dirty': '有未保存的修改',
        'action.save': '保存更改',
        'action.saving': '正在保存…',
        'action.reset': '还原',
        'action.retry': '重新读取',
        'error.loadPrefix': '读取失败：',
        'error.savePrefix': '保存失败：',
        'error.network': '无法连接到 DSH 宿主，请确认应用仍在运行。',
        'error.unknown': '发生未知错误。',
        'notice.saved': '已保存并应用到原生配置。之后新建的根对话将使用新默认值；已有对话保留现有设置，明确选择不会被覆盖。',
        'scope.title': '作用范围',
        'scope.target': '原生目标',
        'scope.point1': '已知设置仅开放「默认启用」与「任务板最大任务数」；实验区仅开放本页明确列出的低层字段，不读取或展示其他插件配置。',
        'scope.point2': '已知设置会热应用到原生插件；实验选项各自独立保存并按其原生规则生效，部分选项会重新加载对应运行时或释放已保留的状态。',
        'scope.point3': '保存前会再次校验取值；只有宿主确认写入并重新读取成功后才显示成功状态，原生拒绝时保留你的草稿。',
        'scope.point4': 'DSH 可能复用或恢复尚未发言的空白对话。开启默认值并保存后，工坊会为当前及之后恢复的、没有已保存团队选择且尚未开始任何轮次的根对话补写原生团队模式。关闭默认值只停止自动开启；已经开启的空白对话保留原模式，可手动关闭。',
        'exp.eyebrow': '可选 · 高阶',
        'exp.title': '实验与进阶选项',
        'exp.description': '这些原生配置没有出现在常规设置界面里，可能随 DSH 版本变化。每个卡片独立读取、保存和还原；不点击保存就不会改动。',
        'exp.disclaimer': '实验选项可能改变程序执行方式、索引开销、搜索请求内容或资源占用。请先阅读卡片说明再启用。',
        'exp.officialNote': 'Plugin Manager 里已有的官方实验性插件开关不会在这里重复。',
        'exp.badge.experimental': '实验性',
        'exp.badge.advanced': '进阶',
        'exp.badge.highRisk': '高风险',
        'exp.save': '保存此项',
        'exp.saving': '正在保存此项…',
        'exp.reset': '还原此项',
        'exp.notice.history-search': '已保存到原生配置。后续检索将按所选方式初始化索引；首次建立索引可能需要等待。',
        'exp.notice.node-runtime': '已保存到原生配置。原生运行时将重新加载，当前保留的程序状态会被释放；后续程序调用按所选模式执行。',
        'exp.notice.web-search': '已保存到原生配置。之后发起的 DeepSeek Search API 调用将使用新的请求参数。',
        'exp.history-search.title': '会话全文检索索引',
        'exp.history-search.description': '让原生会话搜索匹配对话正文，而不仅是标题与工作区名称。',
        'exp.history-search.label': '索引启动方式',
        'exp.history-search.hint': '底层使用原生 SQLite 全文检索；DSH 初始配置使用 :memory: 内存索引，本页不改动原生存储路径。初始化可能增加加载耗时与内存占用，超大历史首次建索引可能造成短暂卡顿。',
        'exp.history-search.option.never': '保持关闭（不建立索引）',
        'exp.history-search.option.first-search': '首次搜索时初始化',
        'exp.history-search.option.startup': '应用启动时初始化',
        'exp.node-runtime.title': 'Node 程序执行模式',
        'exp.node-runtime.description': '控制程序化工具调用（PTC）在 Node 运行时中如何执行与保留状态。',
        'exp.node-runtime.label': '执行模式',
        'exp.node-runtime.option.persistent-in-memory': '常驻内存 REPL（原生默认）',
        'exp.node-runtime.option.vm-script': 'VM Script（独立 VM 上下文）',
        'exp.node-runtime.option.per-call': '每次调用独立执行',
        'exp.node-runtime.hint.persistent-in-memory': '为每个执行者保留 REPL，后续调用可延续之前的程序上下文。',
        'exp.node-runtime.hint.vm-script': '在独立的 VM 上下文中运行脚本；保存此项时采用原生默认的非持久脚本设置，不保留脚本进程。Node API 限制项保持原值。',
        'exp.node-runtime.hint.per-call': '每次调用使用全新的函数体，不保留之前的程序状态；会同时关闭不兼容的 Node API 限制项。',
        'exp.node-runtime.note': '切换会重新加载原生运行时，并释放当前保留的程序状态。工坊会同步配套字段以避免无效组合；这些模式不是额外的安全隔离边界。',
        'exp.web-search.title': 'DeepSeek Search API 调优',
        'exp.web-search.description': '调整原生 DeepSeek Search API 客户端的返回数量，以及随搜索发送的上下文。不会修改端点或凭据。',
        'exp.web-search.count.label': '每次搜索的结果上限',
        'exp.web-search.count.description': '该客户端单次搜索向 API 请求的最大结果数。',
        'exp.web-search.count.hint': '原生默认值为 10，可设为 1–50。若某次调用要求更少的结果，则以较小的数量为准。增大上限可能带来更大的响应体、更多上下文占用和更长等待。',
        'exp.web-search.count.invalid': '请输入 1 到 50 之间的整数。',
        'exp.web-search.original.label': '随搜索发送原始问题',
        'exp.web-search.original.description': '允许 Search API 接收触发本次搜索的用户问题（最多 128 个字符，字段 ori_question），用于理解检索意图。',
        'exp.web-search.original.hint': '关闭后只发送检索查询，可减少随搜索请求传输的对话内容；可能影响依赖原始问题的检索效果。',
      },
      en: {
        'nav.label': 'Config Workbench',
        'page.eyebrow': 'Native configuration',
        'page.title': 'Config Workbench',
        'page.lede': 'Manage native DSH configuration from Settings. Known features get a clear form, and curious users can opt into experimental, advanced controls. The native configuration service validates and applies every change.',
        'card.title': 'Agent Teams',
        'card.badge': 'Native plugin',
        'card.description': 'Set defaults for new root conversations. Existing conversations keep their own choices.',
        'toggle.label': 'Enable Agent Teams by default',
        'toggle.description': 'Start new root conversations with team collaboration already enabled. Saving while this is on also fills in the default for reusable blank root conversations that have no saved team choice, so reusing an older blank chat does not leave it off.',
        'number.label': 'Maximum tasks on the board',
        'number.description': 'Limit how many non-deleted tasks one root conversation\'s task board can retain, including pending, in-progress, and completed tasks. This is not a cap on concurrently running members.',
        'number.hint': 'The native default is 256 and the minimum is 1.',
        'number.invalid': 'Enter a whole number greater than 0 (maximum 9007199254740991).',
        'status.loading': 'Reading native configuration…',
        'status.unavailableTitle': 'Native configuration is unavailable',
        'status.unavailableBody': 'Make sure DSH and the Agent Teams plugin are enabled, then try again.',
        'reason.target_unavailable': 'The native configuration service or configuration row is unavailable.',
        'reason.target_missing': 'The matching native configuration row was not found. Its plugin may be disabled or from another version.',
        'reason.editor_unavailable': 'The host did not provide its configuration editor service.',
        'reason.read_failed': 'The native configuration could not be read.',
        'reason.unavailable': 'Native configuration is not available right now.',
        'sync.clean': 'Matches native configuration',
        'sync.dirty': 'Unsaved changes',
        'action.save': 'Save changes',
        'action.saving': 'Saving…',
        'action.reset': 'Reset',
        'action.retry': 'Try again',
        'error.loadPrefix': 'Could not load: ',
        'error.savePrefix': 'Could not save: ',
        'error.network': 'Could not reach the DSH host. Check that the app is still running.',
        'error.unknown': 'An unknown error occurred.',
        'notice.saved': 'Saved and applied to the native configuration. New root conversations will use these defaults; existing conversations keep their current settings and explicit choices are not overwritten.',
        'scope.title': 'Scope and activation',
        'scope.target': 'Native target',
        'scope.point1': 'Known settings expose only Enable by default and Maximum tasks on the board. The experimental area exposes only the low-level fields listed on this page. Other plugin configuration is never read or shown.',
        'scope.point2': 'Known settings hot-apply to their native plugin. Experimental options save independently and follow their native rules; some reload the relevant runtime or release retained state.',
        'scope.point3': 'Values are checked again before saving. Success appears only after the host confirms the write and rereads it; a native rejection keeps your draft.',
        'scope.point4': 'DSH may reuse or restore a blank conversation that has not started a turn. When you save with the default on, the workbench also writes native team mode for current and later-restored root conversations that have no saved team choice and have not started any turn. Turning the default off only stops automatic activation; blank conversations already enabled keep their mode and can be switched off manually.',
        'exp.eyebrow': 'Optional · Advanced',
        'exp.title': 'Experimental and advanced options',
        'exp.description': 'These native settings are not exposed in the regular Settings UI and may change between DSH versions. Each card reads, saves, and resets independently. Nothing changes until you save that card.',
        'exp.disclaimer': 'Experimental options can change how programs run, indexing overhead, what search requests contain, or resource use. Read the card notes before opting in.',
        'exp.officialNote': 'Official experimental plugin switches already provided by Plugin Manager are not duplicated here.',
        'exp.badge.experimental': 'Experimental',
        'exp.badge.advanced': 'Advanced',
        'exp.badge.highRisk': 'High risk',
        'exp.save': 'Save this option',
        'exp.saving': 'Saving this option…',
        'exp.reset': 'Reset this option',
        'exp.notice.history-search': 'Saved to native configuration. Later searches use the selected indexing mode; the first index build may take a moment.',
        'exp.notice.node-runtime': 'Saved to native configuration. The native runtime reloads, retained program state is released, and later program calls use the selected mode.',
        'exp.notice.web-search': 'Saved to native configuration. Subsequent DeepSeek Search API calls will use the new request parameters.',
        'exp.history-search.title': 'Full-text session search index',
        'exp.history-search.description': 'Let native session search match conversation content, not only titles and workspace names.',
        'exp.history-search.label': 'Index startup mode',
        'exp.history-search.hint': 'Uses native SQLite full-text search. The initial DSH configuration uses an in-memory (:memory:) index, and this page never changes the native storage path. Initialization adds load time and memory use; building an index over a very large history can briefly block.',
        'exp.history-search.option.never': 'Keep disabled (no index)',
        'exp.history-search.option.first-search': 'Open on first search',
        'exp.history-search.option.startup': 'Open at application startup',
        'exp.node-runtime.title': 'Node program execution mode',
        'exp.node-runtime.description': 'Control how programmatic tool calls (PTC) execute and retain state in the Node runtime.',
        'exp.node-runtime.label': 'Execution mode',
        'exp.node-runtime.option.persistent-in-memory': 'Persistent in-memory REPL (native default)',
        'exp.node-runtime.option.vm-script': 'VM Script (separate VM context)',
        'exp.node-runtime.option.per-call': 'Independent execution per call',
        'exp.node-runtime.hint.persistent-in-memory': 'Retains a REPL per owner so later calls can continue with earlier program context.',
        'exp.node-runtime.hint.vm-script': 'Runs scripts in separate VM contexts. Saving this option uses the native non-persistent script setting, so no script process is retained; the Node API restriction stays as it is.',
        'exp.node-runtime.hint.per-call': 'Uses fresh function bodies each call with no retained program state; also turns off the incompatible Node API restriction.',
        'exp.node-runtime.note': 'Switching reloads the native runtime and releases retained program state. The workbench synchronizes companion fields to avoid invalid combinations. These modes are not an extra security isolation boundary.',
        'exp.web-search.title': 'DeepSeek Search API tuning',
        'exp.web-search.description': 'Tune how many results the native DeepSeek Search API client requests and what context it includes. Endpoints and credentials are not changed.',
        'exp.web-search.count.label': 'Maximum results per search',
        'exp.web-search.count.description': 'The largest number of results this client requests from the API for one search.',
        'exp.web-search.count.hint': 'The native default is 10; the range is 1–50. If an individual call requests fewer results, that smaller bound wins. A higher limit can mean larger response bodies, more context use, and longer waits.',
        'exp.web-search.count.invalid': 'Enter a whole number from 1 through 50.',
        'exp.web-search.original.label': 'Send the original question with a search',
        'exp.web-search.original.description': 'Lets Search API receive the user question that triggered this search (up to 128 characters, field ori_question) to understand search intent.',
        'exp.web-search.original.hint': 'When off, only the search query is sent, reducing conversation content in the request. Search quality may change when the original question is omitted.',
      },
    };

    function translator(locale) {
      const messages = MESSAGES[locale] || MESSAGES.en;
      return key => (Object.hasOwn(messages, key) ? messages[key] : (MESSAGES.en[key] || key));
    }

    const STYLES = [
      '.dsh-config-workbench{box-sizing:border-box;width:100%;max-width:760px;padding:4px 0 40px;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;line-height:22px;text-align:left;-webkit-font-smoothing:antialiased}',
      '.dsh-cw-root *,.dsh-cw-root *::before,.dsh-cw-root *::after{box-sizing:border-box}',
      '.dsh-cw-header{margin:0 0 24px}',
      '.dsh-cw-eyebrow{margin:0 0 8px;color:var(--dsw-alias-brand-primary);font-size:12px;font-weight:600;line-height:18px;letter-spacing:.07em;text-transform:uppercase}',
      '.dsh-cw-title{margin:0 0 8px;color:var(--dsw-alias-label-primary);font-size:24px;font-weight:600;line-height:32px;letter-spacing:-.015em}',
      '.dsh-cw-lede{max-width:640px;margin:0;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:22px}',
      '.dsh-cw-card{overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-panel,16px);background:var(--dsw-alias-bg-base)}',
      '.dsh-cw-card-head{display:flex;align-items:flex-start;gap:12px;padding:20px 22px 18px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-cw-mark{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:10px;color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 11%,transparent)}',
      '.dsh-cw-card-heading{flex:1;min-width:0}',
      '.dsh-cw-card-title-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
      '.dsh-cw-card-title{margin:0;color:var(--dsw-alias-label-primary);font-size:16px;font-weight:600;line-height:24px}',
      '.dsh-cw-badge{display:inline-flex;align-items:center;height:20px;padding:0 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);font-size:11px;font-weight:500;line-height:16px;white-space:nowrap}',
      '.dsh-cw-card-desc{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-cw-loading{display:flex;align-items:center;gap:10px;padding:28px 22px;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:22px}',
      '.dsh-cw-spinner{flex:none;width:16px;height:16px;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;animation:dsh-cw-spin .8s linear infinite}',
      '@keyframes dsh-cw-spin{to{transform:rotate(360deg)}}',
      '.dsh-cw-state{display:flex;align-items:flex-start;gap:12px;padding:22px}',
      '.dsh-cw-state-icon{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:10px;color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent)}',
      '.dsh-cw-state-copy{flex:1;min-width:0}',
      '.dsh-cw-state-title{margin:0;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:600;line-height:22px}',
      '.dsh-cw-state-body{margin:3px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-cw-state-action{margin:12px 0 0}',
      '.dsh-cw-fields{padding:0 22px}',
      '.dsh-cw-field{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:18px 0}',
      '.dsh-cw-field + .dsh-cw-field{border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-cw-field-copy{flex:1;min-width:0}',
      '.dsh-cw-field-label{display:block;margin:0;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:22px}',
      '.dsh-cw-field-desc{margin:3px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-cw-field-hint{display:block;margin:5px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.dsh-cw-field-hint.is-invalid{color:var(--dsw-alias-state-error-primary)}',
      '.dsh-cw-number{flex:none;width:152px;height:36px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,10px);outline:none;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font:inherit;font-size:14px;font-variant-numeric:tabular-nums;line-height:34px;text-align:right;transition:border-color .15s ease,box-shadow .15s ease}',
      '.dsh-cw-number:hover:not(:disabled){border-color:var(--dsw-alias-state-idle-primary)}',
      '.dsh-cw-number:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent)}',
      '.dsh-cw-number.is-invalid{border-color:var(--dsw-alias-state-error-primary)}',
      '.dsh-cw-number:disabled{opacity:.6;cursor:default}',
      '.dsh-cw-switch{position:relative;flex:none;width:42px;height:24px;margin:0;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-1);cursor:pointer;transition:background-color .16s ease,border-color .16s ease}',
      '.dsh-cw-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.dsh-cw-switch:disabled{opacity:.6;cursor:default}',
      '.dsh-cw-switch.is-on{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary)}',
      '.dsh-cw-knob{position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .16s ease,background-color .16s ease}',
      '.dsh-cw-switch.is-on .dsh-cw-knob{transform:translateX(18px);background:var(--dsw-alias-label-on-color)}',
      '.dsh-cw-card-foot,.dsh-cw-exp-card-foot{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;padding:14px 22px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}',
      '.dsh-cw-sync{display:inline-flex;align-items:center;gap:7px;margin-right:auto;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:nowrap}',
      '.dsh-cw-sync-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary)}',
      '.dsh-cw-sync.is-dirty .dsh-cw-sync-dot{background:var(--dsw-alias-state-warn-primary)}',
      '.dsh-cw-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;margin:0;padding:0 14px;border:1px solid transparent;border-radius:var(--dsw-radius-md,10px);font:inherit;font-size:13px;font-weight:500;line-height:18px;white-space:nowrap;cursor:pointer;transition:background-color .15s ease,border-color .15s ease,color .15s ease,opacity .15s ease}',
      '.dsh-cw-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.dsh-cw-button:disabled{opacity:.45;cursor:default}',
      '.dsh-cw-button.is-primary{color:var(--dsw-alias-label-on-color);background:var(--dsw-alias-button-info-fill)}',
      '.dsh-cw-button.is-primary:hover:not(:disabled){background:var(--dsw-alias-button-info-hover)}',
      '.dsh-cw-button.is-ghost{color:var(--dsw-alias-label-secondary);background:transparent}',
      '.dsh-cw-button.is-ghost:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay)}',
      '.dsh-cw-button.is-outline{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2);background:transparent}',
      '.dsh-cw-button.is-outline:hover:not(:disabled){background:var(--dsw-alias-bg-overlay)}',
      '.dsh-cw-notice{display:flex;align-items:flex-start;gap:9px;margin-top:14px;padding:11px 14px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 24%,transparent);border-radius:var(--dsw-radius-md,12px);color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 9%,transparent);font-size:13px;line-height:20px}',
      '.dsh-cw-notice.is-error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 24%,transparent);color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent)}',
      '.dsh-cw-notice-icon{flex:none;margin-top:2px}',
      '.dsh-cw-scope{margin-top:24px;padding:0 2px}',
      '.dsh-cw-scope-title{display:flex;align-items:center;gap:8px;margin:0 0 10px;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:600;line-height:20px}',
      '.dsh-cw-scope-title svg{color:var(--dsw-alias-label-secondary)}',
      '.dsh-cw-scope-list{display:grid;gap:6px;margin:0;padding:0;list-style:none}',
      '.dsh-cw-scope-item{position:relative;margin:0;padding:0 0 0 14px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-cw-scope-item::before{content:"";position:absolute;top:8px;left:1px;width:4px;height:4px;border-radius:50%;background:var(--dsw-alias-label-secondary);opacity:.6}',
      '.dsh-cw-target{display:flex;align-items:center;gap:8px;margin:14px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.dsh-cw-code{display:inline-flex;align-items:center;height:20px;padding:0 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;line-height:18px}',
      '.dsh-cw-experimental{margin-top:30px}',
      '.dsh-cw-exp-head{display:flex;align-items:flex-start;gap:12px;margin:0 2px 14px}',
      '.dsh-cw-exp-mark{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:10px;color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 11%,transparent)}',
      '.dsh-cw-exp-heading{flex:1;min-width:0}',
      '.dsh-cw-exp-title-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
      '.dsh-cw-exp-title{margin:0;color:var(--dsw-alias-label-primary);font-size:17px;font-weight:600;line-height:24px}',
      '.dsh-cw-exp-desc{margin:5px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-cw-badge.is-experimental{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 30%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 8%,var(--dsw-alias-bg-base))}',
      '.dsh-cw-badge.is-danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 30%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,var(--dsw-alias-bg-base))}',
      '.dsh-cw-exp-note{display:flex;align-items:flex-start;gap:9px;margin:0 0 14px;padding:11px 13px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 24%,var(--dsw-alias-border-l1));border-radius:var(--dsw-radius-md,12px);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 6%,var(--dsw-alias-bg-base));font-size:13px;line-height:20px}',
      '.dsh-cw-exp-note-icon{flex:none;margin-top:2px;color:var(--dsw-alias-state-warn-primary)}',
      '.dsh-cw-exp-note p{margin:0}',
      '.dsh-cw-exp-note small{display:block;margin-top:5px;font-size:12px;line-height:18px}',
      '.dsh-cw-exp-list{display:grid;gap:14px}',
      '.dsh-cw-exp-card{overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md,14px);background:var(--dsw-alias-bg-base)}',
      '.dsh-cw-exp-card-head{padding:17px 22px 15px}',
      '.dsh-cw-exp-card-title-row{display:flex;align-items:center;flex-wrap:wrap;gap:7px}',
      '.dsh-cw-exp-card-title{margin:0;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:600;line-height:22px}',
      '.dsh-cw-exp-card-desc{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-cw-exp-body{padding:0 22px}',
      '.dsh-cw-exp-body .dsh-cw-field{padding:16px 0}',
      '.dsh-cw-exp-card-foot{padding:13px 22px}',
      '.dsh-cw-exp-feedback{padding:14px 22px 18px;background:var(--dsw-alias-bg-layer-1)}',
      '.dsh-cw-exp-feedback .dsh-cw-notice{margin-top:0}',
      '.dsh-cw-select-wrap{position:relative;flex:none;width:266px;max-width:100%}',
      '.dsh-cw-select{display:block;width:100%;height:36px;margin:0;padding:0 34px 0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,10px);outline:none;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font:inherit;font-size:13px;line-height:34px;text-overflow:ellipsis;cursor:pointer;appearance:none;-webkit-appearance:none;transition:border-color .15s ease,box-shadow .15s ease}',
      '.dsh-cw-select option{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}',
      '.dsh-cw-select:hover:not(:disabled){border-color:var(--dsw-alias-state-idle-primary)}',
      '.dsh-cw-select:focus-visible{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent)}',
      '.dsh-cw-select:disabled{opacity:.6;cursor:default}',
      '.dsh-cw-select-chevron{position:absolute;top:50%;right:10px;display:grid;place-items:center;color:var(--dsw-alias-label-secondary);pointer-events:none;transform:translateY(-50%)}',
      '.dsh-cw-exp-body .dsh-cw-count{width:112px}',
      '.dsh-cw-exp-caution{display:flex;align-items:flex-start;gap:8px;margin:-2px 0 16px;padding:10px 11px;border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent);font-size:12px;line-height:18px}',
      '.dsh-cw-exp-caution svg{flex:none;margin-top:1px;color:var(--dsw-alias-state-error-primary)}',
      '.dsh-cw-field.is-stacked{display:block}',
      '.dsh-cw-field.is-stacked .dsh-cw-field-desc{max-width:600px}',
      '.dsh-cw-field.is-stacked .dsh-cw-field-hint{max-width:680px}',
      '.dsh-cw-exp-note + .dsh-cw-exp-note{margin-top:10px}',
      '.dsh-cw-exp-unavailable{padding:18px 22px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '@media (max-width:560px){.dsh-config-workbench{padding-bottom:24px}.dsh-cw-header{margin-bottom:18px}.dsh-cw-title{font-size:22px;line-height:30px}.dsh-cw-card-head{padding:16px}.dsh-cw-fields{padding:0 16px}.dsh-cw-field{gap:14px}.dsh-cw-number{width:124px}.dsh-cw-card-foot{padding:12px 16px}.dsh-cw-state{padding:18px 16px}.dsh-cw-loading{padding:24px 16px}.dsh-cw-experimental{margin-top:24px}.dsh-cw-exp-heading{margin-top:-2px}.dsh-cw-exp-card-head{padding:15px 16px 13px}.dsh-cw-exp-body{padding:0 16px}.dsh-cw-exp-body .dsh-cw-field.is-choice{flex-wrap:wrap;gap:10px}.dsh-cw-exp-body .dsh-cw-select-wrap{width:100%}.dsh-cw-exp-card-foot{padding:12px 16px}.dsh-cw-exp-feedback{padding:12px 16px 14px}.dsh-cw-exp-unavailable{padding:16px}}',
      '@media (prefers-reduced-motion:reduce){.dsh-cw-root *{transition:none!important}.dsh-cw-spinner{animation:none}}',
    ].join('');

    function parseMaxTasks(value) {
      const text = typeof value === 'string' ? value.trim() : String(value ?? '');
      if (!/^[0-9]+$/.test(text)) return null;
      const parsed = Number(text);
      return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
    }

    function draftFromState(state) {
      const known = state && typeof state === 'object' ? state.known : null;
      if (known && known.available === true && known.values) {
        return {
          defaultEnabled: known.values.defaultEnabled === true,
          maxTasks: String(known.values.maxTasks),
        };
      }
      return { defaultEnabled: false, maxTasks: String(DEFAULT_MAX_TASKS) };
    }

    function validateDraft(draft) {
      const maxTasks = parseMaxTasks(draft.maxTasks);
      if (typeof draft.defaultEnabled !== 'boolean' || maxTasks === null) {
        return { ok: false, maxTasks };
      }
      return { ok: true, maxTasks, values: { defaultEnabled: draft.defaultEnabled, maxTasks } };
    }

    function experimentalItem(state, key) {
      const items = state && state.experimental && Array.isArray(state.experimental.items) ? state.experimental.items : [];
      return items.find(item => item && item.key === key) || null;
    }

    function experimentalDraft(item, key) {
      const values = item && item.available === true && item.values ? item.values : {};
      if (key === 'history-search') {
        return { openAt: HISTORY_OPEN_MODES.includes(values.openAt) ? values.openAt : 'never' };
      }
      if (key === 'node-runtime') {
        return { executionMode: NODE_MODES.includes(values.executionMode) ? values.executionMode : 'persistent-in-memory' };
      }
      if (key === 'web-search') {
        return {
          count: String(Number.isSafeInteger(values.count) && values.count >= 1 && values.count <= 50 ? values.count : 10),
          sendOriginalQuestion: values.sendOriginalQuestion !== false,
        };
      }
      return {};
    }

    function validateExperimentalDraft(key, draft) {
      if (!draft || typeof draft !== 'object') return { ok: false };
      if (key === 'history-search') {
        return HISTORY_OPEN_MODES.includes(draft.openAt)
          ? { ok: true, values: { openAt: draft.openAt } }
          : { ok: false };
      }
      if (key === 'node-runtime') {
        return NODE_MODES.includes(draft.executionMode)
          ? { ok: true, values: { executionMode: draft.executionMode } }
          : { ok: false };
      }
      if (key === 'web-search') {
        const text = typeof draft.count === 'string' ? draft.count.trim() : String(draft.count ?? '');
        const count = /^[0-9]+$/.test(text) ? Number(text) : Number.NaN;
        if (!Number.isSafeInteger(count) || count < 1 || count > 50 || typeof draft.sendOriginalQuestion !== 'boolean') {
          return { ok: false, count };
        }
        return { ok: true, count, values: { count, sendOriginalQuestion: draft.sendOriginalQuestion } };
      }
      return { ok: false };
    }

    function experimentalDirty(item, checked) {
      if (!item || item.available !== true || !item.values) return false;
      if (!checked.ok) return true;
      return Object.keys(checked.values).some(key => item.values[key] !== checked.values[key]);
    }

    function isPlainObject(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    function isSanitizedValues(key, values) {
      if (!isPlainObject(values)) return false;
      if (key === 'history-search') return HISTORY_OPEN_MODES.includes(values.openAt);
      if (key === 'node-runtime') return NODE_MODES.includes(values.executionMode);
      if (key === 'web-search') {
        return Number.isSafeInteger(values.count) && values.count >= 1 && values.count <= 50 && typeof values.sendOriginalQuestion === 'boolean';
      }
      return false;
    }

    function isStateGroup(group, validValues) {
      if (!isPlainObject(group) || typeof group.available !== 'boolean') return false;
      if (group.available) return isPlainObject(group.values) && validValues(group.values);
      return group.values === null && typeof group.reason === 'string';
    }

    function isPublicState(state) {
      if (!isPlainObject(state) || state.schemaVersion !== 2) return false;
      const knownValues = values => typeof values.defaultEnabled === 'boolean'
        && Number.isSafeInteger(values.maxTasks) && values.maxTasks >= 1;
      if (!isStateGroup(state.known, knownValues) || !isPlainObject(state.experimental)) return false;
      const items = state.experimental.items;
      if (!Array.isArray(items) || items.length !== EXPERIMENTAL_KEYS.length) return false;
      return EXPERIMENTAL_KEYS.every(key => {
        const matches = items.filter(item => isPlainObject(item) && item.key === key);
        return matches.length === 1 && isStateGroup(matches[0], values => isSanitizedValues(key, values));
      });
    }

    function isConfirmedItem(item, key) {
      return isPlainObject(item) && item.key === key && item.available === true && isSanitizedValues(key, item.values);
    }

    function parseEnvelope(payload, status) {
      const error = payload && payload.ok === false && payload.error;
      if (!payload || typeof payload !== 'object' || typeof payload.ok !== 'boolean') {
        const failure = new Error(`Unexpected response (HTTP ${status}).`);
        failure.code = 'invalid_response';
        throw failure;
      }
      if (payload.ok !== true) {
        const failure = new Error(error && typeof error.message === 'string' ? error.message : `Request failed (HTTP ${status}).`);
        failure.code = error && typeof error.code === 'string' ? error.code : 'request_failed';
        throw failure;
      }
      return payload.value;
    }

    async function request(path, options) {
      let response;
      try {
        response = await fetch(`${API_BASE}${path}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          ...options,
          headers: { accept: 'application/json', ...(options && options.headers ? options.headers : {}) },
        });
      } catch (cause) {
        if (cause && cause.name === 'AbortError') throw cause;
        const failure = new Error('network_error');
        failure.code = 'network_error';
        throw failure;
      }
      let payload = null;
      try {
        payload = await response.json();
      } catch {}
      const value = parseEnvelope(payload, response.status);
      if (!response.ok) {
        const failure = new Error(`Request failed (HTTP ${response.status}).`);
        failure.code = 'request_failed';
        throw failure;
      }
      return value;
    }

    async function fetchState(signal) {
      const state = await request('/state', { method: 'GET', signal });
      if (!isPublicState(state)) {
        const failure = new Error('Unexpected state response.');
        failure.code = 'invalid_response';
        throw failure;
      }
      return state;
    }

    async function saveSettings(values, signal) {
      const result = await request('/update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ values }),
        signal,
      });
      if (!result || typeof result !== 'object' || !isPublicState(result.state) || result.state.known.available !== true) {
        const failure = new Error('Unexpected save response.');
        failure.code = 'invalid_response';
        throw failure;
      }
      return result.state;
    }

    async function saveExperimentalSettings(key, values, signal) {
      if (!EXPERIMENTAL_KEYS.includes(key)) {
        const failure = new Error('Unknown experimental setting.');
        failure.code = 'invalid_response';
        throw failure;
      }
      const result = await request('/experimental/update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, values }),
        signal,
      });
      const item = result && typeof result === 'object' ? result.item : null;
      if (!isConfirmedItem(item, key)) {
        const failure = new Error('Unexpected experimental save response.');
        failure.code = 'invalid_response';
        throw failure;
      }
      return item;
    }

    function errorMessage(error, t) {
      if (error && error.code === 'network_error') return t('error.network');
      if (error && typeof error.message === 'string' && error.message) return error.message;
      if (typeof error === 'string' && error) return error;
      return t('error.unknown');
    }

    function Icon({ name, size = 18, strokeWidth = 1.8 }) {
      const common = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      };
      if (name === 'sliders') {
        return h('svg', common,
          h('path', { d: 'M4 7h7.2M15.8 7H20M4 17h3.2M11.8 17H20' }),
          h('circle', { cx: 13.5, cy: 7, r: 2.3 }),
          h('circle', { cx: 9.5, cy: 17, r: 2.3 }),
        );
      }
      if (name === 'team') {
        return h('svg', common,
          h('circle', { cx: 9, cy: 8, r: 3.2 }),
          h('path', { d: 'M3 20v-1.2A4.8 4.8 0 0 1 7.8 14h2.4a4.8 4.8 0 0 1 4.8 4.8V20' }),
          h('path', { d: 'M15.5 5.2a3.2 3.2 0 0 1 0 5.6M17 14.3a4.8 4.8 0 0 1 4 4.5V20' }),
        );
      }
      if (name === 'chevron') {
        return h('svg', common, h('path', { d: 'm7 9.5 5 5 5-5' }));
      }
      if (name === 'save') {
        return h('svg', common, h('path', { d: 'm5 12.5 4.4 4.4L19 6.8' }));
      }
      if (name === 'info') {
        return h('svg', common,
          h('circle', { cx: 12, cy: 12, r: 9 }),
          h('path', { d: 'M12 11v5.5M12 7.6v.1' }),
        );
      }
      if (name === 'alert') {
        return h('svg', common,
          h('path', { d: 'M10.3 4.2 2.9 17a2 2 0 0 0 1.8 3h14.6a2 2 0 0 0 1.8-3L13.7 4.2a2 2 0 0 0-3.4 0Z' }),
          h('path', { d: 'M12 9v4.2M12 16.5v.2' }),
        );
      }
      return null;
    }

    function ConfigWorkbenchPanel(props) {
      const ctx = props.ctx;
      const locale = ctx && ctx.locale && typeof ctx.locale.getLocale === 'function' ? ctx.locale.getLocale() : 'zh';
      const dictionary = MESSAGES[locale] ? locale : 'en';
      const t = props.t || translator(dictionary);
      const [state, setState] = React.useState(null);
      const [draft, setDraft] = React.useState(() => draftFromState(null));
      const [loading, setLoading] = React.useState(true);
      const [loadError, setLoadError] = React.useState(null);
      const [reloadKey, setReloadKey] = React.useState(0);
      const [saving, setSaving] = React.useState(false);
      const [saveError, setSaveError] = React.useState(null);
      const [notice, setNotice] = React.useState(null);

      React.useEffect(() => {
        const controller = new AbortController();
        let active = true;
        setLoading(true);
        setLoadError(null);
        setSaveError(null);
        setNotice(null);
        fetchState(controller.signal).then(nextState => {
          if (!active) return;
          setState(nextState);
          setDraft(draftFromState(nextState));
          setLoading(false);
        }).catch(error => {
          if (!active || (error && error.name === 'AbortError')) return;
          setState(null);
          setLoadError(errorMessage(error, t));
          setLoading(false);
        });
        return () => {
          active = false;
          controller.abort();
        };
      }, [reloadKey]);

      const baseline = state && state.known && state.known.available === true ? state.known.values : null;
      const checked = validateDraft(draft);
      const numberInvalid = checked.maxTasks === null;
      const dirty = baseline !== null && (draft.defaultEnabled !== baseline.defaultEnabled || checked.maxTasks !== baseline.maxTasks);
      const busy = loading || saving;

      function changeEnabled(next) {
        if (saving) return;
        setDraft(current => ({ ...current, defaultEnabled: next }));
        setSaveError(null);
        setNotice(null);
      }

      function changeMaxTasks(next) {
        if (saving) return;
        setDraft(current => ({ ...current, maxTasks: next }));
        setSaveError(null);
        setNotice(null);
      }

      function normalizeMaxTasks() {
        if (checked.maxTasks !== null) {
          setDraft(current => ({ ...current, maxTasks: String(checked.maxTasks) }));
        }
      }

      function resetDraft() {
        if (saving || baseline === null) return;
        setDraft(draftFromState(state));
        setSaveError(null);
        setNotice(null);
      }

      async function submit(event) {
        event.preventDefault();
        if (saving || baseline === null) return;
        const result = validateDraft(draft);
        if (!result.ok) {
          setNotice(null);
          setSaveError(t('number.invalid'));
          return;
        }
        setSaving(true);
        setSaveError(null);
        setNotice(null);
        try {
          const nextState = await saveSettings(result.values);
          setState(current => current ? { ...current, known: nextState.known } : nextState);
          setDraft(draftFromState(nextState));
          setNotice('saved');
        } catch (error) {
          setSaveError(errorMessage(error, t));
        } finally {
          setSaving(false);
        }
      }

      function acceptExperimentalItem(item) {
        setState(current => {
          if (!current || !current.experimental) return current;
          return {
            ...current,
            experimental: {
              ...current.experimental,
              items: current.experimental.items.map(candidate => candidate.key === item.key ? item : candidate),
            },
          };
        });
      }

      const unavailableReason = state && state.known && state.known.available !== true && typeof state.known.reason === 'string' ? state.known.reason : 'unavailable';
      const knownReason = `reason.${unavailableReason}`;
      const unavailableDetail = MESSAGES[dictionary][knownReason] ? t(knownReason) : t('reason.unavailable');

      return h('div', { className: 'dsh-config-workbench dsh-cw-root', 'data-dsh-config-workbench': '' },
        h('header', { className: 'dsh-cw-header' },
          h('p', { className: 'dsh-cw-eyebrow' }, t('page.eyebrow')),
          h('h2', { className: 'dsh-cw-title' }, t('page.title')),
          h('p', { className: 'dsh-cw-lede' }, t('page.lede')),
        ),
        h('section', { className: 'dsh-cw-card', 'aria-labelledby': 'dsh-cw-card-title', 'aria-busy': busy ? 'true' : 'false' },
          h('div', { className: 'dsh-cw-card-head' },
            h('span', { className: 'dsh-cw-mark' }, h(Icon, { name: 'team', size: 20 })),
            h('div', { className: 'dsh-cw-card-heading' },
              h('div', { className: 'dsh-cw-card-title-row' },
                h('h3', { id: 'dsh-cw-card-title', className: 'dsh-cw-card-title' }, t('card.title')),
                h('span', { className: 'dsh-cw-badge' }, t('card.badge')),
              ),
              h('p', { className: 'dsh-cw-card-desc' }, t('card.description')),
            ),
          ),
          loading ? h('div', { className: 'dsh-cw-loading', role: 'status' },
            h('span', { className: 'dsh-cw-spinner', 'aria-hidden': true }),
            h('span', null, t('status.loading')),
          ) : loadError !== null ? h('div', { className: 'dsh-cw-state', role: 'alert' },
            h('span', { className: 'dsh-cw-state-icon' }, h(Icon, { name: 'alert', size: 18 })),
            h('div', { className: 'dsh-cw-state-copy' },
              h('p', { className: 'dsh-cw-state-title' }, t('error.loadPrefix') + loadError),
              h('div', { className: 'dsh-cw-state-action' },
                h('button', { type: 'button', className: 'dsh-cw-button is-outline', onClick: () => setReloadKey(key => key + 1) }, t('action.retry')),
              ),
            ),
          ) : baseline === null ? h('div', { className: 'dsh-cw-state', role: 'status' },
            h('span', { className: 'dsh-cw-state-icon' }, h(Icon, { name: 'alert', size: 18 })),
            h('div', { className: 'dsh-cw-state-copy' },
              h('p', { className: 'dsh-cw-state-title' }, t('status.unavailableTitle')),
              h('p', { className: 'dsh-cw-state-body' }, unavailableDetail),
              h('div', { className: 'dsh-cw-state-action' },
                h('button', { type: 'button', className: 'dsh-cw-button is-outline', onClick: () => setReloadKey(key => key + 1) }, t('action.retry')),
              ),
            ),
          ) : h(React.Fragment, null,
            h('form', { className: 'dsh-cw-form', onSubmit: submit, noValidate: true },
              h('div', { className: 'dsh-cw-fields' },
                h('div', { className: 'dsh-cw-field' },
                  h('div', { className: 'dsh-cw-field-copy' },
                    h('label', { id: 'dsh-cw-toggle-label', className: 'dsh-cw-field-label', htmlFor: 'dsh-cw-default-enabled' }, t('toggle.label')),
                    h('p', { id: 'dsh-cw-toggle-desc', className: 'dsh-cw-field-desc' }, t('toggle.description')),
                  ),
                  React.createElement('button', {
                    id: 'dsh-cw-default-enabled',
                    type: 'button',
                    role: 'switch',
                    className: `dsh-cw-switch${draft.defaultEnabled ? ' is-on' : ''}`,
                    'aria-checked': draft.defaultEnabled,
                    'aria-labelledby': 'dsh-cw-toggle-label',
                    'aria-describedby': 'dsh-cw-toggle-desc',
                    disabled: saving,
                    onClick: () => changeEnabled(!draft.defaultEnabled),
                  }, h('span', { className: 'dsh-cw-knob', 'aria-hidden': true })),
                ),
                h('div', { className: 'dsh-cw-field' },
                  h('div', { className: 'dsh-cw-field-copy' },
                    h('label', { className: 'dsh-cw-field-label', htmlFor: 'dsh-cw-max-tasks' }, t('number.label')),
                    h('p', { id: 'dsh-cw-number-desc', className: 'dsh-cw-field-desc' }, t('number.description')),
                    h('span', { id: 'dsh-cw-number-hint', className: `dsh-cw-field-hint${numberInvalid ? ' is-invalid' : ''}`, role: numberInvalid ? 'alert' : undefined }, numberInvalid ? t('number.invalid') : t('number.hint')),
                  ),
                  h('input', {
                    id: 'dsh-cw-max-tasks',
                    className: `dsh-cw-number${numberInvalid ? ' is-invalid' : ''}`,
                    type: 'text',
                    inputMode: 'numeric',
                    autoComplete: 'off',
                    spellCheck: false,
                    maxLength: 16,
                    value: draft.maxTasks,
                    'aria-invalid': numberInvalid ? 'true' : 'false',
                    'aria-describedby': 'dsh-cw-number-desc dsh-cw-number-hint',
                    disabled: saving,
                    onChange: event => changeMaxTasks(event.target.value),
                    onBlur: normalizeMaxTasks,
                  }),
                ),
              ),
              h('div', { className: 'dsh-cw-card-foot' },
                h('span', { className: `dsh-cw-sync${dirty ? ' is-dirty' : ''}`, 'aria-live': 'polite' },
                  h('span', { className: 'dsh-cw-sync-dot', 'aria-hidden': true }),
                  t(dirty ? 'sync.dirty' : 'sync.clean'),
                ),
                h('button', { type: 'button', className: 'dsh-cw-button is-ghost', disabled: saving || !dirty, onClick: resetDraft }, t('action.reset')),
                h('button', { type: 'submit', className: 'dsh-cw-button is-primary', disabled: saving || !dirty || !checked.ok },
                  h(Icon, { name: 'save', size: 15, strokeWidth: 2 }),
                  saving ? t('action.saving') : t('action.save'),
                ),
              ),
            ),
            notice === 'saved' ? h('div', { className: 'dsh-cw-notice', role: 'status', 'aria-live': 'polite' },
              h('span', { className: 'dsh-cw-notice-icon' }, h(Icon, { name: 'save', size: 16, strokeWidth: 2 })),
              h('span', null, t('notice.saved')),
            ) : null,
            saveError !== null ? h('div', { className: 'dsh-cw-notice is-error', role: 'alert' },
              h('span', { className: 'dsh-cw-notice-icon' }, h(Icon, { name: 'alert', size: 16 })),
              h('span', null, (saveError === t('number.invalid') ? '' : t('error.savePrefix')) + saveError),
            ) : null,
          ),
        ),
        state && state.experimental ? h(ExperimentalSection, { state, t, onSaved: acceptExperimentalItem }) : null,
        h('div', { className: 'dsh-cw-scope' },
          h('h3', { className: 'dsh-cw-scope-title' }, h(Icon, { name: 'info', size: 15 }), t('scope.title')),
          h('ul', { className: 'dsh-cw-scope-list' },
            h('li', { className: 'dsh-cw-scope-item' }, t('scope.point1')),
            h('li', { className: 'dsh-cw-scope-item' }, t('scope.point2')),
            h('li', { className: 'dsh-cw-scope-item' }, t('scope.point3')),
            h('li', { className: 'dsh-cw-scope-item' }, t('scope.point4')),
          ),
          h('p', { className: 'dsh-cw-target' }, t('scope.target'), h('code', { className: 'dsh-cw-code' }, 'agent-team')),
        ),
      );
    }

    function ExperimentalCard({ item, t, onSaved }) {
      const key = item.key;
      const available = item.available === true;
      const [draft, setDraft] = React.useState(() => experimentalDraft(item, key));
      const [saving, setSaving] = React.useState(false);
      const [error, setError] = React.useState(null);
      const [saved, setSaved] = React.useState(false);
      const checked = validateExperimentalDraft(key, draft);
      const dirty = experimentalDirty(item, checked);
      const badge = key === 'history-search' ? 'exp.badge.experimental' : key === 'node-runtime' ? 'exp.badge.highRisk' : 'exp.badge.advanced';
      const badgeClass = key === 'history-search' ? ' is-experimental' : key === 'node-runtime' ? ' is-danger' : '';

      function update(patch) {
        if (saving) return;
        setDraft(current => ({ ...current, ...patch }));
        setError(null);
        setSaved(false);
      }

      function resetDraft() {
        if (saving || !available) return;
        setDraft(experimentalDraft(item, key));
        setError(null);
        setSaved(false);
      }

      async function submit(event) {
        event.preventDefault();
        if (saving || !available) return;
        if (!checked.ok) {
          setSaved(false);
          if (key === 'web-search') setError(t('exp.web-search.count.invalid'));
          return;
        }
        setSaving(true);
        setError(null);
        setSaved(false);
        try {
          const nextItem = await saveExperimentalSettings(key, checked.values);
          setDraft(experimentalDraft(nextItem, key));
          onSaved(nextItem);
          setSaved(true);
        } catch (failure) {
          setError(errorMessage(failure, t));
        } finally {
          setSaving(false);
        }
      }

      let controls = null;
      if (available && key === 'history-search') {
        const id = 'dsh-cw-history-open-at';
        controls = h('div', { className: 'dsh-cw-field is-choice' },
          h('div', { className: 'dsh-cw-field-copy' },
            h('label', { className: 'dsh-cw-field-label', htmlFor: id }, t('exp.history-search.label')),
            h('p', { id: `${id}-desc`, className: 'dsh-cw-field-desc' }, t('exp.history-search.description')),
            h('span', { id: `${id}-hint`, className: 'dsh-cw-field-hint' }, t('exp.history-search.hint')),
          ),
          h('div', { className: 'dsh-cw-select-wrap' },
            h('select', {
              id,
              className: 'dsh-cw-select',
              value: draft.openAt,
              'aria-describedby': `${id}-desc ${id}-hint`,
              disabled: saving,
              onChange: event => update({ openAt: event.target.value }),
            }, HISTORY_OPEN_MODES.map((mode, index) => h('option', { key: mode, value: mode }, t(`exp.history-search.option.${mode}`)))),
            h('span', { className: 'dsh-cw-select-chevron', 'aria-hidden': true }, h(Icon, { name: 'chevron', size: 16 })),
          ),
        );
      }
      if (available && key === 'node-runtime') {
        const id = 'dsh-cw-node-execution-mode';
        controls = h(React.Fragment, null,
          h('div', { className: 'dsh-cw-field is-choice' },
            h('div', { className: 'dsh-cw-field-copy' },
              h('label', { className: 'dsh-cw-field-label', htmlFor: id }, t('exp.node-runtime.label')),
              h('p', { id: `${id}-desc`, className: 'dsh-cw-field-desc' }, t(`exp.node-runtime.hint.${draft.executionMode}`)),
            ),
            h('div', { className: 'dsh-cw-select-wrap' },
              h('select', {
                id,
                className: 'dsh-cw-select',
                value: draft.executionMode,
                'aria-describedby': `${id}-desc ${id}-caution`,
                disabled: saving,
                onChange: event => update({ executionMode: event.target.value }),
              }, NODE_MODES.map(mode => h('option', { key: mode, value: mode }, t(`exp.node-runtime.option.${mode}`)))),
              h('span', { className: 'dsh-cw-select-chevron', 'aria-hidden': true }, h(Icon, { name: 'chevron', size: 16 })),
            ),
          ),
          h('div', { id: `${id}-caution`, className: 'dsh-cw-exp-caution' },
            h(Icon, { name: 'alert', size: 15 }),
            h('span', null, t('exp.node-runtime.note')),
          ),
        );
      }
      if (available && key === 'web-search') {
        const countId = 'dsh-cw-search-count';
        const originalId = 'dsh-cw-search-original';
        const countInvalid = checked.count === null || Number.isNaN(checked.count);
        controls = h(React.Fragment, null,
          h('div', { className: 'dsh-cw-field' },
            h('div', { className: 'dsh-cw-field-copy' },
              h('label', { className: 'dsh-cw-field-label', htmlFor: countId }, t('exp.web-search.count.label')),
              h('p', { id: `${countId}-desc`, className: 'dsh-cw-field-desc' }, t('exp.web-search.count.description')),
              h('span', {
                id: `${countId}-hint`,
                className: `dsh-cw-field-hint${countInvalid ? ' is-invalid' : ''}`,
                role: countInvalid ? 'alert' : undefined,
              }, countInvalid ? t('exp.web-search.count.invalid') : t('exp.web-search.count.hint')),
            ),
            h('input', {
              id: countId,
              className: `dsh-cw-number dsh-cw-count${countInvalid ? ' is-invalid' : ''}`,
              type: 'text',
              inputMode: 'numeric',
              autoComplete: 'off',
              spellCheck: false,
              maxLength: 3,
              value: draft.count,
              'aria-invalid': countInvalid ? 'true' : 'false',
              'aria-describedby': `${countId}-desc ${countId}-hint`,
              disabled: saving,
              onChange: event => update({ count: event.target.value }),
              onBlur: () => {
                if (checked.ok) setDraft(current => ({ ...current, count: String(checked.count) }));
              },
            }),
          ),
          h('div', { className: 'dsh-cw-field' },
            h('div', { className: 'dsh-cw-field-copy' },
              h('label', { id: `${originalId}-label`, className: 'dsh-cw-field-label', htmlFor: originalId }, t('exp.web-search.original.label')),
              h('p', { id: `${originalId}-desc`, className: 'dsh-cw-field-desc' }, t('exp.web-search.original.description')),
              h('span', { id: `${originalId}-hint`, className: 'dsh-cw-field-hint' }, t('exp.web-search.original.hint')),
            ),
            h('button', {
              id: originalId,
              type: 'button',
              role: 'switch',
              className: `dsh-cw-switch${draft.sendOriginalQuestion ? ' is-on' : ''}`,
              'aria-checked': draft.sendOriginalQuestion,
              'aria-labelledby': `${originalId}-label`,
              'aria-describedby': `${originalId}-desc ${originalId}-hint`,
              disabled: saving,
              onClick: () => update({ sendOriginalQuestion: !draft.sendOriginalQuestion }),
            }, h('span', { className: 'dsh-cw-knob', 'aria-hidden': true })),
          ),
        );
      }

      const unavailableReason = typeof item.reason === 'string' ? item.reason : 'unavailable';
      const reasonKey = `reason.${unavailableReason}`;
      const reasonText = MESSAGES.zh[reasonKey] ? t(reasonKey) : t('reason.unavailable');

      return h('article', { className: 'dsh-cw-exp-card', 'data-dsh-cw-option': key, 'aria-labelledby': `dsh-cw-exp-${key}-title` },
        h('div', { className: 'dsh-cw-exp-card-head' },
          h('div', { className: 'dsh-cw-exp-card-title-row' },
            h('h4', { id: `dsh-cw-exp-${key}-title`, className: 'dsh-cw-exp-card-title' }, t(`exp.${key}.title`)),
            h('span', { className: `dsh-cw-badge${badgeClass}` }, t(badge)),
          ),
          h('p', { className: 'dsh-cw-exp-card-desc' }, t(`exp.${key}.description`)),
        ),
        !available ? h('div', { className: 'dsh-cw-exp-unavailable', role: 'status' }, reasonText) : h('form', {
          className: 'dsh-cw-exp-form',
          onSubmit: submit,
          noValidate: true,
          'aria-busy': saving ? 'true' : 'false',
        },
          h('div', { className: 'dsh-cw-exp-body' }, controls),
          h('div', { className: 'dsh-cw-exp-card-foot' },
            h('span', { className: `dsh-cw-sync${dirty ? ' is-dirty' : ''}`, 'aria-live': 'polite' },
              h('span', { className: 'dsh-cw-sync-dot', 'aria-hidden': true }),
              t(dirty ? 'sync.dirty' : 'sync.clean'),
            ),
            h('button', { type: 'button', className: 'dsh-cw-button is-ghost', disabled: saving || !dirty, onClick: resetDraft }, t('exp.reset')),
            h('button', { type: 'submit', className: 'dsh-cw-button is-primary', disabled: saving || !dirty || !checked.ok },
              h(Icon, { name: 'save', size: 15, strokeWidth: 2 }),
              saving ? t('exp.saving') : t('exp.save'),
            ),
          ),
          saved || error !== null ? h('div', { className: 'dsh-cw-exp-feedback' },
            error !== null ? h('div', { className: 'dsh-cw-notice is-error', role: 'alert' },
              h('span', { className: 'dsh-cw-notice-icon' }, h(Icon, { name: 'alert', size: 16 })),
              h('span', null, (error === t('exp.web-search.count.invalid') ? '' : t('error.savePrefix')) + error),
            ) : h('div', { className: 'dsh-cw-notice', role: 'status', 'aria-live': 'polite' },
              h('span', { className: 'dsh-cw-notice-icon' }, h(Icon, { name: 'save', size: 16, strokeWidth: 2 })),
              h('span', null, t(`exp.notice.${key}`)),
            ),
          ) : null,
        ),
      );
    }

    function ExperimentalSection({ state, t, onSaved }) {
      const items = state && state.experimental && Array.isArray(state.experimental.items) ? state.experimental.items : [];
      return h('section', { className: 'dsh-cw-experimental', 'aria-labelledby': 'dsh-cw-exp-title' },
        h('div', { className: 'dsh-cw-exp-head' },
          h('span', { className: 'dsh-cw-exp-mark' }, h(Icon, { name: 'sliders', size: 19 })),
          h('div', { className: 'dsh-cw-exp-heading' },
            h('div', { className: 'dsh-cw-exp-title-row' },
              h('h3', { id: 'dsh-cw-exp-title', className: 'dsh-cw-exp-title' }, t('exp.title')),
              h('span', { className: 'dsh-cw-badge is-experimental' }, t('exp.eyebrow')),
            ),
            h('p', { className: 'dsh-cw-exp-desc' }, t('exp.description')),
          ),
        ),
        h('div', { className: 'dsh-cw-exp-note', role: 'note' },
          h('span', { className: 'dsh-cw-exp-note-icon' }, h(Icon, { name: 'info', size: 16 })),
          h('div', null,
            h('p', null, t('exp.disclaimer')),
            h('small', null, t('exp.officialNote')),
          ),
        ),
        h('div', { className: 'dsh-cw-exp-list' },
          items.filter(item => item && EXPERIMENTAL_KEYS.includes(item.key)).map(item => h(ExperimentalCard, { key: item.key, item, t, onSaved })),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'config-workbench:dictionaries');
        ctx.effect(() => {
          const style = document.createElement('style');
          style.setAttribute('data-dsh-config-workbench-style', '');
          style.textContent = STYLES;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'config-workbench:styles');
        const boundT = ctx.locale.bind(NS);
        ctx.effect(() => toolPanelRegistry().registerTool({
          id: 'config-workbench',
          order: 65,
          label: () => boundT('nav.label'),
          description: () => boundT('page.lede'),
          render: () => h(ConfigWorkbenchPanel, { ctx, t: boundT }),
          mountStandalone: () => ctx.slots.inject('settings.section', () => ctx.slots.register({
            name: 'settings.section',
            id: 'config-workbench',
            order: 65,
            label: () => boundT('nav.label'),
            locale: NS,
          }, function ConfigWorkbenchSection(slotProps) {
            return h(ConfigWorkbenchPanel, { ...slotProps, ctx, t: boundT });
          })),
        }), 'config-workbench:toolbox');
      },
      __dshConfigWorkbenchInternals: {
        MESSAGES,
        STYLES,
        TOOLBOX_REGISTRY_KEY,
        toolPanelRegistry,
        DEFAULT_MAX_TASKS,
        EXPERIMENTAL_KEYS,
        HISTORY_OPEN_MODES,
        NODE_MODES,
        translator,
        parseMaxTasks,
        draftFromState,
        validateDraft,
        experimentalItem,
        experimentalDraft,
        validateExperimentalDraft,
        experimentalDirty,
        isPublicState,
        parseEnvelope,
        fetchState,
        saveSettings,
        saveExperimentalSettings,
        errorMessage,
        ConfigWorkbenchPanel,
        ExperimentalCard,
        ExperimentalSection,
      },
    };
  },
});
