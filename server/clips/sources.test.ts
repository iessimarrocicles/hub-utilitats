import { describe, expect, it } from 'vitest'
import {
  attributionFor,
  pexelsCandidate,
  pickPexelsFile,
  pickPixabayFile,
  pickWikimediaFile,
  parseIsoDuration,
  pixabayCandidate,
  plainText,
  validSourceId,
  youtubeCandidate,
  titleFromPexelsUrl,
  wikimediaCandidate,
  type PexelsVideo,
  type PixabayHit,
  type WikiPage,
  type YouTubeVideo,
} from './sources'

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

const wiki: WikiPage = {
  pageid: 149573529,
  title: 'File:Students in a classroom.webm',
  imageinfo: [
    {
      url: 'https://upload.wikimedia.org/original.webm',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Students_in_a_classroom.webm',
      thumburl: 'https://upload.wikimedia.org/thumb.jpg',
      width: 3840,
      height: 2160,
      duration: 53.7,
      extmetadata: {
        ObjectName: { value: 'Students in a classroom' },
        Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Joan">Joan &amp; Maria</a>' },
        LicenseShortName: { value: 'CC BY-SA 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        AttributionRequired: { value: 'true' },
        Categories: { value: 'Self-published work|Classrooms in Ghana|Education|WebM videos|Video display resolution 640 x 360|Languages of Ghana' },
      },
    },
  ],
  videoinfo: [
    {
      derivatives: [
        { src: 'https://x/a.1080p.vp9.mpd', type: 'application/dash+xml', width: 1920, height: 1080 },
        { src: 'https://x/a.240p.vp9.webm', type: 'video/webm; codecs="vp9, opus"', width: 426, height: 240 },
        { src: 'https://x/a.360p.mpeg4.mov', type: 'video/quicktime', width: 640, height: 360 },
        { src: 'https://x/a.1080p.vp9.webm', type: 'video/webm; codecs="vp9, opus"', width: 1920, height: 1080 },
        { src: 'https://x/a.2160p.vp9.webm', type: 'video/webm; codecs="vp9, opus"', width: 3840, height: 2160 },
      ],
    },
  ],
}

describe('Wikimedia Commons', () => {
  it('passa l’HTML a text', () => {
    expect(plainText('<a href="x">Joan &amp; Maria</a>')).toBe('Joan & Maria')
  })

  it('baixa la versió WebM de 1080p, no la 4K ni la DASH', () => {
    expect(pickWikimediaFile(wiki)?.url).toBe('https://x/a.1080p.vp9.webm')
  })

  it('si no hi ha versions, l’original', () => {
    expect(pickWikimediaFile({ ...wiki, videoinfo: [] })?.url).toBe('https://upload.wikimedia.org/original.webm')
  })

  it('porta la llicència, l’autor i les categories útils', () => {
    const c = wikimediaCandidate(wiki)!
    expect(c).toMatchObject({ source: 'wikimedia', sourceId: '149573529', title: 'Students in a classroom', author: 'Joan & Maria', duration: 53.7 })
    expect(c.license).toEqual({ name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0', attributionRequired: true })
    expect(c.preview).toBe('https://x/a.240p.vp9.webm')
    expect(c.tags).toEqual(['classrooms in ghana', 'education', 'languages of ghana'])
  })
})

describe('atribució', () => {
  it('cita autor i plataforma', () => {
    expect(attributionFor('pexels', 'Ana Pérez')).toBe('Vídeo de Ana Pérez a Pexels')
    expect(attributionFor('pixabay', '')).toBe('Vídeo de autor desconegut a Pixabay')
  })

  it('a Wikimedia hi afig la llicència', () => {
    expect(attributionFor('wikimedia', 'Joan', { name: 'CC BY-SA 4.0', attributionRequired: true })).toBe('Vídeo de Joan, Wikimedia Commons (CC BY-SA 4.0)')
  })
})

describe('YouTube', () => {
  const video: YouTubeVideo = {
    id: 'dQw4w9WgXcQ',
    snippet: {
      title: 'Students in a lab',
      channelId: 'UC123',
      channelTitle: 'Canal Ciència',
      tags: ['Science', ' Lab '],
      liveBroadcastContent: 'none',
      thumbnails: { default: { url: 'd.jpg' }, medium: { url: 'm.jpg' } },
    },
    contentDetails: { duration: 'PT4M13S' },
    status: { license: 'creativeCommon' },
  }

  it('llig les durades ISO 8601', () => {
    expect(parseIsoDuration('PT4M13S')).toBe(253)
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723)
    expect(parseIsoDuration('PT45S')).toBe(45)
    expect(parseIsoDuration('P1DT1S')).toBe(86401)
    expect(parseIsoDuration('xyz')).toBe(0)
  })

  it('fa un resultat amb llicència CC BY i crèdit del canal', () => {
    const c = youtubeCandidate(video)!
    expect(c).toMatchObject({
      source: 'youtube',
      sourceId: 'dQw4w9WgXcQ',
      title: 'Students in a lab',
      tags: ['science', 'lab'],
      thumb: 'm.jpg',
      duration: 253,
      author: 'Canal Ciència',
      authorUrl: 'https://www.youtube.com/channel/UC123',
      pageUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    })
    expect(c.license).toMatchObject({ name: 'CC BY 3.0', attributionRequired: true })
    expect(attributionFor('youtube', c.author, c.license)).toBe('Vídeo de Canal Ciència a YouTube (CC BY 3.0)')
  })

  it('descarta els vídeos sense Creative Commons, els directes i els ids estranys', () => {
    expect(youtubeCandidate({ ...video, status: { license: 'youtube' } })).toBeNull()
    expect(youtubeCandidate({ ...video, snippet: { ...video.snippet, liveBroadcastContent: 'live' } })).toBeNull()
    expect(youtubeCandidate({ ...video, id: '../etc' })).toBeNull()
  })

  it('valida els identificadors segons la font', () => {
    expect(validSourceId('youtube', 'dQw4w9WgXcQ')).toBe(true)
    expect(validSourceId('youtube', 'dQw4w9WgXc')).toBe(false)
    expect(validSourceId('youtube', 'dQw4w9WgX/Q')).toBe(false)
    expect(validSourceId('pexels', '123')).toBe(true)
    expect(validSourceId('pexels', 'dQw4w9WgXcQ')).toBe(false)
  })
})
