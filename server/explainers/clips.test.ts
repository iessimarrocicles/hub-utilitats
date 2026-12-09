import { describe, expect, it } from 'vitest'
import type { Clip } from '../../src/utilities/clips/types'
import { resolveClip } from './clips'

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
