import { describe, expect, it } from 'vitest'
import type { ExplainerScene } from '../../src/utilities/explainers/types.ts'
import { buildExplainerTimeline, creditsDuration, SCENE_MIN, SCENE_VOICE_DELAY, sceneDuration } from './timeline.ts'

const scene = (id: string, narration = 'una dos tres'): ExplainerScene => ({ id, narration, visual: '', status: 'pendent' })
const audio = (sceneId: string, duration: number) => ({ sceneId, duration, file: `${sceneId}.wav`, words: [], hash: sceneId, src: `/${sceneId}.wav` })

describe('sceneDuration', () => {
  it('dura la veu més l’entrada i l’aire, amb un mínim', () => {
    expect(sceneDuration('x', 6)).toBeCloseTo(SCENE_VOICE_DELAY + 6 + 0.8)
    expect(sceneDuration('x', 0.5)).toBe(SCENE_MIN)
  })

  it('sense veu, estima pel nombre de paraules', () => {
    expect(sceneDuration(Array(48).fill('paraula').join(' '))).toBeGreaterThan(20)
  })
})

describe('buildExplainerTimeline', () => {
  it('posa intro, escenes seguides i tancament, i la veu dins de cada escena', () => {
    const t = buildExplainerTimeline({ scenes: [scene('s1'), scene('s2')], audio: [audio('s1', 5), audio('s2', 7)], intro: true, outro: true })
    expect(t.segments.map((s) => s.kind)).toEqual(['intro', 'scene', 'scene', 'outro'])
    for (let i = 1; i < t.segments.length; i++) expect(t.segments[i].from).toBeCloseTo(t.segments[i - 1].from + t.segments[i - 1].duration)
    const s2 = t.segments[2]
    const v2 = t.voices.find((v) => v.sceneId === 's2')!
    expect(v2.at).toBeGreaterThan(s2.from)
    expect(v2.at + v2.duration).toBeLessThan(s2.from + s2.duration)
    expect(t.duration).toBeCloseTo(t.segments.at(-1)!.from + t.segments.at(-1)!.duration)
  })

  it('sense intro ni tancament, comença amb la primera escena', () => {
    const t = buildExplainerTimeline({ scenes: [scene('s1')], audio: [], intro: false, outro: false })
    expect(t.segments).toHaveLength(1)
    expect(t.segments[0].from).toBe(0)
    expect(t.voices).toHaveLength(0)
  })

  it('posa els crèdits dels clips abans del tancament', () => {
    const withClip: ExplainerScene = {
      ...scene('s2'),
      layout: 'clip',
      content: { clip: { id: 'c1', file: 'c1.mp4', title: 'Aula', start: 0, end: 5, credit: 'Ana · Pexels' } },
    }
    const t = buildExplainerTimeline({ scenes: [scene('s1'), withClip], audio: [], intro: false, outro: true })
    expect(t.segments.map((s) => s.kind)).toEqual(['scene', 'scene', 'credits', 'outro'])
    expect(t.segments[2].duration).toBeCloseTo(creditsDuration(1))
    expect(buildExplainerTimeline({ scenes: [scene('s1')], audio: [], intro: false, outro: true }).segments.map((s) => s.kind)).toEqual(['scene', 'outro'])
  })
})
