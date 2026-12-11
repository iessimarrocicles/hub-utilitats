import type { Clip, ClipSource } from '../clips/types'
import type { ExplainerScene, SceneClip } from './types'

const SOURCE_NAME: Record<ClipSource, string> = { pexels: 'Pexels', pixabay: 'Pixabay', wikimedia: 'Wikimedia Commons', youtube: 'YouTube', propi: '', titan: '' }

/** Línia de crèdits d'un clip: «Autor · Font · Llicència». Buida per al material propi sense autor. */
export function clipCredit(c: Pick<Clip, 'author' | 'source' | 'license'> & { attribution?: string }): string {
  // TITAN ja porta el text de la font («Fuente: Canal — youtube.com/…»); els propis no en tenen.
  if (c.source === 'titan') return (c.attribution ?? '').replace(/^\s*Fuente:\s*/i, '').trim()
  const author = c.author?.trim()
  if (c.source === 'propi') return author ? `${author}${c.license.attributionRequired ? ` · ${c.license.name}` : ''}` : ''
  const parts = [author || null, SOURCE_NAME[c.source], c.license.attributionRequired ? c.license.name : null]
  return parts.filter(Boolean).join(' · ')
}

/** Un clip de la biblioteca preparat per a una escena: el tros bo, o tot el clip. */
export function sceneClipFrom(c: Clip): SceneClip {
  return {
    id: c.id,
    file: c.file,
    title: c.title,
    start: c.inPoint ?? 0,
    end: c.outPoint ?? c.duration,
    credit: clipCredit(c),
  }
}

/** Crèdits del vídeo: una línia per clip usat, sense repetir. */
export function videoCredits(scenes: Pick<ExplainerScene, 'layout' | 'content'>[]): string[] {
  const lines = scenes.filter((s) => s.layout === 'clip').map((s) => s.content?.clip?.credit?.trim() ?? '')
  return [...new Set(lines.filter(Boolean))]
}
