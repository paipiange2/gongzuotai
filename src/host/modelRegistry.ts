import type { Backend } from './imagegen/types'
import { imageReferenceCapability } from './imagegen/referenceCapability'

export interface ModelCapabilities {
  textChat: boolean
  textStreaming: boolean
  textVision: boolean
  imageGeneration: boolean
  imageReference: boolean
  videoGeneration: boolean
  tts: boolean
  remote: boolean
  local: boolean
}

export interface ModelRegistryEntry {
  id: string
  backendId?: string
  name: string
  kind: Backend['kind'] | 'harness'
  source: 'direct' | 'local' | 'remote' | 'harness'
  configured: boolean
  defaultModel: string
  models: string[]
  capabilities: ModelCapabilities
  referenceCapability?: { supported: boolean; reason: string }
  missing: string[]
  notes: string[]
}

export interface ModelRegistrySnapshot {
  version: 1
  providers: string[]
  models: Record<string, string[]>
  entries: ModelRegistryEntry[]
}

export interface BuildModelRegistryInput {
  backends: Backend[]
  desktop: boolean
  providers?: string[]
  listModels?: (provider: string) => Promise<string[]>
}

function uniqueModels(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))]
}

function isLocalUrl(value: string | undefined): boolean {
  if (!value?.trim()) return false
  try {
    const host = new URL(value.trim()).hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}

function emptyCapabilities(): ModelCapabilities {
  return {
    textChat: false,
    textStreaming: false,
    textVision: false,
    imageGeneration: false,
    imageReference: false,
    videoGeneration: false,
    tts: false,
    remote: false,
    local: false,
  }
}

export async function buildModelRegistry(input: BuildModelRegistryInput): Promise<ModelRegistrySnapshot> {
  const entries: ModelRegistryEntry[] = []
  const providers: string[] = []
  const models: Record<string, string[]> = {}
  const backendIds = new Set(input.backends.map((b) => b.id))

  for (const backend of input.backends) {
    const capabilities = emptyCapabilities()
    const missing: string[] = []
    const notes: string[] = []
    let defaultModel = ''
    let modelList: string[] = []
    let source: ModelRegistryEntry['source'] = 'direct'
    let referenceCapability: { supported: boolean; reason: string } | undefined

    if (backend.kind === 'llm-text') {
      const baseUrl = backend.text?.baseUrl?.trim() ?? ''
      defaultModel = backend.text?.model?.trim() ?? ''
      modelList = uniqueModels([defaultModel, ...(backend.text?.models ?? [])])
      const direct = Boolean(baseUrl)
      source = 'direct'
      capabilities.textChat = true
      capabilities.textStreaming = true
      capabilities.textVision = direct
      capabilities.videoGeneration = true
      capabilities.local = direct
      if (!defaultModel) missing.push('模型名')
      if (!direct && !backend.text?.provider?.trim()) missing.push('Provider 或直连地址')
      if (input.desktop && !direct) missing.push('直连地址')
      if (!direct) notes.push('使用 Harness 文本模型路由')
    } else if (backend.kind === 'llm-image') {
      const baseUrl = backend.llm?.baseUrl?.trim() ?? ''
      defaultModel = backend.llm?.model?.trim() ?? ''
      modelList = uniqueModels([defaultModel, ...(backend.llm?.models ?? [])])
      source = 'direct'
      capabilities.imageGeneration = true
      capabilities.local = isLocalUrl(baseUrl)
      referenceCapability = imageReferenceCapability(backend)
      capabilities.imageReference = referenceCapability.supported
      if (!baseUrl) missing.push('Base URL')
      if (!defaultModel) missing.push('模型名')
      if (!backend.llm?.hasApiKey && !backend.llm?.apiKey) notes.push('未保存 API Key')
    } else if (backend.kind === 'comfyui') {
      const server = backend.comfyui?.server?.trim() ?? ''
      defaultModel = backend.comfyui?.checkpoint?.trim() || backend.comfyui?.unet?.trim() || ''
      modelList = uniqueModels([backend.comfyui?.checkpoint, backend.comfyui?.unet, backend.comfyui?.clip, backend.comfyui?.vae])
      source = 'local'
      capabilities.imageGeneration = true
      capabilities.videoGeneration = true
      capabilities.local = isLocalUrl(server)
      referenceCapability = imageReferenceCapability(backend)
      capabilities.imageReference = referenceCapability.supported
      if (!server) missing.push('服务地址')
    } else if (backend.kind === 'tts') {
      const baseUrl = backend.tts?.baseUrl?.trim() ?? ''
      defaultModel = backend.tts?.model?.trim() ?? ''
      modelList = uniqueModels(backend.tts?.voices ?? [])
      source = 'direct'
      capabilities.tts = true
      capabilities.local = isLocalUrl(baseUrl)
      if (!baseUrl) missing.push('请求地址')
      if (backend.tts?.protocol === 'openai' && !defaultModel) missing.push('模型名')
      if (!backend.tts?.hasApiKey && !backend.tts?.apiKey) notes.push('未保存 API Key')
    } else if (backend.kind === 'muse2api') {
      const baseUrl = backend.muse?.baseUrl?.trim() ?? ''
      const museCap = backend.muse?.capabilities
      defaultModel = backend.muse?.chatModel?.trim() || backend.muse?.imageModel?.trim() || backend.muse?.videoModel?.trim() || ''
      modelList = uniqueModels([backend.muse?.chatModel, backend.muse?.imageModel, backend.muse?.videoModel])
      source = 'remote'
      capabilities.remote = true
      capabilities.local = isLocalUrl(baseUrl)
      capabilities.textChat = Boolean(museCap?.chat)
      capabilities.textStreaming = Boolean(museCap?.chat)
      capabilities.imageGeneration = museCap?.image !== false
      capabilities.videoGeneration = Boolean(museCap?.video)
      if (museCap?.image !== false) {
        referenceCapability = imageReferenceCapability(backend)
        capabilities.imageReference = referenceCapability.supported
      }
      if (!baseUrl) missing.push('Base URL')
      if (!backend.muse?.hasApiKey && !backend.muse?.apiKey) notes.push('未保存 API Key')
    }

    const configured = missing.length === 0
    entries.push({
      id: backend.id,
      backendId: backend.id,
      name: backend.name,
      kind: backend.kind,
      source,
      configured,
      defaultModel,
      models: modelList,
      capabilities,
      ...(referenceCapability ? { referenceCapability } : {}),
      missing,
      notes,
    })
  }

  const providerRoutes = input.providers ?? []
  const providerModelMap: Record<string, string[]> = {}
  await Promise.all(
    providerRoutes.map(async (provider) => {
      if (backendIds.has(provider)) {
        const entry = entries.find((item) => item.id === provider)
        const list = entry?.models ?? []
        providers.push(provider)
        models[provider] = list
        providerModelMap[provider] = list
        return
      }
      let list: string[] = []
      if (input.listModels) {
        try {
          list = uniqueModels(await input.listModels(provider))
        } catch {
          list = []
        }
      }
      providers.push(provider)
      models[provider] = list
      providerModelMap[provider] = list
      if (!backendIds.has(provider)) {
        const capabilities = emptyCapabilities()
        capabilities.textChat = true
        capabilities.textStreaming = true
        capabilities.videoGeneration = true
        entries.push({
          id: `harness:${provider}`,
          name: provider,
          kind: 'harness',
          source: 'harness',
          configured: true,
          defaultModel: list[0] ?? '',
          models: list,
          capabilities,
          missing: [],
          notes: ['使用 Harness 宿主提供的模型路由'],
        })
      }
    }),
  )
  for (const entry of entries) {
    if (entry.kind !== 'harness' && entry.backendId && !providers.includes(entry.backendId) && entry.capabilities.textChat) {
      providers.push(entry.backendId)
      models[entry.backendId] = providerModelMap[entry.backendId] ?? entry.models
    }
  }

  return { version: 1, providers, models, entries }
}
