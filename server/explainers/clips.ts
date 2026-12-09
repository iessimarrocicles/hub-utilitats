import type { Clip } from '../../src/utilities/clips/types.ts'
import { sceneClipFrom } from '../../src/utilities/explainers/clips.ts'
import type { ExplainerProject, ExplainerScene, SceneContent } from '../../src/utilities/explainers/types.ts'
import { listClips } from '../clips/store.ts'
import { searchMany } from '../clips/semantic.ts'
import type { ClipHint, DesignedContent } from './prompts.ts'

/** Quants clips es proposen per escena i quina semblança mínima han de tindre. */
const PER_SCENE = 6
const MIN_SCORE = 0.25

export const hintOf = (c: Clip): ClipHint => ({
  id: c.id,
  title: c.title,
  description: c.description.slice(0, 220),
  seconds: (c.outPoint ?? c.duration) - (c.inPoint ?? 0),
})

/** El text d'una escena per a buscar-li clips: el que es diu i el que s'hauria de veure. */
export const sceneQuery = (s: Pick<ExplainerScene, 'narration' | 'visual'>) => `${s.visual} ${s.narration}`.trim()

export interface ClipContext {
  library: Map<string, Clip>
  /** Per a cada escena, els ids dels clips proposats, del més semblant al menys. */
  candidates: string[][]
}

/** Clips de la biblioteca per a cada escena, si el projecte en fa servir. */
export async function clipContext(p: Pick<ExplainerProject, 'settings'>, scenes: Pick<ExplainerScene, 'narration' | 'visual'>[]): Promise<ClipContext | null> {
  if (!p.settings.useClips) return null
  const clips = await listClips()
  if (clips.length === 0) return null
  const ranked = await searchMany(scenes.map(sceneQuery), clips, PER_SCENE, MIN_SCORE)
  return { library: new Map(clips.map((c) => [c.id, c])), candidates: ranked.map((r) => r.map((x) => x.id)) }
}

/** Els clips més relacionats amb el tema, perquè Claude els tinga presents en escriure el guió. */
export async function clipsForTopic(p: Pick<ExplainerProject, 'settings' | 'prompt'>): Promise<ClipHint[]> {
  if (!p.settings.useClips) return []
  const clips = await listClips()
  if (clips.length === 0) return []
  const [ranked] = await searchMany([p.prompt.slice(0, 600)], clips, 15, 0.2)
  const byId = new Map(clips.map((c) => [c.id, c]))
  return ranked.map((r) => hintOf(byId.get(r.id)!))
}

export const hintsFor = (ctx: ClipContext | null, i: number): ClipHint[] =>
  ctx ? (ctx.candidates[i] ?? []).map((id) => ctx.library.get(id)).filter((c): c is Clip => !!c).map(hintOf) : []

/**
 * Converteix el disseny que torna Claude en una escena vàlida. Per a «clip»: el clip triat
 * si existeix i no s'ha usat; si no, el millor candidat lliure; si no n'hi ha cap, l'escena
 * passa a «statement» amb el mateix títol.
 */
export function resolveClip(
  layout: ExplainerScene['layout'],
  content: DesignedContent,
  candidates: string[],
  library: Map<string, Clip>,
  used: Set<string>,
): { layout: ExplainerScene['layout']; content: SceneContent } {
  const { clipId, ...rest } = content
  if (layout !== 'clip') {
    delete rest.clip
    return { layout, content: rest }
  }
  const pick = [clipId, ...candidates].find((id): id is string => !!id && library.has(id) && !used.has(id))
  if (!pick) {
    const { clip: _c, ...plain } = rest
    return { layout: 'statement', content: { kicker: plain.kicker, heading: plain.heading || plain.text } }
  }
  used.add(pick)
  return { layout, content: { ...rest, clip: sceneClipFrom(library.get(pick)!) } }
}
