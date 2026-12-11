import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Clip } from '../../src/utilities/clips/types.ts'
import { CLIPS_DIR } from '../config.ts'
import type { JobContext } from '../jobs.ts'
import { run, runOk } from '../lib/run.ts'
import { listClips, MEDIA_DIR } from './store.ts'

/**
 * Biblioteca de clips del servidor TITAN.
 * El catàleg (catalogo.sqlite) es llig per SSH i es guarda en local; les miniatures es copien
 * totes d'una vegada i cada vídeo només quan es fa servir en una escena.
 */
export const TITAN_SSH = process.env.HUB_TITAN_SSH ?? 'titan'
export const TITAN_CLIPS_DIR = process.env.HUB_TITAN_CLIPS_DIR ?? '/home/titan/biblioteca-clips'
export const TITAN_ENABLED = process.env.HUB_TITAN_CLIPS !== '0'
/** Quant puja la semblança d'un clip de TITAN en la cerca: així passa per davant dels altres. */
export const TITAN_BOOST = Number(process.env.HUB_TITAN_BOOST ?? 0.1)

const CATALOG = path.join(CLIPS_DIR, 'titan-catalog.json')
export const TITAN_MEDIA = path.join(MEDIA_DIR, 'titan')
const SSH_OPTS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15']

interface Catalog {
  syncedAt: string
  clips: Clip[]
}

/** Fila de la taula «clips» de catalogo.sqlite. */
export interface TitanRow {
  id: string
  ruta: string
  canal: string | null
  video_titulo: string | null
  subtema: string | null
  tags: string | null
  categoria: string | null
  duracion_s: number | null
  resolucion: string | null
  fuente_texto: string | null
  url_original: string | null
  descargado: string | null
  score_visual: number | null
}

export const titanId = (remoteId: string) => `titan-${remoteId}`
export const isTitanId = (id: string | undefined) => !!id?.startsWith('titan-')

/** Una fila del catàleg com a clip de la biblioteca del hub. */
export function clipFromRow(r: TitanRow): Clip {
  const [w, h] = (r.resolucion ?? '1920x1080').split('x').map(Number)
  const id = titanId(r.id)
  const tags = (r.tags ?? '')
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((t) => t.replace(/["']/g, '').trim())
    .filter(Boolean)
  const own = r.categoria === '00-propios'
  const title = (r.subtema || r.video_titulo || r.id).trim()
  const description = [r.video_titulo, r.canal, r.categoria?.replace(/^\d+-/, '').replace(/-/g, ' ')].filter(Boolean).join(' · ')
  return {
    id,
    title,
    description,
    tags,
    source: 'titan',
    sourceId: r.id,
    sourceUrl: r.url_original ?? undefined,
    author: own ? undefined : (r.canal ?? undefined),
    license: own ? { name: 'Propi', attributionRequired: false } : { name: 'Ús amb atribució', attributionRequired: true },
    attribution: own ? '' : (r.fuente_texto ?? (r.canal ? `Fuente: ${r.canal}` : '')),
    file: `titan/${id}.mp4`,
    thumb: `titan/${id}.jpg`,
    duration: Number(r.duracion_s ?? 0),
    width: w || 1920,
    height: h || 1080,
    favorite: own,
    addedAt: r.descargado ?? new Date(0).toISOString(),
    remotePath: r.ruta,
    category: r.categoria ?? undefined,
  }
}

async function readCatalog(): Promise<Catalog | null> {
  try {
    return JSON.parse(await readFile(CATALOG, 'utf8')) as Catalog
  } catch {
    return null
  }
}

export async function listTitanClips(): Promise<Clip[]> {
  if (!TITAN_ENABLED) return []
  return (await readCatalog())?.clips ?? []
}

export async function titanStatus(): Promise<{ enabled: boolean; host: string; dir: string; count: number; syncedAt: string | null }> {
  const c = await readCatalog()
  return { enabled: TITAN_ENABLED, host: TITAN_SSH, dir: TITAN_CLIPS_DIR, count: c?.clips.length ?? 0, syncedAt: c?.syncedAt ?? null }
}

/** Tots els clips on es pot buscar: els de la biblioteca local i els de TITAN. */
export async function allClips(): Promise<Clip[]> {
  return [...(await listClips()), ...(await listTitanClips())]
}

/** Llig el catàleg del servidor amb Python i el torna com a JSON. */
const DUMP = `
import json, sqlite3, sys
c = sqlite3.connect(sys.argv[1] + "/catalogo.sqlite")
c.row_factory = sqlite3.Row
cols = "id, ruta, canal, video_titulo, subtema, tags, categoria, duracion_s, resolucion, fuente_texto, url_original, descargado, score_visual"
print(json.dumps([dict(r) for r in c.execute("select " + cols + " from clips")]))
`

/** Executa una ordre a TITAN, sense contrasenya (clau SSH). */
export function titanRun(command: string, input?: string, timeoutMs = 5 * 60_000) {
  return runOk('ssh', [...SSH_OPTS, TITAN_SSH, command], { input, timeoutMs })
}

/** Copia les miniatures que falten amb un sol paquet tar: amb milers de fitxers, scp un a un seria molt lent. */
async function fetchPreviews(clips: Clip[], ctx: JobContext): Promise<number> {
  await mkdir(TITAN_MEDIA, { recursive: true })
  const missing = clips.filter((c) => c.remotePath && !existsSync(path.join(MEDIA_DIR, c.thumb)))
  if (missing.length === 0) return 0
  const staging = path.join(CLIPS_DIR, 'tmp', `titan-previews-${Date.now()}`)
  await mkdir(staging, { recursive: true })
  let copied = 0
  try {
    // En tandes: si una falla, no es perd tota la còpia.
    for (let i = 0; i < missing.length; i += PREVIEW_BATCH) {
      const batch = missing.slice(i, i + PREVIEW_BATCH)
      ctx.stage(`Copiant miniatures de TITAN (${Math.min(i + batch.length, missing.length)} de ${missing.length})`, 0.1 + 0.55 * (i / missing.length))
      await tarFromTitan(
        batch.map((c) => `${c.remotePath}/preview.jpg`),
        staging,
      )
      for (const c of batch) {
        const from = path.join(staging, `${c.id}.jpg`)
        if (existsSync(from)) {
          await rename(from, path.join(MEDIA_DIR, c.thumb))
          copied++
        }
      }
    }
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
  return copied
}

const PREVIEW_BATCH = 500

/**
 * Porta fitxers de TITAN amb ssh | tar. Al servidor, cada preview.jpg es reanomena amb l'id del
 * clip. El tar local s'executa dins de la carpeta de destinació: el tar de Git no entén els camins
 * de Windows amb barres invertides i es quedava penjat.
 */
function tarFromTitan(files: string[], dest: string): Promise<void> {
  const remote = `tar -cf - --ignore-failed-read --transform='s#^.*/\\([^/]*\\)/preview\\.jpg$#titan-\\1.jpg#' -P -T - 2>/dev/null`
  return new Promise<void>((resolve, reject) => {
    const ssh = spawn('ssh', [...SSH_OPTS, TITAN_SSH, remote], { windowsHide: true })
    const tar = spawn('tar', ['-xf', '-'], { cwd: dest, windowsHide: true })
    let err = ''
    let done = false
    const fail = (e: Error) => {
      if (done) return
      done = true
      ssh.kill()
      tar.kill()
      reject(e)
    }
    // Si un dels dos programes es tanca abans d'hora, l'escriptura falla (EPIPE): és un error de la tasca, no del servidor.
    for (const s of [ssh.stdin, tar.stdin]) s.on('error', () => {})
    ssh.stdout.pipe(tar.stdin)
    ssh.stderr.on('data', (d) => (err += d))
    tar.stderr.on('data', (d) => (err += d))
    ssh.on('error', (e) => fail(new Error(`No s’ha pogut executar ssh: ${e.message}`)))
    tar.on('error', (e) => fail(new Error(`No s’ha pogut executar tar: ${e.message}`)))
    tar.on('close', (code) => {
      if (done) return
      if (code === 0) {
        done = true
        resolve()
      } else fail(new Error(`No s’han pogut copiar les miniatures de TITAN. ${err.trim().slice(-300)}`))
    })
    ssh.stdin.end(files.join('\n'), 'utf8')
  })
}

/**
 * Actualitza el catàleg local de TITAN: clips nous i esborrats, miniatures, i vectors per a la
 * cerca per significat (només dels clips nous).
 */
export async function syncTitan(ctx: JobContext): Promise<{ count: number; previews: number }> {
  if (!TITAN_ENABLED) throw new Error('La biblioteca de TITAN està desactivada (HUB_TITAN_CLIPS=0).')
  ctx.stage('Llegint el catàleg de TITAN', 0.05)
  const r = await titanRun(`python3 - ${JSON.stringify(TITAN_CLIPS_DIR)}`, DUMP).catch((err: Error) => {
    if (/Permission denied|publickey/.test(err.message)) throw new Error('TITAN no accepta la clau SSH. Comprova que la clau pública és a ~/.ssh/authorized_keys del servidor.')
    if (/Could not resolve|timed out|No route/.test(err.message)) throw new Error(`No es pot connectar amb TITAN (${TITAN_SSH}). Comprova la xarxa.`)
    throw err
  })
  const rows = JSON.parse(r.stdout) as TitanRow[]
  const clips = rows.filter((x) => x.id && x.ruta).map(clipFromRow)
  await mkdir(CLIPS_DIR, { recursive: true })
  const tmp = `${CATALOG}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify({ syncedAt: new Date().toISOString(), clips } satisfies Catalog), 'utf8')
  await rename(tmp, CATALOG)

  const previews = await fetchPreviews(clips, ctx)
  ctx.stage('Preparant la cerca per significat (la primera vegada tarda uns minuts)', 0.7)
  const { clipVectors } = await import('./semantic.ts')
  await clipVectors(await allClips())
  return { count: clips.length, previews }
}

/** Copia de TITAN els vídeos dels clips que encara no són en aquest ordinador. */
export async function ensureTitanMedia(ids: string[], onStage?: (s: string) => void): Promise<void> {
  const wanted = [...new Set(ids.filter(isTitanId))]
  if (wanted.length === 0) return
  const byId = new Map((await listTitanClips()).map((c) => [c.id, c]))
  await mkdir(TITAN_MEDIA, { recursive: true })
  const missing = wanted.map((id) => byId.get(id)).filter((c): c is Clip => !!c && !existsSync(path.join(MEDIA_DIR, c.file)))
  for (const [i, c] of missing.entries()) {
    onStage?.(`Copiant de TITAN el clip ${i + 1} de ${missing.length}`)
    const dest = path.join(MEDIA_DIR, c.file)
    const part = `${dest}.part`
    const r = await run('scp', [...SSH_OPTS, '-q', `${TITAN_SSH}:${c.remotePath}/clip.mp4`, part], { timeoutMs: 10 * 60_000 })
    if (r.code !== 0 || !existsSync(part)) {
      await rm(part, { force: true })
      throw new Error(`No s’ha pogut copiar de TITAN el clip «${c.title}». ${(r.stderr || '').trim().slice(-200)}`)
    }
    await rename(part, dest)
  }
}

/**
 * Prioritat de TITAN en una llista de resultats: puja la semblança dels seus clips
 * i torna a ordenar.
 */
export function prioritizeTitan<T extends { id: string; score: number }>(ranked: T[], boost = TITAN_BOOST): T[] {
  return ranked.map((r) => (isTitanId(r.id) ? { ...r, score: Math.round((r.score + boost) * 1000) / 1000 } : r)).sort((a, b) => b.score - a.score)
}
