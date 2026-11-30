import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ExplainerProject } from '../../src/utilities/explainers/types.ts'
import { EXPLAINERS_DIR } from '../config.ts'
import { isSafeId } from '../store.ts'

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Escriu primer en un fitxer temporal perquè un tall no deixe el JSON a mitges. */
async function writeJson(file: string, data: unknown): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
  await rename(tmp, file)
}

export function explainerDir(id: string): string {
  if (!isSafeId(id)) throw new Error('Identificador no vàlid.')
  return path.join(EXPLAINERS_DIR, id)
}

export async function listExplainers(): Promise<ExplainerProject[]> {
  const out: ExplainerProject[] = []
  for (const d of await readdir(EXPLAINERS_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const p = await readJson<ExplainerProject | null>(path.join(EXPLAINERS_DIR, d.name, 'project.json'), null)
    if (p) out.push(p)
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getExplainer(id: string): Promise<ExplainerProject | null> {
  const file = path.join(explainerDir(id), 'project.json')
  if (!existsSync(file)) return null
  return readJson<ExplainerProject | null>(file, null)
}

export async function saveExplainer(p: ExplainerProject): Promise<ExplainerProject> {
  p.updatedAt = new Date().toISOString()
  await mkdir(explainerDir(p.id), { recursive: true })
  await writeJson(path.join(explainerDir(p.id), 'project.json'), p)
  return p
}

export async function updateExplainer(id: string, change: (p: ExplainerProject) => void): Promise<ExplainerProject> {
  const p = await getExplainer(id)
  if (!p) throw new Error('No existeix aquest vídeo.')
  change(p)
  return saveExplainer(p)
}
