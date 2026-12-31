# 内置资源再分发许可对账

> 机器可读清单：[resource-licenses.json](./resource-licenses.json)。
> 生成与校验：`pnpm licenses:resources:write` 生成；`pnpm licenses:resources` 校验覆盖与哈希；正式发布前执行 `pnpm licenses:resources:strict`。

## 范围

覆盖随源码/插件/独立版分发的内置图片、数据集、模板、字体与引擎文件；npm 依赖、Electron 与原生二进制由 SBOM.json 与 THIRD_PARTY_NOTICES.md 登记。

受管目录：

- `src/host/assets`
- `src/host/videoEngine`
- `engines/writing-styles`
- `engines/gzh-pipeline`
- `engines/storydiffusion`
- `src/client/app/promptLibrary/datasets`
- `src/client/app/museStudio/promptCatalog/datasets`
- `src/client/app/toolWelfare/datasets`

状态含义：

- `cleared`（已核实）：许可与再分发依据、必需许可文本/证据已登记
- `pending-owner-confirmation`（待项目方确认）：项目方需确认素材权属、生成服务条款或逐条来源
- `pending-legal-review`（待法务复核）：需法务/合规复核或补齐义务履行方式

## 汇总

- 逐文件登记：177 个文件，62.59 MiB

| 状态 | 条目数（文件 + 运行时组件） |
| --- | ---: |
| 已核实（`cleared`） | 117 |
| 待法务复核（`pending-legal-review`） | 2 |
| 待项目方确认（`pending-owner-confirmation`） | 63 |

## 分组对账

| 资源组 | 文件数 | 许可声明 | 状态 | 来源与证据 | 后续动作 |
| --- | ---: | --- | --- | --- | --- |
| `assets.carousel` | 5 | Repository MIT (root LICENSE); 生成服务条款待确认 | 待项目方确认（`pending-owner-confirmation`） | AI 生成图片；文件内嵌 C2PA 元数据标明 ChatGPT gpt-image（trainedAlgorithmicMedia）；证据：C2PA metadata embedded in PNG；git add 23c932b | 确认生成服务条款允许随 MIT 软件再分发，并在交付说明登记 |
| `assets.comic-styles` | 12 | Repository MIT (root LICENSE); 来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 仓库提交直接引入的画风封面图；文件无内嵌来源或授权元数据；证据：git add 207a2e4 | 由项目方确认图片为原创或 AI 生成及对应商用/再分发依据 |
| `assets.couple-comic` | 3 | Repository MIT (root LICENSE); 生成服务条款待确认 | 待项目方确认（`pending-owner-confirmation`） | AI 生成图片；文件内嵌 C2PA 元数据标明 ChatGPT gpt-image（trainedAlgorithmicMedia）；证据：C2PA metadata embedded in PNG；git add c4eb08c | 确认生成服务条款允许随 MIT 软件再分发，并在交付说明登记 |
| `assets.ecom-tools` | 18 | Repository MIT (root LICENSE); 来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 仓库提交直接引入的电商工具预览图；文件无内嵌来源或授权元数据；证据：git add e2ab146 | 由项目方确认图片为原创或 AI 生成及对应商用/再分发依据 |
| `assets.storybook-themes` | 6 | Repository MIT (root LICENSE); 来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 仓库提交直接引入的故事主题封面图；文件无内嵌来源或授权元数据；证据：git add 7ddc4c1 | 由项目方确认图片为原创或 AI 生成及对应商用/再分发依据 |
| `assets.template-covers` | 9 | Repository MIT (root LICENSE); 来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 仓库提交直接引入的模板封面图；文件无内嵌来源或授权元数据；证据：git add 4449b06；git add 09af0a0 | 由项目方确认图片为原创或 AI 生成及对应商用/再分发依据 |
| `assets.styles` | 1 | Repository MIT (root LICENSE); 来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 集成双引擎视频能力时引入的 99 条风格规则，无单独来源/许可文件；证据：git add 006ef96 | 登记该数据集为项目原创或确认上游来源与许可 |
| `videoEngine.fonts` | 4 | SIL Open Font License 1.1 (OFL-1.1) | 已核实（`cleared`） | Noto Sans SC 与 Source Han Serif SC 字体文件，随目录保留 OFL.txt 与 LICENSES.md；证据：src/host/videoEngine/packages/shared/fonts/OFL.txt；src/host/videoEngine/packages/shared/fonts/LICENSES.md | 保留 OFL 文本与署名；不单独售卖字体 |
| `videoEngine` | 87 | MIT | 已核实（`cleared`） | vendored dsh-video-workbench 本地视频引擎、cinepulse-hub 模板与适配脚本；证据：src/host/videoEngine/LICENSE；src/host/videoEngine/NOTICE；src/host/videoEngine/VENDOR.md | 再分发时保留 LICENSE、NOTICE 与 VENDOR.md 署名 |
| `engines.writingStyles` | 4 | MIT | 已核实（`cleared`） | 上游 khazix-writer 抽象写作方法与质检规则；已排除上游样文与个人内容；证据：engines/writing-styles/khazix/LICENSE；engines/writing-styles/khazix/NOTICE；engines/writing-styles/khazix/upstream.json | 随包保留 LICENSE 与 NOTICE |
| `engines.gzhPipeline` | 15 | MIT | 已核实（`cleared`） | 上游 gzh-article-pipeline 与 aihot 参考规则；固定 commit 与文件校验清单；证据：engines/gzh-pipeline/LICENSE；engines/gzh-pipeline/upstream.json；engines/gzh-pipeline/manifest.sha256.json；engines/gzh-pipeline/aihot/LICENSE | 再分发时保留 LICENSE 与上游声明；当前不打进 npm tarball |
| `engines.storydiffusion` | 4 | Repository MIT (adapter) + Apache-2.0 upstream NOTICE | 已核实（`cleared`） | 项目自研可选 Python Worker 适配器；不包含上游 StoryDiffusion 代码、模型权重或 PyTorch 运行时；证据：engines/storydiffusion/NOTICE；engines/storydiffusion/README.md | 保留上游 NOTICE；用户自行部署上游时另行核验模型许可 |
| `datasets.promptLibrary` | 3 | Repository MIT (root LICENSE); 逐条来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 提示词数据由本地源 ai_prompt_ppg 生成（见 manifest.json），仓库未记录逐条上游来源；证据：src/client/app/promptLibrary/datasets/manifest.json | 确认 ai_prompt_ppg 数据集权属与逐条来源，补充来源声明 |
| `datasets.musePrompts` | 2 | Repository MIT (root LICENSE); 逐条来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 提示词数据由本地源 ai_prompt_ppg 生成（见 manifest.json），仓库未记录逐条上游来源；证据：src/client/app/museStudio/promptCatalog/datasets/manifest.json | 确认 ai_prompt_ppg 数据集权属与逐条来源，补充来源声明 |
| `datasets.toolWelfare` | 4 | Repository MIT (root LICENSE); 第三方描述来源待确认 | 待项目方确认（`pending-owner-confirmation`） | 公开工具/网站信息整理数据集（manifest.json 指向本地源 ai_prompt_ppg），逐条许可与文本来源未记录；证据：src/client/app/toolWelfare/datasets/manifest.json | 确认整理文本与元数据的可再分发依据，保留必要署名 |

## 逐资源文件索引

<details>
<summary><code>assets.carousel</code>（5 个文件，待项目方确认）</summary>

- `src/host/assets/carousel/01_hello_kitty.png`
- `src/host/assets/carousel/02_restaurant.png`
- `src/host/assets/carousel/03_fitness.png`
- `src/host/assets/carousel/04_taupe_outfit.png`
- `src/host/assets/carousel/05_cat_ears.png`

</details>

<details>
<summary><code>assets.comic-styles</code>（12 个文件，待项目方确认）</summary>

- `src/host/assets/comic-styles/american-retro.png`
- `src/host/assets/comic-styles/bean-person.png`
- `src/host/assets/comic-styles/bw-manga.png`
- `src/host/assets/comic-styles/colored-pencil-diary.png`
- `src/host/assets/comic-styles/guofeng-handdrawn.png`
- `src/host/assets/comic-styles/healing-picturebook.png`
- `src/host/assets/comic-styles/japanese-manga.png`
- `src/host/assets/comic-styles/kids-crayon.png`
- `src/host/assets/comic-styles/science-handdrawn.png`
- `src/host/assets/comic-styles/stick-figure.png`
- `src/host/assets/comic-styles/warm-pink-couple.png`
- `src/host/assets/comic-styles/watercolor-comic.png`

</details>

<details>
<summary><code>assets.couple-comic</code>（3 个文件，待项目方确认）</summary>

- `src/host/assets/couple-comic/female_reference.png`
- `src/host/assets/couple-comic/male_reference.png`
- `src/host/assets/couple-comic/two_panel_style_reference.png`

</details>

<details>
<summary><code>assets.ecom-tools</code>（18 个文件，待项目方确认）</summary>

- `src/host/assets/ecom-tools/before_after.webp`
- `src/host/assets/ecom-tools/color_variants.webp`
- `src/host/assets/ecom-tools/detail_slice.webp`
- `src/host/assets/ecom-tools/festival_theme.webp`
- `src/host/assets/ecom-tools/flat_to_scene.webp`
- `src/host/assets/ecom-tools/handheld_pov.webp`
- `src/host/assets/ecom-tools/model_shot.webp`
- `src/host/assets/ecom-tools/multi_angle.webp`
- `src/host/assets/ecom-tools/packaging_box.webp`
- `src/host/assets/ecom-tools/product_suite.webp`
- `src/host/assets/ecom-tools/promo_poster.webp`
- `src/host/assets/ecom-tools/scene_photo.webp`
- `src/host/assets/ecom-tools/selling_point.webp`
- `src/host/assets/ecom-tools/size_compare.webp`
- `src/host/assets/ecom-tools/texture_macro.webp`
- `src/host/assets/ecom-tools/video_cover.webp`
- `src/host/assets/ecom-tools/virtual_tryon.webp`
- `src/host/assets/ecom-tools/white_bg.webp`

</details>

<details>
<summary><code>assets.storybook-themes</code>（6 个文件，待项目方确认）</summary>

- `src/host/assets/storybook-themes/dinosaur-world.png`
- `src/host/assets/storybook-themes/kindergarten-diary.png`
- `src/host/assets/storybook-themes/magical-forest.png`
- `src/host/assets/storybook-themes/ocean-adventure.png`
- `src/host/assets/storybook-themes/princess-castle.png`
- `src/host/assets/storybook-themes/star-adventure.png`

</details>

<details>
<summary><code>assets.template-covers</code>（9 个文件，待项目方确认）</summary>

- `src/host/assets/template-covers/danglian.png`
- `src/host/assets/template-covers/longform_writing.png`
- `src/host/assets/template-covers/product_launch.png`
- `src/host/assets/template-covers/video_script.png`
- `src/host/assets/template-covers/wechat_comment.png`
- `src/host/assets/template-covers/wechat_deep_read.png`
- `src/host/assets/template-covers/xhs_grass.jpg`
- `src/host/assets/template-covers/xhs_tips.png`
- `src/host/assets/template-covers/zhihu_answer.png`

</details>

<details>
<summary><code>assets.styles</code>（1 个文件，待项目方确认）</summary>

- `src/host/assets/styles.json`

</details>

<details>
<summary><code>videoEngine.fonts</code>（4 个文件，已核实）</summary>

- `src/host/videoEngine/packages/shared/fonts/LICENSES.md`
- `src/host/videoEngine/packages/shared/fonts/NotoSansSC-VF.woff2`
- `src/host/videoEngine/packages/shared/fonts/OFL.txt`
- `src/host/videoEngine/packages/shared/fonts/SourceHanSerifSC-Heavy.woff2`

</details>

<details>
<summary><code>videoEngine</code>（87 个文件，已核实）</summary>

- `src/host/videoEngine/LICENSE`
- `src/host/videoEngine/NOTICE`
- `src/host/videoEngine/VENDOR.md`
- `src/host/videoEngine/packages/dsh-preset-video/cordis.patch.yml`
- `src/host/videoEngine/packages/dsh-preset-video/index.js`
- `src/host/videoEngine/packages/dsh-preset-video/package.json`
- `src/host/videoEngine/packages/dsh-tool-avatar/avatar-engine.js`
- `src/host/videoEngine/packages/dsh-tool-avatar/index.js`
- `src/host/videoEngine/packages/dsh-tool-avatar/package.json`
- `src/host/videoEngine/packages/dsh-tool-local-tts/index.js`
- `src/host/videoEngine/packages/dsh-tool-local-tts/package.json`
- `src/host/videoEngine/packages/dsh-tool-local-tts/tts-config.js`
- `src/host/videoEngine/packages/dsh-tool-local-tts/tts-installer.js`
- `src/host/videoEngine/packages/dsh-tool-local-tts/tts-server-manager.js`
- `src/host/videoEngine/packages/dsh-tool-local-tts/voice-manager.js`
- `src/host/videoEngine/packages/dsh-tool-media/ai-coder.js`
- `src/host/videoEngine/packages/dsh-tool-media/ai-director.js`
- `src/host/videoEngine/packages/dsh-tool-media/asset-manager.js`
- `src/host/videoEngine/packages/dsh-tool-media/audio-coder.js`
- `src/host/videoEngine/packages/dsh-tool-media/audio-dsp.js`
- `src/host/videoEngine/packages/dsh-tool-media/audio-synth.js`
- `src/host/videoEngine/packages/dsh-tool-media/beat-analyzer.js`
- `src/host/videoEngine/packages/dsh-tool-media/cloud-media.js`
- `src/host/videoEngine/packages/dsh-tool-media/genre-router.js`
- `src/host/videoEngine/packages/dsh-tool-media/html-generator.js`
- `src/host/videoEngine/packages/dsh-tool-media/index.js`
- `src/host/videoEngine/packages/dsh-tool-media/llm-client.js`
- `src/host/videoEngine/packages/dsh-tool-media/media-editor.js`
- `src/host/videoEngine/packages/dsh-tool-media/narrative-diorama.js`
- `src/host/videoEngine/packages/dsh-tool-media/package.json`
- `src/host/videoEngine/packages/dsh-tool-media/pipeline-orchestrator.js`
- `src/host/videoEngine/packages/dsh-tool-media/plan-schema.js`
- `src/host/videoEngine/packages/dsh-tool-media/publish-pack.js`
- `src/host/videoEngine/packages/dsh-tool-media/reference-analyzer.js`
- `src/host/videoEngine/packages/dsh-tool-media/remotion-generator.js`
- `src/host/videoEngine/packages/dsh-tool-media/shotcraft-lib.js`
- `src/host/videoEngine/packages/dsh-tool-media/task-manager.js`
- `src/host/videoEngine/packages/dsh-tool-media/template-plaza.js`
- `src/host/videoEngine/packages/dsh-tool-media/vendor-clip.js`
- `src/host/videoEngine/packages/dsh-tool-media/vision-grounding.js`
- `src/host/videoEngine/packages/dsh-tool-media/voice-master.js`
- `src/host/videoEngine/packages/dsh-tool-video-suite/frame-renderer.js`
- `src/host/videoEngine/packages/dsh-tool-video-suite/index.js`
- `src/host/videoEngine/packages/dsh-tool-video-suite/package.json`
- `src/host/videoEngine/packages/dsh-tool-video-suite/qa-checker.js`
- `src/host/videoEngine/packages/dsh-tool-video-suite/segment-cache.js`
- `src/host/videoEngine/packages/dsh-video-app/cordis.patch.yml`
- `src/host/videoEngine/packages/dsh-video-app/package.json`
- `src/host/videoEngine/packages/dsh-web-video-workbench/cordis.patch.yml`
- `src/host/videoEngine/packages/dsh-web-video-workbench/package.json`
- `src/host/videoEngine/packages/shared/compliance.js`
- `src/host/videoEngine/packages/shared/duration-policy.js`
- `src/host/videoEngine/packages/shared/hardware-guard.js`
- `src/host/videoEngine/packages/shared/index.js`
- `src/host/videoEngine/packages/shared/meta-guard.js`
- `src/host/videoEngine/packages/shared/package.json`
- `src/host/videoEngine/packages/shared/subtitle-engine.js`
- `src/host/videoEngine/scripts/dsh-runner.mjs`
- `src/host/videoEngine/scripts/install-profile.mjs`
- `src/host/videoEngine/scripts/install-tts-engine.mjs`
- `src/host/videoEngine/scripts/install-tts-engine.ps1`
- `src/host/videoEngine/scripts/pack-bundle.mjs`
- `src/host/videoEngine/scripts/self-test.mjs`
- `src/host/videoEngine/scripts/tts-bridge.py`
- `src/host/videoEngine/scripts/tts-server.py`
- `src/host/videoEngine/templates/cinepulse-hub/data-ranking-story/MOTION.md`
- `src/host/videoEngine/templates/cinepulse-hub/data-ranking-story/cover.png`
- `src/host/videoEngine/templates/cinepulse-hub/data-ranking-story/script.json`
- `src/host/videoEngine/templates/cinepulse-hub/data-ranking-story/template.json`
- `src/host/videoEngine/templates/cinepulse-hub/history-epic-beat/MOTION.md`
- `src/host/videoEngine/templates/cinepulse-hub/history-epic-beat/cover.png`
- `src/host/videoEngine/templates/cinepulse-hub/history-epic-beat/script.json`
- `src/host/videoEngine/templates/cinepulse-hub/history-epic-beat/template.json`
- `src/host/videoEngine/templates/cinepulse-hub/saas-ui-tutorial/MOTION.md`
- `src/host/videoEngine/templates/cinepulse-hub/saas-ui-tutorial/cover.png`
- `src/host/videoEngine/templates/cinepulse-hub/saas-ui-tutorial/script.json`
- `src/host/videoEngine/templates/cinepulse-hub/saas-ui-tutorial/template.json`
- `src/host/videoEngine/templates/cinepulse-hub/science-visual-explainer/MOTION.md`
- `src/host/videoEngine/templates/cinepulse-hub/science-visual-explainer/cover.png`
- `src/host/videoEngine/templates/cinepulse-hub/science-visual-explainer/script.json`
- `src/host/videoEngine/templates/cinepulse-hub/science-visual-explainer/template.json`
- `src/host/videoEngine/templates/cinepulse-hub/tech-launch-keynote/MOTION.md`
- `src/host/videoEngine/templates/cinepulse-hub/tech-launch-keynote/cover.png`
- `src/host/videoEngine/templates/cinepulse-hub/tech-launch-keynote/script.json`
- `src/host/videoEngine/templates/cinepulse-hub/tech-launch-keynote/template.json`
- `src/host/videoEngine/voice-packs/README.md`
- `src/host/videoEngine/voice-packs/catalog.example.json`

</details>

<details>
<summary><code>engines.writingStyles</code>（4 个文件，已核实）</summary>

- `engines/writing-styles/khazix/LICENSE`
- `engines/writing-styles/khazix/NOTICE`
- `engines/writing-styles/khazix/curated-rules.json`
- `engines/writing-styles/khazix/upstream.json`

</details>

<details>
<summary><code>engines.gzhPipeline</code>（15 个文件，已核实）</summary>

- `engines/gzh-pipeline/LICENSE`
- `engines/gzh-pipeline/SKILL.md`
- `engines/gzh-pipeline/aihot/LICENSE`
- `engines/gzh-pipeline/aihot/SKILL.md`
- `engines/gzh-pipeline/manifest.sha256.json`
- `engines/gzh-pipeline/references/multiplatform_rewrite.md`
- `engines/gzh-pipeline/references/olive_journal_template.py`
- `engines/gzh-pipeline/references/topic_selection.md`
- `engines/gzh-pipeline/references/traffic_monetization.md`
- `engines/gzh-pipeline/references/viral_playbook.md`
- `engines/gzh-pipeline/references/visual_system.md`
- `engines/gzh-pipeline/references/workflow-guide.md`
- `engines/gzh-pipeline/references/writing_playbook.md`
- `engines/gzh-pipeline/scripts/validate_article.py`
- `engines/gzh-pipeline/upstream.json`

</details>

<details>
<summary><code>engines.storydiffusion</code>（4 个文件，已核实）</summary>

- `engines/storydiffusion/NOTICE`
- `engines/storydiffusion/README.md`
- `engines/storydiffusion/requirements.txt`
- `engines/storydiffusion/worker.py`

</details>

<details>
<summary><code>datasets.promptLibrary</code>（3 个文件，待项目方确认）</summary>

- `src/client/app/promptLibrary/datasets/gpt-image-2.data.ts`
- `src/client/app/promptLibrary/datasets/manifest.json`
- `src/client/app/promptLibrary/datasets/prompts.data.ts`

</details>

<details>
<summary><code>datasets.musePrompts</code>（2 个文件，待项目方确认）</summary>

- `src/client/app/museStudio/promptCatalog/datasets/manifest.json`
- `src/client/app/museStudio/promptCatalog/datasets/muse-prompts.data.ts`

</details>

<details>
<summary><code>datasets.toolWelfare</code>（4 个文件，待项目方确认）</summary>

- `src/client/app/toolWelfare/datasets/manifest.json`
- `src/client/app/toolWelfare/datasets/software.data.ts`
- `src/client/app/toolWelfare/datasets/websites.data.ts`
- `src/client/app/toolWelfare/datasets/welfare.data.ts`

</details>

## 第三方运行时与分发组件

| 组件 | 版本 | 许可 | 状态 | 证据 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `electron` | 44.7.0 | MIT（含 Chromium 第三方许可文本） | 已核实（`cleared`） | SBOM.json；THIRD_PARTY_NOTICES.md；desktop/generate-sbom.mjs | 运行时随安装包分发，Electron 发行物自带 LICENSE.electron.txt 与 LICENSES.chromium.html |
| `better-sqlite3` | 12.11.1 | MIT（JS wrapper）/ SQLite Public Domain | 已核实（`cleared`） | SBOM.json；THIRD_PARTY_NOTICES.md；desktop/generate-sbom.mjs | 原生二进制随独立版打包，JS wrapper 随插件包分发 |
| `ffmpeg` | 7.1 full build（上游 b08d7969c5） | GPL-3.0-or-later | 待法务复核（`pending-legal-review`） | desktop/ffmpeg-source-offer.txt；desktop/build.mjs；THIRD_PARTY_NOTICES.md | 随安装包分发；需在公开发布前落实 GPLv3 对应源码提供方式与法务复核 |
| `remotion` | 4.0.542（锁文件版本） | Remotion License（非 OSI） | 待法务复核（`pending-legal-review`） | THIRD_PARTY_NOTICES.md；SBOM.json | 独立版当前仅使用本地 HTML 渲染，不打包 Remotion 运行时；如启用商用分发前需确认许可 |
| `windows-sapi` | OS-provided | Windows 系统能力，不随包分发 | 已核实（`cleared`） | docs/standalone/ACCEPTANCE.md | 运行时调用系统语音组件，不重分发语音引擎或声音模型 |

## 门禁说明

- `pnpm licenses:resources`：校验受管目录无漏登记文件、清单哈希未过期，并校验报告与清单一致。
- `pnpm licenses:resources:strict`：在此基础上要求所有文件与运行时组件均为 `cleared`，任一待确认/待法务项都会失败。
- 新增或替换内置资源后，先补充 `scripts/check-resource-licenses.mjs` 规则与证据，再执行 `pnpm licenses:resources:write` 更新清单。
