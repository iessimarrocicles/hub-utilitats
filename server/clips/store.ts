import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Clip } from '../../src/utilities/clips/types.ts'
import { CLIPS_DIR } from '../config.ts'
import type { JobContext } from '../jobs.ts'
import { runOk } from '../lib/run.ts'
import { extractFrame, probe } from '../media.ts'

export const MEDIA_DIR = path.join(CLIPS_DIR, 'media')
const TMP = path.join(CLIPS_DIR, 'tmp')
const INDEX = path.join(CLIPS_DIR, 'library.json')

/** Les escriptures de l'índex van en fila perquè dues importacions alhora no es trepitgen. */
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn)
  queue = next.catch(() => undefined)
  return next
}

export async function listClips(): Promise<Clip[]> {
  try {
    return JSON.parse(await readFile(INDEX, 'utf8')) as Clip[]
  } catch {
    return []
  }
}

async function writeIndex(clips: Clip[]): Promise<void> {
  await mkdir(CLIPS_DIR, { recursive: true })
  const tmp = `${INDEX}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(clips, null, 2), 'utf8')
  await rename(tmp, INDEX)
}

export function addClip(clip: Clip): Promise<Clip> {
  return serial(async () => {
    const all = await listClips()
    await writeIndex([clip, ...all.filter((c) => c.id !== clip.id)])
    return clip
  })
}

export function updateClip(id: string, change: (c: Clip) => void): Promise<Clip> {
  return serial(async () => {
    const all = await listClips()
    const clip = all.find((c) => c.id === id)
    if (!clip) throw Object.assign(new Error('No existeix aquest clip.'), { status: 404 })
    change(clip)
    await writeIndex(all)
    return clip
  })
}

export function removeClip(id: string): Promise<void> {
  return serial(async () => {
    const all = await listClips()
    const clip = all.find((c) => c.id === id)
    if (!clip) return
    await writeIndex(all.filter((c) => c.id !== id))
    for (const f of [clip.file, clip.thumb]) await rm(path.join(MEDIA_DIR, f), { force: true })
  })
}

/** Espai que ocupa la biblioteca i espai lliure al disc on és. */
export async function usage(clips: Clip[]): Promise<{ bytes: number; freeBytes: number | null }> {
  let bytes = 0
  for (const c of clips) {
    for (const f of [c.file, c.thumb]) {
      try {
        bytes += (await stat(path.join(MEDIA_DIR, f))).size
      } catch {
        /* falta el fitxer */
      }
    }
  }
  let freeBytes: number | null = null
  try {
    const s = await statfs(CLIPS_DIR)
    freeBytes = s.bavail * s.bsize
  } catch {
    /* sense dades del disc */
  }
  return { bytes, freeBytes }
}

export function tmpFile(id: string, ext = '.src'): string {
  return path.join(TMP, `${id}${ext}`)
}

/** Descarrega a la carpeta temporal de la biblioteca (no al disc C:), amb progrés. */
export async function download(url: string, id: string, ctx: JobContext, range: [number, number], headers?: Record<string, string>): Promise<string> {
  await mkdir(TMP, { recursive: true })
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15 * 60_000) })
  if (!res.ok || !res.body) throw new Error(`No s’ha pogut descarregar el vídeo (error ${res.status}).`)
  const total = Number(res.headers.get('content-length') ?? 0)
  if (total > 2 * 1024 ** 3) throw new Error('El vídeo passa de 2 GB.')
  const out = tmpFile(id)
  const file = createWriteStream(out)
  let got = 0
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      got += chunk.length
      if (!file.write(chunk)) await new Promise((r) => file.once('drain', r))
      if (total) ctx.stage(`Descarregant (${Math.round(got / 1024 ** 2)} de ${Math.round(total / 1024 ** 2)} MB)`, range[0] + (range[1] - range[0]) * (got / total))
    }
  } finally {
    await new Promise<void>((r) => file.end(r))
  }
  return out
}

/**
 * Deixa el clip a punt per a Remotion: H.264, com a màxim 1080 en el costat curt, i
 * una miniatura. L'original s'esborra.
 */
export async function prepareClip(src: string, id: string, ctx: JobContext): Promise<{ file: string; thumb: string; duration: number; width: number; height: number }> {
  await mkdir(MEDIA_DIR, { recursive: true })
  const file = `${id}.mp4`
  const thumb = `${id}.jpg`
  const out = path.join(MEDIA_DIR, file)
  try {
    ctx.stage('Preparant el vídeo per a la biblioteca')
    await runOk(
      'ffmpeg',
      [
        '-y', '-v', 'error', '-i', src,
        '-map', '0:v:0', '-map', '0:a:0?',
        '-vf', "scale='if(gt(iw,ih),-2,min(1080,iw))':'if(gt(iw,ih),min(1080,ih),-2)',fps=fps=30",
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        '-movflags', '+faststart', out,
      ],
      { timeoutMs: 60 * 60_000 },
    )
    const info = await probe(out)
    await extractFrame(out, Math.min(1.5, info.duration / 2), path.join(MEDIA_DIR, thumb), 480)
    return { file, thumb, duration: info.duration, width: info.width, height: info.height }
  } catch (err) {
    await rm(out, { force: true })
    throw err
  } finally {
    await rm(src, { force: true })
  }
}

export const clipExists = (c: Clip) => existsSync(path.join(MEDIA_DIR, c.file))
