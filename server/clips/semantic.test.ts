import { describe, expect, it } from 'vitest'
import { clipText, rank, similarity } from './semantic'

describe('cerca per significat', () => {
  it('fa el text del clip amb títol, descripció i etiquetes', () => {
    expect(clipText({ title: 'Aula', description: 'Alumnes escrivint.', tags: ['aula', 'classroom'] })).toBe('Aula. Alumnes escrivint. aula, classroom')
    expect(clipText({ title: 'Aula', description: '', tags: [] })).toBe('Aula')
  })

  it('ordena per semblança i descarta les fluixes', () => {
    const v = new Map([
      ['a', [1, 0]],
      ['b', [0.6, 0.8]],
      ['c', [0, 1]],
    ])
    expect(similarity([1, 0], [0.6, 0.8])).toBeCloseTo(0.6)
    expect(rank([1, 0], v)).toEqual([
      { id: 'a', score: 1 },
      { id: 'b', score: 0.6 },
      { id: 'c', score: 0 },
    ])
    expect(rank([1, 0], v, 5, 0.5).map((r) => r.id)).toEqual(['a', 'b'])
    expect(rank([1, 0], v, 1).map((r) => r.id)).toEqual(['a'])
  })
})
