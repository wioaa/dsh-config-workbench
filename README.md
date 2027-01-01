# 配置工坊 · Config Workbench

> Native DSH settings for known gaps — plus an explicit, opt-in bench for advanced experimental controls.

[中文](#中文) · [English](#english)

## 中文

配置工坊是 DeepSeek Harness 的原生设置页插件。它把宿主已经支持、但常规设置界面没有入口的少量原生配置做成符合 DSH 设置风格的表单，再交给宿主自己的配置服务校验、写入和应用。它不是另一套配置存储，也不是任意键值编辑器。

### 已知设置：智能体团队

针对官方插件 `@deepseek-ai/dsh-agent-team`：

- **默认启用**：让新对话在第一次模型回复前就开启原生智能体团队。DSH 会把尚未发言的空白对话再次用于“新对话”，而原生默认值只在首次创建时写入；开启并保存后，配置工坊也会为当前存活及之后恢复的、没有任何已保存团队选择且尚未开始任何轮次的根对话补写原生团队模式。已有明确选择（包括手动关闭）和已开始的对话不会被改写。关闭默认值只停止自动开启，已经开启的空白对话保留原模式，可手动关闭。
- **任务板最大任务数**（原生字段 `maxTasks`）：原生默认值 256，必须是大于 0 的整数。它限制一条根对话的任务板上最多保留多少个未删除任务，**不是**同时运行的团队成员数上限。
- 只开放上述两个白名单字段，不读取或展示其他插件的密钥、令牌或完整配置。
- 保存以当前原生配置为底稿。等待宿主实际编辑并重新读取成功后才显示成功；拒绝或失败会保留草稿并说明原因。为空白对话补写默认值失败时不会把原生配置保存误报为失败，而会记录警告，仍可手动开启团队。

### 可选实验与进阶设置

安装后同样在 **设置 → 配置工坊** 底部出现独立卡片区。每张卡片分别读取、保存、还原；不点「保存此项」不会改动。**这些选项按 DSH `0.3.0-rc.4` 的原生实现核对，属于真实配置而非界面演示；可能随版本变化，请先读说明。**

| 卡片 | 可调内容 | 主要风险 / 边界 |
| --- | --- | --- |
| 会话全文检索索引（实验性） | 原生 `session-query-sqlite` 的 `openAt`：保持关闭 / 首次搜索时初始化 / 启动时初始化 | 可让会话搜索匹配正文；初始化会增加加载耗时和内存占用，大历史首次建索引可能短暂卡顿。仅切换时机，保留原生索引路径（DSH 初始配置为 `:memory:`，其他安装可能指定磁盘路径） |
| Node 程序执行模式（高风险） | 原生 `ptc-runtime` 的 `executionMode`：常驻内存 REPL / VM Script / 每次调用独立执行 | 切换会重载运行时并释放保留的程序状态，可能影响进行中的程序调用。**这些模式不是额外的安全隔离边界。** 为组成原生合法配置，保存时还会同步写入 `scriptPersistence`、`replScoped`，在 `per-call` 下写入 `disableNodeApi`；若你手工设置过这些字段，请先备份 |
| DeepSeek Search API 调优（进阶） | 原生 `web-deepseek-api` 的 `count`（1–50，默认 10）和 `sendOriginalQuestion`（默认开） | 增大返回数可能增加响应体、上下文、等待和配额消耗，实际仍可能被更小的调用级上限或服务端截断。关闭原始问题会少发这一条触发搜索的用户问题（最多 128 字符），但可能降低检索质量。不改端点、凭据或速率限制 |

三个卡片都是可选的白名单调优，并不等于完整的高级配置编辑器。原生目标不可用时会明确显示不可用；保存被拒绝时保留草稿并展示错误。详细字段、配套写入规则和恢复方式见 [中文详情](docs/DETAIL.md)。

### 安装与使用

面向 DeepSeek Harness Desktop `0.3.0-rc.4`；`0.2.2` 的客户端面板已在 DSH `0.4.0-rc.1` 的「插件工具栏 → 配置工坊」中实机渲染。本目录是可直接安装的本地 DSH bundle：标准 `package.json`、`cordis.patch.yml`、静态 `client.js`、宿主入口、双语词典与图标；无运行时第三方依赖，也不需要构建。

1. 在可用的 DSH 插件管理环境中，把本目录作为本地 bundle 安装并启用（entry id 为 `dsh-config-workbench`）。
2. 打开 **设置 → 配置工坊**。已知设置修改后点击「保存更改」；实验卡先选新值，再点击该卡的「保存此项」。若已安装并启用 **Wioaa Toolbox**，同一面板会直接嵌入 **设置 → 插件工具栏 → 配置工坊**，不再单独列出；停用工具箱后自动恢复独立入口。
3. 停用插件会移除设置页、样式、词典与路由，但**不会回滚已经写入的原生配置**。「还原」只回到最近读取或保存值，不是恢复默认值。Node 卡片可能覆盖部分配套字段，特殊手工组合需要自行备份恢复。

### 架构与安全边界

- 客户端通过共享工具栏注册表把面板交给 Wioaa Toolbox 嵌入；工具箱不存在或停用时，自行注册原生 `settings.section` 设置导航。样式使用预固定前缀和宿主主题变量。
- 宿主端使用原生 `configEditor.entries()` 查找白名单目标行，用 `configEditor.edit()` 以完整当前配置为底稿合并变更，由原生服务重载对应插件并校验。
- 团队默认值的兼容层只观察原生生命周期：插件激活及保存已知设置后检查当前存活的根对话；监听到根对话恢复创建时，仅在默认值为开、对话仍为空白且没有任何已保存团队选择的情况下，调用原生 `agentTeams.setEnabled(agent, true)`。它不修改 DSH 安装文件、不直接写会话日志、不覆盖明确的关闭选择；这是对当前 DSH 复用行为的兼容处理，不等同于原生在复用瞬间应用默认值，原生升级后应重新验证。
- 只新增本插件的同源 JSON 路由：读取状态、保存已知设置、保存单个实验卡片。有同源检查、`application/json` 要求、卡片/字段白名单、类型与范围校验、16 KiB 请求体上限、禁用缓存与 `nosniff`。
- 不新增模型工具、命令或 MCP 服务。完整配置、其他插件设置和凭据不会发回浏览器。出于安全原因，历史索引路径、Node API 限制独立开关、搜索端点/密钥/速率限制等不在界面中显示或编辑。

### 开发与验证

无构建步骤。使用 Node.js 22 或更新版本：

```sh
node --check index.js
node --check client.js
node --test test/host.test.mjs test/client.test.mjs
```

当前 `0.2.2` 的自动化套件共 **65 项**，覆盖宿主白名单、合并与配套字段、拒绝和读回失败、同源及请求限制、团队默认值对存活空白对话与恢复对话的兼容同步及明确选择保护、客户端校验、分组协议、独立入口与工具箱协作切换、错误映射、双语键、作用域主题 CSS 和包元数据。宿主端已在本机重新加载；面板已在 DSH `0.4.0-rc.1` 设置页的插件工具栏中实机渲染；真实原生写入仍以实际运行结果为准。

**验证边界：**上述测试使用真实文本、HTTP 路由形状和模拟原生编辑器的宿主测试替身，未在测试中修改你的真实原生设置。本次已在 DSH `0.4.0-rc.1` 中实机确认设置页工具栏里「配置工坊」页签的渲染；真实保存后的原生行为实测仍未完成，应在 DSH 中逐卡检查保存、重启/重载后的效果。本 README 因此不把示意图或占位图当作实机截图。

许可证：[MIT](LICENSE)。

## English

Config Workbench adds a native settings page to DeepSeek Harness for a small, deliberate set of native options that exist on the host but are not exposed in regular Settings. DSH's own configuration service validates, writes, and applies changes. It is not a second settings store or a generic key/value console.

### Known settings: Agent Teams

For the official `@deepseek-ai/dsh-agent-team` plugin:

- **Enable by default** — start new conversations with native Agent Teams before the first model reply. DSH can reuse a blank conversation that has not started a turn, while the native default is only written at initial creation. When you save with this on, Config Workbench also fills in native team mode for currently live and later-restored root conversations that have no saved team choice and have not started any turn. Explicit choices, including a manual off, and conversations already underway are never overwritten. Turning the default off only stops automatic activation; blank conversations already on keep their mode until switched off manually.
- **Maximum tasks on the board** (native `maxTasks`) — native default 256, a whole number greater than 0 that bounds how many non-deleted tasks a root conversation's task board can retain. It is **not** a cap on concurrently running team members.
- Only those two allowlisted fields are exposed. Full rows, other plugins' configuration, and secrets never go back to the browser.
- Saves start from current native config. Success is shown only after the awaited native edit and a successful read-back; refusals and failures keep your draft and show a reason. A failure while filling in a blank conversation's team default is logged as a warning instead of misreporting the native configuration save as failed; you can still enable the team manually.

### Optional experimental and advanced settings

After installation, separate cards appear below the known settings under **Settings → Config Workbench**. Each reads, saves, and resets independently; nothing changes without that card's save button. **These controls target real native fields verified against DSH `0.3.0-rc.4`, not mockups. Native behavior can change between versions, so read each card first.**

| Card | What you can tune | Main risk / boundary |
| --- | --- | --- |
| Full-text session search index (experimental) | `openAt` of native `session-query-sqlite`: keep disabled / open on first search / open at startup | Lets native search match message content; initialization adds load time and memory use, and first indexing of a very large history can briefly block. Only timing changes; the native index path is preserved (the DSH baseline uses `:memory:`, other installations may specify disk storage) |
| Node program execution mode (high risk) | `executionMode` of native `ptc-runtime`: persistent in-memory REPL / VM Script / independent per call | A switch reloads the runtime and releases retained program state, which can affect active calls. **These modes are not an extra security boundary.** A save also synchronizes `scriptPersistence` and `replScoped`, and resets `disableNodeApi` for `per-call`, to produce valid native presets. Back up custom combinations of those fields first |
| DeepSeek Search API tuning (advanced) | `count` (1–50, default 10) and `sendOriginalQuestion` (default on) of native `web-deepseek-api` | A higher count can mean larger responses, more context use, longer waits, and more quota use; a smaller per-call bound or the service may still return fewer. Turning off the original question sends less conversation content but can hurt retrieval. Endpoints, credentials, and rate limits are never edited |

All three cards are optional allowlisted tuning, not a complete advanced editor. Unavailable native targets are reported as such, and refused saves keep the draft and show the error. See the [English guide](docs/DETAIL.en.md) for exact fields, companion-write rules, and recovery.

### Install and use

Built for DeepSeek Harness Desktop `0.3.0-rc.4`; release `0.2.2` adds Wioaa Toolbox embedding, and its panel has been rendered live on DSH `0.4.0-rc.1`. This directory is a plain local DSH bundle: a standard `package.json`, `cordis.patch.yml`, static `client.js`, host entry, bilingual dictionaries, and icon. There are no runtime third-party dependencies and no build step.

1. In a DSH environment with Plugin Manager available, install and enable this directory as a local bundle (entry id `dsh-config-workbench`).
2. Open **Settings → Config Workbench**. Change known settings and choose **Save changes**; on an experimental card select a value and choose **Save this option** for that card only. If **Wioaa Toolbox** is installed and enabled, the same panel is embedded under **Settings → Plugin toolbar → Config Workbench** and no separate sidebar row is shown; disabling the toolbox restores the standalone entry automatically.
3. Disabling removes the settings section, styles, dictionaries, and routes but **does not roll back native configuration already written**. **Reset** returns to the most recently read or saved value, not to factory defaults. A Node preset can overwrite companions; restore special hand-tuned combinations from your own backup.

### Architecture and security boundaries

- The browser half offers its panel through the shared Wioaa Toolbox registry when a hub is active; otherwise it registers navigation through native `settings.section`, with prefixed scoped styles and host theme variables.
- The host finds allowlisted rows with native `configEditor.entries()` and merges changes over a copy of the complete current native config using `configEditor.edit()`. Native services validate and reload the corresponding plugin.
- The team-default compatibility layer only observes native lifecycle. It checks live root conversations at plugin activation and after saving known settings, and watches restored roots being created. Only when the saved default is on, the root is still blank, and it has no saved team choice, it calls native `agentTeams.setEnabled(agent, true)`. It does not modify DSH installation files, write session logs directly, or overwrite an explicit off choice. This is a workaround for the current DSH reuse behavior, not equivalent to native apply-at-reuse; recheck it after upgrading DSH.
- Only this plugin's same-origin JSON routes are added: read state, save known settings, and save one experimental card. They enforce same-origin requests, `application/json`, card/field allowlists, types and ranges, a 16 KiB body cap, no-store responses, and `nosniff`.
- No model tools, commands, or MCP services are added. Complete config rows, other plugins' settings, and credentials are not returned to the browser. Index paths, the standalone Node API restriction switch, endpoints, keys, and rate limits are intentionally not displayed or editable.

### Development and verification

There is no build step. With Node.js 22 or newer:

```sh
node --check index.js
node --check client.js
node --test test/host.test.mjs test/client.test.mjs
```

Release `0.2.2` has **65 automated tests** covering host allowlists, merge and companion-field rules, refusal and read-back failures, origin and request limits, compatibility synchronization of live and restored blank conversations plus explicit-choice protection, client validation, grouped protocol, standalone/toolbox cooperative switching, error mapping, bilingual keys, scoped theme CSS, and package metadata. The host half was reloaded on this machine, and the panel was rendered live in the DSH `0.4.0-rc.1` Settings plugin toolbar; real native writes still depend on live verification.

**Verification boundary:** the tests exercise real text, the HTTP route shape, and a host harness with a fake native editor; they do not change your real native settings. The Config Workbench tab was live-rendered inside the Settings plugin toolbar on DSH `0.4.0-rc.1`; real native behavior after a save was not exercised in this environment. Check each card's save and post-reload behavior in DSH. For that reason this README does not present a mockup or placeholder as a live screenshot.

License: [MIT](LICENSE).
