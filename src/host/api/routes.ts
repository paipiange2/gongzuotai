/**
 * Host-side HTTP API — orchestration entry point.
 *
 * Every route is registered as an *exact* route on the official Harness
 * `webServer` service (path parameters are NOT supported — ids travel as query
 * parameters). Handlers are written against the Web Fetch API (`Request`/
 * `Response`); the caller supplies a bridge that adapts them to the host's
 * Node request/response pair.
 *
 * Route handlers are grouped by domain in `routes/`:
 *   creations.ts   — creation records CRUD / status / cover / batch
 *   generation.ts  — image-gen, text-gen config, tasks, analytics, backends
 *   assets.ts      — asset binary/metadata, upload, delete, storage cleanup
 *   content.ts     — templates, inspirations, storyboard, publish, export
 *   graphic.ts     — graphic studio session persistence + ZIP export
 *   shared.ts      — ApiDeps / RegisterRoute types and shared helpers
 */

import { registerAssetRoutes } from './routes/assets'
import { registerContentRoutes } from './routes/content'
import { registerCreationRoutes } from './routes/creations'
import { registerGenerationRoutes } from './routes/generation'
import { registerGraphicRoutes } from './routes/graphic'
import { registerPublishRoutes } from './routes/publish'
import { registerStorybookRoutes } from './routes/storybook'
import { registerComicRoutes } from './routes/comic'
import { registerGzhRoutes } from './routes/gzh'
import { registerHotSpotRoutes } from './routes/hotspot'
import { registerInspirationSaveRoutes } from './routes/inspiration'
import { registerMuseRoutes } from './routes/muse'
import { registerDiehaoRoutes } from './routes/diehao'
import { registerOpenMontageRoutes } from './routes/openmontage'
import { registerCatalogRoutes } from './routes/catalogs'
import { registerEcomRoutes } from './routes/ecom'
import { registerProjectRoutes } from './routes/projects'
import type { ApiDeps, RegisterRoute } from './routes/shared'

export type { ApiDeps, RegisterRoute } from './routes/shared'

export function registerApiRoutes(deps: ApiDeps, register: RegisterRoute) {
  registerCreationRoutes(deps, register)
  registerProjectRoutes(deps, register)
  registerGenerationRoutes(deps, register)
  registerAssetRoutes(deps, register)
  registerContentRoutes(deps, register)
  registerGraphicRoutes(deps, register)
  registerPublishRoutes(deps, register)
  registerStorybookRoutes(deps, register)
  registerComicRoutes(deps, register)
  registerGzhRoutes(deps, register)
  registerHotSpotRoutes(deps, register)
  registerInspirationSaveRoutes(deps, register)
  registerMuseRoutes(deps, register)
  if (deps.diehao) registerDiehaoRoutes(deps.diehao, register, deps.localVideoOnly)
  registerOpenMontageRoutes(deps, register)
  registerCatalogRoutes(deps, register)
  registerEcomRoutes(deps, register)
}
