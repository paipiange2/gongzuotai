import { createRequire } from 'node:module'
import { execFileSync, spawnSync } from 'node:child_process'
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
process.env.PAIPIANGE_LOCAL_TTS = process.env.PAIPIANGE_LOCAL_TTS || '1'
await esbuild.build({
  stdin: { contents: "export * from './src/host/videogen/renderer'; export * from './src/host/videogen/encoder'; export * from './src/host/videogen/musicService'; export * from './src/host/videogen/ttsService'", resolveDir: root },
  outfile: entry, bundle: true, platform: 'node', format: 'esm',
  banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" },
})
const { renderHtmlToMjpeg, encodeMjpegToMp4, mixVideoWithNarrationAndMusic, generateAmbientMusic, synthesizeNarrationTrack, injectOfflineFonts, findFfmpeg } = await import(pathToFileURL(entry).href)
const html = await readFile(join(desktop, 'sample.html'), 'utf8')
if (!injectOfflineFonts(html).includes('data:font/woff2;base64,')) throw new Error('Bundled offline Chinese fonts were not found')
const frames = await renderHtmlToMjpeg({ html, totalFrames: 12, fps: 12, width: 640, height: 360, outDir: output })
const abortController = new AbortController()
setTimeout(() => abortController.abort(), 120)
let renderCancelled = false
try {
  await renderHtmlToMjpeg({ html, totalFrames: 120, fps: 24, width: 640, height: 360, outDir: join(output, 'cancel'), signal: abortController.signal })
} catch { renderCancelled = abortController.signal.aborted }
if (!renderCancelled) throw new Error('Renderer cancellation did not stop the Electron render process')
const silentMp4 = join(output, '离线验收.mp4')
await encodeMjpegToMp4({ ...frames, outMp4Path: silentMp4 })
const narration = await synthesizeNarrationTrack({ narrations: ['拍片哥工作台本地旁白测试'], sceneDurs: [frames.totalFrames / frames.fps], signal: AbortSignal.timeout(60_000) })
if (!narration?.trackPath || !narration.srtPaths.length) throw new Error('Local narration synthesis failed')
const { readFileSync, existsSync } = await import('node:fs')
if (!existsSync(narration.trackPath) || !readFileSync(narration.srtPaths[0], 'utf8').includes('-->')) throw new Error('Narration or SRT missing')
const musicPath = join(output, 'music.wav')
generateAmbientMusic(musicPath, { durationSec: frames.totalFrames / frames.fps, volume: 0.35 })
const outMp4Path = join(output, '离线验收.mp4')
const silentBackup = join(output, '离线验收-无声.mp4')
const { copyFileSync } = await import('node:fs')
copyFileSync(silentMp4, silentBackup)
await mixVideoWithNarrationAndMusic({ videoPath: silentBackup, narrationPath: narration.trackPath, musicPath, outMp4Path })
const probe = JSON.parse(execFileSync(findFfmpeg().ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', outMp4Path], { encoding: 'utf8', windowsHide: true }))
const video = probe.streams.find((stream) => stream.codec_type === 'video')
const audio = probe.streams.find((stream) => stream.codec_type === 'audio')
if (!video || video.codec_name !== 'h264' || video.width !== 640 || video.height !== 360 || Number(video.nb_frames) !== 12) throw new Error('Invalid MP4 sample')
if (!audio || audio.codec_name !== 'aac') throw new Error('Missing mixed AAC narration/music track')
const blackCheck = spawnSync(findFfmpeg().ffmpeg, ['-hide_banner', '-i', outMp4Path, '-vf', 'blackdetect=d=0.01:pix_th=0.10', '-an', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true })
if (blackCheck.status !== 0 || /black_start:/.test(blackCheck.stderr || '')) throw new Error('Rendered MP4 contains black frames: ' + String(blackCheck.stderr || '').slice(-400))
const portraitDir = join(output, 'portrait')
const portraitFrames = await renderHtmlToMjpeg({ html, totalFrames: 6, fps: 6, width: 360, height: 640, outDir: portraitDir })
const portraitMp4 = join(portraitDir, '竖屏无声.mp4')
await encodeMjpegToMp4({ ...portraitFrames, outMp4Path: portraitMp4 })
const portraitProbe = JSON.parse(execFileSync(findFfmpeg().ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', portraitMp4], { encoding: 'utf8', windowsHide: true }))
const portraitVideo = portraitProbe.streams.find((stream) => stream.codec_type === 'video')
const portraitAudio = portraitProbe.streams.find((stream) => stream.codec_type === 'audio')
if (!portraitVideo || portraitVideo.codec_name !== 'h264' || portraitVideo.width !== 360 || portraitVideo.height !== 640 || Number(portraitVideo.nb_frames) !== 6) throw new Error('Invalid portrait MP4 sample')
if (!portraitAudio || portraitAudio.codec_name !== 'aac') throw new Error('No-audio video should still contain a silent AAC track')
console.log(JSON.stringify({ codec: video.codec_name, width: video.width, height: video.height, frames: Number(video.nb_frames), audio: audio.codec_name, seconds: Number(probe.format.duration), narrationSrt: true, cancelled: renderCancelled, bundledFonts: true, blackFrames: false, portrait: { width: portraitVideo.width, height: portraitVideo.height, frames: Number(portraitVideo.nb_frames), silentAudio: portraitAudio.codec_name } }))
