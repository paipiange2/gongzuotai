# Windows 独立版交付验收报告（内测构建）

状态：**本地可验证范围内测交付物已生成；对外正式发布仍被外部条件阻塞，不冒充正式版完成。**

## 1. 交付物与校验

| 交付物 | 位置 / 说明 |
|---|---|
| Windows x64 安装包 | `.artifacts/windows/paipiange-Setup-0.5.5-x64.exe` |
| 安装包校验 | 同名 `.sha256`：`62e14a54f01aff09ceca216dbb36d7237a389bbc279369df4e065245efbae3b5` |
| 桌面 SBOM | `.artifacts/windows/DESKTOP_SBOM.json`，258 个组件，含安装包摘要与应用文件清单 |
| FFmpeg 源码提供说明 | 安装目录 `resources/ffmpeg-notices/SOURCE-OFFER.txt`，记录 FFmpeg 7.1 GPLv3 上游 commit `b08d7969c5` |
| 用户手册 | [USER_GUIDE.md](USER_GUIDE.md) |
| Windows 使用说明 | [WINDOWS.md](WINDOWS.md) |
| 迁移指南 | [MIGRATION.md](MIGRATION.md) |
| 发行与许可说明 | [DISTRIBUTION.md](DISTRIBUTION.md)、[RESOURCE_LICENSES.md](RESOURCE_LICENSES.md) |
| 许可确认清单（待签署） | [LICENSE_CONFIRMATION_CHECKLIST.md](LICENSE_CONFIRMATION_CHECKLIST.md)，覆盖 63 个待项目方确认文件与 FFmpeg/Remotion 法务复核问题、签署记录及关闭流程 |
| 外部服务实测手册 | [EXTERNAL_LIVE_TEST.md](EXTERNAL_LIVE_TEST.md)，配套 opt-in 脚本 `scripts/live-services.mjs`（默认只读探测，`--full` 需显式计费授权） |
| 功能矩阵对账 | [FEATURE_MATRIX.md](FEATURE_MATRIX.md) |
| 验收与断点记录 | [ACCEPTANCE.md](ACCEPTANCE.md)、[NEXT.md](NEXT.md) |

## 2. 已通过验证

- **类型与构建**：`pnpm typecheck`、`pnpm typecheck:desktop`、`pnpm build:desktop`、`pnpm package:win` 通过。
- **离线回归**：`pnpm exec vitest run --exclude "src/host/openmontage/**" --maxWorkers 2` 通过 176 个文件、1325 项，1 项按环境跳过。
- **Electron 三阶段 smoke**：SQLite 写入、中文 FormData、Range、流式夹具、取消、旧版预检、历史视频归档、基础视频草稿与本地提交、离线功能矩阵、14 个工作区导航渲染、`externalRequests: 0`、后台故障恢复、托盘、1280×774 与 440px 减少动画布局、重开、凭据脱敏、备份恢复与原工作区保留均通过。
- **本地成片**：`node desktop/video-smoke.mjs` 通过；640×360 12 帧 H.264+AAC、旁白 SRT、程序化配乐、取消、随包中文字体实际加载、无黑帧；竖屏 360×640 6 帧含静音 AAC；无音频输出仍含静音 AAC 轨。ComfyUI 假服务帧序列/取消单测通过。
- **安装包生命周期**：`pnpm smoke:installer` 通过；核对安装包 `.sha256`，含中文和空格路径静默安装、随包 FFmpeg/说明/字体/OFL 文件存在、快捷方式与卸载注册表项创建、清洗 `PATH` 与宿主/开发环境后启动安装版并创建 SQLite、安装版视频 smoke、覆盖升级保留数据、静默卸载、快捷方式与注册表清理、卸载后用户数据保留，以及首次卸载后的静默重装、数据保留、重装版启动存活与二次静默卸载清理，输出 `sanitizedEnv: true`、`reinstalled: true`、`reinstalledLaunch: true`、`dataPreservedAfterReinstall: true`、`uninstalledAfterReinstall: true`、`shortcutsRemovedAfterReinstall: true` 与 `ok: true`。
- **浏览器草稿往返**：Electron smoke 实际执行导出下载、清空 localStorage 后通过文件输入导入并核对键值恢复，输出 `browserDrafts: true`。
- **安装包完整性**：`installer-smoke` 核对安装包同名 `.sha256` 实算摘要，并检查随包中文字体与 OFL 文件，输出 `sha256Verified: true`。
- **隐私与凭据**：`pnpm check:privacy` 通过；Electron smoke 验证 SQLite/响应/备份中凭据不落盘或已脱敏；提交前检查暂存差异与密钥模式。

## 3. 未完成项与外部阻塞

| 条目 | 当前状态 | 阻塞条件 / 下一步 |
|---|---|---|
| P0.3b 资源许可 | 177 个文件逐项登记与门禁已落地；117 cleared，63 待项目方确认，2 待法务复核；待确认问题、签署表与关闭流程已写入 [LICENSE_CONFIRMATION_CHECKLIST.md](LICENSE_CONFIRMATION_CHECKLIST.md) | 项目方按清单确认图片/数据集生成条款与来源；法务按清单复核 FFmpeg GPLv3 与 Remotion 许可；取得受控审批记录后更新 `resource-licenses.json` 并跑 strict |
| P1.3b 干净 Windows | 本机安装版已在清洗环境变量下启动与视频成片 | 真正无开发工具、无 Harness/Node/Python/FFmpeg 的干净 Windows 10/11 x64 测试机上复验并记录 |
| P4.2 外部服务实测 | 离线连接器、缓存、错误分类与契约测试通过；实测脚本与 10 项模拟契约测试已落地，默认只读探测、`--full` 需显式 `PAIPIANGE_LIVE_BILLED=1`，不自动重试、不写草稿/发布、报告脱敏，操作手册见 [EXTERNAL_LIVE_TEST.md](EXTERNAL_LIVE_TEST.md) | 按手册使用授权测试账号逐项实测文字/图片/配音/公众号/RedFox/Muse/ComfyUI/StoryDiffusion，保存脱敏报告与 UI 配套结果；不得真实群发；支付与限流需授权；未实测前保持未勾选 |
| P5.1 Remotion/ComfyUI | HTML 与 ComfyUI 帧序列路径已实测；桌面 UI 禁用未打包的 Remotion | Remotion 运行时/浏览器与许可未解决；ComfyUI 为用户自配服务，需在用户机器实测工作流 |
| P6.2b 干净机迁移 | 旧库导入、浏览器草稿、外部引用跳过与备份回滚已单测与 smoke | 干净 Windows 机器上完整迁移/断网/断电中断复演 |
| P7.1b 签名与自动更新 | 未签名内测安装包；离线回退提示已实现 | 代码签名证书、时间戳、签名更新清单与托管、失败回滚通道 |
| P7.2 试用 | 本机安装/升级/卸载、重装、二次卸载和视频 smoke 已通过 | 干净机与 1–2 名真实用户小范围试用，收集错误并修复 |
| P7.3 最终交付 | 手册、迁移、许可、SBOM、校验与内测验收报告已齐 | 关闭上述阻塞后替换最终签名安装包、重生成 SBOM/`.sha256` 并签署正式验收结论 |

## 4. 已知功能差异（按总控计划声明）

- OpenMontage 引擎安装/升级、Agent 编排与专属流水线延期，仅保留旧项目/素材归档与可转基础视频草稿的入口。
- Remotion 独立运行资源未随包交付；基础视频 HTML 与 ComfyUI 路径可用。
- Muse2API 远程视频/付费新成片不冒充本地等价能力；保留历史成片、任务查询与本地工作流。
- 在线模型、微信、RedFox、Muse、ComfyUI、自定义 TTS、叠号等依赖用户配置的外部服务，不承诺离线提供。
