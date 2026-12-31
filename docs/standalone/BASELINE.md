# 独立版基线矩阵

基线：插件 0.5.5 来源 `0467143`，含从主工作区迁入的叠号和工具目录增量。此处登记来源与验收条件；“未验收”不代表功能已经移植或已经通过。

| 功能 | 入口 / 服务 | 数据 | 依赖与待跑验收 |
|---|---|---|---|
| 首页、导航 | PaipiangeRoot、home.carousel、creations | settings、creations、浏览器偏好 | 离线导航、轮播、最近、搜索、粘贴和窄屏 |
| 文字创作 | TextStudio、textgen.generate、generationHandlers | creations、tasks、templates | 真实文字模型流式、取消、重试、历史、Markdown |
| 图文、生图 | Graphic/Images、graphic、imagegen | graphic_sessions、assets、tasks | 拆解、JavaScript Canvas、参考图、分批重跑；兼容 API / ComfyUI |
| 公众号 | Gzh、GzhPipelineService、publish | gzh 系列表、tasks、creations | 九节点、错过计划、版本、审核、微信草稿 |
| 漫画 | Comic、ComicGenService | comic 系列表、assets、tasks | 角色、画风、分镜、单格重绘、ZIP、微信 |
| 童话书 | Storybook、StorybookService | storybook 系列表、私有素材 | 双语、授权、翻页、有声包、PDF/HTML/ZIP、离线字体 |
| 电商 | Ecom、ecom、浏览器工作区 | 商品档案、creations、assets、tasks | 18 工具、合成、导入导出、套图、视频草稿 |
| Muse / 叠号 | MuseStudio、MuseTaskService、DiehaoBatch | muse 任务、受管素材、分集归档、settings | Muse2API / 本机 MCP，断连、取消、恢复；远程付费新成片列差异 |
| 基础视频 | video.generate、videoGenService、remotionEngine | assets、tasks、模板、字体 | Chromium、FFmpeg、ffprobe；HTML/Remotion/ComfyUI 实测及取消 |
| 爆款文章 | HotSpot、RedFoxApiClient | 热点缓存、收藏、费用台账 | 离线缓存、授权测试账号、刷新预算、导出及转公众号 |
| 资源与创作 | catalogs、assets、content、creations | 媒体目录、SQLite、内置目录数据 | 离线浏览、资产上传下载删除恢复、导出复开 |
| 发布与统计 | publish、WechatPublishService、AnalyticsRepository | publish 及统计表 | 多平台适配、真实草稿、状态恢复、禁止自动群发 |
| 设置与工具 | toolWelfare、SettingsRepository、backup、app.restart | settings、快照、用户偏好 | 安全凭据、模型枚举与测试、迁移、更新与重启 |
| 持久任务 | GenerationQueue、TaskRepository、GzhPipelineService | tasks、创作源、检查点 | 并发、挂起、重启恢复、不重复提交 |

差异：OpenMontage 安装、Agent 与专属流水线按总控计划延期；迁移只归档。Harness 注册路由、认证链、模型提供者、重启脚本、数据目录不得进入桌面的运行依赖。在线供应商不可用时需显示具体状态。固定验收工程只能证明离线渲染和数据链路，不能作为 AI 生成成功或真实联调结果。
