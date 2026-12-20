# Config Workbench

Config Workbench turns a small, deliberate set of **native DeepSeek Harness options that exist on the host but are not exposed in the regular Settings UI** into usable forms. It is neither a second settings store nor a generic key/value editor: DSH's own configuration service validates, writes, and applies every change.

Open **Settings → Config Workbench** to find the known Agent Teams settings first and a separate **Experimental and advanced options** area below. Each experimental card keeps its own draft and has its own save and reset buttons. Nothing on a card changes until you save that card.

> Experimental cards edit real native configuration and can change how programs run, resource use, or what external requests contain. Read each card first and back up native configuration on important installations. The copy and native fields were checked against DeepSeek Harness `0.3.0-rc.4`.

## Known settings: Agent Teams

These control two fields of the native `@deepseek-ai/dsh-agent-team` plugin:

| Option | Native default | Rules and scope |
| --- | --- | --- |
| Enable Agent Teams by default (`defaultEnabled`) | Off (`false`) | A switch that starts new conversations with native team collaboration before the first model reply; within the compatibility scope below, the workbench also fills in this native mode for reusable or restored blank root conversations |
| Maximum tasks on the board (`maxTasks`) | `256` | A safe integer greater than 0, up to `9007199254740991`; surrounding whitespace is ignored and leading zeros are normalized to ordinary decimal notation |

- The page reads current native values on load. After you flip a switch or edit the number, it shows “Unsaved changes”. **Reset** returns to the most recently read or saved value, not unconditionally to factory defaults.
- **Saved and applied** appears only after the host confirms the edit and a successful read-back. Native validation refusal, an unavailable row, or an unexpected reply keeps your draft and shows an error instead of claiming success.
- Native `defaultEnabled` is written only when a root conversation is first created and is not retried on resume. DSH can reuse a blank conversation that has never started a turn for the next **New chat**, which does not trigger initial creation. To cover that gap, after you **enable and save** the default, Config Workbench calls native `agentTeams.setEnabled(agent, true)` for currently live and later-restored root conversations only when they are still reusable blanks, have no saved team choice (`team/mode` or a task), and have no tasks.
- An explicit `false` or `true`, task records, any conversation that has already started a turn, and subagents are never rewritten. The workbench preserves manual choices and does not write session events directly. A failed fill-in is logged as a warning; it neither undoes nor misreports the native configuration save that already succeeded.
- Turning the default off only stops future automatic activation. It does **not** bulk-disable blank conversations that are already enabled; they keep their mode and can be switched off manually in the conversation. A blank that was already enabled is not re-enabled when reused.
- `maxTasks` bounds how many non-deleted tasks a root conversation's task board can retain, including pending, in-progress, and completed tasks. It is **not** a cap on concurrently running members and does not promise that any members will be created.
- Saving starts from the native config just read and merges only the allowed fields actually supplied. Flipping the switch alone does not reset `maxTasks`, and unknown native fields are never sent back to the browser.

## Optional experimental and advanced settings

These three cards are not shortcuts for ordinary settings. They expose lower-level fields that already exist in the native plugins of this DSH version but are not yet offered in the regular GUI. Native behavior may change across releases. If the corresponding official plugin is disabled or its row changes, the card reports that it is unavailable; the workbench neither creates plugins nor adds configuration rows.

### 1. Full-text session search index (experimental)

Native target: `openAt` in `session-query-sqlite` (`@deepseek-ai/dsh-session-query-sqlite`).

| UI choice | Native value | Meaning |
| --- | --- | --- |
| Keep disabled (no index) | `never` | Do not initialize this SQLite full-text index; other search capabilities depend on the native implementation |
| Open on first search | `first-search` | Create the index only when full-text search is first needed |
| Open at application startup | `startup` | Prepare the index when the plugin activates |

- When enabled, native session search can match message content rather than only metadata such as titles and workspace names. The workbench changes only the startup timing above and preserves the native index path and all other fields.
- The DSH baseline configuration verified for this release points the index path at `:memory:`, so in that setup it does not write a second disk copy of conversation text. Another installation or a custom native configuration may specify a disk path instead. This page neither reads nor displays nor changes that path. Check your native configuration if on-disk location matters.
- Opening at startup or on first search adds startup latency and memory use. Building an index over a very large history the first time can briefly block. Keeping it disabled is the lightest choice and does not trigger creation of this index.
- After a successful save, the native configuration service reloads this row with the new value; later searches follow native rules for the selected timing. When an existing index is released and how long the first search waits are determined by the native plugin.

### 2. Node program execution mode (high risk)

Native target: `executionMode` and required companion fields of `ptc-runtime` (`@deepseek-ai/dsh-ptc-runtime-node`).

| UI choice | `executionMode` | Native behavior in brief |
| --- | --- | --- |
| Persistent in-memory REPL | `persistent-in-memory` | Native default; keeps an in-memory REPL per owner so later program calls can continue with earlier context |
| VM Script (separate VM context) | `vm-script` | Runs scripts in separate VM contexts; saving uses the native non-persistent script companion settings |
| Independent execution per call | `per-call` | Uses fresh function bodies for each call and does not retain earlier program state |

This card saves more than one enum. To produce combinations the native validator accepts, the workbench **merges** the following companion fields in the same native edit:

- It always writes `scriptPersistence: false`: none of the three offered presets enables persistent scripts.
- It writes `replScoped: true` only for `persistent-in-memory`, and `false` for `vm-script` and `per-call`.
- `per-call` also writes `disableNodeApi: false`, because native validation forbids that restriction with this mode. The other two modes keep the existing native value of `disableNodeApi`.
- Native timeout fields (`timeoutMs`, `maxTimeoutMs`, and others), other fields not shown here, and future unknown fields are preserved from the current native config.

If you previously hand-tuned `scriptPersistence`, `replScoped`, or `disableNodeApi` into a special combination, a preset here can overwrite some of those values. This page does not offer independent switches for them and does not claim that a saved preset preserves such a custom combination. To control or restore those fields exactly, use native configuration and keep a backup.

- Changing modes makes the native configuration service reload the Node runtime and **release retained program state**, which can affect running program calls or calls that depend on an earlier REPL context. Wait for active calls to finish first.
- These execution modes control how state is retained and scripts run. They are **not an extra security isolation boundary**. Do not treat VM mode as a sandbox for untrusted code.
- The native default is `persistent-in-memory`; if the native row is missing or contains an invalid enum, this page displays that default.

### 3. DeepSeek Search API tuning (advanced)

Native target: the `web-deepseek-api` (`@deepseek-ai/dsh-web-deepseek-api`) client. Only two tuning fields are exposed. Endpoints, keys, credential references, and rate limits are not editable here.

| Option | Native field | Default and rules |
| --- | --- | --- |
| Maximum results per search | `count` | Native default `10`, whole number `1–50`. This is the client's requested upper bound; if an individual tool call asks for fewer results, that smaller bound wins, and the service may return fewer still |
| Send the original question with a search | `sendOriginalQuestion` | Native default on. When on, the latest user question that triggered the search is processed natively (whitespace collapsed, truncated to at most 128 characters) and sent as `ori_question`. When off, that field is not sent |

- Raising `count` can enlarge response bodies, context use, wait time, and quota consumption; it does not guarantee more useful results. Lowering it reduces the returned volume but may hurt recall.
- Turning off “original question” reduces conversation content sent with searches, but search may infer intent less effectively and result quality can drop. Turning it on still sends only that one truncated user question, not the whole conversation history.
- These are parameters of the native DeepSeek Search API client. Which search provider is actually used depends on your DSH configuration. A save merges only these two fields and preserves the original endpoint, credentials, rate limits, and other native fields without sending them back to the client.
- Search calls started afterward read the new native parameters; requests already in flight are not changed retroactively.

## Saving, validation, and failures

- Each area saves independently: saving known settings does not save experimental drafts, and saving one experimental card does not save another. **Save this option** becomes available after a card changes. Controls are disabled during a save to prevent overlapping updates.
- Drafts are checked in the browser for types, integer ranges, allowed enums, and numeric bounds. The host checks its fixed allowlist and ranges again before calling native `configEditor.edit`.
- If a native target is unavailable, validation is refused, or a reply violates the protocol, the card keeps your draft and shows an error. Failures are not rendered as success. If a write happened but read-back failed, the page says that the updated state could not be confirmed rather than claiming nothing was written.
- **Reset** discards only the current draft in favor of the most recently read or confirmed native value. It is not a factory reset.
- The native configuration service may restart the managed plugin to apply changes. This page does not directly restart the whole DSH process, rebuild conversations, or move runtime state.

## Data and permissions

- The plugin adds only its own same-origin routes: `GET /api/dsh-config-workbench/state`, `POST /api/dsh-config-workbench/update`, and `POST /api/dsh-config-workbench/experimental/update`. It adds no model tools, commands, or MCP services.
- The state route returns only schema version `2`, each group's availability and reason, native target identifiers, and the allowlisted values described here. The host only evaluates the `agent-team`, `session-query-sqlite`, `ptc-runtime`, and `web-deepseek-api` rows in memory. It never returns the complete `entries()` result, other plugins' configuration, API keys, tokens, or credentials to the browser.
- Known updates accept only narrow objects such as `{"values":{"defaultEnabled":true}}`. Experimental updates accept only a fixed card and allowlisted values, such as `{"key":"web-search","values":{"count":25,"sendOriginalQuestion":false}}`. Unknown cards or fields, wrong types, out-of-range numbers, and extra top-level keys are rejected by the host. Experimental storage does not accept the legacy version `1` request shape.
- Routes accept same-origin pages only and reject cross-site origins. Writes must be `application/json` and are limited to 16 KiB. Responses disable caching and set `nosniff`. These are not general-purpose configuration proxies.
- To fill in the team default, the host only observes native `agent/created` in memory (`startup` and `resume`) and checks currently live root conversations on activation and after saving known settings. It uses the native turn boundary and team projection state; it does not read, store, or transmit message bodies, tool output, or other plugin configuration. This compatibility layer adds no route and returns no conversation IDs or task content to the client.
- The native configuration editor and each plugin's rules make the final decision. If a target row comes from a higher-priority layer or the runtime refuses the change, the page shows the host's failure information.
- For Node modes, companion-field rules are listed above. Other native fields not shown here, including the index path and search credentials, are preserved rather than displayed or edited in the GUI.

## Compatibility and limits

- Developed and checked on DeepSeek Harness `0.3.0-rc.4`: the client uses the `settings.section` slot, and the host uses `configEditor` with `connection.fetch` file routes. This is a version-coupled integration with the running host; after upgrading DSH, recheck field rules, rendering, and real saves.
- Filling in the team default relies on the current native `agentTeams.setEnabled()`, `agents.turnBoundaryOf()`, and readable team projection state to distinguish “never selected” from an explicit off. It is a plugin-side compatibility layer and does not modify DSH installation files. If a future native release changes these service shapes, fill-in is skipped or logs a warning: native settings can still be saved, but a reused blank may need to be enabled manually.
- This compatibility layer operates while Config Workbench is active. Blank conversations that native DSH enabled before the workbench activated, or that were explicitly enabled earlier, are not bulk-reverted when the default is turned off, so the workbench never has to guess and overwrite a manual choice. Switch them off individually if needed.
- There is one known-settings card and three experimental cards. They do not cover every hidden option: for example, the index path, the standalone Node API restriction switch, and search endpoints, credentials, rate limits, or billing settings are not exposed directly. Official experimental plugin switches already in Plugin Manager are not duplicated.
- Copy follows DSH's Chinese or English dictionaries. Layout, typography, and colors inherit the host Settings page and theme variables. Narrow screens tighten the layout and reduced-motion preferences are respected.
- Enabled states and validation use text and shape as well as color.

## Disabling, restoring, and uninstalling

Disabling `dsh-config-workbench` in Plugin Manager removes its Settings section, dictionaries, styles, routes, and blank-conversation default compatibility listener, but **does not delete or roll back native configuration that was already written**, including team mode previously written through the native API by the compatibility layer. Changes already applied by the native service still belong to the corresponding official plugins. Re-enabling the workbench reads their current native values.

To restore something, re-enable this page and choose the value you need, or edit native configuration directly. Remember that **Reset** only returns to the most recently read or saved value. The Node card also overwrites some companion fields as described above; if you had a special combination before, this page alone cannot reconstruct it—use your backup or native configuration. Uninstalling does not roll native values back automatically.
