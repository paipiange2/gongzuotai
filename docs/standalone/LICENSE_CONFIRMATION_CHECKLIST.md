# 内置资源与运行时许可确认清单

用途：请项目方与法务对 [resource-licenses.json](resource-licenses.json) 中尚未关闭的条目逐项给出书面结论，供正式发布前将 `reviewStatus` 更新为 `cleared` 并运行严格门禁。本清单是待确认问题与证据模板，不构成法律意见，也不代表相关许可已经通过。

当前数量（以 `pnpm licenses:resources` 输出为准）：

- 受管内置文件 177 个、资源组 15 个、运行时组件 5 个。
- 已 `cleared` 117 条；`pending-owner-confirmation` 63 个文件（10 组）；`pending-legal-review` 2 个运行时组件（FFmpeg、Remotion）。
- 严格门禁 `pnpm licenses:resources:strict` 在全部 65 条关闭前必须保持失败。

> 隐私要求：本仓库不记录真实姓名、私人邮箱、电话或合同原文。签署结论时只填写角色、日期、结论、条件及受控审批记录编号；原始证明文件请保存在本地受控目录或内部系统，不要提交进仓库。不要在此文件写入任何真实密钥或账号凭据。

## 1. 项目方确认（63 个文件 / 10 组）

### 1.1 通用确认口径

每一组至少回答并留存以下证据：

1. **来源类型**：项目原创、委托创作、AI 生成、公开素材整理、采购/上游开源，或其他。
2. **权利与许可**：谁拥有或有权再分发；原许可是否允许随 MIT 软件和 Windows 安装包再分发、修改、商用。
3. **第三方内容**：是否包含可识别真人、商标、品牌、受版权保护作品、他人账号内容或个人信息；如有，是否取得授权或已脱敏。
4. **生成/整理记录**：如为 AI 生成或数据整理，记录服务/工具、生成时间范围、账号条款版本、源数据清单或可追溯批次（内部编号即可，不提交真实账号信息）。
5. **结论**：`批准保留` / `附条件保留（列出条件）` / `拒绝，需替换或移除`；最后一项必须附替换计划或已替换文件清单。
6. **记录位置**：内部审批单编号或受控记录引用（不得是含个人信息的绝对路径）。

### 1.2 逐组确认表

| 组 ID | 文件数 | 当前说明 | 需要项目方确认的问题 | 可接受结论 |
|---|---:|---|---|---|
| `assets.carousel` | 5 | AI 生成，内嵌 C2PA 标明 ChatGPT gpt-image | 生成时所用服务条款是否允许随 MIT 软件再分发；图片中角色/场景是否存在第三方 IP 或肖像风险 | 确认服务条款与权属，或替换为自有无争议图片 |
| `assets.comic-styles` | 12 | 提交直接引入，无来源元数据 | 每张封面为原创绘制、委托创作、AI 生成还是外部来源；对应商用与再分发依据 | 提供逐图来源或确认为项目原创；否则替换 |
| `assets.couple-comic` | 3 | AI 生成，内嵌 C2PA 标明 ChatGPT gpt-image | 同 `assets.carousel`；人物参考图是否涉及真实人物或第三方角色 | 确认条款与权属；否则替换 |
| `assets.ecom-tools` | 18 | 电商工具预览图，无来源元数据 | 每张图来源、是否使用真实商品/品牌/模特、商用与再分发依据 | 确认原创/AI/授权来源；含品牌或模特需授权，否则替换 |
| `assets.storybook-themes` | 6 | 故事主题封面图，无来源元数据 | 是否原创/AI/外部素材；是否使用知名 IP 角色或插画 | 确认权利依据；否则替换/移除 |
| `assets.template-covers` | 9 | 模板封面图，无来源元数据 | 是否原创/AI/外部素材；是否含第三方文字、截图或商标 | 确认权利依据；否则替换/移除 |
| `assets.styles` | 1 | 99 条视频风格规则 `styles.json` | 规则整体为项目原创、整理自公开提示词，还是来自上游；上游许可与署名要求 | 登记原创或提供上游名称/许可/commit；不得保留不明来源规则 |
| `datasets.promptLibrary` | 3 | 提示词数据来自本地源 `ai_prompt_ppg`，未记录逐条上游来源 | 数据集是否全部拥有整理/再分发权；是否含他人付费内容、个人信息或受版权保护文本；`gpt-image-2` 数据来源 | 确认权属与来源，补充 `manifest.json` 来源说明；否则移除争议条目 |
| `datasets.musePrompts` | 2 | Muse 视频提示词数据来自本地源 `ai_prompt_ppg` | 同上；逐条来源与可再分发范围 | 确认权属与来源并补充说明；否则移除争议条目 |
| `datasets.toolWelfare` | 4 | 公开工具/网站信息整理，第三方描述与文本来源未记录 | 抓取/整理的第三方名称、简介、链接是否允许再分发；是否需署名或仅链接引用；是否含个人或受版权文本 | 确认可再分发依据与必要署名；对不满足条目改写或移除 |

### 1.3 项目方签署记录

| 组 ID | 结论（批准/附条件/拒绝替换） | 条件与整改说明 | 审批记录引用 | 角色 | 日期 |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

> 角色仅写“项目负责人/产品负责人/素材负责人”等，不写真实姓名与联系方式。

## 2. 法务/合规复核（2 个运行时组件）

### 2.1 FFmpeg / FFprobe（`pending-legal-review`）

现状事实：

- 独立版安装包在 `resources/bin` 分发 `ffmpeg.exe` 与 `ffprobe.exe`，来源为 `FFmpeg 7.1-full_build-www.gyan.dev` Windows x64 static build，上游对应 commit `b08d7969c5`，许可 `GPL-3.0-or-later`。
- 安装包 `resources/ffmpeg-notices` 随附 `LICENSE-ffmpeg.txt`、`README.txt`、`VERSION.txt` 与 `SOURCE-OFFER.txt`；当前源码提供方式仅为说明性要约，仓库与安装包未附带源码归档。
- 程序以独立可执行文件调用 FFmpeg/FFprobe，未修改 FFmpeg 源码；应用本身以 MIT 发布。

需法务确认/补齐：

- [ ] 确认分发方式属于 GPLv3 下的聚合（separate program）还是衍生组合作品，以及当前“独立调用、不修改源码”表述是否足够。
- [ ] 确认源码提供方式：随安装包附源码包、发布渠道页面提供源码与构建脚本、还是书面要约 + 可履行获取方式；明确由谁在哪个渠道履行、有效期与响应时限。
- [ ] 确认 `SOURCE-OFFER.txt` 的措辞和承诺是否满足 GPLv3 第 6 条（或对应条款）要求；需要时更新该文件后随新安装包重发。
- [ ] 确认构建信息（外部库、配置选项、GPL 标识）与对应源码 commit 的一致性；确认是否采用 gyan.dev 构建并保留其构建信息。
- [ ] 确认许可证全文、版权声明、第三方声明与源代码提供的放置位置满足要求。
- [ ] 如合规成本或义务无法履行，确认替代方案：改用 LGPL 构建（需核对配置不含 GPL 组件）、更换为可再分发编解码方案，或移除随包二进制改为用户自配。

建议结论记录：

| 结论（批准/附条件/不批准替代） | 条件 | 批准记录引用 | 角色 | 日期 |
|---|---|---|---|---|
|  |  |  |  |  |

### 2.2 Remotion（`pending-legal-review`）

现状事实：

- `package.json` 的 `dependencies` 声明 `remotion`、`@remotion/bundler`、`@remotion/cli`、`@remotion/renderer`、`@remotion/three` 等 11 个 4.0.542 版本包，许可为 Remotion License（非 OSI，含 Company License 与禁止转售条款）。
- npm 发布白名单 `files` 不包含 Remotion 源码或二进制，独立版安装包当前也不打包 Remotion 运行时，基础视频走本地 HTML + Electron 渲染；但包管理器仍会按 `dependencies` 拉取 Remotion 包，`SBOM.json` 将其列为生产依赖。

需法务确认/补齐：

- [ ] 确认当前“npm 包只声明依赖、不从本仓库再分发 Remotion 源码/二进制，独立版安装包不含 Remotion”的边界是否可接受。
- [ ] 确认以营利公司身份使用 Remotion 渲染功能是否触发 Company License；触发时由谁采购、覆盖哪些版本/用途/分发方式。
- [ ] 确认是否需要将 Remotion 依赖移出默认安装路径或移除未使用依赖（独立版当前不需要 Remotion；插件用户若使用 Remotion 渲染则按实际功能评估）。
- [ ] 确认 `@remotion/effects` 等标注 `UNLICENSED`/`Unknown` 的包在 SBOM 与分发说明中的处理是否足够。
- [ ] 确认若未来启用 Remotion 渲染并随独立版打包，需要提前完成哪些授权、署名与再分发义务。

建议结论记录：

| 结论（批准/附条件/不批准替代） | 条件 | 批准记录引用 | 角色 | 日期 |
|---|---|---|---|---|
|  |  |  |  |  |

## 3. 关闭流程（全部书面结论齐备后）

1. 在 `scripts/check-resource-licenses.mjs` 中更新对应 `RULES` / `COMPONENTS`：
   - `reviewStatus` 改为 `cleared`；
   - `license`、`provenance`、`evidence`、`action` 写入已确认结论与受控记录引用（不要写入个人信息或密钥）；
   - 如某组仅部分文件获批，按文件拆分规则或将未获批文件移除/替换，不得整组冒充通过；
   - 如替换/删除文件，先清理资源与引用，再运行写清单。
2. 同步更新 [DISTRIBUTION.md](DISTRIBUTION.md)、[THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)、`desktop/ffmpeg-source-offer.txt`（如涉及）与 [RESOURCE_LICENSES.md](RESOURCE_LICENSES.md) 说明。
3. 执行并保留结果：
   ```bash
   pnpm licenses:resources:write
   pnpm licenses:resources
   pnpm licenses:resources:strict
   pnpm check:privacy
   ```
4. 只有 `pnpm licenses:resources:strict` 通过后，才可在 [TODO.md](TODO.md) 勾选 P0.3b，并对 P7.3 正式交付结论放行；未关闭前继续保持 `[ ]`。
5. 如需重打包，重新执行 `PAIPIANGE_FFMPEG_DIR=<本机 FFmpeg 目录> pnpm package:win`，并同步更新 `.sha256`、`DESKTOP_SBOM.json` 与 [RELEASE_ACCEPTANCE.md](RELEASE_ACCEPTANCE.md) 证据。

## 附录：待项目方确认文件全集（63 个）

- `assets.carousel`（5）：`src/host/assets/carousel/01_hello_kitty.png`、`02_restaurant.png`、`03_fitness.png`、`04_taupe_outfit.png`、`05_cat_ears.png`
- `assets.comic-styles`（12）：`src/host/assets/comic-styles/` 下 `american-retro.png`、`bean-person.png`、`bw-manga.png`、`colored-pencil-diary.png`、`guofeng-handdrawn.png`、`healing-picturebook.png`、`japanese-manga.png`、`kids-crayon.png`、`science-handdrawn.png`、`stick-figure.png`、`warm-pink-couple.png`、`watercolor-comic.png`
- `assets.couple-comic`（3）：`src/host/assets/couple-comic/` 下 `female_reference.png`、`male_reference.png`、`two_panel_style_reference.png`
- `assets.ecom-tools`（18）：`src/host/assets/ecom-tools/` 下 `before_after.webp`、`color_variants.webp`、`detail_slice.webp`、`festival_theme.webp`、`flat_to_scene.webp`、`handheld_pov.webp`、`model_shot.webp`、`multi_angle.webp`、`packaging_box.webp`、`product_suite.webp`、`promo_poster.webp`、`scene_photo.webp`、`selling_point.webp`、`size_compare.webp`、`texture_macro.webp`、`video_cover.webp`、`virtual_tryon.webp`、`white_bg.webp`
- `assets.storybook-themes`（6）：`src/host/assets/storybook-themes/` 下 `dinosaur-world.png`、`kindergarten-diary.png`、`magical-forest.png`、`ocean-adventure.png`、`princess-castle.png`、`star-adventure.png`
- `assets.template-covers`（9）：`src/host/assets/template-covers/` 下 `danglian.png`、`longform_writing.png`、`product_launch.png`、`video_script.png`、`wechat_comment.png`、`wechat_deep_read.png`、`xhs_grass.jpg`、`xhs_tips.png`、`zhihu_answer.png`
- `assets.styles`（1）：`src/host/assets/styles.json`
- `datasets.promptLibrary`（3）：`src/client/app/promptLibrary/datasets/` 下 `gpt-image-2.data.ts`、`manifest.json`、`prompts.data.ts`
- `datasets.musePrompts`（2）：`src/client/app/museStudio/promptCatalog/datasets/` 下 `manifest.json`、`muse-prompts.data.ts`
- `datasets.toolWelfare`（4）：`src/client/app/toolWelfare/datasets/` 下 `manifest.json`、`software.data.ts`、`websites.data.ts`、`welfare.data.ts`

文件的 SHA-256、字节数与当前证据见 `docs/standalone/resource-licenses.json`；置换文件后必须重新生成清单。
