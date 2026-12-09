import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Clip, ClipScene } from '../../src/utilities/clips/types.ts'
import { CLIPS_DIR } from '../config.ts'
import type { JobContext } from '../jobs.ts'
import { run, runOk } from '../lib/run.ts'
import { extractFrame, probe } from '../media.ts'
import { parseShowinfoCuts, scenesFromCuts } from './scenes.ts'

export const MEDIA_DIR = path.join(CLIPS_DIR, 'media')
export const TMP = path.join(CLIPS_DIR, 'tmp')
/** yt-dlp: per a baixar els vídeos Creative Commons de YouTube. */
const YTDLP = process.env.HUB_YTDLP ?? 'yt-dlp'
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
    for (const f of clipFiles(clip)) await rm(path.join(MEDIA_DIR, f), { force: true })
  })
}

/** Tots els fitxers d'un clip: el vídeo, la miniatura i les miniatures de les escenes. */
const clipFiles = (c: Clip) => [c.file, c.thumb, ...(c.scenes ?? []).map((s) => s.thumb)]

/** Espai que ocupa la biblioteca i espai lliure al disc on és. */
export async function usage(clips: Clip[]): Promise<{ bytes: number; freeBytes: number | null }> {
  let bytes = 0
  for (const c of clips) {
    for (const f of clipFiles(c)) {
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
  // Si la font diu «massa peticions» (429) o està ocupada (503), s'espera i es torna a provar.
  let res = await fetch(url, { headers, signal: AbortSignal.timeout(15 * 60_000) })
  for (const wait of [3, 8, 20]) {
    if (res.status !== 429 && res.status !== 503) break
    ctx.stage(`La font està ocupada; es torna a provar d’ací a ${wait} s`, range[0])
    await new Promise((r) => setTimeout(r, wait * 1000))
    res = await fetch(url, { headers, signal: AbortSignal.timeout(15 * 60_000) })
  }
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
 * Baixa un vídeo de YouTube amb yt-dlp, com a màxim a 1080p. L'adreça es fa ací a partir
 * de l'id validat: no ve mai del navegador.
 */
export async function downloadYouTube(videoId: string, id: string, ctx: JobContext, range: [number, number]): Promise<string> {
  await mkdir(TMP, { recursive: true })
  const prefix = `${id}.yt`
  const args = [
    '--no-playlist', '--newline', '--no-mtime',
    '-f', 'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b',
    '--merge-output-format', 'mp4',
    '--max-filesize', '2G',
    '-o', path.join(TMP, `${prefix}.%(ext)s`),
    `https://www.youtube.com/watch?v=${videoId}`,
  ]
  let r
  try {
    r = await run(YTDLP, args, {
      timeoutMs: 60 * 60_000,
      onStdout: (chunk) => {
        const all = [...chunk.matchAll(/\[download\]\s+([\d.]+)%/g)]
        const last = all.at(-1)
        if (last) {
          const p = Number(last[1]) / 100
          ctx.stage(`Descarregant de YouTube (${Math.round(p * 100)} %)`, range[0] + (range[1] - range[0]) * p)
        }
      },
    })
  } catch {
    throw new Error('No trobe yt-dlp. Instal·la’l amb «pip install yt-dlp» i torna-ho a provar.')
  }
  const files = (await readdir(TMP)).filter((f) => f.startsWith(`${prefix}.`) && !/\.(part|ytdl)$/.test(f) && !/\.f\d+\./.test(f))
  if (r.code !== 0 || files.length === 0) {
    for (const f of (await readdir(TMP)).filter((f) => f.startsWith(prefix))) await rm(path.join(TMP, f), { force: true })
    const msg = (r.stderr || r.stdout).split(/\r?\n/).filter((l) => /ERROR/.test(l)).at(-1) ?? ''
    if (/sign in|bot/i.test(msg)) throw new Error('YouTube ha demanat iniciar sessió per a aquest vídeo i no s’ha pogut baixar. Prova’n un altre.')
    throw new Error(`yt-dlp no ha pogut baixar el vídeo.${msg ? `\n${msg.replace(/^ERROR:\s*/, '')}` : ''}`)
  }
  return path.join(TMP, files[0])
}

/** Busca els canvis de pla del tros bo del clip i en fa les miniatures. */
export async function detectScenes(clip: Clip, ctx: JobContext): Promise<ClipScene[]> {
  const src = path.join(MEDIA_DIR, clip.file)
  const from = clip.inPoint ?? 0
  const to = clip.outPoint ?? clip.duration
  ctx.stage('Buscant els canvis de pla', 0.05)
  // A 320 píxels va molt més ràpid i els canvis de pla es veuen igual.
  const r = await run(
    'ffmpeg',
    ['-hide_banner', '-ss', String(from), '-to', String(to), '-i', src, '-an', '-vf', "scale=320:-2,select='gt(scene,0.3)',showinfo", '-f', 'null', '-'],
    { timeoutMs: 60 * 60_000 },
  )
  if (r.code !== 0) throw new Error('ffmpeg no ha pogut analitzar el vídeo.')
  const spans = scenesFromCuts(parseShowinfoCuts(r.stderr), to - from, { minLength: 2, max: 60 }).map((s) => ({
    start: Math.round((s.start + from) * 100) / 100,
    end: Math.round((s.end + from) * 100) / 100,
  }))
  // Les miniatures velles fora abans de fer-ne de noves.
  for (const s of clip.scenes ?? []) await rm(path.join(MEDIA_DIR, s.thumb), { force: true })
  const scenes: ClipScene[] = []
  for (const [i, s] of spans.entries()) {
    ctx.stage(`Fent les miniatures (${i + 1} de ${spans.length})`, 0.5 + 0.5 * (i / spans.length))
    const thumb = `${clip.id}-s${i + 1}.jpg`
    await extractFrame(src, (s.start + s.end) / 2, path.join(MEDIA_DIR, thumb), 320)
    scenes.push({ ...s, thumb })
  }
  return scenes
}

/** Retalla un tros d'un clip en un fitxer nou, ja preparat (H.264, 30 fps). */
export async function cutClip(src: string, start: number, end: number, id: string): Promise<{ file: string; thumb: string; duration: number; width: number; height: number }> {
  const file = `${id}.mp4`
  const thumb = `${id}.jpg`
  const out = path.join(MEDIA_DIR, file)
  try {
    await runOk(
      'ffmpeg',
      [
        '-y', '-v', 'error', '-ss', start.toFixed(2), '-i', path.join(MEDIA_DIR, src), '-t', (end - start).toFixed(2),
        '-map', '0:v:0', '-map', '0:a:0?',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out,
      ],
      { timeoutMs: 30 * 60_000 },
    )
    const info = await probe(out)
    await extractFrame(out, Math.min(1, info.duration / 2), path.join(MEDIA_DIR, thumb), 480)
    return { file, thumb, duration: info.duration, width: info.width, height: info.height }
  } catch (err) {
    await rm(out, { force: true })
    throw err
  }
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
