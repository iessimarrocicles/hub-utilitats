import { mkdir, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { ExplainerInput, ExplainerProject, ExplainerScene } from '../../src/utilities/explainers/types.ts'
import type { SceneAudio } from '../../src/utilities/tutorials/types.ts'
import { buildExplainerTimeline, type ExplainerTimeline } from '../../video/explainer/timeline.ts'
import { SIZES } from '../../video/lib/timeline.ts'
import { askClaude } from '../claude.ts'
import { PORT } from '../config.ts'
import type { JobContext } from '../jobs.ts'
import { runOk } from '../lib/run.ts'
import { normalizeLoudness } from '../media.ts'
import { ensureBundle, renderBrowser } from '../tutorials/compose.ts'
import { findTemplate, slug } from '../tutorials/pipeline.ts'
import { synthesize } from '../tutorials/tts.ts'
import { DESIGN_SCHEMA, designPrompt, REDO_SCHEMA, redoPrompt, SCRIPT_SCHEMA, scriptPrompt, type DesignResult, type RedoResult, type ScriptResult } from './prompts.ts'
import { explainerDir, getExplainer, updateExplainer } from './store.ts'

export const explainerFileUrl = (id: string, file: string) => `http://127.0.0.1:${PORT}/files/explainers/${id}/${file.split(path.sep).join('/')}`

/** Rang de progrés: cada fase ocupa un tros de la barra. */
const sub = (ctx: JobContext, from: number, to: number) => (s: string, p?: number | null) => ctx.stage(s, p == null ? null : from + (to - from) * p)

/** 1. Del prompt al guió: escenes amb narració i idea visual. */
export async function writeScript(id: string, ctx: JobContext): Promise<void> {
  const p = await updateExplainer(id, (x) => {
    x.status = 'nou'
    x.lastError = undefined
  })
  ctx.stage('Claude Code està escrivint el guió')
  await mkdir(explainerDir(id), { recursive: true })
  const { output } = await askClaude<ScriptResult>({ prompt: scriptPrompt(p), schema: SCRIPT_SCHEMA, cwd: explainerDir(id), tools: [] })
  await updateExplainer(id, (x) => {
    x.title = output.title.trim()
    x.summary = output.summary.trim()
    x.scenes = output.scenes.map((s, i) => ({ id: `s${i + 1}`, narration: s.narration.trim(), visual: s.visual.trim(), status: 'pendent' }))
    x.audio = undefined
    x.final = undefined
    x.status = 'guio'
  })
}

/** Locució de totes les escenes; només es refan les que han canviat (memòria cau per text i veu). */
export async function makeVoice(id: string, ctx: JobContext, range: [number, number] = [0, 1]): Promise<SceneAudio[]> {
  const p = (await getExplainer(id))!
  const notices: string[] = []
  const audio = await synthesize(
    p.scenes.map((s) => ({ sceneId: s.id, text: s.narration })),
    p.settings.voice,
    path.join(explainerDir(id), 'audio'),
    { stage: sub(ctx, range[0], range[1]), notice: (n) => notices.push(n) },
  )
  await updateExplainer(id, (x) => {
    x.audio = audio
    x.notices = notices
  })
  return audio
}

/** Que cada escena tinga un disseny vàlid encara que Claude torne menys escenes de les esperades. */
function applyDesign(scenes: ExplainerScene[], design: DesignResult['scenes']): ExplainerScene[] {
  return scenes.map((s, i) => {
    const d = design[i]
    return d ? { ...s, layout: d.layout, content: d.content, status: 'pendent' } : s
  })
}

/** 2. Del guió aprovat a les escenes: disseny de cada una i veu, per a validar-les. */
export async function designScenes(id: string, ctx: JobContext): Promise<void> {
  const p = await updateExplainer(id, (x) => {
    x.lastError = undefined
  })
  if (p.scenes.length === 0) throw new Error('Encara no hi ha guió.')
  ctx.stage('Claude Code està dissenyant les escenes', 0.05)
  const { output } = await askClaude<DesignResult>({ prompt: designPrompt(p), schema: DESIGN_SCHEMA, cwd: explainerDir(id), tools: [] })
  const missing = p.scenes.length - output.scenes.length
  await updateExplainer(id, (x) => {
    x.scenes = applyDesign(x.scenes, output.scenes)
    x.final = undefined
  })
  await makeVoice(id, ctx, [0.4, 1])
  await updateExplainer(id, (x) => {
    x.status = 'escenes'
    if (missing > 0) x.notices = [...(x.notices ?? []), `Claude ha dissenyat ${output.scenes.length} de ${p.scenes.length} escenes. Refés les que falten amb «Demanar canvis».`]
  })
}

/** Refà una escena seguint una indicació, i en regenera la veu si ha canviat el text. */
export async function redoScene(id: string, sceneId: string, instruction: string, ctx: JobContext): Promise<void> {
  const p = (await getExplainer(id))!
  const index = p.scenes.findIndex((s) => s.id === sceneId)
  if (index < 0) throw new Error('No existeix aquesta escena.')
  ctx.stage('Claude Code està refent l’escena', 0.1)
  const { output } = await askClaude<RedoResult>({ prompt: redoPrompt(p, index, instruction), schema: REDO_SCHEMA, cwd: explainerDir(id), tools: [] })
  await updateExplainer(id, (x) => {
    const s = x.scenes[index]
    x.scenes[index] = { ...s, narration: output.narration.trim() || s.narration, visual: output.visual.trim() || s.visual, layout: output.layout, content: output.content, status: 'pendent' }
    x.final = undefined
  })
  await makeVoice(id, ctx, [0.5, 1])
}

export async function explainerInput(p: ExplainerProject): Promise<ExplainerInput> {
  return {
    title: p.title ?? p.name,
    summary: p.summary ?? '',
    scenes: p.scenes,
    audio: (p.audio ?? []).map((a) => ({ ...a, src: explainerFileUrl(p.id, `audio/${a.file}`) })),
    template: await findTemplate(p.settings.templateId),
    format: p.settings.format,
    intro: p.settings.intro,
    outro: p.settings.outro,
    captions: p.settings.captions,
  }
}

/** 3. El vídeo final: veu (si falta) → render amb Remotion → volum, subtítols i miniatura. */
export async function renderExplainer(id: string, ctx: JobContext): Promise<void> {
  let p = await updateExplainer(id, (x) => {
    x.status = 'generant'
    x.lastError = undefined
  })
  if (p.scenes.some((s) => !s.layout)) throw new Error('Encara hi ha escenes sense dissenyar.')
  await makeVoice(id, ctx, [0, 0.1])
  p = (await getExplainer(id))!
  const input = await explainerInput(p)
  const dir = explainerDir(id)
  const name = slug(p.title || p.name)

  const serveUrl = await ensureBundle((s) => ctx.stage(s, 0.1))
  const { selectComposition, renderMedia } = await import('@remotion/renderer')
  const common = { serveUrl, inputProps: input as unknown as Record<string, unknown>, ...renderBrowser(), logLevel: 'warn' as const }
  ctx.stage('Preparant el render', 0.12)
  const composition = await selectComposition({ ...common, id: 'Explainer' })
  const raw = path.join(dir, `${name}.render.mp4`)
  await renderMedia({
    ...common,
    composition,
    codec: 'h264',
    outputLocation: raw,
    scale: SIZES[input.format].scale,
    crf: 16,
    x264Preset: 'slow',
    audioCodec: 'aac',
    audioBitrate: '192k',
    pixelFormat: 'yuv420p',
    concurrency: Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2))),
    timeoutInMilliseconds: 120_000,
    onProgress: ({ progress, renderedFrames }) =>
      ctx.stage(`Renderitzant el vídeo (${renderedFrames} de ${composition.durationInFrames} fotogrames)`, 0.12 + progress * 0.8),
  })

  ctx.stage('Ajustant el volum a −16 LUFS', 0.94)
  const final = `${name}.mp4`
  await rename(raw, path.join(dir, final))
  const loud = await normalizeLoudness(dir, final, -16)

  ctx.stage('Afegint subtítols i miniatura', 0.98)
  const timeline = buildExplainerTimeline(input)
  await writeFile(path.join(dir, `${name}.srt`), subtitles(timeline, input, 'srt'), 'utf8')
  await writeFile(path.join(dir, `${name}.vtt`), subtitles(timeline, input, 'vtt'), 'utf8')
  const intro = timeline.segments.find((s) => s.kind === 'intro')
  const thumbAt = intro ? Math.min(intro.duration - 0.6, 2.4) : 1.8
  await runOk('ffmpeg', ['-y', '-v', 'error', '-ss', thumbAt.toFixed(2), '-i', final, '-frames:v', '1', '-q:v', '2', `${name}.jpg`], { cwd: dir })

  await updateExplainer(id, (x) => {
    x.status = 'final'
    x.final = { file: final, srt: `${name}.srt`, vtt: `${name}.vtt`, thumb: `${name}.jpg`, duration: timeline.duration, lufs: loud.lufs, updatedAt: new Date().toISOString() }
  })
}

// --- Subtítols ---------------------------------------------------------------------

const stamp = (s: number, sep: string) => {
  const ms = Math.max(0, Math.round(s * 1000))
  const pad = (n: number, l = 2) => String(n).padStart(l, '0')
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor((ms % 3_600_000) / 60_000))}:${pad(Math.floor((ms % 60_000) / 1000))}${sep}${pad(ms % 1000, 3)}`
}

/** Subtítols per frases curtes a partir dels temps de cada paraula. */
export function subtitles(timeline: ExplainerTimeline, input: Pick<ExplainerInput, 'audio'>, format: 'srt' | 'vtt', maxChars = 46): string {
  const cues: { start: number; end: number; text: string }[] = []
  for (const v of timeline.voices) {
    const audio = input.audio.find((a) => a.sceneId === v.sceneId)
    if (!audio) continue
    let cur: typeof audio.words = []
    const flush = () => {
      if (cur.length) cues.push({ start: v.at + cur[0].start, end: v.at + cur.at(-1)!.end + 0.15, text: cur.map((w) => w.w).join(' ') })
      cur = []
    }
    for (const w of audio.words) {
      const len = cur.reduce((n, x) => n + x.w.length + 1, 0)
      if (cur.length && (len + w.w.length > maxChars || /[.!?]$/.test(cur.at(-1)!.w))) flush()
      cur.push(w)
    }
    flush()
  }
  if (format === 'srt') return cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n')
  return `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`
}
