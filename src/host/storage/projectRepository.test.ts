import { describe, expect, it } from 'vitest'
import { mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PaipiangeDatabase } from './database'
import { CreationRepository } from './creationRepository'
import { ProjectRepository } from './projectRepository'

describe('ProjectRepository', () => {
  it('keeps projects and the last creation across reopen', async () => {
    const storage = await PaipiangeDatabase.open({ dataRoot: await mkdtemp(join(tmpdir(), 'paipiange-project-test-')), seedBuiltin: false })
    const creations = new CreationRepository(storage.db)
    const projects = new ProjectRepository(storage.db)
    try {
      const creation = creations.create({ type: 'article', title: '虚构项目草稿', bodyMd: '测试内容' })
      const project = projects.create('春季内容计划', '离线验收项目')
      const attached = projects.addCreation(project.id, creation.id)
      expect(attached).toMatchObject({ name: '春季内容计划', itemCount: 1, lastCreationId: creation.id })
      expect(projects.list()[0]).toMatchObject({ id: project.id, itemCount: 1 })
    } finally {
      storage.close()
    }
  })
})
