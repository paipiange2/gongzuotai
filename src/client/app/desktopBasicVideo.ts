import type { ComicProjectRecord } from '../../shared/comic/types'
import type { GzhProjectDetail } from '../../shared/gzh/types'
import type { RadarTopic } from '../../shared/hotspot/types'
import type { StorybookDetail } from '../../shared/storybook/types'
import { saveStudioDraft, type StudioDraftCache } from './workspaceStore'

const titleLimit = 80
const topicLimit = 300
const contentLimit = 8000
const requirementLimit = 2000
const basicVideoStyles = new Set(['cinematic', 'poetic', 'clear', 'lively'])

export function normalizeBasicVideoStyle(value: unknown): { style: string; styleNote: string } {
  const raw = text(value)
  if (basicVideoStyles.has(raw)) return { style: raw, styleNote: '' }
  return { style: '', styleNote: raw ? `参考风格：${raw}（未映射为内置内容风格）` : '' }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function clamp(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value
}

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'app:'
}

export interface BasicVideoDraftInput {
  title?: string
  topic?: string
  content?: string
  style?: string
  requirement?: string
  tags?: string[]
}

export function buildBasicVideoDraft(input: BasicVideoDraftInput): StudioDraftCache {
  const topic = clamp(text(input.topic) || text(input.title), topicLimit)
  const title = clamp(text(input.title) || topic || '未命名视频草稿', titleLimit)
  const { style, styleNote } = normalizeBasicVideoStyle(input.style)
  const requirement = text(input.requirement)
  return {
    title,
    topic: topic || title,
    content: clamp(text(input.content), contentLimit),
    style,
    requirement: clamp([requirement, styleNote].filter(Boolean).join(' '), requirementLimit),
    tags: Array.isArray(input.tags) ? input.tags.map(text).filter(Boolean).slice(0, 8) : [],
    videoMusic: true,
    videoMultiScene: false,
  }
}

/** Save a basic video draft for the standalone studio and return its title for feedback. */
export function prepareBasicVideoDraft(input: BasicVideoDraftInput): StudioDraftCache {
  const draft = buildBasicVideoDraft(input)
  saveStudioDraft('video', draft)
  return draft
}

export function buildGzhBasicVideoDraft(detail: GzhProjectDetail): BasicVideoDraftInput {
  const article = detail.article
  const outline = detail.outline
  const title = text(article?.title) || text(outline?.topic) || text(detail.title) || '公众号视频草稿'
  const topic = [text(outline?.topic) || title, text(outline?.angle)].filter(Boolean).join('｜')
  return {
    title,
    topic: topic || title,
    content: text(article?.markdown) || text(article?.digest) || text(outline?.summary),
    style: text(detail.config?.styleId),
    requirement: '来源：公众号工坊定稿文章，已转为本地基础视频草稿；请核对内容后自行生成。',
    tags: ['公众号工坊', '基础视频'],
  }
}

export function buildComicBasicVideoDraft(project: ComicProjectRecord, titleOverride?: string, descriptionOverride?: string): BasicVideoDraftInput {
  const title = text(titleOverride) || text(project.title) || '动态漫画视频草稿'
  const pages = project.storyboard?.pages ?? []
  const lines: string[] = []
  const description = text(descriptionOverride) || text(project.description) || text(project.storyboard?.description)
  if (description) lines.push(description)
  for (const page of pages) {
    const pageLines = [page.caption, ...page.dialogues.map((dialogue) => dialogue.text)].map(text).filter(Boolean)
    if (pageLines.length) lines.push(`第 ${page.index} 页：${pageLines.join(' / ')}`)
  }
  return {
    title,
    topic: title,
    content: lines.join('\n'),
    style: text(project.styleSnapshot?.name),
    requirement: '来源：手绘漫画作品，已转为本地基础视频草稿；原漫画未修改。',
    tags: ['手绘漫画', '基础视频', ...(project.tags ?? [])],
  }
}

export function buildStorybookBasicVideoDraft(detail: StorybookDetail): BasicVideoDraftInput {
  const book = detail.book
  const title = text(book.title) || `${text(book.settings?.protagonistName) || '小小主角'}的童话书`
  const pages = [...detail.pages].sort((a, b) => a.pageNo - b.pageNo)
  const description = text(book.settings?.description) || text(book.settings?.theme)
  const lines = pages
    .map((page) => [page.title, page.text].map(text).filter(Boolean).join('：'))
    .filter(Boolean)
  return {
    title,
    topic: [title, description].filter(Boolean).join('｜'),
    content: [description, ...lines].filter(Boolean).join('\n'),
    style: text(book.settings?.style),
    requirement: '来源：童话书作品，已转为本地基础视频草稿；原童话书未修改。',
    tags: ['童话书', '基础视频'],
  }
}

export function buildHotspotBasicVideoDraft(topic: RadarTopic): BasicVideoDraftInput {
  const title = text(topic.title) || '热点解说视频草稿'
  const sources = (topic.sources ?? [])
    .map((source) => [text(source.platform), text(source.title), text(source.heat)].filter(Boolean).join('：'))
    .filter(Boolean)
  return {
    title,
    topic: title,
    content: sources.join('\n'),
    style: '',
    requirement: '来源：热点雷达缓存条目，已转为本地基础视频草稿；请自行核对事实与来源，未调用 RedFox。',
    tags: ['热点雷达', '基础视频', ...(topic.platforms ?? [])],
  }
}
