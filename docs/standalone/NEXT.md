# 续做顺序与断点

先补已经承诺的基础流程，再做项目中心和派生能力。每个可独立验收的结果通过后勾选，仍有缺口的总控条目继续保留空框。

- [x] 备份：应用内导出数据库与受管作品文件，完整性预检，恢复后重启并保留原工作区；用虚构数据实测。
- [ ] 本地渲染：验证安装版浏览器与 FFmpeg 连通，完成所选运行资源的分发核对；开放路径须能真实成片。
- [ ] Windows 安装：验证安装、离线启动、重装保留数据；干净环境、升级回滚和签名按总控单列。
- [x] 项目中心：创建项目、归集既有草稿、记录最近编辑并从工作台继续；数据库、API 和 Electron 重启验收通过。
- [x] 托盘和后台恢复：后台被强制终止后连接恢复，保留部分结果，用户确认继续前不重发已开始的任务。
- [x] 旧版数据预检：设置中心选择旧目录，核对业务记录和受管素材。
- [x] 旧版迁移：隔离只读复制旧库、映射非敏感设置并脱敏、复制受管素材、暂停中断任务与重启切换已单测；浏览器草稿白名单导出/导入已单测。
- [ ] 后续：跨平台内容版本、长视频切条、素材检索、导出预检与交付包。

已完成：通过独立版设置导出/恢复；真实 SQLite 和 65 MiB 文件回归、校验失败、切换中断回退、Electron 三次启动均通过。备份不包含浏览器侧草稿、凭据、独立引擎资源及其文件。

当前断点：旧库导入、浏览器草稿导出、逐工坊基础视频草稿与历史视频项目只读归档已落地并有单测及 Electron smoke 覆盖，但干净机复验未做；基础 HTML 渲染资源已随包并在打包版验证，FFmpeg 再分发许可与 Remotion 仍未完成；图片、授权供应商、签名/更新和干净 Windows 回归仍待验收。桌面 SBOM 生成脚本与用户/迁移手册已落地，尚待随最终安装包生成证据并完成许可复核。

最新完善断点：完成 10 轮完善中的代码/测试/文档更新，覆盖归档素材下载、SBOM 摘要校验、凭据摘要脱敏审计、基础视频画风归一、独立版视频本地提交修复、44px 主按钮检查、设置页离线轮播以及渲染器零外部请求检查；待重新打包更新安装包与 SBOM 证据。

完善轮次已重新打包：安装包 SHA-256 `0102fda74264fd04a3e2ef94fd5a4574482fd658397359def48c6b3b73fd58c5`，SBOM 258 组件，打包版本地视频 smoke 通过。下一步仍为未签名/License/干净机等外部验证缺口。

安装与更新断点：`desktop/installer-smoke.ps1` 已在本机隔离目录通过安装、安装版启动、安装版视频 smoke、覆盖升级、卸载及用户数据保留；安装包含 `SOURCE-OFFER.txt`，新 SHA-256 为 `15c320aeeb648a18364b8cff05dadfff721f4810b6748cf11a545b61df23aa98`（SBOM 258 组件）。更新检查已支持离线回退提示，但签名证书、签名自动更新通道、干净 Windows 虚拟机复验和 GPLv3 法务/源码提供仍未完成。

P3.2b 脱敏断点：统一 `src/host/storage/secretScrub.ts` 已覆盖任务/发布持久化、备份导出与恢复、旧库导入、文字/ComfyUI/Muse 上游错误摘要；备份与旧库迁移仅保留白名单可移植设置及 `textgen` provider/model，应用日志保持脱敏且无凭据落盘。待下次 `pnpm package:win` 重打包将该改动纳入安装包；签名、干净机、外部授权服务和 GPLv3 法务/源码提供仍为外部缺口。

P0.3b 许可对账断点：`scripts/check-resource-licenses.mjs` 生成并校验 `docs/standalone/resource-licenses.json` 与 `RESOURCE_LICENSES.md`，逐文件覆盖 177 个内置资源与 5 个运行时组件，并接入 `prepack`/`release`/`package:win` 常规门禁。常规检查通过；`pnpm licenses:resources:strict` 仍因 63 个项目素材/数据集待确认与 FFmpeg、Remotion 2 项待法务复核而失败，故 P0.3b 保持未勾选。下一步需要项目方确认图片生成条款/原创性与数据集来源，法务确认 FFmpeg GPLv3 源码提供和 Remotion 许可后，将对应规则状态改为 `cleared` 并重跑 `--write` 与 `--strict`。

P3.1 模型注册与一致性断点：新增模型能力注册表与 `/api/paipiange.models.registry`，即时/入队/队列文字后端统一解析，新增结构化模型错误并按 `Retry-After` 重试，设置页后端列表显示能力标签与待配置原因；30 项定向单测、244 项相关回归、类型检查、插件与桌面构建及 Electron smoke 均通过。下一步处理 P4.1 功能矩阵逐项离线验收与 P5.1 ComfyUI/本地渲染剩余路径；P4.2 真实授权外部账号实测、P0.3b 法务/权属、P7 签名与干净机仍为外部缺口。重打包安装包时需纳入本轮改动并更新 SBOM 与 `.sha256`。
本地成片与视频队列断点：随包中文字体注入、竖屏 360×640 6 帧 smoke、ComfyUI 假服务 12 帧 64×64 ffprobe 与取消单测已通过；独立版视频队列/即时路由修复显式直连后端模型解析和用户配乐保留，新增队列视频单测 3 项。下一步重打包安装包纳入字体与视频队列修复并更新 SBOM/`.sha256`，继续补 P4.1 完整矩阵逐项验收与 P5.1 Remotion/许可缺口。

P4.1 离线矩阵与 P5.1 渲染强化断点：新增 `docs/standalone/FEATURE_MATRIX.md` 逐组对账 14 组功能；Electron smoke 增补素材软删/恢复/清除、模板/灵感、离线提示词/羊毛目录、gzh 与童话书项目生命周期、电商商品与合规、发布流转/历史、热点设置/收藏、公众号摘要及 14 个工作区页面渲染，`offlineMatrix: true`、`externalRequests: 0`；`renderer.ts` 渲染前校验随包中文字体实际加载，`video-smoke.mjs` 增加 ffmpeg blackdetect 无黑帧与竖屏静音 AAC 轨校验；修复 `HotTopicProvider.test.ts` 时间敏感夹具并排除跨年日期影响。全量（排除延期 OpenMontage）176 文件 1325 项通过，`pnpm typecheck`/`typecheck:desktop`/`build:desktop`、video-smoke、三阶段 smoke 与隐私检查通过。下一步：重打包纳入字体/视频队列/路由改动并更新 SBOM 与 `.sha256`；P4.2 授权外部服务实测；P5.1 Remotion/FFmpeg 许可；P6.2b/P7 干净机、签名与最终交付证据。

最新重打包与安装生命周期断点（2026-12-31）：使用本机 FFmpeg 7.1 重跑 `package:win`，安装包 SHA-256 `62e14a54f01aff09ceca216dbb36d7237a389bbc279369df4e065245efbae3b5`，`.sha256` 与 SBOM（258 组件）同步更新；`installer-smoke.ps1` 新增启动前清洗 PATH/DSH/Node/PAIPIANGE 环境，重新执行 `pnpm smoke:installer` 全部通过并输出 `sanitizedEnv: true`，安装版视频 smoke 含随包字体、无黑帧与竖屏静音 AAC 校验。下一步仍为外部验证缺口：干净 Windows 虚拟机、签名证书/签名更新、FFmpeg GPLv3 法务与素材确认、P4.2 授权账号实测，以及最终交付验收报告。

浏览器草稿闭环与安装包校验断点（2026-12-31）：Electron smoke 新增真实下载导出、清空后文件输入导入的浏览器草稿往返检查（`browserDrafts: true`）；`installer-smoke.ps1` 增加安装包 `.sha256` 实算核对与随包字体/OFL 文件检查，重新执行通过（`sha256Verified: true`、`sanitizedEnv: true`）。下一步仍为外部阻塞：干净 Windows 虚拟机、签名证书/签名更新、FFmpeg GPLv3 与素材法务确认、P4.2 授权外部账号实测、最终签名包重生成与正式验收结论。

重装与二次卸载断点（2026-12-31）：`desktop/installer-smoke.ps1` 增加首次卸载后的静默重装、数据库与标记保留、重装版启动存活检查、二次静默卸载及快捷方式/注册表清理复验；`pnpm smoke:installer` 全部通过，输出 `reinstalled`、`reinstalledLaunch`、`dataPreservedAfterReinstall`、`uninstalledAfterReinstall`、`shortcutsRemovedAfterReinstall` 均为 `true` 且 `ok: true`。下一步仍为外部验证缺口：干净 Windows 虚拟机、签名证书/签名更新、FFmpeg GPLv3 法务与素材确认、P4.2 授权账号实测、最终签名包重生成与正式验收结论。

法务/许可确认与外部实测准备断点（2026-12-31）：已新增 `docs/standalone/LICENSE_CONFIRMATION_CHECKLIST.md`（63 个待确认文件逐组问题 + FFmpeg/Remotion 法务问题、签署记录与关闭流程）与 `docs/standalone/EXTERNAL_LIVE_TEST.md`（8 类服务授权实测手册）；配套 opt-in 脚本 `scripts/live-services.mjs`（默认只读探测，`--full` 需 `PAIPIANGE_LIVE_BILLED=1`，报告脱敏、无自动重试、不写草稿/发布）和 10 项模拟契约测试 `scripts/live-services.test.mjs` 已通过，`package.json` 提供 `live:services` 命令。下一步：项目方/法务按清单给出受控结论后将 `resource-licenses.json` 对应项改 `cleared` 并跑 `licenses:resources:strict`；授权测试人员按手册执行真实账号探测/最小计费实测与 UI 配套核对后记录证据并决定 P4.2 勾选。外部账号实测未执行前 P4.2、P0.3b 均为未完成。
