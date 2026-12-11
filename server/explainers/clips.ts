import type { Clip } from '../../src/utilities/clips/types.ts'
import { sceneClipFrom } from '../../src/utilities/explainers/clips.ts'
import type { ExplainerProject, ExplainerScene, SceneContent } from '../../src/utilities/explainers/types.ts'
import { sceneDuration } from '../../video/explainer/timeline.ts'
import { allClips, prioritizeTitan } from '../clips/titan.ts'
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
  if (p.settings.useClips === false) return null
  const clips = await allClips()
  if (clips.length === 0) return null
  // Es busquen més dels que calen perquè, després de donar prioritat a TITAN, quede el millor de cada font.
  const ranked = await searchMany(scenes.map(sceneQuery), clips, PER_SCENE * 3, MIN_SCORE)
  const library = new Map(clips.map((c) => [c.id, c]))
  return {
    library,
    candidates: ranked.map((r, i) =>
      rankForScene(prioritizeTitan(r), library, sceneDuration(scenes[i].narration))
        .slice(0, PER_SCENE)
        .map((x) => x.id),
    ),
  }
}

/** Segons útils d'un clip: el tros bo, o tot. */
export const clipSeconds = (c: Clip) => (c.outPoint ?? c.duration) - (c.inPoint ?? 0)

/**
 * Baixa els clips massa curts per a l'escena: un clip de 4 s en una escena de 12 s es repetiria
 * tres vegades. No els descarta, perquè un clip que encaixa molt pot valdre la pena igualment.
 */
export function rankForScene<T extends { id: string; score: number }>(ranked: T[], library: Map<string, Clip>, sceneSeconds: number): T[] {
  return ranked
    .map((r) => {
      const c = library.get(r.id)
      if (!c) return r
      const fit = clipSeconds(c) / Math.max(1, sceneSeconds)
      const penalty = fit < 0.4 ? 0.08 : fit < 0.7 ? 0.03 : 0
      return penalty ? { ...r, score: Math.round((r.score - penalty) * 1000) / 1000 } : r
    })
    .sort((a, b) => b.score - a.score)
}

/** Part del vídeo que ha de ser vídeo real quan hi ha clips (0-1). */
export const CLIP_RATIO = Math.min(1, Math.max(0, Number(process.env.HUB_EXPLAINER_CLIP_RATIO ?? 0.5)))

/**
 * Garantia de vídeo real: si Claude ha posat clips en menys escenes de les que toca, les escenes
 * de només text («idea clau») passen a ser clips amb el mateix títol a sobre, amb el millor clip
 * proposat per a cada una que encara no s'haja fet servir (els de TITAN van primer).
 */
export function fillWithClips(
  scenes: ExplainerScene[],
  candidates: string[][],
  library: Map<string, Clip>,
  ratio = CLIP_RATIO,
): ExplainerScene[] {
  const target = Math.ceil(ratio * scenes.length)
  let count = scenes.filter((s) => s.layout === 'clip' && s.content?.clip).length
  if (count >= target) return scenes
  const used = new Set(scenes.map((s) => s.content?.clip?.id).filter((x): x is string => !!x))
  return scenes.map((s, i) => {
    if (count >= target || s.layout !== 'statement') return s
    const pick = (candidates[i] ?? []).find((id) => library.has(id) && !used.has(id))
    if (!pick) return s
    used.add(pick)
    count++
    return {
      ...s,
      layout: 'clip',
      content: { kicker: s.content?.kicker, heading: s.content?.heading, clip: sceneClipFrom(library.get(pick)!) },
    }
  })
}

/** Els clips més relacionats amb el tema, perquè Claude els tinga presents en escriure el guió. */
export async function clipsForTopic(p: Pick<ExplainerProject, 'settings' | 'prompt'>): Promise<ClipHint[]> {
  if (p.settings.useClips === false) return []
  const clips = await allClips()
  if (clips.length === 0) return []
  const [ranked] = await searchMany([p.prompt.slice(0, 600)], clips, 45, 0.2)
  const byId = new Map(clips.map((c) => [c.id, c]))
  return prioritizeTitan(ranked)
    .slice(0, 15)
    .map((r) => hintOf(byId.get(r.id)!))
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
