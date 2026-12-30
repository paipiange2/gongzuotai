import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = dirname(fileURLToPath(import.meta.url))
const root = resolve(desktop, '..')
const target = join(desktop, 'dist')
const require = createRequire(import.meta.url)
const esbuild = createRequire(require.resolve('vite/package.json'))('esbuild')
const pkg = JSON.parse(await readFile(join(desktop, 'package.json'), 'utf8'))
await mkdir(join(target, 'backend'), { recursive: true })
await esbuild.build({
  entryPoints: [join(desktop, 'worker.ts')], outfile: join(target, 'backend', 'worker.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node24', minify: true,
  banner: { js: "import { createRequire as __nodeRequire } from 'node:module'; const require = __nodeRequire(import.meta.url);" },
})
const local = (path) => join(root, 'src', 'host', path)
const backend = (path) => join(target, 'backend', path)
for (const directory of ['assets', 'vendor/better-sqlite3', 'native/win32-x64']) {
  await cp(local(directory), backend(directory), { recursive: true })
}
await cp(join(root, 'engines/writing-styles/khazix'), join(target, 'engines/writing-styles/khazix'), { recursive: true })
const datasets = [
  ['promptLibrary', 'prompts.data.ts', 'prompts.json'],
  ['promptLibrary', 'gpt-image-2.data.ts', 'gpt-image-2.json'],
  ['promptLibrary', 'manifest.json', 'prompts.manifest.json'],
  ['museStudio/promptCatalog', 'muse-prompts.data.ts', 'muse-prompts.json'],
  ['museStudio/promptCatalog', 'manifest.json', 'muse-prompts.manifest.json'],
  ['toolWelfare', 'software.data.ts', 'software.json'],
  ['toolWelfare', 'websites.data.ts', 'websites.json'],
  ['toolWelfare', 'welfare.data.ts', 'welfare.json'],
  ['toolWelfare', 'manifest.json', 'tool-welfare.manifest.json'],
]
await mkdir(backend('datasets'), { recursive: true })
for (const [directory, file, name] of datasets) {
  let text = await readFile(join(root, 'src/client/app', directory, 'datasets', file), 'utf8')
  if (file.endsWith('.ts')) text = text.slice(text.indexOf('=', text.indexOf('const data')) + 1, text.lastIndexOf('export default data')).trim()
  JSON.parse(text)
  await writeFile(backend(join('datasets', name)), text)
}
await cp(join(desktop, 'main.mjs'), join(target, 'main.mjs'))
await cp(join(root, 'LICENSE'), join(target, 'LICENSE'))
await cp(join(root, 'THIRD_PARTY_NOTICES.md'), join(target, 'THIRD_PARTY_NOTICES.md'))
await cp(join(dirname(require.resolve('better-sqlite3/package.json')), 'LICENSE'), join(target, 'LICENSE.better-sqlite3.txt'))
await cp(join(root, 'docs/standalone/WINDOWS.md'), join(target, 'WINDOWS.md'))
await writeFile(join(target, 'package.json'), JSON.stringify({ name: 'paipiange', version: pkg.version, description: '拍片哥工作台 Windows 独立版', author: 'paipiange contributors', license: 'MIT', main: 'main.mjs', private: true }, null, 2))

async function inventory(name) {
  const absolute = join(target, name)
  const item = await stat(absolute)
  if (item.isDirectory()) {
    const files = []
    for (const file of (await readdir(absolute)).sort()) files.push(...await inventory(`${name}/${file}`))
    return files
  }
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(absolute)) hash.update(chunk)
  return [{ name, bytes: item.size, sha256: hash.digest('hex') }]
}

const included = ['LICENSE', 'LICENSE.better-sqlite3.txt', 'THIRD_PARTY_NOTICES.md', 'WINDOWS.md', 'backend', 'engines/writing-styles', 'main.mjs', 'package.json', 'renderer']
const files = (await Promise.all(included.map(inventory))).flat()
await writeFile(join(target, 'application-files.json'), JSON.stringify({ version: pkg.version, platform: 'win32-x64', files }, null, 2) + '\n')
