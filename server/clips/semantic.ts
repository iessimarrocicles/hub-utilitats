import { createHash } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Clip } from '../../src/utilities/clips/types.ts'
import { CLIPS_DIR, MODELS_DIR, ROOT, TTS_PYTHON } from '../config.ts'
import { runOk } from '../lib/run.ts'

/**
 * Cerca per significat: cada clip té un vector fet amb el títol, la descripció i les
 * etiquetes, i les cerques es comparen amb aquests vectors. El model és multilingüe:
 * «alumnes treballant en grup» troba «students working together».
 */

const PY_EMBED = path.join(ROOT, 'server', 'clips', 'py', 'embed.py')
const STORE = path.join(CLIPS_DIR, 'embeddings.json')
const CACHE = path.join(MODELS_DIR, 'fastembed')

interface Stored {
  model: string
  items: Record<string, { hash: string; vector: number[] }>
}

/** El text que representa un clip per a la cerca. */
export function clipText(c: Pick<Clip, 'title' | 'description' | 'tags'>): string {
  return [c.title, c.description, c.tags.join(', ')]
    .map((s) => s.trim().replace(/[.\s]+$/, ''))
    .filter(Boolean)
    .join('. ')
}

const hashOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16)

/** Producte escalar: els vectors ja venen normalitzats, així que és la semblança del cosinus. */
export function similarity(a: number[], b: number[]): number {
  let s = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i]
  return s
}

export interface Ranked {
  id: string
  score: number
}

/** Ordena els vectors per semblança amb la consulta i en torna els millors. */
export function rank(query: number[], vectors: Map<string, number[]>, limit = 20, min = 0): Ranked[] {
  return [...vectors]
    .map(([id, v]) => ({ id, score: Math.round(similarity(query, v) * 1000) / 1000 }))
    .filter((r) => r.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

export async function embed(texts: string[]): Promise<{ model: string; vectors: number[][] }> {
  if (texts.length === 0) return { model: '', vectors: [] }
  let r
  try {
    r = await runOk(TTS_PYTHON, ['-X', 'utf8', PY_EMBED, CACHE], { input: JSON.stringify({ texts }), timeoutMs: 15 * 60_000 })
  } catch (err) {
    const msg = (err as Error).message
    if (/No module named 'fastembed'/.test(msg)) throw new Error('Falta fastembed per a la cerca per significat: instal·la’l amb «.venv\\Scripts\\pip install fastembed».')
    throw err
  }
  return JSON.parse(r.stdout) as { model: string; vectors: number[][] }
}

async function load(): Promise<Stored | null> {
  try {
    return JSON.parse(await readFile(STORE, 'utf8')) as Stored
  } catch {
    return null
  }
}

/** Les actualitzacions dels vectors van en fila. */
let queue: Promise<unknown> = Promise.resolve()

/**
 * Vectors de tots els clips. Només es calculen els dels clips nous o canviats; els dels
 * clips esborrats es descarten.
 */
export function clipVectors(clips: Clip[]): Promise<Map<string, number[]>> {
  const next = queue.then(async () => {
    const stored = (await load()) ?? { model: '', items: {} }
    const items: Stored['items'] = {}
    const todo: { id: string; hash: string; text: string }[] = []
    for (const c of clips) {
      const text = clipText(c)
      const hash = hashOf(text)
      const old = stored.items[c.id]
      if (old && old.hash === hash) items[c.id] = old
      else todo.push({ id: c.id, hash, text })
    }
    let model = stored.model
    if (todo.length) {
      const out = await embed(todo.map((t) => t.text))
      // Si ha canviat de model, els vectors vells no serveixen: es refan tots.
      if (stored.model && out.model !== stored.model) {
        const all = clips.map((c) => ({ id: c.id, text: clipText(c) }))
        const again = await embed(all.map((t) => t.text))
        for (const k of Object.keys(items)) delete items[k]
        all.forEach((t, i) => (items[t.id] = { hash: hashOf(t.text), vector: again.vectors[i] }))
      } else {
        todo.forEach((t, i) => (items[t.id] = { hash: t.hash, vector: out.vectors[i] }))
      }
      model = out.model
    }
    const changed = todo.length > 0 || Object.keys(stored.items).length !== Object.keys(items).length
    if (changed) {
      const tmp = `${STORE}.${process.pid}.tmp`
      await writeFile(tmp, JSON.stringify({ model, items }), 'utf8')
      await rename(tmp, STORE)
    }
    return new Map(Object.entries(items).map(([id, v]) => [id, v.vector]))
  })
  queue = next.catch(() => undefined)
  return next
}

/** Per a cada consulta, els clips més semblants. Una sola crida al model per a totes. */
export async function searchMany(queries: string[], clips: Clip[], limit = 8, min = 0.2): Promise<Ranked[][]> {
  if (clips.length === 0 || queries.length === 0) return queries.map(() => [])
  const vectors = await clipVectors(clips)
  const { vectors: q } = await embed(queries)
  return q.map((v) => rank(v, vectors, limit, min))
}
