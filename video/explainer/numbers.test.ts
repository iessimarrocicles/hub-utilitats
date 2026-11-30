import { describe, expect, it } from 'vitest'
import { splitNumber } from './Layouts.tsx'

describe('splitNumber', () => {
  it('separa prefix, número i sufix', () => {
    expect(splitNumber('95 %')).toMatchObject({ prefix: '', number: 95, suffix: ' %' })
    expect(splitNumber('3x')).toMatchObject({ number: 3, suffix: 'x' })
    expect(splitNumber('+40')).toMatchObject({ prefix: '+', number: 40 })
  })

  it('reconeix el separador de milers i els decimals', () => {
    expect(splitNumber('2.400')).toMatchObject({ number: 2400, thousands: '.', decimals: 0 })
    expect(splitNumber('1,5 M')).toMatchObject({ number: 1.5, decimals: 1, suffix: ' M' })
  })

  it('sense número, no compta', () => {
    expect(splitNumber('Molts')).toMatchObject({ number: null, prefix: 'Molts' })
  })
})
