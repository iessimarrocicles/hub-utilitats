import type { ClipCandidate, ClipLicense, StockSource } from '../../src/utilities/clips/types.ts'

/** Les claus es lligen cada vegada perquè es puguen desar des de la interfície sense reiniciar. */
export const sourceKey = (s: StockSource) => (s === 'pexels' ? process.env.PEXELS_API_KEY : process.env.PIXABAY_API_KEY)?.trim() ?? ''

export const SOURCE_INFO: Record<StockSource, { name: string; keyUrl: string; envVar: string }> = {
  pexels: { name: 'Pexels', keyUrl: 'https://www.pexels.com/api/new/', envVar: 'PEXELS_API_KEY' },
  pixabay: { name: 'Pixabay', keyUrl: 'https://pixabay.com/api/docs/', envVar: 'PIXABAY_API_KEY' },
}

export const LICENSES: Record<StockSource, ClipLicense> = {
  pexels: { name: 'Llicència de Pexels', url: 'https://www.pexels.com/license/', attributionRequired: false },
  pixabay: { name: 'Llicència de Pixabay', url: 'https://pixabay.com/service/license-summary/', attributionRequired: false },
}

export const attributionFor = (source: StockSource, author: string) => `Vídeo de ${author || 'autor desconegut'} a ${SOURCE_INFO[source].name}`

/** Un vídeo tal com el torna l'API de Pexels (només els camps que usem). */
export interface PexelsVideo {
  id: number
  width: number
  height: number
  duration: number
  url: string
  image: string
  user?: { name?: string; url?: string }
  video_files: { quality?: string | null; file_type?: string; width?: number | null; height?: number | null; link: string }[]
}

export interface PixabayRendition {
  url: string
  width: number
  height: number
  thumbnail?: string
}

export interface PixabayHit {
  id: number
  pageURL: string
  tags: string
  duration: number
  user: string
  user_id: number
  videos: Partial<Record<'large' | 'medium' | 'small' | 'tiny', PixabayRendition>>
}

/** «https://www.pexels.com/video/dona-escrivint-al-portatil-123/» → «Dona escrivint al portatil». */
export function titleFromPexelsUrl(url: string): string {
  const m = url.match(/\/video\/([^/]+?)(?:-\d+)?\/?$/)
  if (!m) return 'Vídeo de Pexels'
  const words = decodeURIComponent(m[1]).replace(/-/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : 'Vídeo de Pexels'
}

/** El fitxer MP4 més gran que no passe de 1080p (o el més menut si tots en passen). */
export function pickPexelsFile(v: PexelsVideo, maxShort = 1080): PexelsVideo['video_files'][number] | undefined {
  const mp4 = v.video_files.filter((f) => (f.file_type ?? '').includes('mp4') && f.width && f.height)
  const short = (f: (typeof mp4)[number]) => Math.min(f.width!, f.height!)
  const fit = mp4.filter((f) => short(f) <= maxShort).sort((a, b) => short(b) - short(a))
  return fit[0] ?? mp4.sort((a, b) => short(a) - short(b))[0]
}

export function pexelsCandidate(v: PexelsVideo): ClipCandidate {
  const small = pickPexelsFile(v, 540)
  return {
    source: 'pexels',
    sourceId: String(v.id),
    title: titleFromPexelsUrl(v.url),
    tags: [],
    thumb: v.image,
    preview: small?.link,
    duration: v.duration,
    width: v.width,
    height: v.height,
    author: v.user?.name ?? '',
    authorUrl: v.user?.url,
    pageUrl: v.url,
    license: LICENSES.pexels,
  }
}

const has = (r?: PixabayRendition): r is PixabayRendition => !!r?.url

/** Pixabay deixa buides les versions que no té: large si n'hi ha, si no medium. */
export function pickPixabayFile(h: PixabayHit): PixabayRendition | undefined {
  return [h.videos.large, h.videos.medium, h.videos.small, h.videos.tiny].find(has)
}

export function pixabayCandidate(h: PixabayHit): ClipCandidate {
  const tags = h.tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
  const best = pickPixabayFile(h)
  const preview = [h.videos.tiny, h.videos.small, h.videos.medium].find(has)
  const title = tags.length ? tags.slice(0, 3).join(', ') : 'Vídeo de Pixabay'
  return {
    source: 'pixabay',
    sourceId: String(h.id),
    title: title[0].toUpperCase() + title.slice(1),
    tags,
    thumb: h.videos.medium?.thumbnail || h.videos.small?.thumbnail || h.videos.tiny?.thumbnail || '',
    preview: preview?.url,
    duration: h.duration,
    width: best?.width ?? 0,
    height: best?.height ?? 0,
    author: h.user,
    authorUrl: `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/`,
    pageUrl: h.pageURL,
    license: LICENSES.pixabay,
  }
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })
  if (res.status === 401 || res.status === 403) throw new Error('La clau no és vàlida.')
  if (res.status === 429) throw new Error('Has fet massa cerques seguides. Espera un moment.')
  if (!res.ok) throw new Error(`Ha respost amb l’error ${res.status}.`)
  return (await res.json()) as T
}

function requireKey(source: StockSource): string {
  const key = sourceKey(source)
  if (!key) throw new Error(`Falta la clau de ${SOURCE_INFO[source].name}.`)
  return key
}

export async function searchSource(source: StockSource, query: string, page: number): Promise<ClipCandidate[]> {
  const key = requireKey(source)
  if (source === 'pexels') {
    const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=20&page=${page}`
    const data = await getJson<{ videos?: PexelsVideo[] }>(url, { headers: { Authorization: key } })
    return (data.videos ?? []).map(pexelsCandidate)
  }
  const url = `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query.slice(0, 100))}&per_page=20&page=${page}&safesearch=true`
  const data = await getJson<{ hits?: PixabayHit[] }>(url)
  return (data.hits ?? []).map(pixabayCandidate)
}

/**
 * Torna a demanar el vídeo a la font per id: l'adreça de descàrrega no ve mai del navegador,
 * així el servidor només baixa fitxers de Pexels o Pixabay.
 */
export async function fetchForImport(source: StockSource, sourceId: string): Promise<{ candidate: ClipCandidate; downloadUrl: string }> {
  if (!/^\d{1,15}$/.test(sourceId)) throw new Error('Identificador de vídeo no vàlid.')
  const key = requireKey(source)
  if (source === 'pexels') {
    const v = await getJson<PexelsVideo>(`https://api.pexels.com/videos/videos/${sourceId}`, { headers: { Authorization: key } })
    const file = pickPexelsFile(v)
    if (!file) throw new Error('Pexels no té cap MP4 d’aquest vídeo.')
    return { candidate: pexelsCandidate(v), downloadUrl: file.link }
  }
  const data = await getJson<{ hits?: PixabayHit[] }>(`https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&id=${sourceId}`)
  const hit = data.hits?.[0]
  const file = hit && pickPixabayFile(hit)
  if (!hit || !file) throw new Error('Pixabay no ha trobat aquest vídeo.')
  return { candidate: pixabayCandidate(hit), downloadUrl: file.url }
}
