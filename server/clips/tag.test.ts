import { describe, expect, it } from 'vitest'
import type { Clip } from '../../src/utilities/clips/types'
import { applyTags } from './tag'

const base: Clip = {
  id: 'a1',
  title: 'Nature, tree, forest',
  description: '',
  tags: ['nature', 'forest'],
  source: 'pixabay',
  license: { name: 'Llicència de Pixabay', attributionRequired: false },
  attribution: '',
  file: 'a1.mp4',
  thumb: 'a1.jpg',
  duration: 10,
  width: 1920,
  height: 1080,
  favorite: false,
  addedAt: '2026-12-09T00:00:00.000Z',
}

describe('etiquetes de Claude', () => {
  it('posa títol i descripció i ajunta les etiquetes sense repetir', () => {
    const c = structuredClone(base)
    applyTags(c, { title: '«Bosc de pins amb boira»', description: 'Pla general d’un bosc.', tags: ['Bosc', 'forest', 'boira', 'fog'] })
    expect(c.title).toBe('Bosc de pins amb boira')
    expect(c.description).toBe('Pla general d’un bosc.')
    expect(c.tags).toEqual(['bosc', 'forest', 'boira', 'fog', 'nature'])
    expect(c.autoTagged).toBe(true)
  })

  it('respecta el títol dels vídeos propis', () => {
    const c = { ...structuredClone(base), source: 'propi' as const, title: 'Classe de 2n B' }
    applyTags(c, { title: 'Alumnes a l’aula', description: 'x', tags: ['aula'] })
    expect(c.title).toBe('Classe de 2n B')
  })
})
