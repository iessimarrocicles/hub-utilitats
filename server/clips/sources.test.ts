import { describe, expect, it } from 'vitest'
import { attributionFor, pexelsCandidate, pickPexelsFile, pickPixabayFile, pixabayCandidate, titleFromPexelsUrl, type PexelsVideo, type PixabayHit } from './sources'

const pexels: PexelsVideo = {
  id: 123,
  width: 3840,
  height: 2160,
  duration: 14,
  url: 'https://www.pexels.com/video/woman-typing-on-a-laptop-123/',
  image: 'https://images.pexels.com/videos/123/poster.jpg',
  user: { name: 'Ana Pérez', url: 'https://www.pexels.com/@ana' },
  video_files: [
    { quality: 'uhd', file_type: 'video/mp4', width: 3840, height: 2160, link: 'https://videos.pexels.com/4k.mp4' },
    { quality: 'hd', file_type: 'video/mp4', width: 1920, height: 1080, link: 'https://videos.pexels.com/1080.mp4' },
    { quality: 'sd', file_type: 'video/mp4', width: 960, height: 540, link: 'https://videos.pexels.com/540.mp4' },
    { quality: null, file_type: 'video/mp4', width: null, height: null, link: 'https://videos.pexels.com/raro.mp4' },
  ],
}

const pixabay: PixabayHit = {
  id: 42,
  pageURL: 'https://pixabay.com/videos/id-42/',
  tags: 'classroom, school, students',
  duration: 20,
  user: 'joan',
  user_id: 7,
  videos: {
    large: { url: '', width: 0, height: 0, thumbnail: '' },
    medium: { url: 'https://cdn.pixabay.com/m.mp4', width: 1920, height: 1080, thumbnail: 'https://cdn.pixabay.com/m.jpg' },
    tiny: { url: 'https://cdn.pixabay.com/t.mp4', width: 640, height: 360, thumbnail: 'https://cdn.pixabay.com/t.jpg' },
  },
}

describe('Pexels', () => {
  it('trau el títol de l’adreça', () => {
    expect(titleFromPexelsUrl(pexels.url)).toBe('Woman typing on a laptop')
    expect(titleFromPexelsUrl('https://www.pexels.com/ca-es/')).toBe('Vídeo de Pexels')
  })

  it('tria el MP4 de 1080p per a descarregar i el de 540p per a la vista prèvia', () => {
    expect(pickPexelsFile(pexels)?.link).toBe('https://videos.pexels.com/1080.mp4')
    expect(pexelsCandidate(pexels).preview).toBe('https://videos.pexels.com/540.mp4')
  })

  it('si tots passen de 1080p, agafa el més menut', () => {
    const big = { ...pexels, video_files: [pexels.video_files[0]] }
    expect(pickPexelsFile(big)?.link).toBe('https://videos.pexels.com/4k.mp4')
  })

  it('omple autor i llicència', () => {
    const c = pexelsCandidate(pexels)
    expect(c).toMatchObject({ source: 'pexels', sourceId: '123', author: 'Ana Pérez', pageUrl: pexels.url })
    expect(c.license.attributionRequired).toBe(false)
  })
})

describe('Pixabay', () => {
  it('salta les versions buides', () => {
    expect(pickPixabayFile(pixabay)?.url).toBe('https://cdn.pixabay.com/m.mp4')
  })

  it('usa les etiquetes per al títol i per a cercar', () => {
    const c = pixabayCandidate(pixabay)
    expect(c.title).toBe('Classroom, school, students')
    expect(c.tags).toEqual(['classroom', 'school', 'students'])
    expect(c.preview).toBe('https://cdn.pixabay.com/t.mp4')
    expect(c.thumb).toBe('https://cdn.pixabay.com/m.jpg')
    expect(c.authorUrl).toBe('https://pixabay.com/users/joan-7/')
  })
})

describe('atribució', () => {
  it('cita autor i plataforma', () => {
    expect(attributionFor('pexels', 'Ana Pérez')).toBe('Vídeo de Ana Pérez a Pexels')
    expect(attributionFor('pixabay', '')).toBe('Vídeo de autor desconegut a Pixabay')
  })
})
