# Windows 原型验收和续做记录

此分支产出可安装的 x64 原型，尚未达到总控计划的正式发布门槛。构建和测试均使用独立工作区。示例内容虚构；测试服务属于传输夹具，不代表供应商联调或生成结果。

| 验收 | 命令 / 证据 | 结果 |
|---|---|---|
| 基线 | `pnpm typecheck`、`pnpm build:preview`、`pnpm build:plugin` | 通过 |
| 基线全量测试 | `pnpm test --reporter=dot` | 1685 通过、2 跳过、7 失败。失败来自 OpenMontage：3 个子进程超时、4 个 Python 3.11 环境初始化失败 |
| 宿主接口等定向回归 | `pnpm exec vitest run src/host/muse/DiehaoBatch.test.ts src/host/api/routes src/host/openmontage/HostApi.e2e.test.ts --maxWorkers 2` | 111 通过 |
| 存储、队列、模型、视频和路由回归 | `pnpm exec vitest run src/host/muse/DiehaoBatch.test.ts src/host/api/routes src/host/storage src/host/queue src/host/textgen src/host/videogen --maxWorkers 4` | 366 通过、1 跳过 |
| 桌面 MVP 构建 | `pnpm typecheck:desktop`、`pnpm build:desktop`、`pnpm package:win` | 使用独立的 Electron 44.7.0 构建入口，并生成 x64 NSIS 安装包 |
| Electron 端到端 | `./desktop/smoke.ps1` | 窗口、路由方法、中文 FormData、Range、真实 SQLite 写入和第二次启动、传输夹具 SSE 分块和取消、凭据保护和响应脱敏通过 |
| UI | 同一 Electron 验收脚本 | 1280×774、440px 窄屏和减少动画模式通过基础布局检查；DPI 与全工具键盘验收待跑 |
| 本地视频 | `node desktop/video-smoke.mjs` | 明确标注的离线工程，经本机 Chromium 截图与 FFmpeg 得到 640×360、12 帧、1 秒的 H.264；生产包仍需补齐视频工具的分发 |

开发恢复命令：根目录运行 `pnpm install --frozen-lockfile`，然后执行 `npm --prefix desktop ci` 和 `npm --prefix desktop exec -- install-electron`；再执行 `pnpm typecheck:desktop`、`pnpm build:desktop`、`./desktop/smoke.ps1`。安装包在 `.artifacts/windows/`，数据和测试输出不入库。用户数据默认在 `%LOCALAPPDATA%\paipiange`；独立版可在设置中导出与恢复已保存作品；未保存的浏览器草稿不在此备份范围。

续做顺序：补 P1 的备份、大文件及干净机验证；P2 托盘、退出任务协调与异常恢复演练；P3 真模型、图片、TTS、队列绑定及第三方凭据覆盖；P4 按矩阵和测试账号对齐；P5 落地有分发依据的 FFmpeg/Chromium、Remotion、ComfyUI；P6 迁移和可回滚的备份；P7 签名更新、升级回退与试用。OpenMontage 高级能力按计划延期。

资源依赖：Electron Windows x64 固定在 44.7.0；SQLite 使用独立运行时验证过的 12.11.1 绑定，`.node` 在 ASAR 外；源码内置资源仍需逐项补齐再分发依据；本机 Edge/Chrome、FFmpeg/ffprobe 仅用于当前验证，没有当作安装包自带资源。Remotion 尚未打包；ComfyUI 仍需要用户配置的服务。构建包中的资源不得包含用户素材、凭据、数据或日志。最终第三方声明及独立版 SBOM 尚需补齐。

打包版补充验收：启动 `win-unpacked` 中的程序并使用隔离测试目录。Chromium 端加载真实工作台根组件，私有健康接口返回 `ok: true`；SQLite `quick_check` 返回 `ok`。检查了 109 个 ASAR 条目，无环境文件、SQLite、日志、用户存储目录和开发模块。安装包相邻的 `.sha256` 可用于校验。以上为本机验证，不代替干净 Windows 新装、升级与卸载。

备份验收：`pnpm exec vitest run desktop/workspaceBackup.test.ts --maxWorkers 2` 验证 65 MiB 文件、SQLite WAL 快照、校验失败与切换中断回滚；`./desktop/smoke.ps1` 在 Windows Electron 中走私有路由与三次启动，以受控目录选择夹具验证导出、恢复、凭据排除和原工作区保留。设置页在 1280×774、440px 和减少动画模式下通过布局检查。凭据、缓存、浏览器草稿、OpenMontage 目录不进便携备份。
项目中心验收：`pnpm exec vitest run src/host/storage/projectRepository.test.ts` 验证项目与草稿成员关系；`./desktop/smoke.ps1` 验证项目创建、加入当前草稿、重启后列表保留。项目表在启动时幂等创建，不改变既有 schema 版本 39。

桌面生命周期验收：`./desktop/smoke.ps1` 在虚构文字任务写入局部结果后终止后台。新后台校验数据库并恢复连接；任务保留局部结果并暂停，手动继续后才发起第二次请求。关闭窗口隐藏，二次启动事件恢复窗口。托盘明确退出时有活动任务提示；物理休眠、会话注销和长期卡死的整机演练留在 P7.2。

文字模型与凭据验收：桌面 smoke 检查保存的直连模型可枚举、即时流可取消、后台任务可按原后端继续。`sensitiveSettingsAudit.test.ts` 检查 9 类保护设置写入凭据库，SQLite 无对应记录。图片、TTS、第三方日志与完整导出审计仍待做；本机夹具不代替真实供应商账号。

旧库预检验收：`desktop/legacyPreflight.test.ts` 验证可读取 WAL 中已提交的数据、统计缺失及大小不符的受管素材、跳过外部引用，并拒绝过新的库。源 SQLite 和 WAL 文件内容保持不变。Windows smoke 验证设置按钮、私有接口及 1280×774、440px 和减少动画模式。预检不执行导入。

本地渲染打包验收：`PAIPIANGE_FFMPEG_DIR=<本机完整 FFmpeg 目录> pnpm package:win` 将 `ffmpeg.exe`/`ffprobe.exe` 与版本、LICENSE、README 复制到桌面资源并写入文件清单和安装包。`node desktop/video-smoke.mjs` 使用内置 Electron 渲染模式（`PAIPIANGE_RENDER_MODE=1`）逐帧截图、随包 FFmpeg 编码，实测 Windows 本机离线语音旁白 + SRT + 程序化配乐混音得到 640×360、12 帧、1.024 秒、H.264 + AAC 的 MP4，并验证渲染中止会终止子进程；同一脚本对 `win-unpacked` 打包版可执行文件和 `resources` 再跑通过。安装包为未签名内测包，FFmpeg 为 GPLv3 构建，再分发合规复核仍待完成。

旧版迁移与草稿验收：`pnpm exec vitest run desktop/legacyImport.test.ts src/client/app/browserDrafts.test.ts --maxWorkers 2` 验证旧库与受管素材只读复制、源库不变、外部引用跳过、缺失/大小不符或非空目标拒绝、受保护设置不迁移、任务暂停并清除密钥样式内容、切换后导入内容完整且无迁移快照残留；浏览器草稿白名单导出/导入拒绝未知字段与超限文件。Electron smoke 检查设置页新增“导入旧版数据”“导出浏览器草稿”“导入浏览器草稿”控件可见且高度不小于 44px。旧库导入菜单的干净机全流程复验仍待 P6.2b/P7.2。

基础视频草稿与归档验收：`pnpm exec vitest run src/client/app/desktopBasicVideo.test.ts src/host/desktopVideoArchive.test.ts --maxWorkers 2` 验证五大来源草稿裁剪、字段映射与只读历史归档过滤已入库素材、未托管产物计数。Electron smoke 验证 `desktop.videoarchive` 私有接口、创作记录中的历史视频项目页签、基础视频草稿恢复，以及独立版配乐默认勾选可切换、旁白音色禁用并提示本机离线语音。旧版视频项目仅显示数据库记录和关联素材库文件，OpenMontage 工作目录与未入库渲染文件明确标注不可用。

最新内测包复验：使用本机完整 FFmpeg 7.1 重新执行 `pnpm package:win` 生成 `paipiange-Setup-0.5.5-x64.exe`，安装包 SHA-256 为 `3de277c6f36898b18726f225a0b29048d456295d36e4fd63a3891a27505172c8`，同步更新同名 `.sha256` 与 `.artifacts/windows/DESKTOP_SBOM.json`（258 个组件，含安装包摘要与应用文件清单数量）。针对 `win-unpacked` 可执行文件及随包 `resources` 复跑 `desktop/video-smoke.mjs`，得到 640×360、12 帧、1.024 秒、H.264 + AAC、含旁白 SRT 且中止可取消的 MP4。安装包仍未签名，FFmpeg GPLv3 再分发合规、干净 Windows 安装/升级/卸载与用户试用仍属 P7.1b/P7.2 缺口。

独立版完善验收：`DesktopVideoArchive` 的素材操作改为同源读取 Blob 下载并给出成功/失败提示，避免 Electron 拒绝 `target="_blank"` 的相对应用链接。`desktop/generate-sbom.mjs` 增加重复/必需 `bom-ref` 校验，并自动在安装包旁写出与当前安装包一致的 `.sha256`。`sensitiveSettingsAudit.test.ts` 新增测试确认 `listBackends/getBackend/createBackend/updateBackend/getWechatChannelSummary/getImageGenSummary/getStoryDiffusionSummary/getRedFoxSummary/saveWechatAccount` 不含夹具密钥且保留 `hasApiKey/hasAppSecret/hasToken`，同时宿主侧内部 getter 仍可读取密钥。`desktopBasicVideo.test.ts` 与 smoke 验证不支持的来源画风归一为空并用“参考风格”说明保留，草稿恢复同样归一。修复独立版`AI 视频工坊`提交仍走旧外部跳转弹窗的问题：提交调用本地 `submitVideo`，校验主题与文字后端，生成中按钮可停止，按钮最小高度 44px；删除废弃跳转弹窗与样式。Electron smoke 监听渲染器外网请求，发现独立版设置页仍加载 jsDelivr 默认远程轮播图，已改为独立版离线仅使用内置默认图与本地图片，复跑后 `externalRequests: 0`、全部三阶段 smoke 与 1280×774/440px 减少动画布局检查通过。

完善轮次重打包复验：使用本机 FFmpeg 7.1 重新执行 `PAIPIANGE_FFMPEG_DIR=<本机 FFmpeg 目录> pnpm package:win`，生成新的 `paipiange-Setup-0.5.5-x64.exe`，SHA-256 为 `0102fda74264fd04a3e2ef94fd5a4574482fd658397359def48c6b3b73fd58c5`，同名 `.sha256` 自检 OK，`DESKTOP_SBOM.json` 同步为 258 个组件并记录安装包摘要。基于新 `win-unpacked` 的打包版执行 `desktop/video-smoke.mjs` 通过：640×360、12 帧、1.024 秒、H.264 + AAC、旁白 SRT 且取消有效。未签名、FFmpeg GPLv3 再分发合规及干净 Windows 回归仍属未完成项。

安装包生命周期与离线回退验收：新增 `desktop/ffmpeg-source-offer.txt` 并由 `desktop/build.mjs` 复制为 `resources/ffmpeg-notices/SOURCE-OFFER.txt`，记录 FFmpeg 7.1 GPLv3 构建来源、上游 commit `b08d7969c5` 与源码获取说明；`DISTRIBUTION.md`/`THIRD_PARTY_NOTICES.md` 同步记录。重跑 `PAIPIANGE_FFMPEG_DIR=<本机完整 FFmpeg 目录> pnpm package:win` 生成安装包，SHA-256 为 `15c320aeeb648a18364b8cff05dadfff721f4810b6748cf11a545b61df23aa98`，SBOM 258 个组件。新增 `desktop/installer-smoke.ps1`（`pnpm smoke:installer`）在隔离临时目录（含中文和空格安装路径）完成静默安装、内置文件与源码说明核验、桌面/开始菜单快捷方式与卸载注册表项创建、安装版离线启动并创建 SQLite、基于安装后可执行文件与随包资源的 `video-smoke`（640×360、12 帧、1.024 秒、H.264+AAC、旁白 SRT、可取消）、同目录覆盖升级、隔离用户数据库与标记保留、静默卸载、安装目录与快捷方式/注册表清理以及卸载后用户数据保留，结果全部通过。`UpdateCheck.tsx` 为更新检查增加 8 秒超时，并在离线失败时提示当前版本可继续离线使用、升级先导出备份并核对 `.sha256` 后手动安装；`UpdateCheck.test.ts` 验证版本比较。`pnpm typecheck`、`pnpm typecheck:desktop`、定向单测 10 项、桌面三阶段 smoke（含零外部请求与 1280×774/440px 减少动画布局）及 `pnpm check:privacy` 均通过。最终重打包将更新后的 Windows 指南一并放入安装包，并同步更新 `.sha256` 与 SBOM。代码签名、签名自动更新、干净 Windows 虚拟机安装/升级/卸载复验与 FFmpeg GPLv3 法务/源码提供仍属未完成项。
凭据与迁移脱敏验收（P3.2b）：新增共享 `src/host/storage/secretScrub.ts`，统一清理凭据样式键、URL userinfo、Bearer、`sk-`/GitHub/AWS/Google/Slack 密钥格式与敏感查询参数；任务仓储在入队、进度、成功/失败/取消写入前脱敏 input/result/queuePayload/error，发布仓储脱敏 attempt request/result/error 与 publish item last_error；备份导出/恢复与旧库导入改用同一脱敏器扫描全部 JSON 与敏感文本列，且可移植设置经字段白名单只保留偏好与 `textgen` 的 provider/model（剔除 apiKey/token 与 URL 凭据）；文字直连、ComfyUI 视频与 Muse 客户端的上游错误摘要统一脱敏。`pnpm exec vitest run src/host/storage/secretScrub.test.ts desktop/workspaceBackup.test.ts desktop/legacyImport.test.ts src/host/storage/publishRepository.test.ts src/host/storage/storage.test.ts src/host/textgen/textGenService.test.ts src/host/videogen/comfyVideo.test.ts src/host/muse/MuseApiClient.test.ts` 54 项通过；导出的 SQLite 原始字节与恢复后的数据库均不含夹具密钥；`pnpm typecheck`、`pnpm typecheck:desktop`、`pnpm build:plugin`、`pnpm build:desktop`、`pnpm check:privacy` 通过。安装包需在后续重打包时纳入本次脱敏改动。

资源再分发许可对账验收（P0.3b 进行中）：新增 `scripts/check-resource-licenses.mjs` 与 `docs/standalone/resource-licenses.json`、`RESOURCE_LICENSES.md`，对受管目录的 177 个文件（约 62.59 MiB）逐文件登记 SHA-256、许可声明、来源证据与复核状态，并登记 Electron、better-sqlite3/SQLite、FFmpeg、Remotion 与 Windows SAPI 5 个运行时组件。字体 OFL-1.1、videoEngine 87 个 MIT 文件、khazix 与 gzh-pipeline 规则、StoryDiffusion 适配器与 3 个已核实组件共 117 条为 `cleared`；5 张轮播图与 3 张情侣漫画参考图内嵌 C2PA 元数据确认由 ChatGPT gpt-image 生成，其余图片/视频风格数据/提示词与工具数据集缺少逐条来源记录，共 63 条标记 `pending-owner-confirmation`；FFmpeg GPLv3 与 Remotion License 共 2 条标记 `pending-legal-review`。`pnpm licenses:resources` 校验覆盖、哈希与报告同步通过；`pnpm licenses:resources:strict` 按预期失败并列出 65 个待确认/待法务条目，防止未完成许可复核时误发布。门禁已接入 `prepack`、`prepublishOnly`、`release` 与 `package:win`。P0.3b 仍需项目方确认素材权属/生成条款与逐条数据来源，并由法务复核 FFmpeg/Remotion 后再勾选。

模型注册与一致性验收（P3.1）：新增 `src/host/modelRegistry.ts` 与 `GET /api/paipiange.models.registry`，按后端种类输出脱敏的模型列表、能力矩阵（文字/流式/视觉/图片/参考图/视频/语音/本地/远程）、缺失配置项与参考图能力说明，不包含任何 API Key。新增 `src/host/textgen/textBackend.ts` 统一解析 `llm-text` 直连、Muse 聊天与插件 Host 路由：即时 `/textgen.generate`、`/textgen.enqueue` 与后台队列共用同一解析，独立版显式后端缺失直连地址、模型或聊天能力时直接报错且不切换其他后端。新增 `src/host/textgen/modelErrors.ts`，对 401/403、429（解析 `Retry-After`）、408、5xx、网络、超时和取消返回结构化 `ModelCallError`；队列将 429/5xx/超时标记为可重试并按 `retryAfterMs` 排期，鉴权/配置错误立即失败，错误文本经脱敏不泄露密钥。`DesktopLlm` 与直连文字服务使用同一错误分类并补齐缺模型校验。`BackendManager` 根据注册表显示能力标签和待配置原因。`pnpm exec vitest run src/host/textgen/modelErrors.test.ts src/host/textgen/textBackend.test.ts src/host/textgen/DesktopLlm.test.ts src/host/modelRegistry.test.ts src/host/queue/generationHandlers.text.test.ts src/host/textgen/textGenService.test.ts --maxWorkers 2` 30 项通过；相关路由/队列/文字/图片/故事书/漫画回归 27 个文件 244 项通过；`pnpm typecheck`、`pnpm typecheck:desktop`、`pnpm build:plugin`、`pnpm build:desktop` 通过；Electron smoke 三阶段通过，新增校验模型能力注册表脱敏与 `backendId` 即时流，保持 `externalRequests: 0` 和 1280×774/440px 减少动画布局检查。真实供应商账号、限流/长时断网与授权外部服务实测仍归 P4.2。

本地成片与独立版视频提交流程验收（P5.1/P4.1 进行中）：`renderer.ts` 新增随包中文字体注入，`desktop/build.mjs` 将 `NotoSansSC-VF.woff2` 与 `SourceHanSerifSC-Heavy.woff2` 及其许可复制到 `resources/fonts`，生成的 HTML 视频以 data URI `@font-face` 离线加载；`rendererFonts.test.ts` 验证注入内容，`node desktop/video-smoke.mjs` 验证 `bundledFonts: true` 及新增 360×640、6 帧竖屏 H.264 输出（原 640×360、12 帧混合 AAC/旁白 SRT/取消检查保持通过）。新增 `videoGenService.comfy.test.ts` 用本机 HTTP 假 ComfyUI 返回 12 张真实 64×64 PNG 帧，经 `ComfyVideoGenerator` 与 FFmpeg 输出 H.264 MP4，ffprobe 确认 64×64、12 帧；`videoGenService` 改为按首帧 PNG IHDR 报告实际宽高，并验证历史轮询期间中止返回取消错误。独立版视频队列与即时 `/video.generate` 改为通过 `resolveSavedTextBackend` 解析显式直连文字后端默认模型，缺失/非直连后端直接报 `text_backend_unavailable` 不静默切换，且保留用户选择的配乐；`generationHandlers.video.test.ts` 与 `generationHandlers.text.test.ts`、`textBackend.test.ts` 共 16 项通过，`pnpm typecheck`、`pnpm typecheck:desktop` 通过。Remotion 仍不在包内，ComfyUI 仍为可选用户配置服务，FFmpeg GPLv3 再分发合规与干净 Windows 复验仍待完成。
