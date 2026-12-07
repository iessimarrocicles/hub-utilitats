import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import path from 'node:path'
import { OWN_LICENSES, type Clip, type ClipCandidate, type ClipsMeta, type StockSource } from '../../src/utilities/clips/types.ts'
import { CLIPS_DIR } from '../config.ts'
import { startJob } from '../jobs.ts'
import { setEnvVar } from '../lib/env.ts'
import { removeIfExists } from '../media.ts'
import { isSafeId, newId } from '../store.ts'
import { attributionFor, fetchForImport, searchSource, SOURCE_INFO, sourceKey } from './sources.ts'
import { addClip, download, listClips, MEDIA_DIR, prepareClip, removeClip, updateClip, usage } from './store.ts'

type Handler = (req: Request, res: Response) => Promise<unknown>
const wrap = (h: Handler) => (req: Request, res: Response, next: NextFunction) => h(req, res).catch(next)
const fail = (status: number, msg: string) => Object.assign(new Error(msg), { status })
const text = (v: unknown, n: number) => String(v ?? '').slice(0, n).trim()
const SOURCES: StockSource[] = ['pexels', 'pixabay']
const VIDEO_EXT = /\.(mov|mp4|m4v|webm|mkv|avi)$/i

function tagsFrom(v: unknown): string[] {
  const list = Array.isArray(v) ? v : String(v ?? '').split(',')
  return [...new Set(list.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 30).map((t) => t.slice(0, 40))
}

function clipId(req: Request): string {
  const id = String(req.params.id ?? '')
  if (!isSafeId(id)) throw fail(400, 'Identificador no vàlid.')
  return id
}

/** Importacions en marxa, per a no baixar dues vegades el mateix vídeo. */
const importing = new Map<string, string>()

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
        sources: {
          pexels: { ready: !!sourceKey('pexels'), name: SOURCE_INFO.pexels.name, keyUrl: SOURCE_INFO.pexels.keyUrl },
          pixabay: { ready: !!sourceKey('pixabay'), name: SOURCE_INFO.pixabay.name, keyUrl: SOURCE_INFO.pixabay.keyUrl },
        },
        count: clips.length,
        ...(await usage(clips)),
      }
      res.json(meta)
    }),
  )

  /** Desa la clau d'una font a .env. La clau no torna mai al navegador. */
  app.put(
    '/api/clips/keys/:source',
    wrap(async (req, res) => {
      const source = req.params.source as StockSource
      if (!SOURCES.includes(source)) throw fail(400, 'Font desconeguda.')
      const key = text((req.body as { key?: string }).key, 200)
      if (!/^[A-Za-z0-9-]{10,200}$/.test(key)) throw fail(400, 'Això no sembla una clau: només lletres, números i guions.')
      // Prova la clau abans de desar-la.
      const previous = process.env[SOURCE_INFO[source].envVar]
      process.env[SOURCE_INFO[source].envVar] = key
      try {
        await searchSource(source, 'nature', 1)
      } catch (err) {
        if (previous == null) delete process.env[SOURCE_INFO[source].envVar]
        else process.env[SOURCE_INFO[source].envVar] = previous
        throw fail(400, `${SOURCE_INFO[source].name}: ${(err as Error).message}`)
      }
      await setEnvVar(SOURCE_INFO[source].envVar, key)
      res.json({ ok: true })
    }),
  )

  app.get('/api/clips', wrap(async (_req, res) => res.json(await listClips())))

  /** Cerca a totes les fonts amb clau alhora. Si una falla, la resta continua. */
  app.get(
    '/api/clips/search',
    wrap(async (req, res) => {
      const q = text(req.query.q, 200)
      if (q.length < 2) throw fail(400, 'Escriu què busques.')
      const page = Math.min(50, Math.max(1, Number(req.query.page ?? 1) || 1))
      const wanted = SOURCES.filter((s) => (req.query.source ? req.query.source === s : true) && sourceKey(s))
      if (wanted.length === 0) throw fail(400, 'Cal la clau de Pexels o de Pixabay per a buscar.')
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
      if (!source || !SOURCES.includes(source) || !/^\d+$/.test(sourceId)) throw fail(400, 'Falta el vídeo a importar.')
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
          const src = await download(downloadUrl, id, ctx, [0.05, 0.6])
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
            attribution: attributionFor(source, c.author),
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
      await removeClip(clipId(req))
      res.json({ ok: true })
    }),
  )
}
