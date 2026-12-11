import { describe, expect, it } from 'vitest'
import type { Clip } from '../../src/utilities/clips/types'
import type { ExplainerScene } from '../../src/utilities/explainers/types'
import { fillWithClips, rankForScene, resolveClip } from './clips'

const make = (id: string): Clip => ({
  id,
  title: `Clip ${id}`,
  description: '',
  tags: [],
  source: 'pexels',
  author: 'Ana',
  license: { name: 'Llicència de Pexels', attributionRequired: false },
  attribution: '',
  file: `${id}.mp4`,
  thumb: `${id}.jpg`,
  duration: 8,
  width: 1920,
  height: 1080,
  favorite: false,
  addedAt: '',
})
const library = new Map(['a', 'b', 'c'].map((id) => [id, make(id)]))

describe('tria del clip de cada escena', () => {
  it('usa el clip que tria Claude', () => {
    const r = resolveClip('clip', { heading: 'A classe', clipId: 'b' }, ['a', 'b'], library, new Set())
    expect(r.layout).toBe('clip')
    expect(r.content.clip).toMatchObject({ id: 'b', file: 'b.mp4', start: 0, end: 8, credit: 'Ana · Pexels' })
    expect('clipId' in r.content).toBe(false)
  })

  it('si l’id no existeix o ja s’ha usat, agafa el millor candidat lliure', () => {
    expect(resolveClip('clip', { clipId: 'zzz' }, ['c', 'a'], library, new Set()).content.clip?.id).toBe('c')
    expect(resolveClip('clip', { clipId: 'a' }, ['a', 'b'], library, new Set(['a'])).content.clip?.id).toBe('b')
  })

  it('sense cap clip possible, passa a idea clau', () => {
    const r = resolveClip('clip', { kicker: 'Hui', heading: 'Aprendre junts', clipId: 'x' }, [], library, new Set(['a', 'b', 'c']))
    expect(r).toEqual({ layout: 'statement', content: { kicker: 'Hui', heading: 'Aprendre junts' } })
  })

  it('els altres dissenys no porten clip', () => {
    const r = resolveClip('bullets', { heading: 'x', clipId: 'a', items: [] }, ['a'], library, new Set())
    expect(r).toEqual({ layout: 'bullets', content: { heading: 'x', items: [] } })
  })
})

describe('durada dels clips per a l’escena', () => {
  it('baixa els clips massa curts per a l’escena sense descartar-los', () => {
    const lib = new Map([
      ['curt', { ...make('curt'), duration: 3 }],
      ['llarg', { ...make('llarg'), duration: 12 }],
    ])
    const out = rankForScene(
      [
        { id: 'curt', score: 0.8 },
        { id: 'llarg', score: 0.75 },
      ],
      lib,
      10,
    )
    expect(out.map((r) => r.id)).toEqual(['llarg', 'curt'])
    expect(out[1].score).toBeCloseTo(0.72)
  })
})

describe('garantia de vídeo real', () => {
  const scene = (id: string, layout: ExplainerScene['layout'], heading = id): ExplainerScene => ({
    id,
    narration: 'x',
    visual: '',
    status: 'pendent',
    layout,
    content: { heading },
  })

  it('converteix escenes de només text en clips fins a la meitat', () => {
    const scenes = [scene('s1', 'title'), scene('s2', 'statement', 'Idea'), scene('s3', 'bullets'), scene('s4', 'statement')]
    const out = fillWithClips(scenes, [[], ['a'], ['b'], ['a', 'c']], library, 0.5)
    expect(out.map((s) => s.layout)).toEqual(['title', 'clip', 'bullets', 'clip'])
    expect(out[1].content).toMatchObject({ heading: 'Idea', clip: { id: 'a' } })
    // El clip «a» ja s'ha usat: la quarta escena agafa el següent lliure.
    expect(out[3].content?.clip?.id).toBe('c')
  })

  it('si ja hi ha prou clips, no toca res', () => {
    const scenes = [scene('s1', 'statement'), scene('s2', 'bullets')]
    const withClip: ExplainerScene = { ...scenes[1], layout: 'clip', content: { clip: { id: 'b', file: 'b.mp4', title: '', start: 0, end: 8, credit: '' } } }
    expect(fillWithClips([scenes[0], withClip], [['a'], []], library, 0.5)).toEqual([scenes[0], withClip])
  })
})
