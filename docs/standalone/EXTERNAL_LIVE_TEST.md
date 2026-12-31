# 外部服务授权实测操作手册

状态：实测脚本 [scripts/live-services.mjs](../../scripts/live-services.mjs) 与模拟契约测试 [scripts/live-services.test.mjs](../../scripts/live-services.test.mjs) 已落地并通过；真实授权账号实测尚未执行，[TODO.md](TODO.md) 的 P4.2 保持未勾选。本手册用于授权测试人员在受控范围内完成逐项实测并留下脱敏证据。

## 1. 适用范围与边界

脚本覆盖 8 类服务，默认执行只读探测，不会进入 `pnpm test` 或 CI：

| service | 必需变量 | 可选变量 | 探测模式（默认） | `--full` 模式 | 可能计费 |
|---|---|---|---|---|---|
| `text` | `PAIPIANGE_LIVE_TEXT_BASE_URL`、`PAIPIANGE_LIVE_TEXT_MODEL` | `PAIPIANGE_LIVE_TEXT_API_KEY` | `GET /models` | `POST /chat/completions`，`max_tokens=8` | 是 |
| `image` | `PAIPIANGE_LIVE_IMAGE_BASE_URL`、`PAIPIANGE_LIVE_IMAGE_MODEL` | `PAIPIANGE_LIVE_IMAGE_API_KEY`、`PAIPIANGE_LIVE_IMAGE_SIZE`（默认 `512x512`） | `GET /models` | `POST /images/generations`，`n=1`、`response_format=b64_json` | 是 |
| `tts` | `PAIPIANGE_LIVE_TTS_BASE_URL` | `PAIPIANGE_LIVE_TTS_API_KEY`、`PAIPIANGE_LIVE_TTS_MODEL`、`PAIPIANGE_LIVE_TTS_VOICE`、`PAIPIANGE_LIVE_TTS_VOICES_URL`、`PAIPIANGE_LIVE_TTS_PROTOCOL`、`PAIPIANGE_LIVE_TTS_BODY_TEMPLATE` | `GET` 音色地址或 base 地址 | 最小合成请求（OpenAI 兼容或自定义模板） | 是 |
| `comfyui` | `PAIPIANGE_LIVE_COMFYUI_SERVER` | — | `GET /system_stats` | 同探测，不提交工作流 | 否 |
| `storydiffusion` | `PAIPIANGE_LIVE_STORYDIFFUSION_ENDPOINT` | `PAIPIANGE_LIVE_STORYDIFFUSION_TOKEN` | `GET /health` | 同探测，不提交漫画任务 | 否 |
| `muse` | `PAIPIANGE_LIVE_MUSE_BASE_URL` | `PAIPIANGE_LIVE_MUSE_API_KEY`、`PAIPIANGE_LIVE_MUSE_IMAGE_MODEL`、`PAIPIANGE_LIVE_MUSE_POLL_MS`、`PAIPIANGE_LIVE_MUSE_POLL_SECONDS` | `GET /models` | `GET /models`；仅当设置 `PAIPIANGE_LIVE_MUSE_IMAGE_MODEL` 时提交 1 个图片任务并轮询 | 是（仅图片任务） |
| `redfox` | `PAIPIANGE_LIVE_REDFOX_API_KEY` | `PAIPIANGE_LIVE_REDFOX_START_DATE`、`PAIPIANGE_LIVE_REDFOX_END_DATE` | 跳过（接口可能计费） | 向固定地址 `POST /story/api/hotKeyword/list` 发起 1 次聚合请求 | 是 |
| `wechat` | `PAIPIANGE_LIVE_WECHAT_APP_ID`、`PAIPIANGE_LIVE_WECHAT_APP_SECRET` | — | `GET /cgi-bin/token` 校验凭据 | 同探测；不创建草稿、不发布、不群发 | 否 |

脚本不支持也不得用于以下场景（需另行人工验证或保持未验证）：

- 微信公众号草稿创建、文章发表/发布、群发；漫画同步公众号草稿也不由脚本执行。
- Muse 视频生成、图生图/编辑、对话，及其他付费模型。
- ComfyUI 工作流提交与出图（脚本只做 `/system_stats` 连通探测）。
- StoryDiffusion 漫画任务提交与角色一致性推理（脚本只做 `/health`）。
- 文字流式输出中断、图片编辑、TTS 长文本、视频成片等 UI 端到端行为（需按第 6 节手动验证）。
- RedFox 其他按次计费接口、账号/榜单接口；脚本只调用一次文档化的聚合热点接口。

## 2. 授权与安全规则

执行 `--full` 前必须确认：

1. 使用**专门授权的测试账号或测试密钥**，不直接使用生产主账号；填写前确认该账号的计费方式、可用额度和本次允许的调用上限。
2. 已取得账号所有者或项目负责人对本次最小计费调用的书面/可追溯授权，包括允许测试的服务、最大调用次数与费用上限；内部留存授权记录即可。
3. 所有提示词/测试输入均为虚构合成内容（脚本内置最小测试文本/合成图提示），不发送真实客户素材、个人信息、未公开业务数据。
4. 微信公众号只验证凭据，不要求也不允许脚本创建草稿或发表；如账号没有测试权限，跳过并在记录中标记“凭据实测未完成”。
5. RedFox 与 Muse 每个服务在 `--full` 模式脚本只发 1 次请求，不自动重试；若返回余额不足、限流或 5xx，停止并记录，不要反复重跑消耗额度。
6. 凭据只放仓库根目录 `.env.live.local`（已被 `.gitignore` 的 `.env.*` 忽略）或当前终端环境；不写入文档、截图、聊天记录、工单或提交历史。通过 `git check-ignore -v .env.live.local` 可确认忽略生效。
7. 测试结束清理：清空或删除 `.env.live.local`；报告中禁止提交仓库，按内部留存要求处理；如凭据曾外泄，立即轮换。

脚本自身保护：

- 地址仅接受 `https://`；仅本机回环（`localhost` / `127.*` / `::1`）允许 `http://`；拒绝包含用户名密码、查询参数或锚点的地址。
- Muse 地址会自动规范化并补 `/v1`（已有 `/v1` 时不重复追加）。
- 输出和报告使用 `[REDACTED]` 替换环境变量中的密钥、Token、常见 `sk-`/GitHub Token 形式与敏感查询参数；不打印原始响应体与配置值。
- 所有请求带超时与读取上限，不跟随 RedFox 重定向，不自动重试。
- 报告写入被忽略的 `.artifacts/live/`，默认文件权限 `0600`（Windows 上由目录访问控制兜底，请自行限制目录权限）。

## 3. 环境变量与 `.env.live.local`

`.env.live.local` 示例（等号右侧全部是占位符，请替换为授权测试值；文件不要提交）：

```dotenv
# 仅确认授权最小计费调用后才设为 1；保持 0 时脚本拒绝 --full 并退出 2
PAIPIANGE_LIVE_BILLED=0

# 文字模型（OpenAI 兼容；地址应含 /v1 等实际前缀）
PAIPIANGE_LIVE_TEXT_BASE_URL=https://<text-api-host>/v1
PAIPIANGE_LIVE_TEXT_API_KEY=<authorized-test-key>
PAIPIANGE_LIVE_TEXT_MODEL=<model-id>

# 图片模型（OpenAI 兼容）
PAIPIANGE_LIVE_IMAGE_BASE_URL=https://<image-api-host>/v1
PAIPIANGE_LIVE_IMAGE_API_KEY=<authorized-test-key>
PAIPIANGE_LIVE_IMAGE_MODEL=<model-id>
PAIPIANGE_LIVE_IMAGE_SIZE=512x512

# 自定义 TTS：PAIPIANGE_LIVE_TTS_PROTOCOL 取 openai（默认）或 custom
PAIPIANGE_LIVE_TTS_BASE_URL=https://<tts-api-host>/v1
PAIPIANGE_LIVE_TTS_API_KEY=<authorized-test-key>
PAIPIANGE_LIVE_TTS_MODEL=<model-id>
PAIPIANGE_LIVE_TTS_VOICE=<voice-id>
PAIPIANGE_LIVE_TTS_VOICES_URL=
PAIPIANGE_LIVE_TTS_PROTOCOL=openai
PAIPIANGE_LIVE_TTS_BODY_TEMPLATE=

# 本机/远程 ComfyUI（远程必须 HTTPS）
PAIPIANGE_LIVE_COMFYUI_SERVER=http://127.0.0.1:8188

# StoryDiffusion Worker
PAIPIANGE_LIVE_STORYDIFFUSION_ENDPOINT=http://127.0.0.1:<port>
PAIPIANGE_LIVE_STORYDIFFUSION_TOKEN=

# Muse2API：BASE_URL 可写根地址，脚本自动补 /v1
PAIPIANGE_LIVE_MUSE_BASE_URL=https://<muse-api-host>
PAIPIANGE_LIVE_MUSE_API_KEY=<authorized-test-key>
# 仅当授权并发起 1 个最小图片任务时才填写；留空则 --full 仅只读校验并说明跳过付费生成
PAIPIANGE_LIVE_MUSE_IMAGE_MODEL=
PAIPIANGE_LIVE_MUSE_POLL_MS=5000
PAIPIANGE_LIVE_MUSE_POLL_SECONDS=120

# RedFox：API Key 必填；日期可选，格式 YYYY-MM-DD HH:mm:ss，缺省为本地当天全天
PAIPIANGE_LIVE_REDFOX_API_KEY=<authorized-test-key>
PAIPIANGE_LIVE_REDFOX_START_DATE=
PAIPIANGE_LIVE_REDFOX_END_DATE=

# 微信公众号：只验证获取 access_token，不创建草稿/不发布
PAIPIANGE_LIVE_WECHAT_APP_ID=<authorized-test-appid>
PAIPIANGE_LIVE_WECHAT_APP_SECRET=<authorized-test-secret>
```

规则说明：

- 脚本只读取 `PAIPIANGE_LIVE_` 前缀的键；`export KEY=value` 形式与单/双引号包裹值可解析。
- 当前终端中已存在且非空的环境变量优先于 `.env.live.local`；终端中为空的变量会被文件值补齐。
- 任一服务缺少必需变量时该服务标记 `skip` 并说明缺失项，不会用模拟数据冒充通过。
- TTS 补充：
  - `PAIPIANGE_LIVE_TTS_PROTOCOL=openai` 时，`--full` 向 `${BASE_URL}/audio/speech` 发送最小 JSON（`model`、`input:"测试。"`、`voice`、`speed:1`、`response_format:"mp3"`）；若 `BASE_URL` 已以 `/audio/speech` 结尾则直接使用。
  - `PAIPIANGE_LIVE_TTS_PROTOCOL=custom` 时，`--full` 向 `BASE_URL` 发送 `PAIPIANGE_LIVE_TTS_BODY_TEMPLATE`（未设置时默认 `{"text":"{{text}}","voice_id":"{{voice}}"}`），模板占位符 `{{text}}`、`{{voice}}`、`{{model}}` 会被替换；不含必需字段的模板可能被上游拒绝，需按实际接口调整。
  - 探测模式访问 `PAIPIANGE_LIVE_TTS_VOICES_URL`（如已填写）或 `BASE_URL`；HTTP 200/404/405 均视为可达，若设置了音色地址且可解析 JSON，会统计条数。
- Muse 轮询：`PAIPIANGE_LIVE_MUSE_POLL_MS` 限制在 500–60000ms（默认 5000），`PAIPIANGE_LIVE_MUSE_POLL_SECONDS` 限制在 5–900 秒（默认 120）；轮询超时按失败处理，不重试提交。
- RedFox `--full` 使用请求头 `REDFOX_API_KEY` 调用固定地址，业务成功码必须为 `2000` 且 `data` 为数组；其他业务码映射为 `AUTH` / `FORBIDDEN` / `INSUFFICIENT_BALANCE` / `RATE_LIMIT` / `BAD_REQUEST` / `UPSTREAM`。
- 微信 `--full` 与探测相同，只获取 `access_token`；`errcode` 非 0 或缺少 token 视为失败。

## 4. 执行步骤

先做不联网检查：

```bash
node scripts/live-services.mjs --list
node scripts/live-services.mjs --dry-run
```

或使用等价脚本命令：

```bash
pnpm live:services -- --list
pnpm live:services -- --dry-run
```

`--dry-run` 只输出已配置/缺失项与各服务计划行为，不发起网络请求；显示 `.env.live.local` 是否加载。

只读探测（默认模式，适合先确认地址、鉴权、本机 ComfyUI/StoryDiffusion/微信凭据）：

```bash
# 全部已配置服务
node scripts/live-services.mjs

# 仅指定服务
node scripts/live-services.mjs --service text,image,muse,wechat

# 指定报告路径（相对仓库根目录）
node scripts/live-services.mjs --service comfyui --report .artifacts/live/comfyui-probe.json
```

最小计费验证（必须显式设置 `PAIPIANGE_LIVE_BILLED=1` 并已获得授权）：

```bash
# bash / Git Bash
PAIPIANGE_LIVE_BILLED=1 node scripts/live-services.mjs --full --service text

# PowerShell
$env:PAIPIANGE_LIVE_BILLED='1'
node scripts/live-services.mjs --full --service text
```

也可以先把 `.env.live.local` 中的 `PAIPIANGE_LIVE_BILLED` 设为 1，再执行 `node scripts/live-services.mjs --full`。**未设置计费确认时 `--full` 会直接退出 2，不发起任何请求。** 建议逐服务执行并分别保存报告，以便定位费用与失败原因。

参数：

| 参数 | 作用 |
|---|---|
| `--list` | 列出服务、必需/可选变量、探测与完整模式行为 |
| `--dry-run` | 检查配置与计划，不发请求 |
| `--service id[,id]` / `--only id[,id]` | 仅执行指定服务，可重复传入 |
| `--full` | 执行最小生成/计费请求；需 `PAIPIANGE_LIVE_BILLED=1` |
| `--report <path>` | 指定报告输出路径（相对仓库根目录解析；默认 `.artifacts/live/live-services-<时间>.json`） |
| `--help` | 显示内置说明 |

退出码与输出：

- `0`：无 `fail`（可以含 `pass` / `warn` / `skip`）；`--list`/`--dry-run`/`--help` 成功也为 0。
- `1`：至少一个已执行服务状态为 `fail`。
- `2`：参数错误、未知 service，或 `--full` 未设置 `PAIPIANGE_LIVE_BILLED=1`。
- 终端逐项输出 `[PASS]` / `[FAIL]` / `[WARN]` / `[SKIP]`、耗时与是否 `[计费请求]`，并打印汇总 `pass/fail/warn/skip/billableCalls` 与报告相对路径。
- 报告结构：`schemaVersion`、`generatedAt`、`mode`、`billedConsent`、`envFileLoaded`、`summary`、`services[]`（`id`、`label`、`status`、`billable`、`detail`、`checks`、`latencyMs`）。`billable: true` 表示该条目在 `--full` 下已执行（或尝试执行）可能计费的端点；失败请求也可能已产生上游费用，因此 `billableCalls` 可用于对账但不等同账单金额。

## 5. 判定标准与客户端配套检查

脚本只证明网络、鉴权与最小返回结构；应用内仍需用同一授权测试配置做一次 UI 验证。建议每次实测新建专用测试后端/账号，不与真实用户数据混用。

| service | 脚本通过标准（`pass`） | 仍需关注的结果 | 客户端配套手动检查 |
|---|---|---|---|
| `text` | 探测：`/models` 200 且包含配置模型（返回列表为空时仅记录未列出）；完整：`choices[0].message.content`（或 `text`）非空 | 探测 `/models` 404/405 为 `warn`，必须用 `--full` 确认；模型不在列表为 `fail` | 设置中心 → 后端管理，添加/编辑对应文字后端并「测试连接」；选择一个工作区发起短合成提示，验证流式显示与取消按钮可用，重启后模型与凭据仍可用 |
| `image` | 探测：`/models` 200（模型在列表内）；完整：`data[0].b64_json` 可解码，文件头为 PNG/JPEG/WebP，≤20MB | 探测 `/models` 404/405 为 `warn`，改用 `--full` 验证；返回 URL 而非 `b64_json` 视为失败（当前连接器契约要求 `b64_json`） | 设置中心 → 后端管理图片后端「测试连接」；在图像工坊或漫画/电商页用合成提示生成 1 张并核对结果可见 |
| `tts` | 探测：音色地址可读（200）或 base 返回 200/404/405；完整：响应非 JSON/文本，字节数 ≥64 且音频签名可识别（WAV/OGG/FLAC/MP3） | 探测只能确认可达，真实音频必须 `--full` | 设置中心 → 后端管理添加/测试 TTS 后端；用虚构短句在童话书/基础视频旁白处试听或检查音频输出尺寸 |
| `comfyui` | `/system_stats` 200 且响应包含 `system` 字段 | 脚本不提交工作流，服务可达不代表工作流节点/模型齐全 | 设置中心 → 后端管理 ComfyUI 后端「测试连接」；如条件允许，在已配置工作流的合成测试中执行一次最小出图（需本机 GPU 与授权工作流） |
| `storydiffusion` | `/health` 200、`ok: true`、`ready: true` 且 `modelReady !== false` | `ok: true` 但未就绪为 `warn`（模型加载中/未部署完成），需等待就绪后重试；401/403 鉴权失败 | 漫画工坊 →「引擎、ComfyUI 工作流、StoryDiffusion 与角色库」→ StoryDiffusion 标签页，保存配置并「测试 Worker 连接」；可选：用 3 张合成分镜做一次最小生成（需授权与显存） |
| `muse` | 探测：`/models` 200；完整：设置 `MUSE_IMAGE_MODEL` 后提交任务并轮询至 `success`；未设置图片模型时仅只读通过并标记 `paidImageSkipped: true` | 未设置图片模型时**不能**宣称生图链路已实测；任务失败/超时/未知状态均为 `fail` | 设置中心 → 后端管理添加 Muse2API 后端，填写 Base URL/API Key 后「测试连接」并「拉取模型清单」核对模型；如需验证最小生成，用合成提示发起 1 次图片任务（需授权），不触碰视频/图生图 |
| `redfox` | `--full` 返回 HTTP 200、`code: 2000`、`data` 为数组 | 探测模式固定 `skip`（`requiresBilledConsent: true`），不能把跳过当作通过；余额/限流错误按 `fail` 记录并停止 | 热点雷达 →「数据源设置」填写/保存测试 Key 后（按界面提示确认计费）点击测试连接，或在「设置中心」热点数据源处测试；核对仅写入今日缓存，随后可清理测试缓存 |
| `wechat` | 返回有效 `access_token` 且 `errcode` 缺失或为 0 | 任何 `errcode` 非 0（如 40013、40125、40001）为 `fail`；脚本绝不创建草稿或发布 | 设置中心 → 微信公众号，添加/编辑测试账号后「测试连接」；不要点击发表/群发；可选：仅在测试账号中走草稿同步后立即在公众号后台删除草稿，并记录结果（保持人工操作，不写入脚本） |

若某服务缺少授权或环境而保持 `skip`，在实测记录中明确标注“未验证/阻塞原因”，不得标记完成。

## 6. 证据记录与 P4.2 勾选

推荐流程：

1. 先填写本节授权记录（内部留存，不提交真实姓名/邮箱/凭据）。
2. 运行 `--dry-run` 核对变量已读到且无多余键。
3. 运行只读探测保存报告；对返回 `warn` 或需要真实生成的项，在授权与额度确认后按服务单独运行 `--full`，一次一服务，保留报告路径与汇总数字。
4. 按第 5 节完成应用内配套检查，记录 UI 测试结果、版本/安装包摘要与差异（如接口返回 URL 而非 `b64_json`、未支持 `/models`、`/health` 未就绪、视频能力未测等）。
5. 仅当所有计划内的授权服务均有可复核结果且无未解释的 `fail`/`warn` 时，才在 [TODO.md](TODO.md) P4.2 勾选并写入对应安装包/构建摘要与未验证边界；否则保留 `[ ]` 并列出缺口。

授权确认记录模板（内部受控留存，不把真实值写入仓库）：

| 项目 | 填写内容 |
|---|---|
| 授权角色/日期 | 角色（不写真实姓名）、日期 |
| 授权范围 | 允许实测的服务列表（与服务 ID 对应） |
| 费用上限/次数 | 允许的最大计费调用次数与预算上限 |
| 审批记录引用 | 内部审批单或受控记录编号（不是含个人信息的路径） |
| 测试账号归属说明 | 如“项目测试账号/个人测试账号”，不写真实账号标识 |

实测结果摘要模板（可附在内部验收记录；报告原文件按内部要求保留）：

| 字段 | 填写内容 |
|---|---|
| 执行日期 / 操作角色 |  |
| 应用版本与安装包 SHA-256 |  |
| 脚本版本（提交号） |  |
| 已执行服务与模式 | 例：text probe + full；wechat probe |
| 各服务状态摘要 | `pass/fail/warn/skip` 数量与 `billableCalls` |
| 报告位置/审计编号 | 报告文件名与内部受控记录引用（不提交仓库） |
| UI 配套检查结果 | 逐服务记录通过/未通过/未验证 |
| 未验证项与差异 | 列出 `skip`、禁止脚本覆盖的场景及原因 |
| 清理确认 | `.env.live.local` 已删除/清空，测试后端已移除或轮换密钥 |

报告即使已脱敏也**禁止提交**；如确需在交付材料中引用，只写汇总计数、结论、服务名与脱敏后的错误类别。

## 7. 常见失败与处理

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 显示 `skip`，detail 为 `缺少配置` | 必需变量未设置，或 `.env.live.local` 不在仓库根目录 / 键名拼错 | 重新核对第 3 节变量名，运行 `--dry-run`；注意 `PAIPIANGE_LIVE_` 前缀 |
| 终端提示需设置 `PAIPIANGE_LIVE_BILLED=1` 且退出 2 | 使用 `--full` 但未显式授权计费 | 确认授权后设置该变量，或先用探测模式 |
| `认证失败（HTTP 401/403）` 或微信/StoryDiffusion Token 失败 | 密钥错误、过期、权限不足、账号未开通对应接口 | 核对测试账号权限与密钥有效期；不要反复重试计费接口 |
| `远程地址必须使用 HTTPS` / `仅支持 http/https` / `不能包含用户名或密码` | 地址不符合安全规则 | 远程服务改用 HTTPS；删除 URL 内嵌凭据、查询串与锚点；本机服务使用 `127.0.0.1`/`localhost` |
| 文字/图片探测返回 `warn`（`/models` 404/405） | 上游不提供模型列表接口 | 属于可达提示；在授权后使用 `--full` 验证最小生成 |
| 文字/图片 `fail`：`未列出配置的模型` | 配置的模型 ID 与 `/models` 不一致或列表不完整 | 核对应用中使用的模型 ID；若上游列表不含该模型但实际可调用，记录差异并按 `--full` 结果判断 |
| 图片 `fail`：无 `b64_json` / base64 无效 / 文件签名不符 / 超过 20MB | 上游返回 URL、损坏数据或非图片内容 | 核对连接器契约（当前要求 `b64_json` 且为 PNG/JPEG/WebP）；记录为差异，不通过 |
| TTS `fail`：返回 JSON/文本、音频过短或签名不识别 | 协议/模板错误，或返回错误 JSON 但 HTTP 200 | 检查 `PAIPIANGE_LIVE_TTS_PROTOCOL` 与模板字段；用上游文档核对请求体 |
| Muse 轮询超时或未知状态 | 生成队列慢、模型加载中或响应结构变化 | 调大 `MUSE_POLL_SECONDS` 前先确认任务未计费重复提交；记录最后状态与任务 ID（不要写密钥）；未知状态需核对上游字段 |
| RedFox `INSUFFICIENT_BALANCE`（3201/3202）或限流 | 余额不足或触发限流 | 停止重试，充值/等待后由授权人决定是否重跑一次；不要把失败算作通过 |
| 微信 `errcode=40013/40125/40001` 等 | AppID/AppSecret 错误、IP 白名单或凭据过期 | 在公众号后台核对测试账号与 IP 白名单；脚本不会写草稿，修复后重新只读探测 |
| `请求超时` / `网络连接失败` | 网络、代理、防火墙或本机服务未启动 | 检查服务进程与监听端口、系统代理；本机 ComfyUI/StoryDiffusion 先访问 `/system_stats` 或 `/health`；不自动重试，确认后人工重跑 |
| 报告写入失败 | 路径不可写或指向非法位置 | 使用默认 `.artifacts/live/` 或仓库内可写相对路径；不要写到受控目录之外 |
| `未知参数` / `未知 service` | 参数拼写错误 | 运行 `--list` / `--help` 核对 ID（`text,image,tts,comfyui,storydiffusion,muse,redfox,wechat`） |

## 8. 收尾清理

- 删除或清空仓库根目录 `.env.live.local`；使用过环境变量的终端关闭会话。
- 删除本轮测试在应用设置中心新建的测试后端/公众号账号，或保留在受控测试配置中并轮换密钥；不要在真实用户工作区留下测试配置。
- 确认未把 `.env.live.local`、`.artifacts/live/`、含账号或真实提示词的截图加入暂存区；提交前检查 `git status --short`、`git diff --cached --check` 并运行 `pnpm check:privacy`。
- RedFox 测试若写入了本机今日缓存，可在应用内清除缓存或使用独立测试数据目录；不要误删用户真实数据。
- 未授权或无法验证的服务保持未勾选并在 [NEXT.md](NEXT.md) 记录断点，待条件具备后补测。
