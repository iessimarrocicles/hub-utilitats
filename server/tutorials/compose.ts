import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import type { CompositionInput, CoverStillInput } from '../../src/utilities/tutorials/types.ts'
import { COVER_STILL_SECONDS } from '../../video/lib/cover.ts'
import { buildTimeline, SIZES, toFrames, type Timeline } from '../../video/lib/timeline.ts'
import { BROWSER_PATH, ROOT, WORKSPACE } from '../config.ts'
import { runOk } from '../lib/run.ts'
import { normalizeLoudness } from '../media.ts'
import { renderOnTitan, TITAN_RENDER, titanReachable } from '../render/titan.ts'

const ENTRY = path.join(ROOT, 'video', 'Root.tsx')
const BUNDLE_DIR = path.join(WORKSPACE, 'remotion-bundle')
const SOURCE_DIRS = [path.join(ROOT, 'video'), path.join(ROOT, 'src', 'utilities', 'tutorials'), path.join(ROOT, 'src', 'utilities', 'explainers')]

/** Empremta dels fitxers de la composició: només es torna a empaquetar si han canviat. */
async function sourcesHash(): Promise<string> {
  const h = createHash('sha1')
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) await walk(p)
      else if (/\.(tsx?|css)$/.test(e.name) && !e.name.includes('.test.')) h.update(p + (await stat(p)).mtimeMs)
    }
  }
  for (const d of SOURCE_DIRS) await walk(d)
  return h.digest('hex').slice(0, 12)
}

let bundling: Promise<string> | null = null

export async function ensureBundle(stage?: (s: string) => void): Promise<string> {
  const hash = await sourcesHash()
  const dir = path.join(BUNDLE_DIR, hash)
  if (existsSync(path.join(dir, 'index.html'))) return dir
  bundling ??= (async () => {
    stage?.('Preparant la composició (només la primera vegada)')
    const { bundle } = await import('@remotion/bundler')
    await rm(BUNDLE_DIR, { recursive: true, force: true })
    return bundle({ entryPoint: ENTRY, outDir: dir })
  })().finally(() => {
    bundling = null
  })
  return bundling
}

/**
 * Navegador per al render. El «headless shell» de Playwright fa les captures de fotograma
 * fins a 5 vegades més ràpid que el Chromium complet; si no hi és, s'usa el complet.
 */
export function renderBrowser(): { browserExecutable: string; chromeMode: 'headless-shell' | 'chrome-for-testing' } {
  if (BROWSER_PATH) return { browserExecutable: BROWSER_PATH, chromeMode: 'chrome-for-testing' }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'ms-playwright')
  try {
    const dirs = readdirSync(root).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()
    for (const d of dirs) {
      for (const exe of ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell']) {
        const full = path.join(root, d, exe)
        if (existsSync(full)) return { browserExecutable: full, chromeMode: 'headless-shell' }
      }
    }
  } catch {
    /* sense carpeta de navegadors */
  }
  return { browserExecutable: chromium.executablePath(), chromeMode: 'chrome-for-testing' }
}

export interface CompositionRender {
  id: 'Tutorial' | 'Explainer'
  inputProps: Record<string, unknown>
  output: string
  scale: number
  stage: (s: string, p?: number | null) => void
  /** Tram de la barra de progrés que ocupa el render: [inici, amplada]. */
  span: [number, number]
}

/**
 * Renderitza una composició. Si TITAN respon per SSH (i no s'ha desactivat amb HUB_TITAN_RENDER=0),
 * es fa allà; si no hi és o falla, en local com sempre.
 */
export async function renderComposition(r: CompositionRender): Promise<{ where: 'titan' | 'local'; titanError?: string }> {
  const serveUrl = await ensureBundle((s) => r.stage(s, r.span[0]))
  const options = { scale: r.scale, crf: 16, x264Preset: 'slow', audioCodec: 'aac', audioBitrate: '192k', pixelFormat: 'yuv420p' } as const
  const frames = (where: string) => (rendered: number, total: number, progress: number) =>
    r.stage(`Renderitzant el vídeo${where} (${rendered} de ${total} fotogrames)`, r.span[0] + progress * r.span[1])

  let titanError: string | undefined
  if (TITAN_RENDER && (await titanReachable())) {
    try {
      await renderOnTitan({
        bundleDir: serveUrl,
        composition: r.id,
        inputProps: r.inputProps,
        options,
        output: r.output,
        stage: (s) => r.stage(s, r.span[0]),
        onFrames: frames(' a TITAN'),
      })
      return { where: 'titan' }
    } catch (err) {
      titanError = (err as Error).message.split('\n')[0]
      console.warn(`[render] TITAN ha fallat, es fa en local: ${(err as Error).message}`)
      r.stage(`TITAN no ha pogut renderitzar; es fa en aquest ordinador (${titanError})`, r.span[0])
    }
  }

  const { selectComposition, renderMedia } = await import('@remotion/renderer')
  const common = { serveUrl, inputProps: r.inputProps, ...renderBrowser(), logLevel: 'warn' as const }
  r.stage('Preparant el render', r.span[0])
  const composition = await selectComposition({ ...common, id: r.id })
  const onFrames = frames('')
  await renderMedia({
    ...common,
    ...options,
    composition,
    codec: 'h264',
    outputLocation: r.output,
    concurrency: Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2))),
    timeoutInMilliseconds: 120_000,
    onProgress: ({ progress, renderedFrames }) => onFrames(renderedFrames, composition.durationInFrames, progress),
  })
  return { where: 'local', titanError }
}

/**
 * Miniatura com a imatge fixa, amb la mateixa peça que obri el vídeo.
 * Sempre a 1920×1080 (o 1080×1920 en vertical): és la mida que demanen les plataformes.
 */
export async function renderCoverStill(
  data: CoverStillInput,
  output: string,
  stage?: (s: string) => void,
): Promise<void> {
  const serveUrl = await ensureBundle(stage)
  const { selectComposition, renderStill } = await import('@remotion/renderer')
  const inputProps = data as unknown as Record<string, unknown>
  const common = { serveUrl, inputProps, ...renderBrowser(), logLevel: 'warn' as const }
  const composition = await selectComposition({ ...common, id: 'Cover' })
  await renderStill({
    ...common,
    composition,
    output,
    frame: Math.min(composition.durationInFrames - 1, toFrames(COVER_STILL_SECONDS)),
    imageFormat: 'jpeg',
    jpegQuality: 92,
    scale: 1,
    timeoutInMilliseconds: 120_000,
  })
}

export interface RenderResult {
  file: string
  duration: number
  lufs: number | null
}

export async function renderTutorial(
  input: CompositionInput,
  outDir: string,
  name: string,
  opts: { stage: (s: string, p?: number | null) => void },
): Promise<RenderResult & { timeline: Timeline; coverError?: string }> {
  const raw = path.join(outDir, `${name}.render.mp4`)
  await renderComposition({
    id: 'Tutorial',
    inputProps: input as unknown as Record<string, unknown>,
    output: raw,
    scale: SIZES[input.format].scale,
    stage: opts.stage,
    span: [0.05, 0.85],
  })

  opts.stage('Ajustant el volum a −16 LUFS', 0.92)
  const timeline = buildTimeline(input)
  const final = `${name}.mp4`
  await rename(raw, path.join(outDir, final))
  const loud = await normalizeLoudness(outDir, final, -16)

  opts.stage('Afegint capítols, subtítols i miniatura', 0.97)
  await addChapters(outDir, final, timeline, input.storyboard.title)
  await writeFile(path.join(outDir, `${name}.srt`), toSrt(timeline, input), 'utf8')
  await writeFile(path.join(outDir, `${name}.vtt`), toVtt(timeline, input), 'utf8')
  // Miniatura amb la plantilla; si falla, un fotograma de la primera captura.
  let coverError: string | undefined
  if (input.cover) {
    try {
      await renderCoverStill(
        { cover: { ...input.cover, seconds: timeline.duration }, format: input.format, seconds: timeline.duration },
        path.join(outDir, `${name}.jpg`),
      )
    } catch (err) {
      coverError = (err as Error).message.split('\n')[0]
    }
  }
  if (!input.cover || coverError) {
    const firstCapture = timeline.segments.find((s) => s.kind === 'capture')
    const thumbAt = firstCapture ? firstCapture.from + Math.min(4, firstCapture.duration / 2) : 1
    await runOk('ffmpeg', ['-y', '-v', 'error', '-ss', thumbAt.toFixed(2), '-i', final, '-frames:v', '1', '-q:v', '2', `${name}.jpg`], { cwd: outDir })
  }
  return { file: final, duration: timeline.duration, lufs: loud.lufs, timeline, coverError }
}

async function addChapters(dir: string, file: string, timeline: Timeline, title: string): Promise<void> {
  if (timeline.chapters.length === 0) return
  const esc = (s: string) => s.replace(/([=;#\\\n])/g, '\\$1')
  const lines = [';FFMETADATA1', `title=${esc(title)}`]
  for (const c of timeline.chapters) {
    lines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(c.from * 1000)}`, `END=${Math.round(c.to * 1000)}`, `title=${esc(c.title)}`)
  }
  await writeFile(path.join(dir, 'chapters.txt'), lines.join('\n'), 'utf8')
  const tmp = `${file}.chap.mp4`
  await runOk('ffmpeg', ['-y', '-v', 'error', '-i', file, '-i', 'chapters.txt', '-map_metadata', '1', '-map_chapters', '1', '-c', 'copy', '-movflags', '+faststart', tmp], { cwd: dir })
  await rm(path.join(dir, file))
  await rename(path.join(dir, tmp), path.join(dir, file))
  await rm(path.join(dir, 'chapters.txt'))
}

interface Cue {
  start: number
  end: number
  text: string
}

/** Subtítols per frases curtes, amb els temps de cada paraula. */
export function cues(timeline: Timeline, input: Pick<CompositionInput, 'audio'>, maxChars = 46): Cue[] {
  const out: Cue[] = []
  for (const v of timeline.voices) {
    const audio = input.audio.find((a) => a.sceneId === v.sceneId)
    if (!audio) continue
    let cur: typeof audio.words = []
    const flush = () => {
      if (cur.length) out.push({ start: v.at + cur[0].start, end: v.at + cur.at(-1)!.end + 0.15, text: cur.map((w) => w.w).join(' ') })
      cur = []
    }
    for (const w of audio.words) {
      const len = cur.reduce((n, x) => n + x.w.length + 1, 0)
      if (cur.length && (len + w.w.length > maxChars || /[.!?]$/.test(cur.at(-1)!.w))) flush()
      cur.push(w)
    }
    flush()
  }
  return out
}

const stamp = (s: number, sep: string) => {
  const ms = Math.max(0, Math.round(s * 1000))
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const sec = Math.floor((ms % 60_000) / 1000)
  const pad = (n: number, l = 2) => String(n).padStart(l, '0')
  return `${pad(h)}:${pad(m)}:${pad(sec)}${sep}${pad(ms % 1000, 3)}`
}

export function toSrt(timeline: Timeline, input: Pick<CompositionInput, 'audio'>): string {
  return cues(timeline, input)
    .map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`)
    .join('\n')
}

export function toVtt(timeline: Timeline, input: Pick<CompositionInput, 'audio'>): string {
  return `WEBVTT\n\n${cues(timeline, input)
    .map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`)
    .join('\n')}`
}

export async function readJsonFile<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T
}
