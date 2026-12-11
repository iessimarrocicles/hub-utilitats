import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import { rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { LAYOUTS } from '../../src/utilities/explainers/layouts.ts'
import type { ExplainerJobKind, ExplainerProject, ExplainerScene, ExplainerSettings } from '../../src/utilities/explainers/types.ts'
import { TTS_ENGINES, type VideoFormat } from '../../src/utilities/tutorials/types.ts'
import { EXPLAINERS_DIR, TMP_DIR } from '../config.ts'
import type { JobContext } from '../jobs.ts'
import { latestJob, runningJob, startJob } from '../jobs.ts'
import { newId } from '../store.ts'
import { friendlyError } from '../tutorials/browser.ts'
import { sceneClipFrom } from '../../src/utilities/explainers/clips.ts'
import { allClips, ensureTitanMedia } from '../clips/titan.ts'
import { designScenes, makeVoice, redoScene, renderExplainer, writeScript } from './pipeline.ts'
import { explainerDir, getExplainer, listExplainers, saveExplainer, updateExplainer } from './store.ts'

type Handler = (req: Request, res: Response) => Promise<unknown>
const wrap = (h: Handler) => (req: Request, res: Response, next: NextFunction) => h(req, res).catch(next)
const fail = (status: number, msg: string) => Object.assign(new Error(msg), { status })
const clip = (v: unknown, n: number) => String(v ?? '').slice(0, n)

async function project(req: Request): Promise<ExplainerProject> {
  const id = String(req.params.id ?? '')
  explainerDir(id) // valida l'id
  const p = await getExplainer(id)
  if (!p) throw fail(404, 'No existeix aquest vídeo.')
  return p
}

function settingsFrom(body: Partial<ExplainerSettings> | undefined, base?: ExplainerSettings): ExplainerSettings {
  const b = base ?? { templateId: 'minimal-clar', format: '1080p', voice: { engine: 'kokoro', voice: 'ef_dora', speed: 1 }, intro: true, outro: true, captions: true, useClips: true }
  const v = body?.voice
  return {
    templateId: body?.templateId ? clip(body.templateId, 80) : b.templateId,
    format: body?.format && (['1080p', '4k', 'vertical'] as VideoFormat[]).includes(body.format) ? body.format : b.format,
    voice: v
      ? {
          engine: TTS_ENGINES.includes(v.engine) ? v.engine : 'kokoro',
          voice: clip(v.voice || 'ef_dora', 120),
          speed: Math.min(1.25, Math.max(0.75, Number(v.speed ?? 1))),
        }
      : b.voice,
    intro: body?.intro ?? b.intro,
    outro: body?.outro ?? b.outro,
    captions: body?.captions ?? b.captions,
    useClips: body?.useClips ?? b.useClips ?? true,
  }
}

/**
 * Els clips de les escenes que arriben de la interfície es tornen a llegir de la biblioteca:
 * el fitxer i els crèdits no venen mai del navegador. El tros (inici i final) sí, dins del clip.
 */
async function withLibraryClips(scenes: ExplainerScene[], previous: ExplainerScene[]): Promise<ExplainerScene[]> {
  if (!scenes.some((s) => s.content?.clip)) return scenes
  const library = new Map((await allClips()).map((c) => [c.id, c]))
  const before = new Map(previous.map((s) => s.content?.clip).filter((c) => !!c).map((c) => [c!.id, c!]))
  return scenes.map((s) => {
    const wanted = s.content?.clip
    if (!wanted || !s.content) return s
    const lib = library.get(String(wanted.id))
    const base = lib ? sceneClipFrom(lib) : before.get(String(wanted.id))
    if (!base) {
      const { clip: _c, ...rest } = s.content
      return { ...s, content: rest }
    }
    const max = lib ? lib.duration : base.end
    const start = Math.min(Math.max(0, Number(wanted.start) || 0), Math.max(0, max - 0.5))
    const end = Math.min(max, Math.max(start + 0.5, Number(wanted.end) || max))
    return { ...s, content: { ...s.content, clip: { ...base, start, end } } }
  })
}

/** Escenes que arriben de la interfície: només els camps coneguts i amb disseny vàlid. */
function scenesFrom(list: unknown): ExplainerScene[] {
  if (!Array.isArray(list)) throw fail(400, 'Falten les escenes.')
  const layouts = new Set(LAYOUTS.map((l) => l.id))
  return list.slice(0, 60).map((raw, i) => {
    const s = raw as Partial<ExplainerScene>
    return {
      id: /^s\d+$/.test(String(s.id)) ? String(s.id) : `s${i + 1}`,
      narration: clip(s.narration, 1200).trim(),
      visual: clip(s.visual, 600).trim(),
      layout: s.layout && layouts.has(s.layout) ? s.layout : undefined,
      content: s.content && typeof s.content === 'object' ? s.content : undefined,
      status: s.status === 'aprovada' ? 'aprovada' : 'pendent',
    }
  })
}

/** Una sola tasca alhora per vídeo, amb errors llegibles. */
function startExplainerJob(res: Response, kind: ExplainerJobKind, id: string, work: (ctx: JobContext) => Promise<void>): void {
  if (runningJob(id)) throw fail(409, 'Aquest vídeo ja té una tasca en marxa.')
  const job = startJob(
    kind,
    id,
    async (ctx) => {
      try {
        await work(ctx)
      } catch (err) {
        throw new Error(friendlyError(err as Error))
      }
    },
    async (err) => {
      await updateExplainer(id, (p) => {
        p.lastError = err.message
        if (p.status === 'generant' || p.status === 'nou') p.status = p.scenes.some((s) => s.layout) ? 'escenes' : p.scenes.length ? 'guio' : 'error'
      }).catch(() => {})
    },
  )
  res.json(job)
}

export function registerExplainerRoutes(app: Express): void {
  app.use('/files/explainers', express.static(EXPLAINERS_DIR, { dotfiles: 'deny' }))

  app.get('/api/explainers', wrap(async (_req, res) => res.json(await listExplainers())))

  app.post(
    '/api/explainers',
    wrap(async (req, res) => {
      const body = req.body as { name?: string; prompt?: string; audience?: string; minutes?: number; settings?: Partial<ExplainerSettings> }
      const prompt = clip(body.prompt, 6000).trim()
      if (prompt.length < 10) throw fail(400, 'Explica de què ha de tractar el vídeo (almenys una frase).')
      const now = new Date().toISOString()
      const p: ExplainerProject = {
        id: newId(),
        name: clip(body.name, 120).trim() || prompt.slice(0, 60),
        prompt,
        audience: clip(body.audience, 600).trim(),
        minutes: Math.min(10, Math.max(0.5, Number(body.minutes ?? 2))),
        status: 'nou',
        createdAt: now,
        updatedAt: now,
        settings: settingsFrom(body.settings),
        scenes: [],
      }
      await saveExplainer(p)
      startExplainerJob(res, 'exp-script', p.id, (ctx) => writeScript(p.id, ctx))
    }),
  )

  app.get(
    '/api/explainers/:id',
    wrap(async (req, res) => {
      const p = await project(req)
      res.json({ project: p, job: runningJob(p.id) ?? latestJob(p.id) ?? null })
    }),
  )

  app.patch(
    '/api/explainers/:id',
    wrap(async (req, res) => {
      const p = await project(req)
      if (runningJob(p.id)) throw fail(409, 'Espera que acabe la tasca en marxa.')
      const body = req.body as Partial<Pick<ExplainerProject, 'name' | 'title' | 'summary' | 'prompt' | 'audience' | 'minutes'>> & {
        scenes?: unknown
        settings?: Partial<ExplainerSettings>
      }
      const scenes = body.scenes ? await withLibraryClips(scenesFrom(body.scenes), p.scenes) : undefined
      // Un clip de TITAN triat a l'editor es copia ara, perquè la previsualització el puga mostrar.
      if (scenes) await ensureTitanMedia(scenes.map((s) => s.content?.clip?.id ?? ''))
      res.json(
        await updateExplainer(p.id, (x) => {
          if (body.name != null) x.name = clip(body.name, 120)
          if (body.title != null) x.title = clip(body.title, 160)
          if (body.summary != null) x.summary = clip(body.summary, 400)
          if (body.prompt != null) x.prompt = clip(body.prompt, 6000)
          if (body.audience != null) x.audience = clip(body.audience, 600)
          if (body.minutes != null) x.minutes = Math.min(10, Math.max(0.5, Number(body.minutes)))
          if (scenes) {
            x.scenes = scenes
            x.final = undefined
          }
          if (body.settings) x.settings = settingsFrom(body.settings, x.settings)
        }),
      )
    }),
  )

  app.delete(
    '/api/explainers/:id',
    wrap(async (req, res) => {
      const p = await project(req)
      if (runningJob(p.id)) throw fail(409, 'Espera que acabe la tasca en marxa.')
      const dir = explainerDir(p.id)
      const trash = path.join(TMP_DIR, `esborrat-exp-${p.id}`)
      try {
        await rename(dir, trash)
        await rm(trash, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
      } catch {
        await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }).catch((err: Error) => {
          throw fail(409, `No s’ha pogut esborrar: algun programa té oberts fitxers del vídeo. (${err.message.split('\n')[0]})`)
        })
      }
      res.json({ ok: true })
    }),
  )

  /** Torna a escriure el guió (opcionalment amb un prompt nou). */
  app.post(
    '/api/explainers/:id/script',
    wrap(async (req, res) => {
      const p = await project(req)
      const body = req.body as { prompt?: string; audience?: string; minutes?: number }
      await updateExplainer(p.id, (x) => {
        if (body.prompt) x.prompt = clip(body.prompt, 6000)
        if (body.audience != null) x.audience = clip(body.audience, 600)
        if (body.minutes != null) x.minutes = Math.min(10, Math.max(0.5, Number(body.minutes)))
      })
      startExplainerJob(res, 'exp-script', p.id, (ctx) => writeScript(p.id, ctx))
    }),
  )

  /** Guió validat → disseny de totes les escenes i veu. */
  app.post(
    '/api/explainers/:id/scenes',
    wrap(async (req, res) => {
      const p = await project(req)
      if (p.scenes.length === 0) throw fail(400, 'Encara no hi ha guió.')
      startExplainerJob(res, 'exp-scenes', p.id, (ctx) => designScenes(p.id, ctx))
    }),
  )

  app.post(
    '/api/explainers/:id/scenes/:sceneId/redo',
    wrap(async (req, res) => {
      const p = await project(req)
      const sceneId = String(req.params.sceneId)
      if (!p.scenes.some((s) => s.id === sceneId)) throw fail(404, 'No existeix aquesta escena.')
      const instruction = clip((req.body as { instruction?: string }).instruction, 1000)
      startExplainerJob(res, 'exp-scene', p.id, (ctx) => redoScene(p.id, sceneId, instruction, ctx))
    }),
  )

  /** Torna a fer la veu de les escenes que han canviat (o de totes si ha canviat la veu). */
  app.post(
    '/api/explainers/:id/voice',
    wrap(async (req, res) => {
      const p = await project(req)
      startExplainerJob(res, 'exp-voice', p.id, async (ctx) => {
        await makeVoice(p.id, ctx)
      })
    }),
  )

  app.post(
    '/api/explainers/:id/render',
    wrap(async (req, res) => {
      const p = await project(req)
      if (p.scenes.length === 0 || p.scenes.some((s) => !s.layout)) throw fail(400, 'Primer cal generar les escenes.')
      startExplainerJob(res, 'exp-render', p.id, (ctx) => renderExplainer(p.id, ctx))
    }),
  )
}
