import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import path from 'node:path'
import { OWN_LICENSES, type Clip, type ClipCandidate, type ClipsMeta, type StockSource } from '../../src/utilities/clips/types.ts'
import { CLIPS_DIR } from '../config.ts'
import { runningJob, startJob } from '../jobs.ts'
import { allClips, isTitanId, prioritizeTitan, syncTitan, titanStatus } from './titan.ts'
import { setEnvVar } from '../lib/env.ts'
import { removeIfExists } from '../media.ts'
import { isSafeId, newId } from '../store.ts'
import { attributionFor, fetchForImport, needsKey, searchSource, SOURCE_INFO, sourceReady, USER_AGENT, validSourceId } from './sources.ts'
import { addClip, cutClip, detectScenes, download, downloadYouTube, listClips, MEDIA_DIR, prepareClip, removeClip, updateClip, usage } from './store.ts'
import { searchMany } from './semantic.ts'
import { applyTags, describeClip } from './tag.ts'

type Handler = (req: Request, res: Response) => Promise<unknown>
const wrap = (h: Handler) => (req: Request, res: Response, next: NextFunction) => h(req, res).catch(next)
const fail = (status: number, msg: string) => Object.assign(new Error(msg), { status })
const text = (v: unknown, n: number) => String(v ?? '').slice(0, n).trim()
const SOURCES: StockSource[] = ['pexels', 'pixabay', 'wikimedia', 'youtube']
const VIDEO_EXT = /\.(mov|mp4|m4v|webm|mkv|avi)$/i

function tagsFrom(v: unknown): string[] {
  const list = Array.isArray(v) ? v : String(v ?? '').split(',')
  return [...new Set(list.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 30).map((t) => t.slice(0, 40))
}

function clipId(req: Request): string {
  const id = String(req.params.id ?? '')
  if (isTitanId(id)) throw fail(400, 'Aquest clip és de la biblioteca de TITAN: es gestiona al servidor, i ací només es fa servir.')
  if (!isSafeId(id)) throw fail(400, 'Identificador no vàlid.')
  return id
}

/** Importacions en marxa, per a no baixar dues vegades el mateix vídeo. */
const importing = new Map<string, string>()
/** Clips amb una tasca en marxa (escenes, tall, etiquetes): una cada vegada. */
const busy = new Set<string>()
let taggingAll = false

async function getClip(id: string): Promise<Clip> {
  const clip = (await listClips()).find((c) => c.id === id)
  if (!clip) throw fail(404, 'No existeix aquest clip.')
  return clip
}

function claim(id: string): void {
  if (busy.has(id)) throw fail(409, 'Aquest clip ja té una tasca en marxa.')
  busy.add(id)
}

export function registerClipRoutes(app: Express): void {
  // La biblioteca pot estar en un altre disc (V:): els fitxers sempre passen per ací.
  app.use('/files/clips', express.static(MEDIA_DIR, { dotfiles: 'deny' }))
  const upload = multer({ dest: path.join(CLIPS_DIR, 'tmp'), limits: { fileSize: 4 * 1024 ** 3 } })

  app.get(
    '/api/clips/meta',
    wrap(async (_req, res) => {
      const clips = await listClips()
      const meta: ClipsMeta = {
        dir: CLIPS_DIR,
        sources: Object.fromEntries(
          SOURCES.map((s) => [s, { ready: sourceReady(s), name: SOURCE_INFO[s].name, needsKey: needsKey(s), keyUrl: SOURCE_INFO[s].keyUrl }]),
        ) as ClipsMeta['sources'],
        count: clips.length,
        ...(await usage(clips)),
        titan: await titanStatus(),
      }
      res.json(meta)
    }),
  )

  /** Torna a llegir el catàleg de TITAN i en copia les miniatures noves. */
  app.post(
    '/api/clips/titan/sync',
    wrap(async (_req, res) => {
      const running = runningJob(undefined, 'clip-titan')
      if (running) return res.json(running)
      res.json(
        startJob('clip-titan', undefined, async (ctx) => {
          const r = await syncTitan(ctx)
          ctx.stage(`${r.count} clips de TITAN (${r.previews} miniatures noves)`, 1)
        }),
      )
    }),
  )

  /** Desa la clau d'una font a .env. La clau no torna mai al navegador. */
  app.put(
    '/api/clips/keys/:source',
    wrap(async (req, res) => {
      const source = req.params.source as StockSource
      const envVar = SOURCES.includes(source) ? SOURCE_INFO[source].envVar : undefined
      if (!envVar) throw fail(400, 'Aquesta font no necessita clau.')
      const key = text((req.body as { key?: string }).key, 200)
      if (!/^[A-Za-z0-9_-]{10,200}$/.test(key)) throw fail(400, 'Això no sembla una clau: només lletres, números, guions i guions baixos.')
      // Prova la clau abans de desar-la.
      const previous = process.env[envVar]
      process.env[envVar] = key
      try {
        await searchSource(source, 'nature', 1)
      } catch (err) {
        if (previous == null) delete process.env[envVar]
        else process.env[envVar] = previous
        throw fail(400, `${SOURCE_INFO[source].name}: ${(err as Error).message}`)
      }
      await setEnvVar(envVar, key)
      res.json({ ok: true })
    }),
  )

  // La llista inclou els clips de TITAN perquè es puguen triar a les escenes.
  app.get('/api/clips', wrap(async (_req, res) => res.json(await allClips())))

  /** Cerca per significat dins de la biblioteca: torna ids i semblança, de més a menys. */
  app.get(
    '/api/clips/semantic',
    wrap(async (req, res) => {
      const q = text(req.query.q, 300)
      if (q.length < 2) throw fail(400, 'Escriu què busques.')
      const [results] = await searchMany([q], await allClips(), 120, 0.15)
      res.json(prioritizeTitan(results).slice(0, 60))
    }),
  )

  /** Cerca a totes les fonts amb clau alhora. Si una falla, la resta continua. */
  app.get(
    '/api/clips/search',
    wrap(async (req, res) => {
      const q = text(req.query.q, 200)
      if (q.length < 2) throw fail(400, 'Escriu què busques.')
      const page = Math.min(50, Math.max(1, Number(req.query.page ?? 1) || 1))
      const wanted = SOURCES.filter((s) => (req.query.source ? req.query.source === s : true) && sourceReady(s))
      if (wanted.length === 0) throw fail(400, 'Aquesta font necessita una clau.')
      const library = await listClips()
      const known = new Map(library.filter((c) => c.sourceId).map((c) => [`${c.source}:${c.sourceId}`, c.id]))
      const errors: Partial<Record<StockSource, string>> = {}
      const lists = await Promise.all(
        wanted.map((s) =>
          searchSource(s, q, page).catch((err: Error) => {
            errors[s] = err.message
            return [] as ClipCandidate[]
          }),
        ),
      )
      // Alterna les fonts perquè no quede una tota al final.
      const results: ClipCandidate[] = []
      for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
        for (const l of lists) if (l[i]) results.push({ ...l[i], inLibrary: known.get(`${l[i].source}:${l[i].sourceId}`) })
      }
      res.json({ results, errors })
    }),
  )

  app.post(
    '/api/clips/import',
    wrap(async (req, res) => {
      const body = req.body as { source?: StockSource; sourceId?: string }
      const source = body.source
      const sourceId = text(body.sourceId, 20)
      if (!source || !SOURCES.includes(source) || !validSourceId(source, sourceId)) throw fail(400, 'Falta el vídeo a importar.')
      const key = `${source}:${sourceId}`
      const existing = (await listClips()).find((c) => c.source === source && c.sourceId === sourceId)
      if (existing) throw fail(409, 'Aquest vídeo ja és a la biblioteca.')
      const running = importing.get(key)
      if (running) throw fail(409, 'Aquest vídeo ja s’està important.')
      const id = newId()
      importing.set(key, id)
      const job = startJob('clip-import', id, async (ctx) => {
        try {
          ctx.stage(`Demanant el vídeo a ${SOURCE_INFO[source].name}`, 0.02)
          const { candidate: c, downloadUrl } = await fetchForImport(source, sourceId)
          const src = downloadUrl
            ? await download(downloadUrl, id, ctx, [0.05, 0.6], { 'User-Agent': USER_AGENT })
            : await downloadYouTube(sourceId, id, ctx, [0.05, 0.6])
          const media = await prepareClip(src, id, ctx)
          await addClip({
            id,
            title: c.title,
            description: '',
            tags: c.tags,
            source,
            sourceId,
            sourceUrl: c.pageUrl,
            author: c.author,
            authorUrl: c.authorUrl,
            license: c.license,
            attribution: attributionFor(source, c.author, c.license),
            ...media,
            favorite: false,
            addedAt: new Date().toISOString(),
          })
        } finally {
          importing.delete(key)
        }
      })
      res.json(job)
    }),
  )

  /** Vídeos propis o amb llicència lliure que ja tens. */
  app.post(
    '/api/clips/upload',
    upload.single('file'),
    wrap(async (req, res) => {
      const f = req.file
      if (!f) throw fail(400, 'Falta el vídeo.')
      const original = Buffer.from(f.originalname, 'latin1').toString('utf8')
      if (!VIDEO_EXT.test(original)) {
        await removeIfExists(f.path)
        throw fail(400, 'El fitxer no és un vídeo (mov, mp4, m4v, webm, mkv o avi).')
      }
      const body = req.body as Record<string, string | undefined>
      const license = OWN_LICENSES.find((l) => l.id === body.license) ?? OWN_LICENSES[0]
      const author = text(body.author, 120)
      if (license.attributionRequired && !author) {
        await removeIfExists(f.path)
        throw fail(400, 'Aquesta llicència obliga a citar l’autor: escriu-ne el nom.')
      }
      const id = newId()
      const job = startJob('clip-import', id, async (ctx) => {
        const media = await prepareClip(f.path, id, ctx)
        const { id: _licenseId, ...lic } = license
        await addClip({
          id,
          title: text(body.title, 160) || original.replace(VIDEO_EXT, ''),
          description: text(body.description, 1000),
          tags: tagsFrom(body.tags),
          source: 'propi',
          sourceUrl: /^https?:\/\//.test(body.sourceUrl ?? '') ? text(body.sourceUrl, 500) : undefined,
          author: author || undefined,
          license: lic,
          attribution: author ? `Vídeo de ${author}${license.id === 'propi' ? '' : ` (${license.name})`}` : '',
          ...media,
          favorite: false,
          addedAt: new Date().toISOString(),
        })
      })
      res.json(job)
    }),
  )

  /** Busca els canvis de pla i en guarda les escenes (encara no en fa clips). */
  app.post(
    '/api/clips/:id/scenes',
    wrap(async (req, res) => {
      const id = clipId(req)
      const clip = await getClip(id)
      claim(id)
      const job = startJob('clip-scenes', id, async (ctx) => {
        try {
          const scenes = await detectScenes(clip, ctx)
          await updateClip(id, (c) => {
            c.scenes = scenes
          })
        } finally {
          busy.delete(id)
        }
      })
      res.json(job)
    }),
  )

  /** Fa un clip nou de cada escena triada. El clip original es queda. */
  app.post(
    '/api/clips/:id/split',
    wrap(async (req, res) => {
      const id = clipId(req)
      const parent = await getClip(id)
      const existing = new Set((await listClips()).map((c) => c.id))
      const wanted = new Set(((req.body as { scenes?: unknown }).scenes as unknown[] | undefined ?? []).map(Number))
      const picked = (parent.scenes ?? []).map((s, i) => ({ s, i })).filter(({ s, i }) => wanted.has(i) && !(s.clipId && existing.has(s.clipId)))
      if (picked.length === 0) throw fail(400, 'Tria almenys una escena.')
      claim(id)
      const job = startJob('clip-split', id, async (ctx) => {
        try {
          for (const [n, { s, i }] of picked.entries()) {
            ctx.stage(`Fent el clip de l’escena ${i + 1} (${n + 1} de ${picked.length})`, n / picked.length)
            const newIdValue = newId()
            const media = await cutClip(parent.file, s.start, s.end, newIdValue)
            const { scenes: _s, inPoint: _a, outPoint: _b, autoTagged: _t, ...rest } = parent
            await addClip({
              ...rest,
              id: newIdValue,
              title: `${parent.title} · escena ${i + 1}`,
              ...media,
              favorite: false,
              parentId: parent.id,
              addedAt: new Date().toISOString(),
            })
            await updateClip(id, (c) => {
              const scene = c.scenes?.[i]
              if (scene) scene.clipId = newIdValue
            })
          }
        } finally {
          busy.delete(id)
        }
      })
      res.json(job)
    }),
  )

  /** Claude mira el clip i n'escriu el títol, la descripció i les etiquetes. */
  app.post(
    '/api/clips/:id/tag',
    wrap(async (req, res) => {
      const id = clipId(req)
      const clip = await getClip(id)
      claim(id)
      const job = startJob('clip-tag', id, async (ctx) => {
        try {
          const result = await describeClip(clip, ctx)
          await updateClip(id, (c) => applyTags(c, result))
        } finally {
          busy.delete(id)
        }
      })
      res.json(job)
    }),
  )

  /** Etiqueta un darrere l'altre tots els clips que Claude encara no ha mirat. */
  app.post(
    '/api/clips/tag-pending',
    wrap(async (_req, res) => {
      if (taggingAll) throw fail(409, 'Ja s’estan etiquetant els clips.')
      const pending = (await listClips()).filter((c) => !c.autoTagged && !busy.has(c.id))
      if (pending.length === 0) throw fail(400, 'Tots els clips ja estan etiquetats.')
      taggingAll = true
      const job = startJob('clip-tag', undefined, async (ctx) => {
        const failed: string[] = []
        try {
          for (const [n, clip] of pending.entries()) {
            if (busy.has(clip.id)) continue
            busy.add(clip.id)
            try {
              const range: [number, number] = [n / pending.length, (n + 1) / pending.length]
              const result = await describeClip(clip, { ...ctx, stage: (t, p) => ctx.stage(`${n + 1} de ${pending.length}: ${t}`, p ?? range[0]) }, range)
              await updateClip(clip.id, (c) => applyTags(c, result))
            } catch {
              failed.push(clip.title)
            } finally {
              busy.delete(clip.id)
            }
          }
        } finally {
          taggingAll = false
        }
        if (failed.length) throw new Error(`No s’han pogut etiquetar ${failed.length} clips: ${failed.slice(0, 5).join(', ')}.`)
      })
      res.json(job)
    }),
  )

  app.patch(
    '/api/clips/:id',
    wrap(async (req, res) => {
      const id = clipId(req)
      const body = req.body as Partial<Pick<Clip, 'title' | 'description' | 'tags' | 'favorite' | 'inPoint' | 'outPoint'>>
      res.json(
        await updateClip(id, (c) => {
          if (body.title != null) c.title = text(body.title, 160) || c.title
          if (body.description != null) c.description = text(body.description, 1000)
          if (body.tags != null) c.tags = tagsFrom(body.tags)
          if (body.favorite != null) c.favorite = !!body.favorite
          if ('inPoint' in body || 'outPoint' in body) {
            const clamp = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? undefined : Math.min(c.duration, Math.max(0, Number(v))))
            const a = 'inPoint' in body ? clamp(body.inPoint) : c.inPoint
            const b = 'outPoint' in body ? clamp(body.outPoint) : c.outPoint
            if (a != null && b != null && b - a < 0.5) throw fail(400, 'El final ha d’anar almenys mig segon després de l’inici.')
            c.inPoint = a
            c.outPoint = b
          }
        }),
      )
    }),
  )

  app.delete(
    '/api/clips/:id',
    wrap(async (req, res) => {
      const id = clipId(req)
      if (busy.has(id)) throw fail(409, 'Aquest clip té una tasca en marxa: espera que acabe.')
      await removeClip(id)
      res.json({ ok: true })
    }),
  )
}
