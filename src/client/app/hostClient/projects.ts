import { apiFetch } from './client'

export interface ProjectSummary {
  id: string
  name: string
  description: string
  lastCreationId: string | null
  itemCount: number
  createdAt: string
  updatedAt: string
}

export const listProjects = () => apiFetch<{ projects: ProjectSummary[] }>('.projects')
export const createProject = (name: string, description?: string) => apiFetch<{ project: ProjectSummary }>('.projects', {
  method: 'POST',
  body: JSON.stringify({ name, description }),
})
export const addCreationToProject = (projectId: string, creationId: string) => apiFetch<{ project: ProjectSummary }>('.project.item', {
  method: 'POST',
  body: JSON.stringify({ projectId, creationId }),
})
export const markProjectLast = (projectId: string, creationId: string) => apiFetch<{ project: ProjectSummary }>('.project.open', {
  method: 'POST',
  body: JSON.stringify({ projectId, creationId }),
})
