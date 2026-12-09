import { videoCredits } from '../../src/utilities/explainers/clips.ts'
import type { ExplainerInput } from '../../src/utilities/explainers/types.ts'

export const EXPLAINER_DURATIONS = { intro: 4.2, outro: 4.2 }
/** La veu entra un poc després que l'escena, quan l'animació ja ha començat. */
export const SCENE_VOICE_DELAY = 0.45
/** Aire al final de cada escena perquè la idea es pose abans del canvi. */
export const SCENE_TAIL = 0.8
export const SCENE_MIN = 3.5

export interface ExplainerSegment {
  kind: 'intro' | 'scene' | 'credits' | 'outro'
  from: number
  duration: number
  sceneId?: string
  index?: number
}

export interface ExplainerTimeline {
  segments: ExplainerSegment[]
  voices: { sceneId: string; src: string; at: number; duration: number }[]
  duration: number
}

/** Els crèdits dels clips: prou temps per a llegir-los, sense allargar massa el vídeo. */
export function creditsDuration(lines: number): number {
  return lines > 0 ? Math.min(9, 2.6 + lines * 0.5) : 0
}

/** Durada d'una escena: la de la seua veu, o una estimació pel nombre de paraules. */
export function sceneDuration(narration: string, voiceSeconds?: number): number {
  const speech = voiceSeconds ?? narration.split(/\s+/).filter(Boolean).length / 2.4
  return Math.max(SCENE_MIN, SCENE_VOICE_DELAY + speech + SCENE_TAIL)
}

export function buildExplainerTimeline(input: Pick<ExplainerInput, 'scenes' | 'audio' | 'intro' | 'outro'>): ExplainerTimeline {
  const segments: ExplainerSegment[] = []
  const voices: ExplainerTimeline['voices'] = []
  const audioBy = new Map(input.audio.map((a) => [a.sceneId, a]))
  let t = 0
  if (input.intro) {
    segments.push({ kind: 'intro', from: t, duration: EXPLAINER_DURATIONS.intro })
    t += EXPLAINER_DURATIONS.intro
  }
  input.scenes.forEach((s, index) => {
    const a = audioBy.get(s.id)
    const duration = sceneDuration(s.narration, a?.duration)
    segments.push({ kind: 'scene', from: t, duration, sceneId: s.id, index })
    if (a) voices.push({ sceneId: s.id, src: a.src, at: t + SCENE_VOICE_DELAY, duration: a.duration })
    t += duration
  })
  const credits = videoCredits(input.scenes)
  if (credits.length) {
    const duration = creditsDuration(credits.length)
    segments.push({ kind: 'credits', from: t, duration })
    t += duration
  }
  if (input.outro) {
    segments.push({ kind: 'outro', from: t, duration: EXPLAINER_DURATIONS.outro })
    t += EXPLAINER_DURATIONS.outro
  }
  return { segments, voices, duration: t }
}
