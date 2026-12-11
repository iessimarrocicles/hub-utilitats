import { describe, expect, it } from 'vitest'
import { clipCredit } from '../../src/utilities/explainers/clips.ts'
import { clipFromRow, isTitanId, prioritizeTitan, type TitanRow } from './titan.ts'

const row = (over: Partial<TitanRow> = {}): TitanRow => ({
  id: 'EFejzwBLAVo-82i',
  ruta: '/home/titan/biblioteca-clips/10-broll-general/google-cloud-tech/EFejzwBLAVo-82i',
  canal: 'Google Cloud Tech',
  video_titulo: 'Inside a Google data center',
  subtema: 'nube y centros de datos',
  tags: 'nube,centros,datos',
  categoria: '10-broll-general',
  duracion_s: 18.09,
  resolucion: '1920x1080',
  fuente_texto: 'Fuente: Google Cloud Tech — youtube.com/watch?v=EFejzwBLAVo',
  url_original: 'https://www.youtube.com/watch?v=EFejzwBLAVo',
  descargado: '2026-11-12T11:07:00+0000',
  score_visual: 1,
  ...over,
})

describe('clipFromRow', () => {
  it('converteix una fila del catàleg en un clip amb fitxers locals i camí remot', () => {
    const c = clipFromRow(row())
    expect(c.id).toBe('titan-EFejzwBLAVo-82i')
    expect(c.source).toBe('titan')
    expect(c.file).toBe('titan/titan-EFejzwBLAVo-82i.mp4')
    expect(c.thumb).toBe('titan/titan-EFejzwBLAVo-82i.jpg')
    expect(c.remotePath).toMatch(/EFejzwBLAVo-82i$/)
    expect(c.tags).toEqual(['nube', 'centros', 'datos'])
    expect(c.title).toBe('nube y centros de datos')
    expect(c.width).toBe(1920)
    expect(c.duration).toBeCloseTo(18.09)
  })

  it('accepta etiquetes en format de llista JSON', () => {
    expect(clipFromRow(row({ tags: '["fable-5.2", "claude"]' })).tags).toEqual(['fable-5.2', 'claude'])
  })

  it('els crèdits són el text de la font, sense «Fuente:»', () => {
    expect(clipCredit(clipFromRow(row()))).toBe('Google Cloud Tech — youtube.com/watch?v=EFejzwBLAVo')
  })

  it('els clips propis no porten crèdits', () => {
    const c = clipFromRow(row({ categoria: '00-propios', fuente_texto: null }))
    expect(clipCredit(c)).toBe('')
    expect(c.license.attributionRequired).toBe(false)
  })
})

describe('prioritizeTitan', () => {
  it('posa els clips de TITAN per davant si són prou semblants', () => {
    const out = prioritizeTitan(
      [
        { id: 'pexels-1', score: 0.62 },
        { id: 'titan-a', score: 0.55 },
        { id: 'wikimedia-2', score: 0.8 },
      ],
      0.1,
    )
    expect(out.map((r) => r.id)).toEqual(['wikimedia-2', 'titan-a', 'pexels-1'])
    expect(out[1].score).toBeCloseTo(0.65)
  })

  it('reconeix els ids de TITAN', () => {
    expect(isTitanId('titan-x')).toBe(true)
    expect(isTitanId('abc')).toBe(false)
  })
})
