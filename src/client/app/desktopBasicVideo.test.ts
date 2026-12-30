import { describe, expect, it } from 'vitest'
import type { ComicProjectRecord } from '../../shared/comic/types'
import type { GzhProjectDetail } from '../../shared/gzh/types'
import type { RadarTopic } from '../../shared/hotspot/types'
import type { StorybookDetail } from '../../shared/storybook/types'
import { buildBasicVideoDraft, buildComicBasicVideoDraft, buildGzhBasicVideoDraft, buildHotspotBasicVideoDraft, buildStorybookBasicVideoDraft } from './desktopBasicVideo'

describe('desktop basic video draft handoff', () => {
  it('clamps long input and keeps local music enabled by default', () => {
    const draft = buildBasicVideoDraft({
      title: '虚构标题'.repeat(30),
      topic: '虚构主题'.repeat(100),
      content: '正文'.repeat(5000),
      tags: ['虚构', '', '标签'],
    })
    expect(draft.title.length).toBe(80)
    expect(draft.topic.length).toBe(300)
    expect(draft.content.length).toBe(8000)
    expect(draft.tags).toEqual(['虚构', '标签'])
    expect(draft.videoMusic).toBe(true)
    expect(draft.videoMultiScene).toBe(false)
  })

  it('builds a gzh draft from an approved article without changing the source', () => {
    const detail = {
      title: '虚构公众号项目',
      config: { styleId: 'warm' },
      article: { title: '虚构定稿标题', markdown: '第一段\n\n第二段', digest: '摘要' },
      outline: { topic: '虚构主题', angle: '个人经验', summary: '摘要' },
    } as unknown as GzhProjectDetail
    const draft = buildBasicVideoDraft(buildGzhBasicVideoDraft(detail))
    expect(draft).toMatchObject({
      title: '虚构定稿标题',
      topic: '虚构主题｜个人经验',
      content: '第一段\n\n第二段',
      style: '',
      tags: ['公众号工坊', '基础视频'],
    })
    expect(draft.requirement).toContain('参考风格：warm')
  })

  it('builds a comic draft from storyboard captions and dialogue', () => {
    const project = {
      title: '虚构漫画',
      description: '虚构简介',
      tags: ['治愈'],
      styleSnapshot: { name: '水彩' },
      storyboard: {
        pages: [
          { index: 1, caption: '开场', dialogues: [{ speakerId: 'a', text: '你好' }] },
          { index: 2, caption: '', dialogues: [{ speakerId: 'b', text: '再见' }] },
        ],
      },
    } as unknown as ComicProjectRecord
    const draft = buildBasicVideoDraft(buildComicBasicVideoDraft(project, '新标题', '新简介'))
    expect(draft.title).toBe('新标题')
    expect(draft.topic).toBe('新标题')
    expect(draft.content ?? '').toContain('新简介')
    expect(draft.content ?? '').toContain('第 1 页：开场 / 你好')
    expect(draft.content ?? '').toContain('第 2 页：再见')
    expect(draft.style).toBe('')
    expect(draft.requirement).toContain('参考风格：水彩')
  })

  it('builds a storybook draft from ordered pages', () => {
    const detail = {
      book: { title: '虚构童话书', settings: { protagonistName: '小禾', description: '海边探险', style: '水彩' } },
      pages: [
        { pageNo: 2, title: '第二页', text: '发现贝壳' },
        { pageNo: 0, title: '封面', text: '' },
        { pageNo: 1, title: '第一页', text: '出发' },
      ],
    } as unknown as StorybookDetail
    const draft = buildBasicVideoDraft(buildStorybookBasicVideoDraft(detail))
    expect(draft.title).toBe('虚构童话书')
    const content = draft.content ?? ''
    expect(content).toContain('海边探险')
    expect(content.indexOf('封面')).toBeLessThan(content.indexOf('第一页'))
    expect(content.indexOf('第一页')).toBeLessThan(content.indexOf('第二页'))
    expect(draft.style).toBe('')
    expect(draft.requirement).toContain('参考风格：水彩')
  })

  it('keeps supported video content styles and appends unsupported styles as reference notes', () => {
    expect(buildBasicVideoDraft({ title: '虚构', style: 'cinematic' }).style).toBe('cinematic')
    const draft = buildBasicVideoDraft({ title: '虚构', style: '暖色手绘', requirement: '来源：虚构来源。' })
    expect(draft.style).toBe('')
    expect(draft.requirement).toContain('来源：虚构来源。')
    expect(draft.requirement).toContain('参考风格：暖色手绘')
  })

  it('builds a hotspot draft from cached sources without requiring RedFox refresh', () => {
    const topic = {
      title: '虚构热点',
      platforms: ['weibo'],
      sources: [{ platform: '微博', title: '虚构来源', heat: '100' }],
    } as unknown as RadarTopic
    const draft = buildHotspotBasicVideoDraft(topic)
    expect(draft.title).toBe('虚构热点')
    expect(draft.content ?? '').toContain('微博：虚构来源：100')
    expect(draft.tags).toContain('热点雷达')
    expect(draft.requirement).toContain('未调用 RedFox')
  })
})
