import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { generateVideo } from './videoGenService'
import { findFfmpeg } from './encoder'

function makePng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const crc32 = (buf: Buffer) => {
    let c = ~0
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i]
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
    return ~c >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const name = Buffer.from(type, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([name, data])))
    return Buffer.concat([len, name, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const offset = y * (width * 3 + 1) + 1 + x * 3
      raw[offset] = rgb[0]
      raw[offset + 1] = rgb[1]
      raw[offset + 2] = rgb[2]
    }
  }
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function hasFfmpeg(): boolean {
  try {
    findFfmpeg()
    return true
  } catch {
    return false
  }
}

describe.skipIf(!hasFfmpeg())('generateVideo comfyui local pipeline', () => {
  let server: Server
  let base = ''
  let mode: 'complete' | 'hang' = 'complete'
  let workflow: Record<string, { inputs?: Record<string, unknown> }> = {}
  const frames = Array.from({ length: 12 }, (_, index) =>
    makePng(64, 64, [40 + index * 15, 200 - index * 10, 60 + index * 12]))

  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = req.url ?? ''
      if (url === '/prompt' && req.method === 'POST') {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
          workflow = (JSON.parse(body) as { prompt?: typeof workflow }).prompt ?? {}
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ prompt_id: 'comfy-e2e' }))
        })
        return
      }
      if (url.startsWith('/history/')) {
        if (mode === 'hang') return
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          'comfy-e2e': {
            status: { completed: true, status_str: 'success' },
            outputs: {
              '8': { images: frames.map((_, index) => ({ filename: `frame_${index}.png`, type: 'output', subfolder: '' })) },
            },
          },
        }))
        return
      }
      if (url.startsWith('/view')) {
        const name = new URL(url, 'http://127.0.0.1').searchParams.get('filename') ?? ''
        const index = Number(/frame_(\d+)/.exec(name)?.[1] ?? 0)
        res.writeHead(200, { 'content-type': 'image/png' })
        res.end(frames[index] ?? frames[0])
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('renders ComfyUI frames into an H.264 MP4 and reports actual frame dimensions', async () => {
    mode = 'complete'
    const stages: string[] = []
    const result = await generateVideo(undefined, {
      topic: '虚构离线验收',
      subtitle: 'ComfyUI 帧序列',
      aspectRatio: '9:16',
      durationSec: 1,
      fps: 3,
      provider: '',
      model: '',
      engine: 'comfyui',
      comfyui: { server: base },
    }, { onProgress: (event) => stages.push(event.stage) })

    expect(workflow['5']?.inputs?.layers).toBe(11)
    expect(result.totalFrames).toBe(12)
    expect(result.fps).toBe(12)
    expect(result.width).toBe(64)
    expect(result.height).toBe(64)
    expect(result.usedFallback).toBe(false)
    expect(result.mp4.subarray(4, 8).toString('ascii')).toBe('ftyp')
    expect(stages).toEqual(expect.arrayContaining(['coding', 'encode', 'done']))

    const dir = mkdtempSync(join(tmpdir(), 'paipiange-comfy-e2e-'))
    try {
      const out = join(dir, 'comfy.mp4')
      writeFileSync(out, result.mp4)
      const probe = JSON.parse(execFileSync(findFfmpeg().ffprobe, [
        '-v', 'error', '-count_frames', '-select_streams', 'v:0',
        '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'json',
        out,
      ], { encoding: 'utf8', windowsHide: true }).toString()) as { streams?: Array<{ codec_name?: string; width?: number; height?: number; nb_read_frames?: string }> }
      expect(probe.streams?.[0]).toMatchObject({ codec_name: 'h264', width: 64, height: 64, nb_read_frames: '12' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60000)

  it('aborts while ComfyUI history is still pending', async () => {
    mode = 'hang'
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 60)
    await expect(generateVideo(undefined, {
      topic: '虚构取消验收',
      aspectRatio: '16:9',
      durationSec: 1,
      fps: 3,
      provider: '',
      model: '',
      engine: 'comfyui',
      comfyui: { server: base },
    }, { signal: controller.signal })).rejects.toThrow(/取消|abort/i)
  }, 10000)
})
