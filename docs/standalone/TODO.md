# Windows 独立版进度（app）

以 [总控计划](PLAN.md) 为范围，以 [基线矩阵](BASELINE.md) 为对账入口。每项通过后立即勾选并记录验证；未完成项保持空框。开发工作区 `app`；原插件分支保持独立。对外发布以前需完成 P7。

- [x] P0.1 冻结发布标签 v0.5.5（`d258b23`）和开发基点 `0467143`，建立 `app` 工作区。
- [x] P0.2 识别并隔离叠号面板、分集归档、MCP、接口、凭据设置及工具目录的工作区增量；只迁源码与文档。
- [x] P0.3a 登记 14 组功能、路由落点、宿主依赖和数据，并准备虚构离线工程。
- [ ] P0.3b 完成逐资源再分发许可对账。（逐资源清单与门禁已落地：177 个受管文件登记 SHA-256/许可/来源证据/状态，15 个资源组与 5 个运行时组件；字体 OFL、videoEngine/writing-styles/gzh-pipeline MIT、StoryDiffusion 适配器与 Electron/better-sqlite3 已核实，`pnpm licenses:resources` 通过；严格门禁仍余 63 个图片/数据集待项目方确认、FFmpeg GPLv3 与 Remotion 许可待法务复核；待确认问题、签署记录与关闭流程见 [LICENSE_CONFIRMATION_CHECKLIST.md](LICENSE_CONFIRMATION_CHECKLIST.md)，全部关闭前保持空框）
- [x] P0.4 记录插件基线类型检查、构建及测试。
- [x] P1.1 独立窗口、沙箱、私有路由及后台 MessagePort 流和取消。
- [x] P1.2a SQLite 实际写入和重启；中文 FormData、Range。
- [x] P1.2b 可安全导出和恢复的 SQLite 备份、受管素材及大文件（已测 65 MiB）。
- [x] P1.3a 本机工具实际逐帧渲染短 MP4；生成最小 NSIS x64 包。
- [ ] P1.3b 干净 Windows 安装后无开发工具渲染、真实模型流。
- [x] P2.1 共享服务装配与原插件鉴权回归；桌面自有存储、路由、生命周期。
- [x] P2.2 单实例、托盘、任务退出协调、故障检测与数据恢复；后台异常重启后保留中断任务与局部结果，需手动继续。
- [x] P3.1 模型注册、能力、直连、即时和队列一致性、取消和重试。（`src/host/modelRegistry.ts` 与 `/api/paipiange.models.registry` 输出脱敏模型/能力矩阵；`textBackend.ts` 统一即时与队列后端解析且不静默切换；`modelErrors.ts` 提供鉴权/限流/超时/取消/网络结构化错误，队列按 `retryAfterMs` 重试、鉴权失败不重试；`BackendManager` 展示能力标签；新增 30 项单测与 Electron smoke 注册表/backendId 即时流检查通过；真实供应商账号实测仍归 P4.2）
- [x] P3.1a 直连文字模型发现、流式取消及队列中断后按原后端继续；验证使用本机传输夹具。
- [x] P3.2a 常用后端设置接入 Windows 凭据保护，验证 SQLite 无凭据、API 脱敏。
- [x] P3.2b 审计全部第三方配置、日志和导出；迁移非敏感配置：9 类受保护设置均经凭据库、SQLite 不落密钥；任务/发布尝试/备份/旧库导入的 JSON、结果与错误文本，以及文字/ComfyUI/Muse 上游错误信息统一脱敏（含 URL 凭据、Bearer、常见密钥格式和敏感查询参数）；备份与旧库迁移仅保留可移植偏好及 `textgen` 的 provider/model，剔除凭据与 URL 凭据，测试扫描导出的 SQLite 原始字节确认不含夹具密钥。应用日志仅使用脱敏后的 OpenMontage 日志且无凭据落盘；导出服务只写用户内容。
- [x] P3.2b-a 验证 9 类受保护设置单独写入凭据库，SQLite 不保留对应配置；前端摘要与后端投影脱敏单测已扩展覆盖文字/图片/TTS 后端与公众号/StoryDiffusion/RedFox 摘要；发布、备份、迁移与第三方错误信息的统一脱敏由 P3.2b 补齐并回归。
- [x] P4.1 按功能矩阵逐项迁移、联动与离线验收。逐项入口/接口/数据/离线证据/差异见 [功能矩阵](FEATURE_MATRIX.md)；独立版视频队列/即时路由按显式直连文字后端解析且不静默切换；Electron smoke 新覆盖 gzh/童话书项目生命周期、模板与灵感、素材归档恢复、电商、发布历史、离线目录及 14 个工作区导航渲染，`externalRequests: 0`；排除延期的 OpenMontage 后全量 176 文件 1325 项通过。真实外部服务实测仍归 P4.2，Remotion/ComfyUI 剩余路径归 P5.1。
- [x] P4.1a 项目中心：SQLite 项目、草稿归集、最近编辑记录和工作台入口；API、重启和窄屏验收通过。
- [ ] P4.2 授权外部服务逐项实测，标记差异和未验证项。（实测脚本 [scripts/live-services.mjs](../../scripts/live-services.mjs) 与 10 项模拟契约测试已落地，覆盖文字/图片/TTS/ComfyUI/StoryDiffusion/Muse/RedFox/微信公众号；默认只读探测，`--full` 需显式 `PAIPIANGE_LIVE_BILLED=1`，不自动重试、不写公众号草稿/不发布、报告脱敏写入忽略目录；操作手册见 [EXTERNAL_LIVE_TEST.md](EXTERNAL_LIVE_TEST.md)；尚未使用授权账号执行实测，保持空框）
- [x] P5.1a HTML 本地成片：内置 Electron 渲染器、随包 FFmpeg/FFprobe、离线 Windows 语音与 SRT 字幕、程序化配乐、取消及打包版资源连通实测通过。
- [ ] P5.1 HTML、Remotion、ComfyUI 本地成片及字幕、配音、取消；工具资源许可。（HTML 渲染验证随包中文字体实际加载、无黑帧、AAC 静音轨及竖屏 smoke；ComfyUI 帧序列经本机假服务、FFmpeg 编码和 ffprobe 12 帧/64×64 与取消实测；Remotion 未打包；ComfyUI 需用户配置；FFmpeg 再分发许可待法务复核）
- [x] P5.2a 桌面不启动 OpenMontage 探测，阻断新远程视频，保留基础视频入口。
- [x] P5.2b 逐工坊基础视频草稿：公众号、漫画、童话书、热点、电商在独立版保存本地草稿并打开基础视频；五大构建器单测与 Electron smoke 草稿恢复/配乐/旁白默认检查通过。历史视频项目在“作品与素材 → 创作记录 → 历史视频项目”只读归档，展示项目记录与已入库素材，归入素材库的文件用下载按钮读取；单测和 Electron smoke 通过。独立版视频提交按钮已接到本地渲染流程，不再弹出外部工具跳转；设置页在独立版不加载远程轮播图，渲染器外部请求数为 0。
- [x] P6.1 只读旧库迁移、草稿导出、非敏感设置映射及预检：`desktop/legacyImport.ts` 隔离复制旧库与受管素材、脱敏/过滤凭据设置、暂停中断任务并待重启切换；`browserDrafts.ts` 白名单导出/导入浏览器草稿，单测通过。
- [x] P6.1a 设置中心预检旧库：只读检查版本、统计业务记录与缺失素材、估算磁盘下限，报告不返回来源路径或配置内容。
- [x] P6.2a 已保存作品和受管素材备份、校验、恢复切换与中断回滚。
- [ ] P6.2b 浏览器草稿、受管目录外项目引用的覆盖检查，干净机复验。（草稿白名单与外部引用跳过已实现并单测；Electron smoke 新增设置中心导出下载、清空后导入恢复的真实往返检查 `browserDrafts: true`；干净 Windows 机器复验待做）
- [x] P7.1a 生成 Windows x64 内测原型安装包。
- [x] P7.1a-续 建立新的安装包并记录 SHA-256；未签名，仅供内测。
- [ ] P7.1b 签名安装和更新、失败时离线回退。（更新检查已加 8 秒超时和离线可用/手动安装回退提示；代码签名证书与签名自动更新通道仍缺）
- [ ] P7.2 干净机、升级/卸载、隐私、全量回归及小范围试用。（本机隔离目录静默安装、离线启动、覆盖升级、数据保留、安装版视频 smoke、静默卸载与快捷方式/注册表清理、首次卸载后静默重装/数据保留/重装版启动/二次卸载清理已通过；干净 Windows 虚拟机、全量回归与小范围试用仍缺）
- [ ] P7.3 手册、迁移指南、许可、SBOM 与最终交付证据。（用户手册、迁移指南、桌面 SBOM 生成与 258 组件清单已落地；FFmpeg 对应源码说明 `SOURCE-OFFER.txt` 已随包复制并记录上游 commit；内测交付验收报告 [RELEASE_ACCEPTANCE.md](RELEASE_ACCEPTANCE.md) 已列出交付物、校验摘要、已通过验证与外部阻塞；GPLv3 源码提供/法务复核、内置素材再分发许可、干净 Windows/签名/试用关闭后的正式验收结论仍待完成）

续做：先读 [验收和续做记录](ACCEPTANCE.md) 与总控计划，执行 `git status --short --branch`。完整发布仍需干净测试系统、签名证书和授权外部测试账号。
