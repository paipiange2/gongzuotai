export interface DesktopVideoArchiveAsset {
  assetId: string
  artifactId: string
  stageKey: string
  type: string
  name: string
  mimeType: string
  sizeBytes: number
  createdAt: string
}

export interface DesktopVideoArchiveItem {
  id: string
  title: string
  pipeline: string
  status: string
  currentStage: string | null
  sourceType: string | null
  updatedAt: string
  archivedAt: string | null
  assets: DesktopVideoArchiveAsset[]
  unmanagedArtifactCount: number
}

export interface DesktopVideoArchiveResult {
  items: DesktopVideoArchiveItem[]
  total: number
  note: string
}
