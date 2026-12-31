import type { DesktopVideoArchiveResult } from '../../../shared/desktop/videoArchive'
import { apiFetch } from './client'

export function getDesktopVideoArchive(): Promise<DesktopVideoArchiveResult> {
  return apiFetch<DesktopVideoArchiveResult>('/desktop.videoarchive')
}
