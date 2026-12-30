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
