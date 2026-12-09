import { describe, expect, it } from 'vitest'
import type { Clip } from '../clips/types'
import { clipCredit, sceneClipFrom, videoCredits } from './clips'

const clip: Clip = {
  id: 'c1',
  title: 'Alumnes a l’aula',
  description: '',
  tags: [],
  source: 'wikimedia',
  author: 'Joan Garcia',
  license: { name: 'CC BY-SA 4.0', attributionRequired: true },
  attribution: '',
  file: 'c1.mp4',
  thumb: 'c1.jpg',
  duration: 12,
  width: 1920,
  height: 1080,
  inPoint: 2,
  favorite: false,
  addedAt: '',
}

describe('clips als vídeos', () => {
  it('fa la línia de crèdits segons la font i la llicència', () => {
    expect(clipCredit(clip)).toBe('Joan Garcia · Wikimedia Commons · CC BY-SA 4.0')
    expect(clipCredit({ source: 'pexels', author: 'Ana', license: { name: 'Llicència de Pexels', attributionRequired: false } })).toBe('Ana · Pexels')
    expect(clipCredit({ source: 'propi', license: { name: 'Material propi', attributionRequired: false } })).toBe('')
  })

  it('agafa el tros bo del clip', () => {
    expect(sceneClipFrom(clip)).toMatchObject({ id: 'c1', file: 'c1.mp4', start: 2, end: 12 })
  })

  it('llista els crèdits sense repetir', () => {
    const s = (credit: string) => ({ layout: 'clip' as const, content: { clip: { id: 'x', file: 'x', title: '', start: 0, end: 1, credit } } })
    expect(videoCredits([s('A · Pexels'), { layout: 'title' as const, content: {} }, s('A · Pexels'), s(''), s('B · YouTube · CC BY 3.0')])).toEqual([
      'A · Pexels',
      'B · YouTube · CC BY 3.0',
    ])
  })
})
