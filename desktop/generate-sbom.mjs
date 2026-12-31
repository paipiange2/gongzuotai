import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = dirname(fileURLToPath(import.meta.url))
const root = resolve(desktop, '..')
const pkg = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8'))
const base = JSON.parse(readFileSync(join(root, 'SBOM.json'), 'utf8'))
const inventoryPath = join(desktop, 'dist', 'application-files.json')
const inventory = existsSync(inventoryPath) ? JSON.parse(readFileSync(inventoryPath, 'utf8')) : { files: [] }
const keepExternal = new Set(['dsh:bundled:better-sqlite3', 'dsh:bundled:dsh-video-workbench', 'dsh:bundled:khazix-skills', 'dsh:external:ffmpeg'])
const components = base.components
  .filter((item) => typeof item['bom-ref'] === 'string' && (item['bom-ref'].startsWith('pkg:npm/') || keepExternal.has(item['bom-ref'])))
  .map((item) => {
    const next = structuredClone(item)
    const props = Array.isArray(next.properties) ? next.properties : []
    if (next['bom-ref'] === 'dsh:external:ffmpeg') {
      next.properties = [
        ...props.filter((prop) => prop.name !== 'dsh:distribution'),
        { name: 'dsh:distribution', value: 'bundled-into-windows-installer-resources-bin' },
        { name: 'desktop:notice', value: 'resources/ffmpeg-notices (VERSION.txt, LICENSE-ffmpeg.txt, README.txt)' },
        { name: 'desktop:compliance', value: 'GPLv3 source-offer/legal review pending before public redistribution' },
      ]
    } else {
      next.properties = [...props.filter((prop) => prop.name !== 'desktop:packaging'), { name: 'desktop:packaging', value: 'bundled-conservatively-from-production-dependency-graph' }]
    }
    return next
  })
components.push({
  type: 'application',
  'bom-ref': 'pkg:generic/electron@44.7.0',
  name: 'Electron',
  version: '44.7.0',
  licenses: [{ license: { id: 'MIT' } }],
  properties: [
    { name: 'desktop:packaging', value: 'bundled-runtime-and-render-mode-browser' },
    { name: 'desktop:notice', value: 'LICENSE.electron.txt, LICENSES.chromium.html (distributed by Electron)' },
  ],
})
components.push({
  type: 'application',
  'bom-ref': 'pkg:generic/paipiange-desktop@' + pkg.version,
  name: '拍片哥工作台 Windows 独立版',
  version: pkg.version,
  licenses: [{ license: { id: 'MIT' } }],
  properties: [
    { name: 'desktop:platform', value: 'win32-x64' },
    { name: 'desktop:notes', value: 'OpenMontage disabled; Remotion runtime not bundled; FFmpeg GPLv3 compliance review pending' },
  ],
})
const refs = new Set(components.map((item) => item['bom-ref']))
if (refs.size !== components.length) throw new Error('desktop SBOM contains duplicate bom-ref values')
for (const required of ['dsh:bundled:better-sqlite3', 'dsh:external:ffmpeg', 'pkg:generic/electron@44.7.0', `pkg:generic/paipiange-desktop@${pkg.version}`]) {
  if (!refs.has(required)) throw new Error(`desktop SBOM missing required component: ${required}`)
}
const installerName = `paipiange-Setup-${pkg.version}-x64.exe`
const installerPath = join(root, '.artifacts', 'windows', installerName)
const installerSha256 = existsSync(installerPath) ? createHash('sha256').update(readFileSync(installerPath)).digest('hex') : undefined
if (installerSha256) writeFileSync(`${installerPath}.sha256`, `${installerSha256}  ${installerName}\n`, 'utf8')
const output = join(root, '.artifacts', 'windows', 'DESKTOP_SBOM.json')
const doc = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    component: {
      type: 'application',
      'bom-ref': `pkg:generic/paipiange-desktop@${pkg.version}`,
      name: 'paipiange-desktop',
      version: pkg.version,
      licenses: [{ license: { id: 'MIT' } }],
      properties: [
        { name: 'desktop:scope', value: 'Windows x64 NSIS installer and unpacked runtime' },
        ...(installerSha256 ? [{ name: 'desktop:installer-sha256', value: installerSha256 }] : []),
        { name: 'desktop:files-inventory-count', value: String(inventory.files?.length ?? 0) },
        { name: 'desktop:base-sbom', value: 'SBOM.json (conservatively filtered to npm production packages and bundled components)' },
      ],
    },
  },
  components,
  dependencies: [],
}
writeFileSync(output, JSON.stringify(doc, null, 2) + '\n', 'utf8')
console.log(`desktop SBOM written: ${components.length} components${installerSha256 ? ', installer hash and .sha256 recorded' : ''}`)
