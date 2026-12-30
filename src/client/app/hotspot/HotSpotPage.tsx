/**
 * 热点雷达页面：全网热点 / 分平台热榜 / 我的选题。
 * GET 只读本地缓存，绝不自动产生第三方请求；刷新与测试必须经用户确认（可能计费）。
 */

import {
  ArrowClockwise,
  ArrowSquareOut,
  Article,
  BookmarkSimple,
  CaretDown,
  CaretRight,
  ChatCircle,
  Crosshair,
  DownloadSimple,
  FileCsv,
  FilmSlate,
  FolderOpen,
  Lightbulb,
  MagnifyingGlass,
  Microphone,
  Newspaper,
  NotePencil,
  Star,
  Trash,
  UsersThree,
  WarningCircle,
  X,
} from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ARTICLE_PLATFORM_LABELS,
  HOT_PLATFORM_IDS,
  HOT_PLATFORM_LABELS,
  RANK_KIND_ORDER,
  RANK_META,
  RANK_PLATFORM_LABELS,
  type AccountInfoItem,
  type AccountSearchResult,
  type AccountWorksResult,
  type ArticleSearchItem,
  type ArticleSearchPlatform,
  type ArticleSearchRange,
  type ArticleSearchResult,
  type CommentTaskResult,
  type HotFavorite,
  type HotListResult,
  type HotPlatform,
  type HotQuery,
  type HotRange,
  type RadarTopic,
  type RankKind,
  type RankPlatform,
  type RankQuery,
  type RankResult,
  type SaveInspirationInput,
  type TranscriptTaskResult,
  type WorkDetail,
} from '../../../shared/hotspot/types'
import {
  HostError,
  addHotFavorite,
  addSavedInspiration,
  createHotSpotGzhDraft,
  createWorkGzhDraft,
  deleteHotFavorite,
  getAccountWorks,
  getGzhCapabilities,
  getHotCommentTaskResult,
  getHotRankList,
  getHotSpotList,
  getHotTranscriptTaskResult,
  getWorkDetail,
  importOpenMontageHotspotProject,
  listHotFavorites,
  refreshHotRank,
  refreshHotSpot,
  searchHotAccounts,
  searchHotArticles,
  submitHotCommentTask,
  submitHotTranscriptTask,
  updateHotFavorite,
} from '../hostClient'
import { formatLocalTime, type ToastState } from '../primitives'
import { createClientRequestId } from '../videoStudio/videoStudioModel'
import { buildHotspotBasicVideoDraft, isDesktopApp, prepareBasicVideoDraft } from '../desktopBasicVideo'
import { HotSpotConfigForm } from './HotSpotSettings'
import hotspotStyles from './hotspot.css?raw'

const RANGE_OPTIONS: Array<{ value: HotRange; label: string }> = [
  { value: 'today', label: '今日' },
  { value: 'yesterday', label: '昨日' },
  { value: '7d', label: '近 7 日' },
]

const ARTICLE_RANGE_OPTIONS: Array<{ value: ArticleSearchRange; label: string }> = [
  { value: '1d', label: '近 1 天' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
  { value: 'custom', label: '指定起始日' },
]

const ARTICLE_PAGE_SIZE = 10

// 小红书分平台热榜上游返回数据有误，先隐藏该平台 Tab
const PLATFORM_TAB_IDS = HOT_PLATFORM_IDS.filter((id) => id !== 'xiaohongshu')

function articleDayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const FAV_STATUS_FILTERS: Array<{ value: '' | 'saved' | 'drafted' | 'used'; label: string }> = [
  { value: '', label: '全部' },
  { value: 'saved', label: '已收藏' },
  { value: 'drafted', label: '已建草稿' },
  { value: 'used', label: '已创作' },
]

const FAV_STATUS_LABELS: Record<HotFavorite['status'], string> = {
  saved: '已收藏',
  drafted: '已建草稿',
  used: '已创作',
}

function safeOpen(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

function formatArticleCount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return ''
  if (value >= 10000) return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}万`
  return String(value)
}

function downloadArticleFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function articleCsvOf(items: ArticleSearchItem[]): string {
  const header = ['标题', '作者', '链接', '摘要', '发布时间', '浏览', '点赞', '收藏', '评论', '分享', '相关分', '热度分', '时效分', '综合分']
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`
  const rows = items.map((item) => [
    item.title,
    item.author,
    item.url ?? '',
    item.summary,
    item.publicTime ?? '',
    item.views ?? '',
    item.likes ?? '',
    item.collects ?? '',
    item.comments ?? '',
    item.shares ?? '',
    item.relevanceScore ?? '',
    item.popularityScore ?? '',
    item.recencyScore ?? '',
    item.totalScore ?? '',
  ].map((value) => escape(String(value))).join(','))
  return `\uFEFF${header.map(escape).join(',')}\n${rows.join('\n')}`
}

export function HotSpotPage({
  onToast,
  onOpenSettings,
  onOpenGzhProject,
  onOpenVideoProject,
}: {
  onToast: (message: string, tone?: ToastState['tone']) => void
  onOpenSettings: () => void
  onOpenGzhProject: (projectId: string) => void
  onOpenVideoProject: (projectId: string) => void
}) {
  const [tab, setTab] = useState<'aggregate' | 'platform' | 'favorites' | 'articles' | 'ranks'>('aggregate')
  const [range, setRange] = useState<HotRange>('today')
  const [platform, setPlatform] = useState<HotPlatform>('weibo')
  const [search, setSearch] = useState('')

  const [result, setResult] = useState<HotListResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [refreshConfirm, setRefreshConfirm] = useState(false)
  const [expandedId, setExpandedId] = useState('')

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [detail, setDetail] = useState<RadarTopic | null>(null)
  const [detailFavorite, setDetailFavorite] = useState<HotFavorite | null>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [drawStyleId, setDrawStyleId] = useState('')
  const [drawExtraRequirement, setDrawExtraRequirement] = useState('')
  const [busyTopicId, setBusyTopicId] = useState('')
  const [videoBusyTopicId, setVideoBusyTopicId] = useState('')
  const videoImportRequestRef = useRef<{ fingerprint: string; id: string } | null>(null)

  const [favorites, setFavorites] = useState<HotFavorite[]>([])
  const [favTotal, setFavTotal] = useState(0)
  const [favStatus, setFavStatus] = useState<'' | 'saved' | 'drafted' | 'used'>('')
  const [favQuery, setFavQuery] = useState('')
  const [favLoading, setFavLoading] = useState(false)
  const [favError, setFavError] = useState('')

  const [gzhStyles, setGzhStyles] = useState<Array<{ id: string; name: string }>>([])
  const [gzhStylesLoaded, setGzhStylesLoaded] = useState(false)

  const [articlePlatform, setArticlePlatform] = useState<ArticleSearchPlatform>('gzh')
  const [articleKeyword, setArticleKeyword] = useState('')
  const [articleRange, setArticleRange] = useState<ArticleSearchRange>('7d')
  const [articleCustomStart, setArticleCustomStart] = useState('')
  const [articleResult, setArticleResult] = useState<ArticleSearchResult | null>(null)
  const [articleLoading, setArticleLoading] = useState(false)
  const [articleError, setArticleError] = useState('')
  const [articleConfirm, setArticleConfirm] = useState<'' | 'search' | 'loadMore'>('')
  const [articleGzhPage, setArticleGzhPage] = useState(0)
  const [articleXhsPage, setArticleXhsPage] = useState(1)

  const [rankPlatform, setRankPlatform] = useState<RankPlatform>('gzh')
  const [rankKind, setRankKind] = useState<RankKind>('gzh-headline')
  const [rankCategory, setRankCategory] = useState('')
  const [rankResult, setRankResult] = useState<RankResult | null>(null)
  const [rankLoading, setRankLoading] = useState(false)
  const [rankError, setRankError] = useState('')
  const [rankRefreshing, setRankRefreshing] = useState(false)
  const [rankConfirm, setRankConfirm] = useState(false)
  const [savingInspirationKey, setSavingInspirationKey] = useState('')

  const [accountOpen, setAccountOpen] = useState(false)
  const [accountPlatform, setAccountPlatform] = useState<RankPlatform>('gzh')
  const [accountKeyword, setAccountKeyword] = useState('')
  const [accountResult, setAccountResult] = useState<AccountSearchResult | null>(null)
  const [accountLoading, setAccountLoading] = useState(false)
  const [accountError, setAccountError] = useState('')
  const [accountConfirm, setAccountConfirm] = useState<'' | 'search' | 'more' | 'works' | 'worksMore'>('')
  const [accountOffset, setAccountOffset] = useState(0)
  const [worksAccount, setWorksAccount] = useState<AccountInfoItem | null>(null)
  const [worksResult, setWorksResult] = useState<AccountWorksResult | null>(null)
  const [worksLoading, setWorksLoading] = useState(false)
  const [worksError, setWorksError] = useState('')
  const [worksOffset, setWorksOffset] = useState(0)

  const [breakdown, setBreakdown] = useState<{
    platform: RankPlatform
    title: string
    author: string
    workId?: string
    url?: string
    summary?: string
    coverUrl?: string
  } | null>(null)
  const [breakdownTab, setBreakdownTab] = useState<'content' | 'comments' | 'transcript'>('content')
  const [breakdownDetail, setBreakdownDetail] = useState<WorkDetail | null>(null)
  const [breakdownLoading, setBreakdownLoading] = useState(false)
  const [breakdownError, setBreakdownError] = useState('')
  const [breakdownConfirm, setBreakdownConfirm] = useState<'' | 'content' | 'commentSubmit' | 'commentResult' | 'transcriptSubmit' | 'transcriptResult'>('')
  const [commentTaskId, setCommentTaskId] = useState('')
  const [commentResult, setCommentResult] = useState<CommentTaskResult | null>(null)
  const [commentBusy, setCommentBusy] = useState(false)
  const [transcriptTaskId, setTranscriptTaskId] = useState('')
  const [transcriptUrl, setTranscriptUrl] = useState('')
  const [transcriptResult, setTranscriptResult] = useState<TranscriptTaskResult | null>(null)
  const [transcriptBusy, setTranscriptBusy] = useState(false)
  const [draftingWork, setDraftingWork] = useState(false)

  const articleToday = articleDayKey(new Date())
  const articleMinStart = articleDayKey(new Date(Date.now() - 29 * 86400_000))

  const query: HotQuery = tab === 'aggregate'
    ? { kind: 'aggregate', range }
    : { kind: 'platform', platform, range }

  const loadList = useCallback(async (next: HotQuery) => {
    setLoading(true)
    setLoadError('')
    try {
      setResult(await getHotSpotList(next))
    } catch (cause) {
      setResult(null)
      setLoadError(cause instanceof Error ? cause.message : '读取热点缓存失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab === 'favorites' || tab === 'articles' || tab === 'ranks') return
    void loadList(query)
    // 切 tab / 范围 / 平台只读缓存，不产生第三方请求。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, range, platform, loadList])

  const loadFavorites = useCallback(async () => {
    setFavLoading(true)
    setFavError('')
    try {
      const res = await listHotFavorites({ status: favStatus || undefined, q: favQuery.trim() || undefined, limit: 100 })
      setFavorites(res.items)
      setFavTotal(res.total)
    } catch (cause) {
      setFavError(cause instanceof Error ? cause.message : '读取收藏失败')
    } finally {
      setFavLoading(false)
    }
  }, [favStatus, favQuery])

  useEffect(() => {
    if (tab !== 'favorites') return
    void loadFavorites()
  }, [tab, loadFavorites])

  useEffect(() => {
    if (gzhStylesLoaded) return
    setGzhStylesLoaded(true)
    getGzhCapabilities()
      .then((caps) => setGzhStyles(caps.styles.map((style) => ({ id: style.id, name: style.name }))))
      .catch(() => {
        // 风格列表加载失败时用默认风格创建，不阻塞一键写公众号。
      })
  }, [gzhStylesLoaded])

  // Escape 关闭抽屉与弹窗。
  useEffect(() => {
    if (!detail && !settingsOpen && !refreshConfirm && !articleConfirm && !rankConfirm && !accountConfirm && !accountOpen && !breakdown && !breakdownConfirm) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setDetail(null)
      setSettingsOpen(false)
      setRefreshConfirm(false)
      setArticleConfirm('')
      setRankConfirm(false)
      setAccountConfirm('')
      setAccountOpen(false)
      setBreakdown(null)
      setBreakdownConfirm('')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detail, settingsOpen, refreshConfirm, articleConfirm, rankConfirm, accountConfirm, accountOpen, breakdown, breakdownConfirm])

  const doRefresh = async (force: boolean) => {
    setRefreshConfirm(false)
    setRefreshing(true)
    try {
      const next = await refreshHotSpot(query, force)
      setResult(next)
      onToast(next.cacheState === 'fresh' ? `热点已更新（缓存内 ${next.items.length} 条）` : '热点已更新', 'success')
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '刷新失败', 'warning')
    } finally {
      setRefreshing(false)
    }
  }

  const openDetail = async (topic: RadarTopic) => {
    setDetail(topic)
    setDetailFavorite(null)
    setNoteDraft('')
    setDrawStyleId('')
    setDrawExtraRequirement('')
    try {
      const res = await listHotFavorites({ q: topic.id, limit: 5 })
      const favorite = res.items.find((item) => item.topicId === topic.id) ?? null
      setDetailFavorite(favorite)
      setNoteDraft(favorite?.note ?? '')
    } catch {
      // 收藏信息读取失败不影响详情展示。
    }
  }

  const favorite = async (topic: RadarTopic) => {
    setBusyTopicId(topic.id)
    try {
      await addHotFavorite(topic.id, query)
      onToast(`已收藏「${topic.title}」`, 'success')
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '收藏失败', 'warning')
    } finally {
      setBusyTopicId('')
    }
  }

  const writeGzh = async (topic: RadarTopic, input?: { styleId?: string; extraRequirement?: string }) => {
    setBusyTopicId(topic.id)
    try {
      await addHotFavorite(topic.id, query)
      const res = await createHotSpotGzhDraft(topic.id, input)
      setDetail(null)
      onToast(res.reused ? '已打开该热点关联的公众号项目' : '已创建公众号创作项目：默认不自动生成、不配图、不同步微信，请在工坊内确认大纲', 'success')
      onOpenGzhProject(res.project.id)
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '创建公众号项目失败', 'warning')
    } finally {
      setBusyTopicId('')
    }
  }

  const importHotspotVideo = async (topic: RadarTopic) => {
    if (videoBusyTopicId) return
    if (isDesktopApp()) {
      prepareBasicVideoDraft(buildHotspotBasicVideoDraft(topic))
      setDetail(null)
      onToast('已将热点条目转为本地基础视频草稿，正在打开基础视频工坊；未调用 RedFox、未自动扣费', 'success')
      onOpenVideoProject('')
      return
    }
    setVideoBusyTopicId(topic.id)
    try {
      const fingerprint = topic.id
      if (!videoImportRequestRef.current || videoImportRequestRef.current.fingerprint !== fingerprint) {
        videoImportRequestRef.current = { fingerprint, id: createClientRequestId() }
      }
      const res = await importOpenMontageHotspotProject({
        clientRequestId: videoImportRequestRef.current.id,
        topicId: topic.id,
        pipeline: 'animated-explainer',
        retentionPolicy: 'retain_snapshot',
      })
      videoImportRequestRef.current = null
      const projectId = typeof res.project.id === 'string' ? res.project.id : ''
      if (!projectId) throw new Error('Host 未返回新视频项目 ID')
      setDetail(null)
      onToast(
        res.duplicate
          ? '已复用之前的视频草稿，正在打开 AI 视频工坊；未调用 RedFox、未自动扣费'
          : '已创建热点解说视频草稿：仅只读本地缓存/收藏快照、零自动扣费、未刷新 RedFox；请核对来源与事实并完成生成前批准',
        'success',
      )
      onOpenVideoProject(projectId)
    } catch (cause) {
      const existingProjectId = cause instanceof HostError && cause.code === 'IMPORT_VERSION_EXISTS'
        && typeof cause.details?.existingProjectId === 'string'
        ? cause.details.existingProjectId
        : ''
      if (existingProjectId) {
        videoImportRequestRef.current = null
        setDetail(null)
        onToast('该热点已有解说视频草稿，已直接打开已有草稿；未重复创建、未调用 RedFox、未自动扣费', 'info')
        onOpenVideoProject(existingProjectId)
      } else {
        onToast(cause instanceof Error ? cause.message : '创建热点解说视频草稿失败', 'warning')
      }
    } finally {
      setVideoBusyTopicId('')
    }
  }

  // ---------- 爆款搜索 ----------

  const requestArticleSearch = async (pageNum: number, append: boolean) => {
    setArticleLoading(true)
    setArticleError('')
    try {
      const res = await searchHotArticles({
        platform: articlePlatform,
        keyword: articleKeyword.trim().slice(0, 100),
        range: articleRange,
        ...(articleRange === 'custom' && articleCustomStart ? { customStartDate: articleCustomStart } : {}),
        ...(articlePlatform === 'xhs' ? { pageNum } : {}),
      })
      if (append && articleResult && articlePlatform === 'xhs') {
        setArticleResult({ ...res, items: [...articleResult.items, ...res.items] })
        setArticleXhsPage(pageNum)
      } else {
        setArticleResult(res)
        setArticleGzhPage(0)
        setArticleXhsPage(1)
      }
      const total = res.total > 0 ? res.total : res.items.length
      onToast(res.items.length > 0 ? `搜到 ${total} 条相关内容` : '该条件下暂无爆款，已展示上游推荐', res.items.length > 0 ? 'success' : 'info')
    } catch (cause) {
      setArticleError(cause instanceof Error ? cause.message : '搜索失败')
    } finally {
      setArticleLoading(false)
    }
  }

  const startArticleSearch = () => {
    if (articleRange === 'custom' && !articleCustomStart) {
      onToast('请先选择起始日期', 'warning')
      return
    }
    setArticleConfirm('search')
  }

  const confirmArticleSearch = () => {
    const mode = articleConfirm
    setArticleConfirm('')
    if (mode === 'loadMore') void requestArticleSearch(articleXhsPage + 1, true)
    else void requestArticleSearch(1, false)
  }

  const switchArticlePlatform = (next: ArticleSearchPlatform) => {
    if (next === articlePlatform) return
    setArticlePlatform(next)
    setArticleResult(null)
    setArticleError('')
    setArticleGzhPage(0)
    setArticleXhsPage(1)
  }

  const articleGzhPageCount = articleResult && articlePlatform === 'gzh'
    ? Math.max(1, Math.ceil(articleResult.items.length / ARTICLE_PAGE_SIZE))
    : 1
  const articlePageItems = articleResult && articlePlatform === 'gzh'
    ? articleResult.items.slice(articleGzhPage * ARTICLE_PAGE_SIZE, (articleGzhPage + 1) * ARTICLE_PAGE_SIZE)
    : (articleResult?.items ?? [])

  const exportArticleCsv = () => {
    if (!articleResult || articleResult.items.length === 0) return
    downloadArticleFile(`redfox-${articlePlatform}-${articleDayKey(new Date())}.csv`, articleCsvOf(articleResult.items), 'text/csv;charset=utf-8')
    onToast('已导出 CSV（本机生成，不经网络）', 'success')
  }

  const exportArticleJson = () => {
    if (!articleResult || articleResult.items.length === 0) return
    downloadArticleFile(
      `redfox-${articlePlatform}-${articleDayKey(new Date())}.json`,
      JSON.stringify(articleResult.items, null, 2),
      'application/json',
    )
    onToast('已导出 JSON（本机生成，不经网络）', 'success')
  }

  // ---------- 爆款榜单（一期） ----------

  const rankMeta = RANK_META[rankKind]
  const rankQuery: RankQuery = useMemo(() => ({
    kind: rankKind,
    ...(rankMeta.hasCategory && rankCategory ? { category: rankCategory } : {}),
  }), [rankKind, rankMeta.hasCategory, rankCategory])

  const loadRank = useCallback(async (next: RankQuery) => {
    setRankLoading(true)
    setRankError('')
    try {
      setRankResult(await getHotRankList(next))
    } catch (cause) {
      setRankResult(null)
      setRankError(cause instanceof Error ? cause.message : '读取榜单缓存失败')
    } finally {
      setRankLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab !== 'ranks') return
    void loadRank(rankQuery)
    // 切榜单 / 分类只读本地缓存，不产生第三方请求。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, rankQuery, loadRank])

  const switchRankPlatform = (next: RankPlatform) => {
    if (next === rankPlatform) return
    setRankPlatform(next)
    const kinds = RANK_KIND_ORDER.filter((kind) => RANK_META[kind].platform === next)
    setRankKind(kinds[0])
    setRankCategory('')
  }

  const switchRankKind = (next: RankKind) => {
    if (next === rankKind) return
    setRankKind(next)
    setRankCategory('')
  }

  const doRankRefresh = async () => {
    setRankConfirm(false)
    setRankRefreshing(true)
    try {
      const next = await refreshHotRank(rankQuery)
      setRankResult(next)
      onToast(next.items.length > 0 ? `榜单已更新（${next.items.length} 条）` : '榜单已更新（上游暂无数据）', 'success')
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '刷新榜单失败', 'warning')
    } finally {
      setRankRefreshing(false)
    }
  }

  // ---------- 账号搜索与作品 ----------

  const openAccountPanel = (keyword = '') => {
    setAccountKeyword(keyword)
    setAccountPlatform(rankPlatform)
    setAccountResult(null)
    setAccountError('')
    setAccountOffset(0)
    setWorksAccount(null)
    setWorksResult(null)
    setWorksError('')
    setWorksOffset(0)
    setAccountOpen(true)
  }

  const runAccountSearch = async (offset: number, append: boolean) => {
    setAccountLoading(true)
    setAccountError('')
    try {
      const res = await searchHotAccounts({
        platform: accountPlatform,
        keyword: accountKeyword.trim().slice(0, 100),
        offset,
      })
      setAccountResult((prev) => (append && prev && prev.platform === accountPlatform
        ? { ...res, items: [...prev.items, ...res.items] }
        : res))
      setAccountOffset(offset)
      onToast(res.items.length > 0 ? `找到 ${res.total ?? res.items.length} 个账号` : '没有找到匹配账号', res.items.length > 0 ? 'success' : 'info')
    } catch (cause) {
      setAccountError(cause instanceof Error ? cause.message : '账号搜索失败')
    } finally {
      setAccountLoading(false)
    }
  }

  const startAccountSearch = () => {
    if (!accountKeyword.trim()) {
      onToast('请输入账号搜索关键词', 'warning')
      return
    }
    setAccountConfirm('search')
  }

  const runWorks = async (account: AccountInfoItem, offset: number, append: boolean) => {
    setWorksLoading(true)
    setWorksError('')
    try {
      const res = await getAccountWorks({
        platform: account.platform,
        accountId: account.id,
        accountName: account.name,
        offset,
      })
      setWorksResult((prev) => (append && prev ? { ...res, items: [...prev.items, ...res.items] } : res))
      setWorksOffset(offset)
      onToast(res.items.length > 0 ? `已加载 ${res.items.length} 篇作品` : '该账号暂无作品数据', res.items.length > 0 ? 'success' : 'info')
    } catch (cause) {
      setWorksError(cause instanceof Error ? cause.message : '读取作品失败')
    } finally {
      setWorksLoading(false)
    }
  }

  const openWorks = (account: AccountInfoItem) => {
    setWorksAccount(account)
    setWorksResult(null)
    setWorksError('')
    setWorksOffset(0)
    setAccountConfirm('works')
  }

  const confirmAccountAction = () => {
    const mode = accountConfirm
    setAccountConfirm('')
    if (mode === 'search') void runAccountSearch(0, false)
    else if (mode === 'more') void runAccountSearch(accountOffset + 20, true)
    else if (mode === 'works' && worksAccount) void runWorks(worksAccount, 0, false)
    else if (mode === 'worksMore' && worksAccount) void runWorks(worksAccount, worksOffset + 20, true)
  }

  // ---------- 单篇内容拆解（二期） ----------

  const openBreakdown = (item: {
    platform: RankPlatform
    title: string
    author: string
    workId?: string
    url?: string
    summary?: string
    coverUrl?: string
  }) => {
    setBreakdown(item)
    setBreakdownTab('content')
    setBreakdownDetail(null)
    setBreakdownError('')
    setBreakdownConfirm('')
    setCommentTaskId('')
    setCommentResult(null)
    setTranscriptTaskId('')
    setTranscriptUrl(item.url ?? '')
    setTranscriptResult(null)
  }

  const runLoadWorkDetail = async () => {
    if (!breakdown) return
    setBreakdownLoading(true)
    setBreakdownError('')
    try {
      const res = await getWorkDetail({
        platform: breakdown.platform,
        ...(breakdown.url ? { url: breakdown.url } : {}),
        ...(breakdown.workId ? { workId: breakdown.workId } : {}),
      })
      setBreakdownDetail(res)
      onToast(res.content ? `已获取正文（${res.content.length} 字）` : '已获取详情', 'success')
    } catch (cause) {
      setBreakdownError(cause instanceof Error ? cause.message : '获取正文失败')
    } finally {
      setBreakdownLoading(false)
    }
  }

  const runSubmitComments = async () => {
    if (!breakdown?.workId) return
    setCommentBusy(true)
    setBreakdownError('')
    try {
      const res = await submitHotCommentTask({ noteId: breakdown.workId, dataNum: 20 })
      setCommentTaskId(res.taskId)
      setCommentResult(null)
      onToast(res.message, 'info')
    } catch (cause) {
      setBreakdownError(cause instanceof Error ? cause.message : '提交评论任务失败')
    } finally {
      setCommentBusy(false)
    }
  }

  const runQueryCommentResult = async () => {
    if (!commentTaskId) return
    setCommentBusy(true)
    setBreakdownError('')
    try {
      const res = await getHotCommentTaskResult(commentTaskId)
      setCommentResult(res)
      onToast(res.status === 'done' ? `已获取 ${res.items.length} 条评论` : (res.message ?? '任务尚未完成'), res.status === 'done' ? 'success' : 'info')
    } catch (cause) {
      setBreakdownError(cause instanceof Error ? cause.message : '查询评论失败')
    } finally {
      setCommentBusy(false)
    }
  }

  const runSubmitTranscript = async () => {
    if (!transcriptUrl) return
    setTranscriptBusy(true)
    setBreakdownError('')
    try {
      const res = await submitHotTranscriptTask(transcriptUrl)
      setTranscriptTaskId(res.taskId)
      setTranscriptResult(null)
      onToast(res.message, 'info')
    } catch (cause) {
      setBreakdownError(cause instanceof Error ? cause.message : '提交转写任务失败')
    } finally {
      setTranscriptBusy(false)
    }
  }

  const runQueryTranscriptResult = async () => {
    if (!transcriptTaskId) return
    setTranscriptBusy(true)
    setBreakdownError('')
    try {
      const res = await getHotTranscriptTaskResult(transcriptTaskId)
      setTranscriptResult(res)
      onToast(res.status === 'done' ? '已获取视频转写文本' : (res.message ?? '任务尚未完成'), res.status === 'done' ? 'success' : 'info')
    } catch (cause) {
      setBreakdownError(cause instanceof Error ? cause.message : '查询转写失败')
    } finally {
      setTranscriptBusy(false)
    }
  }

  const confirmBreakdownAction = () => {
    const mode = breakdownConfirm
    setBreakdownConfirm('')
    if (mode === 'content') void runLoadWorkDetail()
    else if (mode === 'commentSubmit') void runSubmitComments()
    else if (mode === 'commentResult') void runQueryCommentResult()
    else if (mode === 'transcriptSubmit') void runSubmitTranscript()
    else if (mode === 'transcriptResult') void runQueryTranscriptResult()
  }

  // 二次确认弹窗支持 Enter 快捷确认（焦点在按钮/输入框时交给原生行为）。
  useEffect(() => {
    if (!refreshConfirm && !articleConfirm && !rankConfirm && !accountConfirm && !breakdownConfirm) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.isComposing || event.repeat) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('button, a, input, textarea, select, [contenteditable="true"]')) return
      if (refreshConfirm) {
        event.preventDefault()
        void doRefresh(false)
      } else if (articleConfirm) {
        event.preventDefault()
        confirmArticleSearch()
      } else if (rankConfirm) {
        event.preventDefault()
        void doRankRefresh()
      } else if (accountConfirm) {
        event.preventDefault()
        confirmAccountAction()
      } else if (breakdownConfirm) {
        event.preventDefault()
        confirmBreakdownAction()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [refreshConfirm, articleConfirm, rankConfirm, accountConfirm, breakdownConfirm])

  const draftWorkToGzh = async () => {
    if (!breakdownDetail?.content) return
    setDraftingWork(true)
    try {
      const res = await createWorkGzhDraft({
        title: breakdownDetail.title,
        content: breakdownDetail.content,
        ...(breakdownDetail.url ? { url: breakdownDetail.url } : {}),
      })
      setBreakdown(null)
      onToast('已创建公众号创作项目：正文作为改写参考注入，默认不自动生成、不配图、不同步微信，请在工坊内确认大纲', 'success')
      onOpenGzhProject(res.project.id)
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '创建公众号项目失败', 'warning')
    } finally {
      setDraftingWork(false)
    }
  }

  // ---------- 存为灵感 ----------

  const saveInspiration = async (input: SaveInspirationInput, key: string) => {
    setSavingInspirationKey(key)
    try {
      const { reused } = await addSavedInspiration(input)
      onToast(reused ? '该内容已在灵感中心的「热点收藏」里' : '已存入灵感中心「热点收藏」', reused ? 'info' : 'success')
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '存为灵感失败', 'warning')
    } finally {
      setSavingInspirationKey('')
    }
  }

  const saveNote = async () => {
    if (!detailFavorite) return
    setSavingNote(true)
    try {
      const updated = await updateHotFavorite(detailFavorite.topicId, { note: noteDraft.trim().slice(0, 200) })
      setDetailFavorite(updated)
      onToast('备注已保存', 'success')
      if (tab === 'favorites') void loadFavorites()
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '保存备注失败', 'warning')
    } finally {
      setSavingNote(false)
    }
  }

  const removeFavorite = async (favorite: HotFavorite) => {
    const linked = favorite.note.trim() !== '' || Boolean(favorite.gzhProjectId)
    const extra = [
      favorite.note.trim() !== '' ? '带有备注' : '',
      favorite.gzhProjectId ? '已关联公众号项目' : '',
    ].filter(Boolean).join('、')
    const message = linked
      ? `该收藏${extra}，取消收藏后这些关联信息会一并清除（公众号项目本身保留）。确定取消收藏「${favorite.topic.title}」吗？`
      : `确定取消收藏「${favorite.topic.title}」吗？`
    if (!window.confirm(message)) return
    try {
      await deleteHotFavorite(favorite.topicId)
      if (detail?.id === favorite.topicId) setDetail(null)
      onToast('已取消收藏', 'success')
      void loadFavorites()
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : '取消收藏失败', 'warning')
    }
  }

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    if (!keyword) return result?.items ?? []
    return (result?.items ?? []).filter((topic) =>
      [
        topic.title,
        ...topic.platforms,
        ...topic.sources.map((source) => `${source.platform} ${source.title}`),
      ].join(' ').toLowerCase().includes(keyword),
    )
  }, [result, search])

  const renderSourceList = (topic: RadarTopic) => (
    <ul className="pa-hot__sources">
      {topic.sources.map((source, index) => (
        <li key={`${source.id}-${index}`} className="pa-hot__source">
          <span className="pa-hot__source-meta">
            <span className="pa-hot__chip-sm">{HOT_PLATFORM_LABELS[source.platform as HotPlatform] ?? source.platform}</span>
            <span className="pa-hot__source-title">{source.title || '未命名热搜'}</span>
            {source.rank ? <span className="pa-hot__tag">{source.rankKind === 'best-in-range' ? '最高排名' : '排名'} {source.rank}</span> : null}
            {source.heat ? <span className="pa-hot__tag">{source.heatKind === 'max-in-range' ? '最高热度' : '热度'} {source.heat}</span> : null}
            {source.firstRankAt ? <span className="pa-hot__field-hint">首次上榜 {formatLocalTime(source.firstRankAt)}</span> : null}
          </span>
          {source.url ? (
            <button type="button" className="pa-hot__source-link" onClick={() => safeOpen(source.url as string)}>
              查看来源<ArrowSquareOut aria-hidden="true" size={13} />
            </button>
          ) : (
            <span className="pa-hot__field-hint">无安全来源链接</span>
          )}
        </li>
      ))}
    </ul>
  )

  const renderListTab = () => {
    if (loading) {
      return <div className="pa-hot__spinner" role="status" aria-live="polite"><span className="pa-hot__spinner-dot" aria-hidden="true" />正在读取本地缓存…</div>
    }
    if (loadError) {
      return (
        <div className="pa-hot__banner" data-tone="danger" role="alert">
          <WarningCircle aria-hidden="true" size={18} />
          <span>{loadError}</span>
          <button type="button" className="pa-hot__btn" onClick={() => void loadList(query)}>重试</button>
        </div>
      )
    }
    if (!result) return null
    if (result.cacheState === 'miss') {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><Crosshair aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>该榜单暂无本地缓存</h2>
          <p>热点数据只在本机缓存。首次查看需要向 RedFox 发起一次真实请求（按调用计费），请确认后加载。</p>
          <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setRefreshConfirm(true)} disabled={refreshing}>
            <ArrowClockwise aria-hidden="true" size={16} />{tab === 'platform' ? '加载此平台（可能收费）' : '刷新加载（可能收费）'}
          </button>
        </div>
      )
    }
    if (filtered.length === 0) {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><FolderOpen aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>{search.trim() ? '当前榜单无匹配' : '该榜单当前没有数据'}</h2>
          <p>
            {search.trim()
              ? '换一个关键词试试；搜索只在已加载的当前榜单内过滤，不会发起新请求。'
              : '上游在所选时间范围内没有返回热点，可换个时间范围查看。'}
          </p>
        </div>
      )
    }
    return (
      <ol className="pa-hot__list">
        {filtered.map((topic) => (
          <li key={topic.id} className="pa-hot__row">
            <span className="pa-hot__order">{String(topic.order).padStart(2, '0')}</span>
            <div className="pa-hot__body">
              <button type="button" className="pa-hot__title" onClick={() => void openDetail(topic)}>{topic.title}</button>
              <div className="pa-hot__chips">
                {topic.platforms.map((name) => (
                  <span key={name} className="pa-hot__chip-sm">{HOT_PLATFORM_LABELS[name as HotPlatform] ?? name}</span>
                ))}
              </div>
              <div className="pa-hot__tags">
                {topic.sources.some((source) => source.rank) && <span className="pa-hot__tag">有排名信息</span>}
                {topic.sources.some((source) => source.heat) && <span className="pa-hot__tag">有热度信息</span>}
                <span className="pa-hot__tag">{topic.sources.length} 条关联热搜</span>
              </div>
              {expandedId === topic.id ? renderSourceList(topic) : (
                <button type="button" className="pa-hot__btn" data-ghost="true" aria-expanded="false" onClick={() => setExpandedId(topic.id)}>
                  展开关联热搜<CaretRight aria-hidden="true" size={13} />
                </button>
              )}
              {expandedId === topic.id && (
                <button type="button" className="pa-hot__btn" data-ghost="true" aria-expanded="true" onClick={() => setExpandedId('')}>
                  收起关联热搜<CaretRight aria-hidden="true" size={13} style={{ transform: 'rotate(90deg)' }} />
                </button>
              )}
            </div>
            <div className="pa-hot__actions">
              <button type="button" className="pa-hot__btn" onClick={() => void favorite(topic)} disabled={busyTopicId === topic.id}>
                <Star aria-hidden="true" size={15} />{busyTopicId === topic.id ? '处理中…' : '收藏'}
              </button>
              <button type="button" className="pa-hot__btn" onClick={() => void writeGzh(topic)} disabled={busyTopicId === topic.id}>
                <Newspaper aria-hidden="true" size={15} />写公众号
              </button>
              <button type="button" className="pa-hot__btn" onClick={() => void importHotspotVideo(topic)} disabled={videoBusyTopicId === topic.id} aria-label="转解说视频">
                <FilmSlate aria-hidden="true" size={15} />{videoBusyTopicId === topic.id ? '创建中…' : '转解说视频'}
              </button>
            </div>
          </li>
        ))}
      </ol>
    )
  }

  const renderRankRow = (item: RankResult['items'][number]) => {
    const saveKey = `rank:${item.id}`
    return (
      <li key={item.id} className="pa-hot__article">
        <div className="pa-hot__article-cover">
          {item.coverUrl ? <img src={item.coverUrl} alt="" loading="lazy" /> : item.authorAvatar ? <img src={item.authorAvatar} alt="" loading="lazy" /> : <Newspaper aria-hidden="true" size={20} />}
        </div>
        <div className="pa-hot__article-body">
          <div className="pa-hot__article-head">
            {item.rank !== null && <span className="pa-hot__order">{String(item.rank).padStart(2, '0')}</span>}
            {item.url ? (
              <button type="button" className="pa-hot__title" onClick={() => safeOpen(item.url as string)}>
                {item.title}<ArrowSquareOut aria-hidden="true" size={13} />
              </button>
            ) : (
              <span className="pa-hot__article-title">{item.title}</span>
            )}
          </div>
          <div className="pa-hot__chips">
            {item.author && <span className="pa-hot__chip-sm">{item.author}</span>}
            {item.category && <span className="pa-hot__chip-sm">{item.category}</span>}
            {item.publicTime && <span className="pa-hot__chip-sm">{formatLocalTime(item.publicTime)}</span>}
            {item.metrics.map((metric) => (
              <span key={metric.label} className="pa-hot__tag">{metric.label} {metric.value}</span>
            ))}
          </div>
          {item.summary && <p className="pa-hot__article-summary">{item.summary}</p>}
        </div>
        <div className="pa-hot__actions">
          {item.accountId && (
            <button type="button" className="pa-hot__btn" onClick={() => openAccountPanel(item.author)}>
              <UsersThree aria-hidden="true" size={15} />查作品
            </button>
          )}
          {(rankMeta.platform === 'gzh' ? Boolean(item.url) : Boolean(item.url || item.id)) && (
            <button
              type="button"
              className="pa-hot__btn"
              onClick={() => openBreakdown({
                platform: rankMeta.platform,
                title: item.title,
                author: item.author,
                ...(item.url ? { url: item.url } : {}),
                ...(rankMeta.platform === 'xhs' ? { workId: item.id } : {}),
                summary: item.summary,
                coverUrl: item.coverUrl,
              })}
            >
              <Article aria-hidden="true" size={15} />拆解
            </button>
          )}
          <button
            type="button"
            className="pa-hot__btn"
            disabled={savingInspirationKey === saveKey}
            onClick={() => void saveInspiration({
              title: item.title,
              summary: item.summary ?? '',
              author: item.author,
              sourceUrl: item.url,
              sourcePlatform: rankMeta.platform,
              sourceLabel: `${RANK_PLATFORM_LABELS[rankMeta.platform]} · ${rankMeta.label}`,
              coverUrl: item.coverUrl,
            }, saveKey)}
          >
            <Lightbulb aria-hidden="true" size={15} />{savingInspirationKey === saveKey ? '保存中…' : '存为灵感'}
          </button>
        </div>
      </li>
    )
  }

  const renderRanksTab = () => {
    if (rankLoading) {
      return <div className="pa-hot__spinner" role="status" aria-live="polite"><span className="pa-hot__spinner-dot" aria-hidden="true" />正在读取榜单缓存…</div>
    }
    if (rankError) {
      return (
        <div className="pa-hot__banner" data-tone="danger" role="alert">
          <WarningCircle aria-hidden="true" size={18} />
          <span>{rankError}</span>
          <button type="button" className="pa-hot__btn" onClick={() => void loadRank(rankQuery)}>重试</button>
        </div>
      )
    }
    if (!rankResult) return null
    if (rankResult.cacheState === 'miss') {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><Crosshair aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>该榜单暂无本地缓存</h2>
          <p>{rankMeta.hint}。榜单数据只在本机缓存，首次查看需要向 RedFox 发起一次真实请求（按调用计费），请确认后加载。</p>
          <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setRankConfirm(true)} disabled={rankRefreshing}>
            <ArrowClockwise aria-hidden="true" size={16} />{rankRefreshing ? '加载中…' : '加载榜单（可能收费）'}
          </button>
        </div>
      )
    }
    if (rankResult.items.length === 0) {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><FolderOpen aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>该榜单当前没有数据</h2>
          <p>上游在所选条件下没有返回条目（榜单数据按固定时间更新：{rankMeta.hint}），可切换分类或稍后刷新。</p>
        </div>
      )
    }
    return <ol className="pa-hot__list">{rankResult.items.map(renderRankRow)}</ol>
  }

  const renderWorksItem = (item: AccountWorksResult['items'][number]) => {
    const saveKey = `work:${item.id}`
    const metrics: Array<{ label: string; value: number | undefined }> = [
      { label: accountPlatform === 'gzh' ? '阅读' : '互动', value: item.views },
      { label: '点赞', value: item.likes },
      { label: '评论', value: item.comments },
      ...(accountPlatform === 'xhs' ? [{ label: '收藏', value: item.collects }] : []),
      { label: '分享', value: item.shares },
    ].filter((metric) => metric.value !== undefined)
    return (
      <li key={item.id} className="pa-hot__article">
        <div className="pa-hot__article-cover">
          {item.coverUrl ? <img src={item.coverUrl} alt="" loading="lazy" /> : <Newspaper aria-hidden="true" size={20} />}
        </div>
        <div className="pa-hot__article-body">
          <div className="pa-hot__article-head">
            {item.url ? (
              <button type="button" className="pa-hot__title" onClick={() => safeOpen(item.url as string)}>
                {item.title}<ArrowSquareOut aria-hidden="true" size={13} />
              </button>
            ) : (
              <span className="pa-hot__article-title">{item.title}</span>
            )}
          </div>
          <div className="pa-hot__chips">
            {item.publicTime && <span className="pa-hot__chip-sm">{formatLocalTime(item.publicTime)}</span>}
            {item.original && <span className="pa-hot__chip-sm">原创</span>}
            {metrics.map((metric) => (
              <span key={metric.label} className="pa-hot__tag">{metric.label} {formatArticleCount(metric.value)}</span>
            ))}
          </div>
          {item.summary && <p className="pa-hot__article-summary">{item.summary}</p>}
        </div>
        <div className="pa-hot__actions">
          <button
            type="button"
            className="pa-hot__btn"
            onClick={() => openBreakdown({
              platform: accountPlatform,
              title: item.title,
              author: worksAccount?.name ?? '',
              workId: item.id,
              ...(item.url ? { url: item.url } : {}),
              summary: item.summary,
              coverUrl: item.coverUrl,
            })}
          >
            <Article aria-hidden="true" size={15} />拆解
          </button>
          <button
            type="button"
            className="pa-hot__btn"
            disabled={savingInspirationKey === saveKey}
            onClick={() => void saveInspiration({
              title: item.title,
              summary: item.summary ?? '',
              author: worksAccount?.name ?? '',
              sourceUrl: item.url,
              sourcePlatform: accountPlatform,
              sourceLabel: `${RANK_PLATFORM_LABELS[accountPlatform]} · 账号作品`,
              coverUrl: item.coverUrl,
            }, saveKey)}
          >
            <Lightbulb aria-hidden="true" size={15} />{savingInspirationKey === saveKey ? '保存中…' : '存为灵感'}
          </button>
        </div>
      </li>
    )
  }

  const renderAccountPanel = () => {
    if (!accountOpen) return null
    return (
      <div className="pa-hot__drawer" onClick={(event) => { if (event.target === event.currentTarget) setAccountOpen(false) }}>
        <div className="pa-hot__drawer-panel pa-hot__account-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-account-title">
          <div className="pa-hot__drawer-head">
            <h2 id="pa-hot-account-title">账号搜索与作品</h2>
            <button type="button" className="pa-hot__btn" data-ghost="true" aria-label="关闭账号面板" onClick={() => setAccountOpen(false)}><X aria-hidden="true" size={16} /></button>
          </div>
          <div className="pa-hot__drawer-body">
            <div>
              <div className="pa-hot__platforms" role="group" aria-label="选择账号平台" style={{ padding: 0 }}>
                {(['gzh', 'xhs'] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="pa-hot__chip"
                    data-active={accountPlatform === id}
                    aria-pressed={accountPlatform === id}
                    onClick={() => {
                      if (accountPlatform === id) return
                      setAccountPlatform(id)
                      setAccountResult(null)
                      setAccountError('')
                      setAccountOffset(0)
                    }}
                  >
                    {RANK_PLATFORM_LABELS[id]}
                  </button>
                ))}
              </div>
              <div className="pa-hot__search" style={{ position: 'relative', marginTop: 10 }}>
                <MagnifyingGlass aria-hidden="true" size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--pa-quiet)', pointerEvents: 'none' }} />
                <input
                  className="pa-hot__input"
                  style={{ paddingLeft: 36 }}
                  value={accountKeyword}
                  onChange={(event) => setAccountKeyword(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') startAccountSearch()
                  }}
                  placeholder={accountPlatform === 'gzh' ? '搜索公众号账号…' : '搜索小红书博主…'}
                  aria-label="账号搜索关键词"
                />
              </div>
              <div className="pa-hot__config-side" style={{ marginTop: 10 }}>
                <button type="button" className="pa-hot__btn" data-primary="true" onClick={startAccountSearch} disabled={accountLoading}>
                  <MagnifyingGlass aria-hidden="true" size={15} />{accountLoading ? '搜索中…' : '搜索账号（可能收费）'}
                </button>
                <span className="pa-hot__field-hint">账号搜索按调用计费，结果仅本次展示</span>
              </div>
            </div>

            {accountError && (
              <div className="pa-hot__banner" data-tone="danger" role="alert">
                <WarningCircle aria-hidden="true" size={18} />
                <span>{accountError}</span>
              </div>
            )}
            {accountLoading && <div className="pa-hot__spinner" role="status" aria-live="polite"><span className="pa-hot__spinner-dot" aria-hidden="true" />正在搜索账号…</div>}
            {!accountLoading && accountResult && accountResult.items.length === 0 && (
              <div className="pa-hot__empty">
                <div className="pa-hot__empty-icon"><UsersThree aria-hidden="true" size={27} weight="duotone" /></div>
                <h2>没有找到匹配账号</h2>
                <p>换个关键词试试；账号数据来自 RedFox 优质库。</p>
              </div>
            )}
            {!accountLoading && accountResult && accountResult.items.length > 0 && (
              <div>
                <p className="pa-hot__section-title">账号结果（共 {accountResult.total ?? accountResult.items.length} 个）</p>
                <ul className="pa-hot__list">
                  {accountResult.items.map((account) => (
                    <li key={account.id} className="pa-hot__account-row">
                      <div className="pa-hot__article-cover">
                        {account.avatar ? <img src={account.avatar} alt="" loading="lazy" /> : <UsersThree aria-hidden="true" size={20} />}
                      </div>
                      <div className="pa-hot__article-body">
                        <div className="pa-hot__article-head">
                          <span className="pa-hot__article-title">{account.name}</span>
                        </div>
                        <div className="pa-hot__chips">
                          {account.category && <span className="pa-hot__chip-sm">{account.category}</span>}
                          {account.verify && <span className="pa-hot__chip-sm">{account.verify}</span>}
                          {account.fans !== undefined && <span className="pa-hot__tag">粉丝 {formatArticleCount(account.fans)}</span>}
                          {account.works !== undefined && <span className="pa-hot__tag">作品 {formatArticleCount(account.works)}</span>}
                          {account.extra.region && <span className="pa-hot__chip-sm">{account.extra.region}</span>}
                          {account.extra.tags && <span className="pa-hot__chip-sm">{account.extra.tags}</span>}
                        </div>
                        {account.description && <p className="pa-hot__article-summary">{account.description}</p>}
                      </div>
                      <div className="pa-hot__actions">
                        <button type="button" className="pa-hot__btn" onClick={() => openWorks(account)} disabled={worksLoading}>
                          <Newspaper aria-hidden="true" size={15} />查看作品
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                {accountResult.hasMore && (
                  <div className="pa-hot__pager">
                    <button type="button" className="pa-hot__btn" onClick={() => setAccountConfirm('more')}>
                      <CaretDown aria-hidden="true" size={15} />加载更多账号（可能收费）
                    </button>
                  </div>
                )}
              </div>
            )}

            {worksAccount && (
              <div>
                <p className="pa-hot__section-title">「{worksAccount.name}」的作品</p>
                {worksError && (
                  <div className="pa-hot__banner" data-tone="danger" role="alert">
                    <WarningCircle aria-hidden="true" size={18} />
                    <span>{worksError}</span>
                  </div>
                )}
                {worksLoading && <div className="pa-hot__spinner" role="status" aria-live="polite"><span className="pa-hot__spinner-dot" aria-hidden="true" />正在读取作品…</div>}
                {!worksLoading && worksResult && worksResult.items.length === 0 && (
                  <div className="pa-hot__empty">
                    <div className="pa-hot__empty-icon"><FolderOpen aria-hidden="true" size={27} weight="duotone" /></div>
                    <h2>该账号暂无作品数据</h2>
                    <p>可能未收录在 RedFox 优质库中，或近期没有发布。</p>
                  </div>
                )}
                {!worksLoading && worksResult && worksResult.items.length > 0 && (
                  <>
                    <ul className="pa-hot__list">{worksResult.items.map(renderWorksItem)}</ul>
                    {worksResult.hasMore && (
                      <div className="pa-hot__pager">
                        <button type="button" className="pa-hot__btn" onClick={() => setAccountConfirm('worksMore')}>
                          <CaretDown aria-hidden="true" size={15} />加载更多作品（可能收费）
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="pa-hot__drawer-foot">
            <button type="button" className="pa-hot__btn" onClick={() => setAccountOpen(false)}>关闭</button>
          </div>
        </div>
      </div>
    )
  }

  const renderBreakdownContent = () => {
    if (breakdownLoading) {
      return <div className="pa-hot__spinner" role="status" aria-live="polite"><span className="pa-hot__spinner-dot" aria-hidden="true" />正在获取正文…</div>
    }
    if (breakdownError) {
      return (
        <div className="pa-hot__banner" data-tone="danger" role="alert">
          <WarningCircle aria-hidden="true" size={18} />
          <span>{breakdownError}</span>
          <button type="button" className="pa-hot__btn" onClick={() => setBreakdownConfirm('content')}>重试</button>
        </div>
      )
    }
    if (!breakdownDetail) {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><Article aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>获取正文</h2>
          <p>
            {breakdown?.platform === 'gzh'
              ? '向 RedFox 实时抓取公众号文章全文（按调用计费）。'
              : '读取小红书笔记详情与正文（按调用计费）。'}
            结果仅本次展示，不写入本机缓存。
          </p>
          <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setBreakdownConfirm('content')}>
            <Article aria-hidden="true" size={15} />获取正文（可能收费）
          </button>
        </div>
      )
    }
    const detail = breakdownDetail
    const metrics: Array<{ label: string; value: number | undefined }> = [
      { label: detail.platform === 'gzh' ? '阅读' : '浏览', value: detail.views },
      { label: '点赞', value: detail.likes },
      ...(detail.platform === 'xhs' ? [{ label: '收藏', value: detail.collects }] : []),
      { label: '评论', value: detail.comments },
      ...(detail.platform === 'xhs' ? [{ label: '分享', value: detail.shares }] : []),
    ].filter((metric) => metric.value !== undefined)
    return (
      <div className="pa-hot__breakdown">
        <div className="pa-hot__chips">
          {detail.author && <span className="pa-hot__chip-sm">{detail.author}</span>}
          {detail.publicTime && <span className="pa-hot__chip-sm">{formatLocalTime(detail.publicTime)}</span>}
          {metrics.map((metric) => (
            <span key={metric.label} className="pa-hot__tag">{metric.label} {formatArticleCount(metric.value)}</span>
          ))}
        </div>
        {detail.extra.digest && <p className="pa-hot__article-summary">{detail.extra.digest}</p>}
        <div className="pa-hot__content-text">{detail.content}</div>
        <div className="pa-hot__actions" style={{ marginTop: 12 }}>
          {detail.url && (
            <button type="button" className="pa-hot__btn" onClick={() => safeOpen(detail.url as string)}>
              查看原文<ArrowSquareOut aria-hidden="true" size={13} />
            </button>
          )}
          <button
            type="button"
            className="pa-hot__btn"
            disabled={savingInspirationKey === `detail:${detail.platform}`}
            onClick={() => void saveInspiration({
              title: detail.title,
              summary: detail.content.slice(0, 200),
              author: detail.author,
              sourceUrl: detail.url,
              sourcePlatform: detail.platform,
              sourceLabel: `${RANK_PLATFORM_LABELS[detail.platform]} · 内容拆解`,
              coverUrl: detail.coverUrl,
            }, `detail:${detail.platform}`)}
          >
            <Lightbulb aria-hidden="true" size={15} />{savingInspirationKey === `detail:${detail.platform}` ? '保存中…' : '存为灵感'}
          </button>
          <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => void draftWorkToGzh()} disabled={draftingWork}>
            <Newspaper aria-hidden="true" size={15} />{draftingWork ? '创建中…' : '一键转公众号工坊'}
          </button>
        </div>
      </div>
    )
  }

  const renderBreakdownComments = () => {
    if (breakdown?.platform !== 'xhs') {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><ChatCircle aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>公众号暂不支持评论抓取</h2>
          <p>评论抓取能力目前仅小红书提供。</p>
        </div>
      )
    }
    if (!breakdown.workId) {
      return (
        <div className="pa-hot__banner" data-tone="warning" role="status">
          <WarningCircle aria-hidden="true" size={18} />
          <span>该条目缺少笔记标识，无法提交评论抓取。</span>
        </div>
      )
    }
    if (!commentTaskId) {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><ChatCircle aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>评论抓取</h2>
          <p>提交后上游立即返回任务编号，评论数据约 24 小时后可见，可稍后回到本页面查询结果（按调用计费）。</p>
          <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setBreakdownConfirm('commentSubmit')} disabled={commentBusy}>
            <ChatCircle aria-hidden="true" size={15} />{commentBusy ? '提交中…' : '提交评论抓取（可能收费）'}
          </button>
        </div>
      )
    }
    return (
      <div className="pa-hot__breakdown">
        <div className="pa-hot__chips">
          <span className="pa-hot__chip-sm">任务编号 {commentTaskId}</span>
        </div>
        <div className="pa-hot__actions">
          <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setBreakdownConfirm('commentResult')} disabled={commentBusy}>
            <ChatCircle aria-hidden="true" size={15} />{commentBusy ? '查询中…' : '查询结果（可能收费）'}
          </button>
        </div>
        {commentResult?.status === 'pending' && (
          <div className="pa-hot__banner" data-tone="warning" role="status">
            <WarningCircle aria-hidden="true" size={18} />
            <span>{commentResult.message ?? '评论任务尚未完成'}</span>
          </div>
        )}
        {commentResult?.status === 'done' && commentResult.items.length === 0 && (
          <div className="pa-hot__empty">
            <div className="pa-hot__empty-icon"><ChatCircle aria-hidden="true" size={27} weight="duotone" /></div>
            <h2>该笔记暂无评论数据</h2>
            <p>上游暂未返回评论，可稍后再查询。</p>
          </div>
        )}
        {commentResult?.status === 'done' && commentResult.items.length > 0 && (
          <ul className="pa-hot__comments">
            {commentResult.items.map((comment) => (
              <li key={comment.id} className="pa-hot__comment">
                <div className="pa-hot__comment-head">
                  <span className="pa-hot__comment-author">{comment.author}</span>
                  <span className="pa-hot__chips">
                    {comment.time && <span className="pa-hot__field-hint">{formatLocalTime(comment.time)}</span>}
                    {comment.likes !== undefined && <span className="pa-hot__tag">赞 {formatArticleCount(comment.likes)}</span>}
                  </span>
                </div>
                <p className="pa-hot__comment-content">{comment.content}</p>
                {comment.replies.length > 0 && (
                  <ul className="pa-hot__comment-replies">
                    {comment.replies.map((reply) => (
                      <li key={reply.id}>
                        <span className="pa-hot__comment-author">{reply.author}</span>
                        <span className="pa-hot__comment-content">{reply.content}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  const renderBreakdownTranscript = () => {
    if (breakdown?.platform !== 'xhs') {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><Microphone aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>公众号暂不支持视频转文字</h2>
          <p>视频转文字能力目前仅小红书提供。</p>
        </div>
      )
    }
    if (!transcriptTaskId) {
      const needsToken = !/xsec_token=/i.test(transcriptUrl)
      return (
        <div className="pa-hot__breakdown">
          <div className="pa-hot__actions">
            <label className="pa-hot__field">
              <span className="pa-hot__field-hint">笔记/视频完整分享链接（榜单链接通常缺少分享参数，请在小红书打开笔记后复制完整链接）</span>
              <input
                className="pa-hot__input"
                type="url"
                value={transcriptUrl}
                onChange={(event) => setTranscriptUrl(event.target.value)}
                placeholder="https://www.xiaohongshu.com/explore/xxx?xsec_token=…"
                aria-label="笔记分享链接"
              />
            </label>
          </div>
          {needsToken && (
            <div className="pa-hot__banner" data-tone="warning" role="status">
              <WarningCircle aria-hidden="true" size={18} />
              <span>当前链接缺少分享参数（xsec_token），上游会拒绝该请求；已拦截不扣费，请粘贴完整分享链接。</span>
            </div>
          )}
          <div className="pa-hot__actions" style={{ marginTop: 10 }}>
            <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setBreakdownConfirm('transcriptSubmit')} disabled={transcriptBusy || needsToken || !transcriptUrl.trim()}>
              <Microphone aria-hidden="true" size={15} />{transcriptBusy ? '提交中…' : '提交视频转文字（可能收费）'}
            </button>
            <span className="pa-hot__field-hint">提交后上游立即返回任务编号，可稍后回到本页面查询结果（按调用计费）</span>
          </div>
        </div>
      )
    }
    return (
      <div className="pa-hot__breakdown">
        <div className="pa-hot__chips">
          <span className="pa-hot__chip-sm">任务编号 {transcriptTaskId}</span>
        </div>
        <div className="pa-hot__actions">
          <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setBreakdownConfirm('transcriptResult')} disabled={transcriptBusy}>
            <Microphone aria-hidden="true" size={15} />{transcriptBusy ? '查询中…' : '查询结果（可能收费）'}
          </button>
        </div>
        {transcriptResult?.status === 'pending' && (
          <div className="pa-hot__banner" data-tone="warning" role="status">
            <WarningCircle aria-hidden="true" size={18} />
            <span>{transcriptResult.message ?? '转写任务尚未完成'}</span>
          </div>
        )}
        {transcriptResult?.status === 'done' && (
          <div className="pa-hot__breakdown">
            {transcriptResult.title && <p className="pa-hot__section-title">{transcriptResult.title}</p>}
            <div className="pa-hot__content-text">{transcriptResult.text}</div>
            <div className="pa-hot__actions" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="pa-hot__btn"
                disabled={savingInspirationKey === 'transcript'}
                onClick={() => void saveInspiration({
                  title: transcriptResult.title || breakdown?.title || '视频转写',
                  summary: transcriptResult.text.slice(0, 200),
                  author: breakdown?.author ?? '',
                  sourceUrl: breakdown?.url,
                  sourcePlatform: 'xhs',
                  sourceLabel: '小红书 · 视频转写',
                }, 'transcript')}
              >
                <Lightbulb aria-hidden="true" size={15} />存为灵感
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  const renderBreakdownPanel = () => {
    if (!breakdown) return null
    const tabs = ([
      ['content', '正文', Article],
      // ['comments', '评论', ChatCircle],
      // ['transcript', '转写', Microphone],
    ] as const)
    return (
      <div className="pa-hot__drawer" onClick={(event) => { if (event.target === event.currentTarget) setBreakdown(null) }}>
        <div className="pa-hot__drawer-panel pa-hot__account-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-breakdown-title">
          <div className="pa-hot__drawer-head">
            <h2 id="pa-hot-breakdown-title">内容拆解</h2>
            <button type="button" className="pa-hot__btn" data-ghost="true" aria-label="关闭拆解面板" onClick={() => setBreakdown(null)}><X aria-hidden="true" size={16} /></button>
          </div>
          <div className="pa-hot__drawer-body">
            <div className="pa-hot__breakdown-head">
              <div className="pa-hot__chips">
                <span className="pa-hot__chip-sm">{RANK_PLATFORM_LABELS[breakdown.platform]}</span>
                {breakdown.author && <span className="pa-hot__chip-sm">{breakdown.author}</span>}
              </div>
              <p className="pa-hot__breakdown-title">{breakdown.title}</p>
              {breakdown.url && (
                <button type="button" className="pa-hot__source-link" onClick={() => safeOpen(breakdown.url as string)}>
                  查看原文<ArrowSquareOut aria-hidden="true" size={13} />
                </button>
              )}
            </div>
            <div className="pa-subtabs" role="tablist" aria-label="拆解栏目">
              {tabs.map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  className="pa-subtabs__item"
                  aria-selected={breakdownTab === value}
                  data-active={breakdownTab === value}
                  onClick={() => { setBreakdownError(''); setBreakdownTab(value) }}
                >
                  <Icon aria-hidden="true" size={15} />{label}
                </button>
              ))}
            </div>
            {breakdownTab !== 'content' && breakdownError && (
              <div className="pa-hot__banner" data-tone="danger" role="alert">
                <WarningCircle aria-hidden="true" size={18} />
                <span>{breakdownError}</span>
              </div>
            )}
            {breakdownTab === 'content' && renderBreakdownContent()}
            {/* {breakdownTab === 'content' ? renderBreakdownContent() : breakdownTab === 'comments' ? renderBreakdownComments() : renderBreakdownTranscript()} */}
          </div>
          <div className="pa-hot__drawer-foot">
            <button type="button" className="pa-hot__btn" onClick={() => setBreakdown(null)}>关闭</button>
          </div>
        </div>
      </div>
    )
  }

  const renderFavoritesTab = () => {
    if (favLoading) {
      return <div className="pa-hot__spinner" role="status" aria-live="polite"><span className="pa-hot__spinner-dot" aria-hidden="true" />正在读取收藏…</div>
    }
    if (favError) {
      return (
        <div className="pa-hot__banner" data-tone="danger" role="alert">
          <WarningCircle aria-hidden="true" size={18} />
          <span>{favError}</span>
          <button type="button" className="pa-hot__btn" onClick={() => void loadFavorites()}>重试</button>
        </div>
      )
    }
    if (favorites.length === 0) {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><BookmarkSimple aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>{favQuery.trim() || favStatus ? '没有匹配的收藏' : '还没有收藏热点'}</h2>
          <p>在「全网热点」或「分平台热榜」里点击收藏，选题会保存在这里，可备注并一键转为公众号创作项目。</p>
        </div>
      )
    }
    return (
      <ul className="pa-hot__list">
        {favorites.map((favorite) => (
          <li key={favorite.topicId} className="pa-hot__row">
            <span className="pa-hot__order"><BookmarkSimple aria-hidden="true" size={18} /></span>
            <div className="pa-hot__body">
              <button type="button" className="pa-hot__title" onClick={() => void openDetail(favorite.topic)}>{favorite.topic.title}</button>
              <div className="pa-hot__chips">
                <span className="pa-hot__state" data-tone={favorite.status === 'saved' ? 'stale' : favorite.status === 'drafted' ? 'fresh' : undefined}>
                  {FAV_STATUS_LABELS[favorite.status]}
                </span>
                {favorite.topic.platforms.map((name) => (
                  <span key={name} className="pa-hot__chip-sm">{HOT_PLATFORM_LABELS[name as HotPlatform] ?? name}</span>
                ))}
                <span className="pa-hot__chip-sm">收藏于 {formatLocalTime(favorite.createdAt)}</span>
              </div>
              {favorite.note && <p className="pa-hot__field-hint">备注：{favorite.note}</p>}
            </div>
            <div className="pa-hot__actions">
              {favorite.gzhProjectId && (
                <button type="button" className="pa-hot__btn" onClick={() => onOpenGzhProject(favorite.gzhProjectId as string)}>
                  <Newspaper aria-hidden="true" size={15} />打开项目
                </button>
              )}
              <button type="button" className="pa-hot__btn" onClick={() => void writeGzh(favorite.topic)} disabled={busyTopicId === favorite.topicId}>
                <Newspaper aria-hidden="true" size={15} />{busyTopicId === favorite.topicId ? '处理中…' : '写公众号'}
              </button>
              <button type="button" className="pa-hot__btn" onClick={() => void importHotspotVideo(favorite.topic)} disabled={videoBusyTopicId === favorite.topicId} aria-label="转解说视频">
                <FilmSlate aria-hidden="true" size={15} />{videoBusyTopicId === favorite.topicId ? '创建中…' : '转解说视频'}
              </button>
              <button type="button" className="pa-hot__btn" data-danger="true" aria-label={`取消收藏 ${favorite.topic.title}`} onClick={() => void removeFavorite(favorite)}>
                <Trash aria-hidden="true" size={15} />
              </button>
            </div>
          </li>
        ))}
      </ul>
    )
  }

  const renderArticleRow = (item: ArticleSearchItem) => {
    const metrics: Array<{ label: string; value: number | undefined }> = [
      { label: articlePlatform === 'gzh' ? '阅读' : '浏览', value: item.views },
      { label: '点赞', value: item.likes },
      ...(articlePlatform === 'xhs' ? [{ label: '收藏', value: item.collects }] : []),
      { label: '评论', value: item.comments },
      ...(articlePlatform === 'xhs' ? [{ label: '分享', value: item.shares }] : []),
    ].filter((metric) => metric.value !== undefined)
    const scores: Array<{ label: string; value: number | undefined }> = [
      { label: '相关', value: item.relevanceScore },
      { label: '热度', value: item.popularityScore },
      { label: '时效', value: item.recencyScore },
      { label: '综合', value: item.totalScore },
    ].filter((score) => score.value !== undefined)
    return (
      <li key={item.id} className="pa-hot__article">
        <div className="pa-hot__article-cover">
          {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" /> : <Newspaper aria-hidden="true" size={20} />}
        </div>
        <div className="pa-hot__article-body">
          <div className="pa-hot__article-head">
            {item.url ? (
              <button type="button" className="pa-hot__title" onClick={() => safeOpen(item.url as string)}>
                {item.title}<ArrowSquareOut aria-hidden="true" size={13} />
              </button>
            ) : (
              <span className="pa-hot__article-title">{item.title}</span>
            )}
          </div>
          <div className="pa-hot__chips">
            {item.author && <span className="pa-hot__chip-sm">{item.author}</span>}
            {item.publicTime && <span className="pa-hot__chip-sm">{formatLocalTime(item.publicTime)}</span>}
            {metrics.map((metric) => (
              <span key={metric.label} className="pa-hot__tag">{metric.label} {formatArticleCount(metric.value)}</span>
            ))}
            {scores.map((score) => (
              <span key={score.label} className="pa-hot__tag" data-score="true">{score.label}分 {score.value}</span>
            ))}
          </div>
          {item.summary && <p className="pa-hot__article-summary">{item.summary}</p>}
        </div>
      </li>
    )
  }

  const renderArticlesTab = () => {
    if (articleLoading) {
      return <div className="pa-hot__spinner" role="status" aria-live="polite"><span className="pa-hot__spinner-dot" aria-hidden="true" />正在向 RedFox 搜索爆款文章…</div>
    }
    if (articleError) {
      return (
        <div className="pa-hot__banner" data-tone="danger" role="alert">
          <WarningCircle aria-hidden="true" size={18} />
          <span>{articleError}</span>
          <button type="button" className="pa-hot__btn" onClick={() => void requestArticleSearch(1, false)}>重试</button>
        </div>
      )
    }
    if (!articleResult) {
      return (
        <div className="pa-hot__empty">
          <div className="pa-hot__empty-icon"><MagnifyingGlass aria-hidden="true" size={27} weight="duotone" /></div>
          <h2>搜索爆款文章</h2>
          <p>选择平台、输入关键词（可留空）与时间范围后点击「搜索爆款」。每次查询会向 RedFox 发起一次真实请求（按调用计费），结果仅本次展示，不写入本机缓存。</p>
        </div>
      )
    }
    const items = articlePageItems
    const shownIds = new Set(items.map((item) => item.id))
    const fallback = articleResult.fallbackItems.filter((item) => !shownIds.has(item.id)).slice(0, ARTICLE_PAGE_SIZE)
    return (
      <div className="pa-hot__articles">
        {articleResult.relatedSearches.length > 0 && (
          <div className="pa-hot__related">
            <span className="pa-hot__related-label">相关搜索：</span>
            {articleResult.relatedSearches.map((keyword) => (
              <button
                key={keyword}
                type="button"
                className="pa-hot__chip"
                onClick={() => {
                  setArticleKeyword(keyword)
                  onToast(`已填入关键词「${keyword}」，点击「搜索爆款」发起新查询`, 'info')
                }}
              >
                {keyword}
              </button>
            ))}
          </div>
        )}
        {items.length === 0 ? (
          <div className="pa-hot__empty">
            <div className="pa-hot__empty-icon"><FolderOpen aria-hidden="true" size={27} weight="duotone" /></div>
            <h2>该条件下暂无爆款文章</h2>
            <p>可以换个关键词、放宽时间范围或切换平台；若上游提供了推荐，会在下方展示。</p>
          </div>
        ) : (
          <>
            <ul className="pa-hot__list">{items.map(renderArticleRow)}</ul>
            {articlePlatform === 'gzh' && articleGzhPageCount > 1 && (
              <div className="pa-hot__pager">
                <button
                  type="button"
                  className="pa-hot__btn"
                  onClick={() => setArticleGzhPage((page) => Math.max(0, page - 1))}
                  disabled={articleGzhPage === 0}
                >
                  上一页
                </button>
                <span>第 {articleGzhPage + 1} / {articleGzhPageCount} 页（本次结果内分页，不重复调用）</span>
                <button
                  type="button"
                  className="pa-hot__btn"
                  onClick={() => setArticleGzhPage((page) => Math.min(articleGzhPageCount - 1, page + 1))}
                  disabled={articleGzhPage >= articleGzhPageCount - 1}
                >
                  下一页
                </button>
              </div>
            )}
          </>
        )}
        {articlePlatform === 'xhs' && articleResult.hasMore && (
          <div className="pa-hot__pager">
            <button type="button" className="pa-hot__btn" onClick={() => setArticleConfirm('loadMore')}>
              <CaretDown aria-hidden="true" size={15} />加载更多（可能收费）
            </button>
          </div>
        )}
        {fallback.length > 0 && (
          <div className="pa-hot__fallback">
            <p className="pa-hot__section-title">{items.length === 0 ? '上游推荐（兜底）' : '相关推荐（上游兜底）'}</p>
            <ul className="pa-hot__list">{fallback.map(renderArticleRow)}</ul>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="pa-hot">
      <style>{hotspotStyles}</style>

      <header className="pa-hot__header">
        <div className="pa-hot__title">
          <h1><Crosshair aria-hidden="true" size={24} weight="duotone" />爆款文章</h1>
          <p>全网热点与分平台热榜，数据只保存在本机缓存；刷新与测试按调用计费，请确认后再操作。</p>
        </div>
        <div className="pa-hot__header-actions">
          <button type="button" className="pa-hot__btn" onClick={() => setSettingsOpen(true)}>数据源设置</button>
          {tab !== 'favorites' && tab !== 'articles' && tab !== 'ranks' && (
            <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setRefreshConfirm(true)} disabled={refreshing || loading}>
              <ArrowClockwise aria-hidden="true" size={16} />{refreshing ? '刷新中…' : '刷新（可能收费）'}
            </button>
          )}
        </div>
      </header>

      <div className="pa-hot__toolbar">
        <div className="pa-subtabs" role="tablist" aria-label="爆款文章栏目">
          {([['aggregate', '全网热点'], ['platform', '分平台热榜'], ['ranks', '爆款榜单'], ['articles', '爆款搜索'], ['favorites', '我的选题']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              className="pa-subtabs__item"
              aria-selected={tab === value}
              data-active={tab === value}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 'articles' && (
          <div className="pa-hot__controls">
            <select className="pa-hot__select" aria-label="搜索时间范围" value={articleRange} onChange={(event) => setArticleRange(event.target.value as ArticleSearchRange)}>
              {ARTICLE_RANGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {articleRange === 'custom' && (
              <input
                className="pa-hot__input"
                type="date"
                value={articleCustomStart}
                min={articleMinStart}
                max={articleToday}
                onChange={(event) => setArticleCustomStart(event.target.value)}
                aria-label="指定起始日期"
              />
            )}
            <div className="pa-hot__search" style={{ position: 'relative' }}>
              <MagnifyingGlass aria-hidden="true" size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--pa-quiet)', pointerEvents: 'none' }} />
              <input
                className="pa-hot__input"
                style={{ paddingLeft: 36 }}
                value={articleKeyword}
                onChange={(event) => setArticleKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') startArticleSearch()
                }}
                placeholder={articlePlatform === 'gzh' ? '关键词搜索爆款公众号文章（可留空）…' : '关键词搜索爆款小红书笔记（可留空）…'}
                aria-label="爆款文章关键词"
              />
            </div>
            <button type="button" className="pa-hot__btn" data-primary="true" onClick={startArticleSearch} disabled={articleLoading}>
              <MagnifyingGlass aria-hidden="true" size={15} />{articleLoading ? '搜索中…' : '搜索爆款（可能收费）'}
            </button>
          </div>
        )}
        {tab !== 'favorites' && tab !== 'articles' && tab !== 'ranks' && (
          <div className="pa-hot__controls">
            <select className="pa-hot__select" aria-label="时间范围" value={range} onChange={(event) => setRange(event.target.value as HotRange)}>
              {RANGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <div className="pa-hot__search" style={{ position: 'relative' }}>
              <MagnifyingGlass aria-hidden="true" size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--pa-quiet)', pointerEvents: 'none' }} />
              <input
                className="pa-hot__input"
                style={{ paddingLeft: 36 }}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="当前榜单关键词搜索…"
                aria-label="当前榜单关键词搜索"
              />
            </div>
          </div>
        )}
        {tab === 'ranks' && (
          <div className="pa-hot__controls">
            <div className="pa-hot__platforms" role="group" aria-label="选择榜单平台" style={{ padding: 0 }}>
              {(['gzh', 'xhs'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  className="pa-hot__chip"
                  data-active={rankPlatform === id}
                  aria-pressed={rankPlatform === id}
                  onClick={() => switchRankPlatform(id)}
                >
                  {RANK_PLATFORM_LABELS[id]}
                </button>
              ))}
            </div>
            <select className="pa-hot__select" aria-label="榜单类型" value={rankKind} onChange={(event) => switchRankKind(event.target.value as RankKind)}>
              {RANK_KIND_ORDER.filter((kind) => RANK_META[kind].platform === rankPlatform).map((kind) => (
                <option key={kind} value={kind}>{RANK_META[kind].label}</option>
              ))}
            </select>
            {rankMeta.hasCategory && (
              <select className="pa-hot__select" aria-label="榜单分类" value={rankCategory} onChange={(event) => setRankCategory(event.target.value)}>
                {rankMeta.categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            )}
            <button type="button" className="pa-hot__btn" onClick={() => openAccountPanel('')}>
              <UsersThree aria-hidden="true" size={15} />搜索账号
            </button>
            {rankResult && rankResult.cacheState !== 'miss' && (
              <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => setRankConfirm(true)} disabled={rankRefreshing}>
                <ArrowClockwise aria-hidden="true" size={16} />{rankRefreshing ? '刷新中…' : '刷新榜单（可能收费）'}
              </button>
            )}
          </div>
        )}
      </div>

      {tab === 'platform' && (
        <div className="pa-hot__platforms" role="group" aria-label="选择平台">
          {PLATFORM_TAB_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="pa-hot__chip"
              data-active={platform === id}
              aria-pressed={platform === id}
              onClick={() => setPlatform(id)}
            >
              {HOT_PLATFORM_LABELS[id]}
            </button>
          ))}
          <span className="pa-hot__field-hint" style={{ alignSelf: 'center' }}>切换平台只读本地缓存，不自动扣费</span>
        </div>
      )}

      {tab === 'articles' && (
        <div className="pa-hot__platforms" role="group" aria-label="选择搜索平台">
          {(['gzh', 'xhs'] as const).map((id) => (
            <button
              key={id}
              type="button"
              className="pa-hot__chip"
              data-active={articlePlatform === id}
              aria-pressed={articlePlatform === id}
              onClick={() => switchArticlePlatform(id)}
            >
              {ARTICLE_PLATFORM_LABELS[id]}
            </button>
          ))}
          <span className="pa-hot__field-hint" style={{ alignSelf: 'center' }}>切换平台会清空本次结果；每次查询与小红书翻页按调用计费，结果不写缓存</span>
        </div>
      )}

      {tab !== 'favorites' && tab !== 'articles' && tab !== 'ranks' && result && !loading && !loadError && (
        <div className="pa-hot__meta" role="status" aria-live="polite">
          <span>更新于 {result.fetchedAt ? formatLocalTime(result.fetchedAt) : '—'} · RedFox</span>
          {result.cacheState !== 'miss' && (
            <span className="pa-hot__state" data-tone={result.cacheState === 'fresh' ? 'fresh' : 'stale'}>
              {result.cacheState === 'fresh' ? '缓存新鲜' : '缓存已过期，刷新会重新调用'}
            </span>
          )}
          <span className="pa-hot__usage">今日已调用 {result.usage.attemptedToday} / {result.usage.dailyLimit} 次</span>
        </div>
      )}

      {tab === 'ranks' && rankResult && !rankLoading && !rankError && rankResult.cacheState !== 'miss' && (
        <div className="pa-hot__meta" role="status" aria-live="polite">
          <span>更新于 {rankResult.fetchedAt ? formatLocalTime(rankResult.fetchedAt) : '—'} · RedFox</span>
          <span className="pa-hot__state" data-tone={rankResult.cacheState === 'fresh' ? 'fresh' : 'stale'}>
            {rankResult.cacheState === 'fresh' ? '缓存新鲜' : '缓存已过期，刷新会重新调用'}
          </span>
          {rankResult.usage && <span className="pa-hot__usage">今日已调用 {rankResult.usage.attemptedToday} / {rankResult.usage.dailyLimit} 次</span>}
        </div>
      )}

      {tab === 'articles' && articleResult && !articleLoading && !articleError && (
        <div className="pa-hot__meta" role="status" aria-live="polite">
          <span>本次搜索 · RedFox · 结果仅本次展示，不写入缓存</span>
          <span className="pa-hot__usage">今日已调用 {articleResult.usage.attemptedToday} / {articleResult.usage.dailyLimit} 次</span>
          {articleResult.items.length > 0 && (
            <span className="pa-hot__export-actions">
              <button type="button" className="pa-hot__btn" data-ghost="true" onClick={exportArticleCsv}>
                <FileCsv aria-hidden="true" size={15} />导出 CSV
              </button>
              <button type="button" className="pa-hot__btn" data-ghost="true" onClick={exportArticleJson}>
                <DownloadSimple aria-hidden="true" size={15} />导出 JSON
              </button>
            </span>
          )}
        </div>
      )}

      {tab === 'favorites' && (
        <div className="pa-hot__toolbar">
          <div className="pa-subtabs" role="tablist" aria-label="收藏状态筛选">
            {FAV_STATUS_FILTERS.map((item) => (
              <button
                key={item.value || 'all'}
                type="button"
                role="tab"
                className="pa-subtabs__item"
                aria-selected={favStatus === item.value}
                data-active={favStatus === item.value}
                onClick={() => setFavStatus(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="pa-hot__controls">
            <input
              className="pa-hot__input"
              value={favQuery}
              onChange={(event) => setFavQuery(event.target.value)}
              placeholder="搜索收藏标题或备注…"
              aria-label="搜索收藏"
            />
          </div>
          <div className="pa-hot__meta" role="status" aria-live="polite"><span>共 {favTotal} 条收藏选题</span></div>
        </div>
      )}

      {tab === 'favorites' ? renderFavoritesTab() : tab === 'articles' ? renderArticlesTab() : tab === 'ranks' ? renderRanksTab() : renderListTab()}
      {renderAccountPanel()}
      {renderBreakdownPanel()}

      {settingsOpen && (
        <div className="pa-hot__confirm" onClick={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false) }}>
          <div className="pa-hot__confirm-panel pa-hot__confirm-panel--settings" role="dialog" aria-modal="true" aria-labelledby="pa-hot-settings-title">
            <div className="pa-hot__drawer-head" style={{ padding: '0 0 12px', borderBottom: 0 }}>
              <h2 id="pa-hot-settings-title">热点数据源设置</h2>
              <button type="button" className="pa-hot__btn" data-ghost="true" aria-label="关闭设置" onClick={() => setSettingsOpen(false)}><X aria-hidden="true" size={16} /></button>
            </div>
            <HotSpotConfigForm onToast={onToast} />
            <div className="pa-hot__confirm-actions" style={{ marginTop: 14 }}>
              <button type="button" className="pa-hot__btn" onClick={() => setSettingsOpen(false)}>完成</button>
              <button type="button" className="pa-hot__btn" onClick={onOpenSettings}>前往设置中心</button>
            </div>
          </div>
        </div>
      )}

      {refreshConfirm && (
        <div className="pa-hot__confirm" onClick={(event) => { if (event.target === event.currentTarget) setRefreshConfirm(false) }}>
          <div className="pa-hot__confirm-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-refresh-title">
            <h3 id="pa-hot-refresh-title">确认刷新热点</h3>
            <p>
              刷新会向 RedFox 发起一次真实请求，<strong>可能产生费用</strong>（按调用计费）。
              相同榜单 60 秒内不会重复调用；缓存新鲜且未强制刷新时直接复用、不扣费；到达每日预算后当天不再调用。
            </p>
            <div className="pa-hot__confirm-actions">
              <button type="button" className="pa-hot__btn" onClick={() => setRefreshConfirm(false)}>取消</button>
              <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => void doRefresh(false)}>确认并刷新</button>
            </div>
          </div>
        </div>
      )}

      {articleConfirm && (
        <div className="pa-hot__confirm" onClick={(event) => { if (event.target === event.currentTarget) setArticleConfirm('') }}>
          <div className="pa-hot__confirm-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-article-confirm-title">
            <h3 id="pa-hot-article-confirm-title">{articleConfirm === 'loadMore' ? '确认加载下一页' : '确认搜索爆款文章'}</h3>
            <p>
              本次会向 RedFox 发起一次真实请求，<strong>可能产生费用</strong>（按调用计费）。
              相同查询条件 60 秒内不会重复调用；搜索结果仅本次展示，不写入本机缓存；到达每日预算后当天不再调用。
            </p>
            <div className="pa-hot__confirm-actions">
              <button type="button" className="pa-hot__btn" onClick={() => setArticleConfirm('')}>取消</button>
              <button type="button" className="pa-hot__btn" data-primary="true" onClick={confirmArticleSearch}>
                确认并{articleConfirm === 'loadMore' ? '加载' : '搜索'}
              </button>
            </div>
          </div>
        </div>
      )}

      {rankConfirm && (
        <div className="pa-hot__confirm" onClick={(event) => { if (event.target === event.currentTarget) setRankConfirm(false) }}>
          <div className="pa-hot__confirm-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-rank-confirm-title">
            <h3 id="pa-hot-rank-confirm-title">确认加载榜单</h3>
            <p>
              首次加载「{rankMeta.label}」会向 RedFox 发起一次真实请求，<strong>可能产生费用</strong>（按调用计费）。
              榜单随后写入本机缓存（缓存期内复用）；相同榜单 60 秒内不会重复调用；到达每日预算后当天不再调用。
            </p>
            <div className="pa-hot__confirm-actions">
              <button type="button" className="pa-hot__btn" onClick={() => setRankConfirm(false)}>取消</button>
              <button type="button" className="pa-hot__btn" data-primary="true" onClick={() => void doRankRefresh()}>
                {rankRefreshing ? '加载中…' : '确认并加载'}
              </button>
            </div>
          </div>
        </div>
      )}

      {accountConfirm && (
        <div className="pa-hot__confirm" onClick={(event) => { if (event.target === event.currentTarget) setAccountConfirm('') }}>
          <div className="pa-hot__confirm-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-account-confirm-title">
            <h3 id="pa-hot-account-confirm-title">
              {accountConfirm === 'search' && '确认搜索账号'}
              {accountConfirm === 'more' && '确认加载更多账号'}
              {accountConfirm === 'works' && '确认读取账号作品'}
              {accountConfirm === 'worksMore' && '确认加载更多作品'}
            </h3>
            <p>
              本次会向 RedFox 发起一次真实请求，<strong>可能产生费用</strong>（按调用计费）。
              相同条件 60 秒内不会重复调用；账号与作品结果仅本次展示，不写入本机缓存；到达每日预算后当天不再调用。
            </p>
            <div className="pa-hot__confirm-actions">
              <button type="button" className="pa-hot__btn" onClick={() => setAccountConfirm('')}>取消</button>
              <button type="button" className="pa-hot__btn" data-primary="true" onClick={confirmAccountAction}>
                确认并继续
              </button>
            </div>
          </div>
        </div>
      )}

      {breakdownConfirm && (
        <div className="pa-hot__confirm" onClick={(event) => { if (event.target === event.currentTarget) setBreakdownConfirm('') }}>
          <div className="pa-hot__confirm-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-breakdown-confirm-title">
            <h3 id="pa-hot-breakdown-confirm-title">
              {breakdownConfirm === 'content' && '确认获取正文'}
              {breakdownConfirm === 'commentSubmit' && '确认提交评论抓取任务'}
              {breakdownConfirm === 'commentResult' && '确认查询评论结果'}
              {breakdownConfirm === 'transcriptSubmit' && '确认提交视频转文字任务'}
              {breakdownConfirm === 'transcriptResult' && '确认查询转写结果'}
            </h3>
            <p>
              {breakdownConfirm === 'commentSubmit' && '提交后上游立即返回任务编号，评论数据约 24 小时后可见。'}
              {breakdownConfirm !== 'commentSubmit' && '本次会向 RedFox 发起一次真实请求，'}
              <strong>可能产生费用</strong>（按调用计费）。
              相同条件 60 秒内不会重复调用；结果仅本次展示，不写入本机缓存；到达每日预算后当天不再调用。
            </p>
            <div className="pa-hot__confirm-actions">
              <button type="button" className="pa-hot__btn" onClick={() => setBreakdownConfirm('')}>取消</button>
              <button type="button" className="pa-hot__btn" data-primary="true" onClick={confirmBreakdownAction}>
                确认并继续
              </button>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="pa-hot__drawer" onClick={(event) => { if (event.target === event.currentTarget) setDetail(null) }}>
          <div className="pa-hot__drawer-panel" role="dialog" aria-modal="true" aria-labelledby="pa-hot-detail-title">
            <div className="pa-hot__drawer-head">
              <h2 id="pa-hot-detail-title">{detail.title}</h2>
              <button type="button" className="pa-hot__btn" data-ghost="true" aria-label="关闭详情" onClick={() => setDetail(null)}><X aria-hidden="true" size={16} /></button>
            </div>
            <div className="pa-hot__drawer-body">
              <div>
                <p className="pa-hot__section-title">上榜信息</p>
                <div className="pa-hot__chips">
                  {detail.platforms.map((name) => (
                    <span key={name} className="pa-hot__chip-sm">{HOT_PLATFORM_LABELS[name as HotPlatform] ?? name}</span>
                  ))}
                  <span className="pa-hot__chip-sm">榜单内第 {detail.order} 名（上游返回顺序）</span>
                  {detailFavorite && (
                    <span className="pa-hot__state" data-tone={detailFavorite.status === 'saved' ? 'stale' : 'fresh'}>{FAV_STATUS_LABELS[detailFavorite.status]}</span>
                  )}
                </div>
                <p className="pa-hot__field-hint" style={{ marginTop: 10 }}>缓存于 {formatLocalTime(detail.fetchedAt)} · 排名与热度仅为上游榜单在所选时间范围内的相对参考，不代表全网绝对热度。</p>
              </div>

              <div>
                <p className="pa-hot__section-title">关联热搜与来源链接</p>
                {detail.sources.length > 0 ? renderSourceList(detail) : <p className="pa-hot__field-hint">该热点没有可用来源。</p>}
              </div>

              <div>
                <p className="pa-hot__section-title">选题备注</p>
                <label className="pa-hot__field">
                  <textarea
                    className="pa-hot__textarea"
                    rows={3}
                    value={noteDraft}
                    onChange={(event) => setNoteDraft(event.target.value)}
                    placeholder="为什么想写这个选题？角度、目标读者、注意事项…（最多 200 字，仅保存在本机）"
                    aria-label="选题备注"
                  />
                  <div className="pa-hot__config-side">
                    <button
                      type="button"
                      className="pa-hot__btn"
                      onClick={() => {
                        if (!detailFavorite) {
                          onToast('请先收藏该热点，再保存备注', 'warning')
                          return
                        }
                        void saveNote()
                      }}
                      disabled={savingNote}
                    >
                      <NotePencil aria-hidden="true" size={15} />{savingNote ? '保存中…' : '保存备注'}
                    </button>
                    {!detailFavorite && (
                      <button type="button" className="pa-hot__btn" onClick={() => void favorite(detail)} disabled={busyTopicId === detail.id}>
                        <Star aria-hidden="true" size={15} />{busyTopicId === detail.id ? '处理中…' : '先收藏'}
                      </button>
                    )}
                  </div>
                </label>
              </div>

              <div>
                <p className="pa-hot__section-title">一键写公众号</p>
                <p className="pa-hot__field-hint">由收藏快照创建公众号创作项目：默认不自动生成、不配图、不同步微信，主题与来源链接会带入工坊；重复点击不会重复建项目。</p>
                <div className="pa-hot__field" style={{ marginTop: 10 }}>
                  <label className="pa-hot__field">
                    <span className="pa-hot__field-label">写作风格（可选，默认「拍片哥」风格）</span>
                    <select className="pa-hot__select" value={drawStyleId} onChange={(event) => setDrawStyleId(event.target.value)} aria-label="写作风格">
                      <option value="">默认风格</option>
                      {gzhStyles.map((style) => <option key={style.id} value={style.id}>{style.name}</option>)}
                    </select>
                  </label>
                  <label className="pa-hot__field">
                    <span className="pa-hot__field-label">补充要求（可选，最多 500 字）</span>
                    <textarea
                      className="pa-hot__textarea"
                      rows={2}
                      value={drawExtraRequirement}
                      onChange={(event) => setDrawExtraRequirement(event.target.value)}
                      placeholder="例如：面向新手读者、语气轻松、结尾引导关注"
                      aria-label="补充要求"
                    />
                  </label>
                  <button
                    type="button"
                    className="pa-hot__btn"
                    data-primary="true"
                    onClick={() => void writeGzh(detail, { styleId: drawStyleId || undefined, extraRequirement: drawExtraRequirement || undefined })}
                    disabled={busyTopicId === detail.id}
                  >
                    <Newspaper aria-hidden="true" size={16} />{busyTopicId === detail.id ? '处理中…' : '创建公众号创作项目'}
                  </button>
                </div>
              </div>

              <div>
                <p className="pa-hot__section-title">转解说视频</p>
                <p className="pa-hot__field-hint">只读本地收藏或 RedFox 缓存快照创建视频草稿：零付费、不后台刷新、不修改原热点；无来源时显示待核实，生成前需人工批准。</p>
                <div className="pa-hot__field" style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="pa-hot__btn"
                    onClick={() => void importHotspotVideo(detail)}
                    disabled={videoBusyTopicId === detail.id}
                  >
                    <FilmSlate aria-hidden="true" size={16} />{videoBusyTopicId === detail.id ? '创建中…' : '转为解说视频草稿'}
                  </button>
                </div>
              </div>

              {detailFavorite && (
                <div>
                  <p className="pa-hot__section-title">收藏管理</p>
                  <div className="pa-hot__config-side">
                    {detailFavorite.gzhProjectId && (
                      <button type="button" className="pa-hot__btn" onClick={() => onOpenGzhProject(detailFavorite.gzhProjectId as string)}>
                        <Newspaper aria-hidden="true" size={15} />打开关联项目
                      </button>
                    )}
                    <button type="button" className="pa-hot__btn" data-danger="true" onClick={() => void removeFavorite(detailFavorite)}>
                      <Trash aria-hidden="true" size={15} />取消收藏
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="pa-hot__drawer-foot">
              <button type="button" className="pa-hot__btn" onClick={() => setDetail(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
