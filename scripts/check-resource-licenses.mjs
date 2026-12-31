#!/usr/bin/env node
/**
 * 内置资源再分发许可对账门禁（跨平台、离线）。
 *
 * - 枚举随插件/独立版源码分发的内置资源文件，逐文件记录 SHA-256 与许可状态；
 * - 校验所有受管目录下的文件均被清单覆盖，且清单未过期；
 * - --write 重新生成 docs/standalone/resource-licenses.json 与 RESOURCE_LICENSES.md；
 * - --strict 要求所有资源与运行时组件均为 cleared，供正式发布前使用。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MANIFEST_PATH = join(ROOT, 'docs', 'standalone', 'resource-licenses.json')
const REPORT_PATH = join(ROOT, 'docs', 'standalone', 'RESOURCE_LICENSES.md')
const WRITE = process.argv.includes('--write')
const STRICT = process.argv.includes('--strict')

const SCOPED_DIRECTORIES = [
  'src/host/assets',
  'src/host/videoEngine',
  'engines/writing-styles',
  'engines/gzh-pipeline',
  'engines/storydiffusion',
  'src/client/app/promptLibrary/datasets',
  'src/client/app/museStudio/promptCatalog/datasets',
  'src/client/app/toolWelfare/datasets',
]

const RULES = [
  {
    id: 'assets.carousel',
    match: (path) => path.startsWith('src/host/assets/carousel/'),
    license: 'Repository MIT (root LICENSE); 生成服务条款待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: 'AI 生成图片；文件内嵌 C2PA 元数据标明 ChatGPT gpt-image（trainedAlgorithmicMedia）',
    evidence: ['C2PA metadata embedded in PNG', 'git add 23c932b'],
    action: '确认生成服务条款允许随 MIT 软件再分发，并在交付说明登记',
  },
  {
    id: 'assets.comic-styles',
    match: (path) => path.startsWith('src/host/assets/comic-styles/'),
    license: 'Repository MIT (root LICENSE); 来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '仓库提交直接引入的画风封面图；文件无内嵌来源或授权元数据',
    evidence: ['git add 207a2e4'],
    action: '由项目方确认图片为原创或 AI 生成及对应商用/再分发依据',
  },
  {
    id: 'assets.couple-comic',
    match: (path) => path.startsWith('src/host/assets/couple-comic/'),
    license: 'Repository MIT (root LICENSE); 生成服务条款待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: 'AI 生成图片；文件内嵌 C2PA 元数据标明 ChatGPT gpt-image（trainedAlgorithmicMedia）',
    evidence: ['C2PA metadata embedded in PNG', 'git add c4eb08c'],
    action: '确认生成服务条款允许随 MIT 软件再分发，并在交付说明登记',
  },
  {
    id: 'assets.ecom-tools',
    match: (path) => path.startsWith('src/host/assets/ecom-tools/'),
    license: 'Repository MIT (root LICENSE); 来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '仓库提交直接引入的电商工具预览图；文件无内嵌来源或授权元数据',
    evidence: ['git add e2ab146'],
    action: '由项目方确认图片为原创或 AI 生成及对应商用/再分发依据',
  },
  {
    id: 'assets.storybook-themes',
    match: (path) => path.startsWith('src/host/assets/storybook-themes/'),
    license: 'Repository MIT (root LICENSE); 来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '仓库提交直接引入的故事主题封面图；文件无内嵌来源或授权元数据',
    evidence: ['git add 7ddc4c1'],
    action: '由项目方确认图片为原创或 AI 生成及对应商用/再分发依据',
  },
  {
    id: 'assets.template-covers',
    match: (path) => path.startsWith('src/host/assets/template-covers/'),
    license: 'Repository MIT (root LICENSE); 来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '仓库提交直接引入的模板封面图；文件无内嵌来源或授权元数据',
    evidence: ['git add 4449b06', 'git add 09af0a0'],
    action: '由项目方确认图片为原创或 AI 生成及对应商用/再分发依据',
  },
  {
    id: 'assets.styles',
    match: (path) => path === 'src/host/assets/styles.json',
    license: 'Repository MIT (root LICENSE); 来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '集成双引擎视频能力时引入的 99 条风格规则，无单独来源/许可文件',
    evidence: ['git add 006ef96'],
    action: '登记该数据集为项目原创或确认上游来源与许可',
  },
  {
    id: 'videoEngine.fonts',
    match: (path) => path.startsWith('src/host/videoEngine/packages/shared/fonts/'),
    license: 'SIL Open Font License 1.1 (OFL-1.1)',
    reviewStatus: 'cleared',
    provenance: 'Noto Sans SC 与 Source Han Serif SC 字体文件，随目录保留 OFL.txt 与 LICENSES.md',
    evidence: [
      'src/host/videoEngine/packages/shared/fonts/OFL.txt',
      'src/host/videoEngine/packages/shared/fonts/LICENSES.md',
    ],
    requiredFiles: [
      'src/host/videoEngine/packages/shared/fonts/OFL.txt',
      'src/host/videoEngine/packages/shared/fonts/LICENSES.md',
    ],
    action: '保留 OFL 文本与署名；不单独售卖字体',
  },
  {
    id: 'videoEngine',
    match: (path) => path.startsWith('src/host/videoEngine/') && !path.startsWith('src/host/videoEngine/packages/shared/fonts/'),
    license: 'MIT',
    reviewStatus: 'cleared',
    provenance: 'vendored dsh-video-workbench 本地视频引擎、cinepulse-hub 模板与适配脚本',
    evidence: [
      'src/host/videoEngine/LICENSE',
      'src/host/videoEngine/NOTICE',
      'src/host/videoEngine/VENDOR.md',
    ],
    requiredFiles: [
      'src/host/videoEngine/LICENSE',
      'src/host/videoEngine/NOTICE',
      'src/host/videoEngine/VENDOR.md',
    ],
    action: '再分发时保留 LICENSE、NOTICE 与 VENDOR.md 署名',
  },
  {
    id: 'engines.writingStyles',
    match: (path) => path.startsWith('engines/writing-styles/'),
    license: 'MIT',
    reviewStatus: 'cleared',
    provenance: '上游 khazix-writer 抽象写作方法与质检规则；已排除上游样文与个人内容',
    evidence: [
      'engines/writing-styles/khazix/LICENSE',
      'engines/writing-styles/khazix/NOTICE',
      'engines/writing-styles/khazix/upstream.json',
    ],
    requiredFiles: [
      'engines/writing-styles/khazix/LICENSE',
      'engines/writing-styles/khazix/NOTICE',
      'engines/writing-styles/khazix/upstream.json',
    ],
    action: '随包保留 LICENSE 与 NOTICE',
  },
  {
    id: 'engines.gzhPipeline',
    match: (path) => path.startsWith('engines/gzh-pipeline/'),
    license: 'MIT',
    reviewStatus: 'cleared',
    provenance: '上游 gzh-article-pipeline 与 aihot 参考规则；固定 commit 与文件校验清单',
    evidence: [
      'engines/gzh-pipeline/LICENSE',
      'engines/gzh-pipeline/upstream.json',
      'engines/gzh-pipeline/manifest.sha256.json',
      'engines/gzh-pipeline/aihot/LICENSE',
    ],
    requiredFiles: [
      'engines/gzh-pipeline/LICENSE',
      'engines/gzh-pipeline/upstream.json',
      'engines/gzh-pipeline/manifest.sha256.json',
      'engines/gzh-pipeline/aihot/LICENSE',
    ],
    action: '再分发时保留 LICENSE 与上游声明；当前不打进 npm tarball',
  },
  {
    id: 'engines.storydiffusion',
    match: (path) => path.startsWith('engines/storydiffusion/'),
    license: 'Repository MIT (adapter) + Apache-2.0 upstream NOTICE',
    reviewStatus: 'cleared',
    provenance: '项目自研可选 Python Worker 适配器；不包含上游 StoryDiffusion 代码、模型权重或 PyTorch 运行时',
    evidence: ['engines/storydiffusion/NOTICE', 'engines/storydiffusion/README.md'],
    requiredFiles: ['engines/storydiffusion/NOTICE', 'engines/storydiffusion/README.md'],
    action: '保留上游 NOTICE；用户自行部署上游时另行核验模型许可',
  },
  {
    id: 'datasets.promptLibrary',
    match: (path) => path.startsWith('src/client/app/promptLibrary/datasets/'),
    license: 'Repository MIT (root LICENSE); 逐条来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '提示词数据由本地源 ai_prompt_ppg 生成（见 manifest.json），仓库未记录逐条上游来源',
    evidence: ['src/client/app/promptLibrary/datasets/manifest.json'],
    action: '确认 ai_prompt_ppg 数据集权属与逐条来源，补充来源声明',
  },
  {
    id: 'datasets.musePrompts',
    match: (path) => path.startsWith('src/client/app/museStudio/promptCatalog/datasets/'),
    license: 'Repository MIT (root LICENSE); 逐条来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '提示词数据由本地源 ai_prompt_ppg 生成（见 manifest.json），仓库未记录逐条上游来源',
    evidence: ['src/client/app/museStudio/promptCatalog/datasets/manifest.json'],
    action: '确认 ai_prompt_ppg 数据集权属与逐条来源，补充来源声明',
  },
  {
    id: 'datasets.toolWelfare',
    match: (path) => path.startsWith('src/client/app/toolWelfare/datasets/'),
    license: 'Repository MIT (root LICENSE); 第三方描述来源待确认',
    reviewStatus: 'pending-owner-confirmation',
    provenance: '公开工具/网站信息整理数据集（manifest.json 指向本地源 ai_prompt_ppg），逐条许可与文本来源未记录',
    evidence: ['src/client/app/toolWelfare/datasets/manifest.json'],
    action: '确认整理文本与元数据的可再分发依据，保留必要署名',
  },
]

const COMPONENTS = [
  {
    id: 'electron',
    name: 'Electron 运行时',
    version: '44.7.0',
    license: 'MIT（含 Chromium 第三方许可文本）',
    reviewStatus: 'cleared',
    evidence: ['SBOM.json', 'THIRD_PARTY_NOTICES.md', 'desktop/generate-sbom.mjs'],
    notes: '运行时随安装包分发，Electron 发行物自带 LICENSE.electron.txt 与 LICENSES.chromium.html',
  },
  {
    id: 'better-sqlite3',
    name: 'better-sqlite3 / SQLite',
    version: '12.11.1',
    license: 'MIT（JS wrapper）/ SQLite Public Domain',
    reviewStatus: 'cleared',
    evidence: ['SBOM.json', 'THIRD_PARTY_NOTICES.md', 'desktop/generate-sbom.mjs'],
    notes: '原生二进制随独立版打包，JS wrapper 随插件包分发',
  },
  {
    id: 'ffmpeg',
    name: 'FFmpeg / FFprobe',
    version: '7.1 full build（上游 b08d7969c5）',
    license: 'GPL-3.0-or-later',
    reviewStatus: 'pending-legal-review',
    evidence: ['desktop/ffmpeg-source-offer.txt', 'desktop/build.mjs', 'THIRD_PARTY_NOTICES.md'],
    notes: '随安装包分发；需在公开发布前落实 GPLv3 对应源码提供方式与法务复核',
  },
  {
    id: 'remotion',
    name: 'Remotion 依赖',
    version: '4.0.542（锁文件版本）',
    license: 'Remotion License（非 OSI）',
    reviewStatus: 'pending-legal-review',
    evidence: ['THIRD_PARTY_NOTICES.md', 'SBOM.json'],
    notes: '独立版当前仅使用本地 HTML 渲染，不打包 Remotion 运行时；如启用商用分发前需确认许可',
  },
  {
    id: 'windows-sapi',
    name: 'Windows SAPI 语音合成',
    version: 'OS-provided',
    license: 'Windows 系统能力，不随包分发',
    reviewStatus: 'cleared',
    evidence: ['docs/standalone/ACCEPTANCE.md'],
    notes: '运行时调用系统语音组件，不重分发语音引擎或声音模型',
  },
]

function isBuildArtifact(path) {
  return /^src\/host\/videoEngine\/.+\/lib\//.test(path)
}

function walk(base, out) {
  if (!existsSync(base)) return
  for (const entry of readdirSync(base).sort()) {
    const full = join(base, entry)
    const stats = statSync(full)
    if (stats.isDirectory()) walk(full, out)
    else if (stats.isFile()) {
      const path = relative(ROOT, full).split(sep).join('/')
      if (!isBuildArtifact(path)) out.push(path)
    }
  }
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function ruleFor(path) {
  const matches = RULES.filter((rule) => rule.match(path))
  if (matches.length === 0) {
    throw new Error(`未登记许可规则的内置资源：${path}（请在 scripts/check-resource-licenses.mjs 增加规则）`)
  }
  if (matches.length > 1) {
    throw new Error(`资源匹配多条许可规则：${path} -> ${matches.map((rule) => rule.id).join(', ')}`)
  }
  return matches[0]
}

function buildManifest() {
  for (const rule of RULES) {
    for (const required of rule.requiredFiles ?? []) {
      if (!existsSync(join(ROOT, required))) {
        throw new Error(`许可证据文件缺失：${required}（规则 ${rule.id}）`)
      }
    }
  }

  const scopedFiles = []
  for (const directory of SCOPED_DIRECTORIES) walk(join(ROOT, directory), scopedFiles)
  const uniqueFiles = [...new Set(scopedFiles)].sort()

  const files = uniqueFiles.map((path) => {
    const rule = ruleFor(path)
    const full = join(ROOT, path)
    return {
      path,
      bytes: statSync(full).size,
      sha256: sha256(full),
      group: rule.id,
      license: rule.license,
      reviewStatus: rule.reviewStatus,
      provenance: rule.provenance,
      evidence: rule.evidence,
    }
  })

  const groups = RULES.map((rule) => {
    const own = files.filter((file) => file.group === rule.id)
    return {
      id: rule.id,
      fileCount: own.length,
      bytes: own.reduce((sum, file) => sum + file.bytes, 0),
      license: rule.license,
      reviewStatus: rule.reviewStatus,
      provenance: rule.provenance,
      evidence: rule.evidence,
      action: rule.action,
      files: own.map((file) => file.path),
    }
  }).filter((group) => group.fileCount > 0 || (RULES.find((rule) => rule.id === group.id)?.requiredFiles ?? []).length > 0)

  const components = COMPONENTS.map((component) => ({ ...component }))
  const counts = {}
  for (const item of [...files, ...components]) {
    counts[item.reviewStatus] = (counts[item.reviewStatus] ?? 0) + 1
  }

  return {
    schemaVersion: 1,
    generatedBy: 'scripts/check-resource-licenses.mjs --write',
    scope: {
      directories: SCOPED_DIRECTORIES,
      note: '覆盖随源码/插件/独立版分发的内置图片、数据集、模板、字体与引擎文件；npm 依赖、Electron 与原生二进制由 SBOM.json 与 THIRD_PARTY_NOTICES.md 登记。',
    },
    reviewStatusMeaning: {
      cleared: '许可与再分发依据、必需许可文本/证据已登记',
      'pending-owner-confirmation': '项目方需确认素材权属、生成服务条款或逐条来源',
      'pending-legal-review': '需法务/合规复核或补齐义务履行方式',
    },
    summary: {
      files: files.length,
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
      groups: groups.length,
      statusCounts: Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))),
    },
    groups,
    files,
    components,
  }
}

function statusLabel(status) {
  if (status === 'cleared') return '已核实'
  if (status === 'pending-owner-confirmation') return '待项目方确认'
  if (status === 'pending-legal-review') return '待法务复核'
  return status
}

function cell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function renderReport(manifest) {
  const lines = []
  lines.push('# 内置资源再分发许可对账')
  lines.push('')
  lines.push('> 机器可读清单：[resource-licenses.json](./resource-licenses.json)。')
  lines.push('> 生成与校验：`pnpm licenses:resources:write` 生成；`pnpm licenses:resources` 校验覆盖与哈希；正式发布前执行 `pnpm licenses:resources:strict`。')
  lines.push('')
  lines.push('## 范围')
  lines.push('')
  lines.push(manifest.scope.note)
  lines.push('')
  lines.push('受管目录：')
  lines.push('')
  for (const directory of manifest.scope.directories) lines.push(`- \`${directory}\``)
  lines.push('')
  lines.push('状态含义：')
  lines.push('')
  for (const [status, meaning] of Object.entries(manifest.reviewStatusMeaning)) {
    lines.push(`- \`${status}\`（${statusLabel(status)}）：${meaning}`)
  }
  lines.push('')
  lines.push('## 汇总')
  lines.push('')
  lines.push(`- 逐文件登记：${manifest.summary.files} 个文件，${(manifest.summary.bytes / 1024 / 1024).toFixed(2)} MiB`)
  lines.push('')
  lines.push('| 状态 | 条目数（文件 + 运行时组件） |')
  lines.push('| --- | ---: |')
  for (const [status, count] of Object.entries(manifest.summary.statusCounts)) {
    lines.push(`| ${statusLabel(status)}（\`${status}\`） | ${count} |`)
  }
  lines.push('')
  lines.push('## 分组对账')
  lines.push('')
  lines.push('| 资源组 | 文件数 | 许可声明 | 状态 | 来源与证据 | 后续动作 |')
  lines.push('| --- | ---: | --- | --- | --- | --- |')
  for (const group of manifest.groups) {
    lines.push(`| \`${group.id}\` | ${group.fileCount} | ${cell(group.license)} | ${statusLabel(group.reviewStatus)}（\`${group.reviewStatus}\`） | ${cell(group.provenance)}；证据：${cell(group.evidence.join('；'))} | ${cell(group.action)} |`)
  }
  lines.push('')
  lines.push('## 逐资源文件索引')
  lines.push('')
  for (const group of manifest.groups) {
    lines.push(`<details>`)
    lines.push(`<summary><code>${group.id}</code>（${group.fileCount} 个文件，${statusLabel(group.reviewStatus)}）</summary>`)
    lines.push('')
    if (group.files.length === 0) {
      lines.push('（无文件，仅登记第三方组件）')
    } else {
      for (const file of group.files) lines.push(`- \`${file}\``)
    }
    lines.push('')
    lines.push('</details>')
    lines.push('')
  }
  lines.push('## 第三方运行时与分发组件')
  lines.push('')
  lines.push('| 组件 | 版本 | 许可 | 状态 | 证据 | 说明 |')
  lines.push('| --- | --- | --- | --- | --- | --- |')
  for (const component of manifest.components) {
    lines.push(`| \`${component.id}\` | ${cell(component.version)} | ${cell(component.license)} | ${statusLabel(component.reviewStatus)}（\`${component.reviewStatus}\`） | ${cell(component.evidence.join('；'))} | ${cell(component.notes)} |`)
  }
  lines.push('')
  lines.push('## 门禁说明')
  lines.push('')
  lines.push('- `pnpm licenses:resources`：校验受管目录无漏登记文件、清单哈希未过期，并校验报告与清单一致。')
  lines.push('- `pnpm licenses:resources:strict`：在此基础上要求所有文件与运行时组件均为 `cleared`，任一待确认/待法务项都会失败。')
  lines.push('- 新增或替换内置资源后，先补充 `scripts/check-resource-licenses.mjs` 规则与证据，再执行 `pnpm licenses:resources:write` 更新清单。')
  lines.push('')
  return lines.join('\n')
}

const manifest = buildManifest()
const json = JSON.stringify(manifest, null, 2) + '\n'
const report = renderReport(manifest)

if (WRITE) {
  writeFileSync(MANIFEST_PATH, json, 'utf8')
  writeFileSync(REPORT_PATH, report, 'utf8')
  console.log(`资源许可清单已写入：${manifest.summary.files} 个文件，${manifest.groups.length} 个资源组，${manifest.components.length} 个运行时组件`)
}

const errors = []
if (!existsSync(MANIFEST_PATH)) errors.push('缺少 docs/standalone/resource-licenses.json，请执行 pnpm licenses:resources:write')
else if (readFileSync(MANIFEST_PATH, 'utf8') !== json) errors.push('resource-licenses.json 已过期（文件哈希/规则/新增资源变化），请执行 pnpm licenses:resources:write')
if (!existsSync(REPORT_PATH)) errors.push('缺少 docs/standalone/RESOURCE_LICENSES.md，请执行 pnpm licenses:resources:write')
else if (readFileSync(REPORT_PATH, 'utf8') !== report) errors.push('RESOURCE_LICENSES.md 已过期，请执行 pnpm licenses:resources:write')

if (errors.length > 0) {
  console.error('Resource license check failed:')
  for (const error of errors) console.error(`  - ${error}`)
  process.exit(1)
}

if (STRICT) {
  const pending = [
    ...manifest.files.filter((file) => file.reviewStatus !== 'cleared').map((file) => `${file.path} (${file.reviewStatus})`),
    ...manifest.components.filter((component) => component.reviewStatus !== 'cleared').map((component) => `component:${component.id} (${component.reviewStatus})`),
  ]
  if (pending.length > 0) {
    console.error(`Resource license strict check failed: ${pending.length} 个待确认/待法务项`)
    for (const item of pending.slice(0, 30)) console.error(`  - ${item}`)
    if (pending.length > 30) console.error(`  ... 其余 ${pending.length - 30} 项见 docs/standalone/RESOURCE_LICENSES.md`)
    process.exit(1)
  }
}

const statusSummary = Object.entries(manifest.summary.statusCounts).map(([status, count]) => `${status}=${count}`).join(', ')
console.log(`Resource license check passed: ${manifest.summary.files} files, ${manifest.groups.length} groups, ${manifest.components.length} components (${statusSummary}).`)
