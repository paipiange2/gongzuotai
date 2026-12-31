# 独立版功能矩阵与离线验收对账

基线 14 组功能逐项对账；外部账号真实联调统一归 P4.2，OpenMontage 专属流水线按总控计划延期，不在此表冒充通过。

| 功能组 | 入口 / 接口 | 数据 | 离线验收证据 | 状态 / 差异 |
|---|---|---|---|---|
| 首页、导航 | `PaipiangeRoot` 导航；`home.carousel`、`creations`、`projects` | SQLite、浏览器偏好、内置轮播数据 | Electron smoke 逐一点击 14 个工作区并检查渲染且无错误页；检查 1280×774、440px 减少动画布局；`templateUtils`、`contentInspection`、`pasteImages` 等客户端单测通过；渲染器外部请求为 0 | 通过；Carousel 使用内置离线图 |
| 文字创作 | `TextStudio`；`textgen.generate`、`textgen.enqueue`、`models.registry` | `creations`、`tasks`、`templates` | Electron smoke 用本机流式夹具验证增量输出、取消和 `backendId` 即时路由；`DesktopLlm`、`textBackend`、`modelErrors`、`generationHandlers.text` 单测通过；队列测试验证同一后端解析和重试 | 离线通过；真实供应商流式归 P4.2 |
| 图文、生图 | `GraphicStudio` / 图片工坊；`graphic`、`imagegen`、`image.*` | `graphic_sessions`、`assets`、`tasks` | `imagegen`、`OpenAICompatImageProvider`、`pngCompose`、`graphicRecover` 单测及 API 路由测试通过；素材上传/恢复/清除由 smoke 覆盖 | 离线通过；真实图片后端与 ComfyUI 连接归 P4.2/P5.1 |
| 公众号工坊 | `Gzh`；`gzh.projects`、`gzh.project`、`gzh.styles`、`gzh.start/pause/resume`、`publish` | `gzh_*` 系列表、`tasks`、`creations` | Electron smoke 创建虚构项目、读取详情、删除并校验 9 节点步骤/素材字段；`GzhPipelineService`、调度、质检、改写、风格、主题、排版与 API 单测通过 | 离线通过；真实微信同步归 P4.2 |
| 手绘漫画 | `Comic`；`comic.projects`、`comic.styles`、`comic.enqueue`、`comic.project` | `comic_*`、`assets`、`tasks` | Electron smoke 校验内置画风与项目列表并可渲染工坊；`ComicGenService`、分镜、风格分析/导入、版本冲突与导出单测通过 | 离线通过；在线/ComfyUI/StoryDiffusion 生成归外部配置与 P4.2 |
| 专属童话书 | `Storybook`；`storybook.list/create/detail/delete/export`、`storybook.consent` | `storybooks`、私有素材、导出文件 | Electron smoke 创建虚构童话书、校验详情/进度、按修订号删除；`StorybookService`、`StorybookExportService`、仓储升级/乐观锁/私有素材、导出与音频单测通过 | 离线通过；外部文本/图片生成归 P4.2 |
| 电商带货 | `Ecom`；`ecom.products`、`ecom.compliance`、`ecom.*` | 商品档案、`creations`、`assets`、`tasks` | Electron smoke 创建/列出/删除虚构商品并验证本地合规检测；`ecom` API、存储与目录单测通过；基础视频草稿由 smoke 与单测覆盖 | 离线通过；外部服务归 P4.2 |
| Muse / 叠号 | `MuseStudio`、`DiehaoPanel`；`muse.*`、`diehao.*` | `muse_*`、受管素材、分集归档、设置 | Electron smoke 可渲染 Muse 工坊并保持 0 外部请求；`MuseApiClient`、`MuseTaskService`、`MuseMediaService`、`DiehaoBatch` 单测通过 | 离线通过；本机 MCP/叠号在线状态和远程付费成片差异归 P4.2，不伪造等价 |
| 基础视频 | `AI 视频工坊`；`video.generate`、`video.enqueue`、`renderer`、`ComfyVideoGenerator` | `assets`、`tasks`、模板、随包字体、FFmpeg/ffprobe | `node desktop/video-smoke.mjs`：Electron 渲染 640×360 12 帧 H.264+AAC、旁白 SRT、配乐、取消、无黑帧、竖屏 360×640 6 帧含静音 AAC；ComfyUI 假服务 12 帧 64×64 与取消单测；视频队列/即时直连后端解析单测；smoke 基础视频草稿恢复/配乐/旁白检查 | HTML/ComfyUI 本地路径通过；Remotion 未打包、ComfyUI 需用户配置、FFmpeg 再分发许可待复核（P5.1） |
| 爆款文章 | `HotSpot`；`hotspot.settings/favorites/list`、`RedFoxApiClient` | 热点缓存、收藏、费用台账 | Electron smoke 读取离线设置且响应不含 `apiKey`，读取收藏；`HotSpotService`、`RedFoxApiClient`、归一化、金额/时间范围与仓储单测通过 | 离线缓存通过；授权 RedFox 刷新归 P4.2 |
| 资源与创作 | `模板与提示词`、`作品与素材`；`catalog.*`、`assets.*`、`templates.*`、`inspirations.*`、`creations.*` | 内置数据目录、SQLite、`assets/` 文件 | Electron smoke 验证提示词目录 >100、Muse 提示词 >100、工具羊毛目录可读；素材上传/下载/Range/软删/回收站/恢复/清除；模板创建/列表/导出/删除；灵感创建/列表；内置资源与仓储单测通过 | 离线通过 |
| 发布与统计 | `发布与数据`；`publish`、`publish.status`、`publish.detail`、`wechat.accounts` | `publish_*`、尝试/版本/检查表、统计表 | Electron smoke 创建虚构发布项、状态流转 `ready`、校验尝试/版本/检查表历史与公众号账号摘要；`WechatPublishService`、`publishRepository`、`AnalyticsRepository`、发布预检单测通过 | 离线通过；真实草稿/统计归 P4.2；禁止自动群发 |
| 工具与设置 | `设置中心`、`工具羊毛`、`关于`；模型设置、备份恢复、更新、重启 | `settings` 摘要、凭据库、备份包 | Electron smoke 覆盖模型注册表脱敏、设置界面、完整备份导出/恢复/重启、凭据库与 SQLite 不含密钥、`UpdateCheck` 离线回退单测、敏感设置审计与 `check:privacy` | 离线通过；签名更新归 P7.1b |
| 持久任务 | `GenerationQueue`、`TaskRepository`、后台崩溃恢复 | `tasks`、创作源、检查点 | Electron smoke 强杀后台进程后保留中断任务/部分结果、恢复连接且不自动重发；`GenerationQueue`、`generationHandlers.*`、`taskResume`、`taskRepository` 单测通过；取消/重试由文字、视频与队列测试覆盖 | 离线通过；真实限流/长时断网归 P4.2 |

离线回归：`pnpm exec vitest run --exclude "src/host/openmontage/**" --maxWorkers 2` 结果为 176 个测试文件、1325 项通过、1 项跳过；`pnpm typecheck`、`pnpm typecheck:desktop`、`pnpm build:desktop`、`node desktop/video-smoke.mjs`、Electron 三阶段 smoke（`offlineMatrix: true`、`visitedWorkspaces: 14`、`externalRequests: 0`）与 `pnpm check:privacy` 均通过。
