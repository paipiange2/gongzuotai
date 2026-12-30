import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const desktop = dirname(fileURLToPath(import.meta.url))
const root = resolve(desktop, '..')
const output = join(root, '.artifacts', 'video-smoke')
const require = createRequire(import.meta.url)
const esbuild = createRequire(require.resolve('vite/package.json'))('esbuild')
await mkdir(output, { recursive: true })
const entry = join(output, 'video-tools.mjs')
await esbuild.build({
  stdin: { contents: "export * from './src/host/videogen/renderer'; export * from './src/host/videogen/encoder'", resolveDir: root },
  outfile: entry, bundle: true, platform: 'node', format: 'esm',
  banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" },
})
const { renderHtmlToMjpeg, encodeMjpegToMp4, findFfmpeg } = await import(pathToFileURL(entry).href)
const html = await readFile(join(desktop, 'sample.html'), 'utf8')
const frames = await renderHtmlToMjpeg({ html, totalFrames: 12, fps: 12, width: 640, height: 360, outDir: output })
const outMp4Path = join(output, '离线验收.mp4')
await encodeMjpegToMp4({ ...frames, outMp4Path })
const probe = JSON.parse(execFileSync(findFfmpeg().ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', outMp4Path], { encoding: 'utf8', windowsHide: true }))
const video = probe.streams.find((stream) => stream.codec_type === 'video')
if (!video || video.codec_name !== 'h264' || video.width !== 640 || video.height !== 360 || Number(video.nb_frames) !== 12) throw new Error('Invalid MP4 sample')
console.log(JSON.stringify({ codec: video.codec_name, width: video.width, height: video.height, frames: Number(video.nb_frames), seconds: Number(probe.format.duration) }))
