import type { ClipCandidate, ClipLicense, StockSource } from '../../src/utilities/clips/types.ts'

export const SOURCE_INFO: Record<StockSource, { name: string; keyUrl?: string; envVar?: string }> = {
  pexels: { name: 'Pexels', keyUrl: 'https://www.pexels.com/api/new/', envVar: 'PEXELS_API_KEY' },
  pixabay: { name: 'Pixabay', keyUrl: 'https://pixabay.com/api/docs/', envVar: 'PIXABAY_API_KEY' },
  wikimedia: { name: 'Wikimedia Commons' },
  youtube: { name: 'YouTube', keyUrl: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', envVar: 'YOUTUBE_API_KEY' },
}

/** Les claus es lligen cada vegada perquè es puguen desar des de la interfície sense reiniciar. */
export const sourceKey = (s: StockSource) => {
  const env = SOURCE_INFO[s].envVar
  return env ? (process.env[env]?.trim() ?? '') : ''
}
export const needsKey = (s: StockSource) => !!SOURCE_INFO[s].envVar
export const sourceReady = (s: StockSource) => !needsKey(s) || !!sourceKey(s)

/** Wikimedia demana que els programes s'identifiquen; sense dades personals. */
export const USER_AGENT = 'hub-utilitats/0.1 (eina local per a fer vídeos educatius)'

export const LICENSES: Record<'pexels' | 'pixabay' | 'youtube', ClipLicense> = {
  pexels: { name: 'Llicència de Pexels', url: 'https://www.pexels.com/license/', attributionRequired: false },
  pixabay: { name: 'Llicència de Pixabay', url: 'https://pixabay.com/service/license-summary/', attributionRequired: false },
  // YouTube només ofereix una llicència lliure: Creative Commons BY 3.0.
  youtube: { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/deed.ca', attributionRequired: true },
}

export function attributionFor(source: StockSource, author: string, license?: ClipLicense): string {
  const who = author || 'autor desconegut'
  if (source === 'wikimedia') return `Vídeo de ${who}, Wikimedia Commons${license ? ` (${license.name})` : ''}`
  if (source === 'youtube') return `Vídeo de ${who} a YouTube (${(license ?? LICENSES.youtube).name})`
  return `Vídeo de ${who} a ${SOURCE_INFO[source].name}`
}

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

// --- Wikimedia Commons ---------------------------------------------------------

interface WikiMeta {
  value?: string
}

export interface WikiPage {
  pageid: number
  title: string
  index?: number
  imageinfo?: {
    url: string
    descriptionurl: string
    thumburl?: string
    width: number
    height: number
    duration?: number
    mime?: string
    extmetadata?: Partial<Record<'ObjectName' | 'ImageDescription' | 'Artist' | 'LicenseShortName' | 'LicenseUrl' | 'AttributionRequired' | 'Categories', WikiMeta>>
  }[]
  videoinfo?: { derivatives?: { src: string; type: string; width: number; height: number }[] }[]
}

/** Text pla d'un camp HTML de Commons («<a …>Nom</a>» → «Nom»). */
export function plainText(html = ''): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

const short = (d: { width: number; height: number }) => Math.min(d.width, d.height)

/** Versions WebM que fa Commons (240p…1080p). Les .mpd i .mov no serveixen. */
function webmVersions(p: WikiPage) {
  return (p.videoinfo?.[0]?.derivatives ?? []).filter((d) => d.type.startsWith('video/webm') && d.width && d.height)
}

/** Per a descarregar: la versió més gran fins a 1080p; si no n'hi ha, l'original. */
export function pickWikimediaFile(p: WikiPage): { url: string; width: number; height: number } | undefined {
  const fit = webmVersions(p)
    .filter((d) => short(d) <= 1080)
    .sort((a, b) => short(b) - short(a))[0]
  if (fit) return { url: fit.src, width: fit.width, height: fit.height }
  const info = p.imageinfo?.[0]
  return info ? { url: info.url, width: info.width, height: info.height } : undefined
}

/** Per a la vista prèvia: la més menuda que tinga almenys 240 línies; si no, la més menuda que hi haja. */
function pickWikimediaPreview(p: WikiPage): string | undefined {
  const all = webmVersions(p).sort((a, b) => short(a) - short(b))
  return (all.find((d) => short(d) >= 240) ?? all[0])?.src
}

/** Categories de Commons que parlen del fitxer i no del que es veu. */
const WIKI_META_CATEGORY = /self-published|uploaded|license|cc-|pd-|\bfiles?\b|\bvideos?\b|wiki|resolution|webm|ogv|ogg|\bpages?\b|\bcategor/i

export function wikimediaCandidate(p: WikiPage): ClipCandidate | null {
  const info = p.imageinfo?.[0]
  if (!info) return null
  const m = info.extmetadata ?? {}
  const title = plainText(m.ObjectName?.value) || p.title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '')
  const license: ClipLicense = {
    name: plainText(m.LicenseShortName?.value) || 'Llicència de Wikimedia Commons',
    url: m.LicenseUrl?.value || info.descriptionurl,
    attributionRequired: m.AttributionRequired?.value !== 'false',
  }
  const tags = (m.Categories?.value ?? '')
    .split('|')
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t && !WIKI_META_CATEGORY.test(t))
    .slice(0, 8)
  return {
    source: 'wikimedia',
    sourceId: String(p.pageid),
    title,
    tags,
    thumb: info.thumburl ?? '',
    preview: pickWikimediaPreview(p),
    duration: info.duration ?? 0,
    width: info.width,
    height: info.height,
    author: plainText(m.Artist?.value),
    pageUrl: info.descriptionurl,
    license,
  }
}

const WIKI_API = 'https://commons.wikimedia.org/w/api.php'
const WIKI_PROPS =
  'prop=imageinfo|videoinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=480&viprop=derivatives' +
  '&iiextmetadatafilter=ObjectName|ImageDescription|Artist|LicenseShortName|LicenseUrl|AttributionRequired|Categories'
/** Els clips llargs (documentals sencers) no són pràctics per a la biblioteca. */
export const WIKI_MAX_SECONDS = 15 * 60

async function wikiPages(params: string): Promise<WikiPage[]> {
  const data = await getJson<{ query?: { pages?: WikiPage[] } }>(`${WIKI_API}?action=query&format=json&formatversion=2&${params}&${WIKI_PROPS}`, {
    headers: { 'User-Agent': USER_AGENT },
  })
  return (data.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
}

// --- YouTube (només vídeos Creative Commons) ---------------------------------------

export interface YouTubeVideo {
  id: string
  snippet?: {
    title?: string
    description?: string
    channelId?: string
    channelTitle?: string
    tags?: string[]
    liveBroadcastContent?: string
    thumbnails?: Partial<Record<'default' | 'medium' | 'high' | 'standard' | 'maxres', { url: string; width?: number; height?: number }>>
  }
  contentDetails?: { duration?: string; definition?: string }
  status?: { license?: string }
}

/** «PT1H2M3S» → 3723 segons. */
export function parseIsoDuration(iso = ''): number {
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/)
  if (!m) return 0
  const [, d, h, min, sec] = m
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(sec ?? 0)
}

export const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
/** Els vídeos de YouTube solen ser llargs; després es poden dividir en escenes. */
export const YOUTUBE_MAX_SECONDS = 30 * 60

/** Un vídeo de YouTube com a resultat, només si té llicència Creative Commons i no és en directe. */
export function youtubeCandidate(v: YouTubeVideo): ClipCandidate | null {
  if (!YOUTUBE_ID.test(v.id) || v.status?.license !== 'creativeCommon') return null
  const sn = v.snippet ?? {}
  if (sn.liveBroadcastContent && sn.liveBroadcastContent !== 'none') return null
  const thumbs = sn.thumbnails ?? {}
  return {
    source: 'youtube',
    sourceId: v.id,
    title: sn.title?.trim() || 'Vídeo de YouTube',
    tags: (sn.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 8),
    thumb: (thumbs.medium ?? thumbs.high ?? thumbs.default)?.url ?? '',
    duration: parseIsoDuration(v.contentDetails?.duration),
    // L'API no diu la mida exacta; ho sabrem en descarregar-lo.
    width: 0,
    height: 0,
    author: sn.channelTitle ?? '',
    authorUrl: sn.channelId ? `https://www.youtube.com/channel/${encodeURIComponent(sn.channelId)}` : undefined,
    pageUrl: `https://www.youtube.com/watch?v=${v.id}`,
    license: LICENSES.youtube,
  }
}

const YT_API = 'https://www.googleapis.com/youtube/v3'
/** YouTube pagina amb fitxes, no amb números: es recorden per a «Més resultats». */
const ytPageTokens = new Map<string, string>()

async function youtubeVideos(ids: string[], key: string): Promise<YouTubeVideo[]> {
  if (ids.length === 0) return []
  const url = `${YT_API}/videos?part=snippet,contentDetails,status&id=${ids.join(',')}&key=${encodeURIComponent(key)}`
  return (await getJson<{ items?: YouTubeVideo[] }>(url)).items ?? []
}

async function searchYouTube(query: string, page: number, key: string): Promise<ClipCandidate[]> {
  const q = query.slice(0, 200)
  let token = ''
  if (page > 1) {
    token = ytPageTokens.get(`${q}|${page}`) ?? ''
    if (!token) return []
  }
  const url =
    `${YT_API}/search?part=id&type=video&videoLicense=creativeCommon&safeSearch=strict&maxResults=20` +
    `&q=${encodeURIComponent(q)}${token ? `&pageToken=${encodeURIComponent(token)}` : ''}&key=${encodeURIComponent(key)}`
  const data = await getJson<{ items?: { id?: { videoId?: string } }[]; nextPageToken?: string }>(url)
  if (data.nextPageToken) {
    if (ytPageTokens.size > 500) ytPageTokens.clear()
    ytPageTokens.set(`${q}|${page + 1}`, data.nextPageToken)
  }
  const ids = (data.items ?? []).map((i) => i.id?.videoId ?? '').filter((id) => YOUTUBE_ID.test(id))
  // La cerca no diu la durada ni confirma la llicència: es demanen els detalls.
  const byId = new Map((await youtubeVideos(ids, key)).map((v) => [v.id, v]))
  return ids
    .map((id) => byId.get(id))
    .map((v) => (v ? youtubeCandidate(v) : null))
    .filter((c): c is ClipCandidate => !!c && c.duration > 0 && c.duration <= YOUTUBE_MAX_SECONDS)
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })
  if (res.status === 403 && url.startsWith(YT_API)) {
    const body = await res.text().catch(() => '')
    if (/quota/i.test(body)) throw new Error('Has gastat les cerques de hui de YouTube (unes 100 al dia). Demà tornaran a funcionar.')
    throw new Error('La clau no és vàlida o no té activada la «YouTube Data API v3».')
  }
  if (res.status === 400 && url.startsWith(YT_API)) throw new Error('La clau no és vàlida.')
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
  if (source === 'wikimedia') {
    const q = encodeURIComponent(`${query.slice(0, 200)} filetype:video`)
    const pages = await wikiPages(`generator=search&gsrsearch=${q}&gsrnamespace=6&gsrlimit=20&gsroffset=${(page - 1) * 20}`)
    return pages
      .map(wikimediaCandidate)
      .filter((c): c is ClipCandidate => !!c && c.duration <= WIKI_MAX_SECONDS)
  }
  const key = requireKey(source)
  if (source === 'youtube') return searchYouTube(query, page, key)
  if (source === 'pexels') {
    const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=20&page=${page}`
    const data = await getJson<{ videos?: PexelsVideo[] }>(url, { headers: { Authorization: key } })
    return (data.videos ?? []).map(pexelsCandidate)
  }
  const url = `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query.slice(0, 100))}&per_page=20&page=${page}&safesearch=true`
  const data = await getJson<{ hits?: PixabayHit[] }>(url)
  return (data.hits ?? []).map(pixabayCandidate)
}

/** Identificador vàlid per a cada font: numèric, o els 11 caràcters de YouTube. */
export const validSourceId = (source: StockSource, id: string) => (source === 'youtube' ? YOUTUBE_ID.test(id) : /^\d{1,15}$/.test(id))

/**
 * Torna a demanar el vídeo a la font per id: l'adreça de descàrrega no ve mai del navegador,
 * així el servidor només baixa fitxers de les fonts conegudes. De YouTube no hi ha adreça
 * directa: el baixa yt-dlp a partir de l'id.
 */
export async function fetchForImport(source: StockSource, sourceId: string): Promise<{ candidate: ClipCandidate; downloadUrl?: string }> {
  if (!validSourceId(source, sourceId)) throw new Error('Identificador de vídeo no vàlid.')
  if (source === 'youtube') {
    const v = (await youtubeVideos([sourceId], requireKey(source)))[0]
    if (!v) throw new Error('YouTube no ha trobat aquest vídeo.')
    const candidate = youtubeCandidate(v)
    if (!candidate) throw new Error('Aquest vídeo no té llicència Creative Commons: no es pot afegir.')
    if (candidate.duration > YOUTUBE_MAX_SECONDS) throw new Error('Aquest vídeo és massa llarg per a la biblioteca (més de 30 minuts).')
    return { candidate }
  }
  if (source === 'wikimedia') {
    const page = (await wikiPages(`pageids=${sourceId}`))[0]
    const candidate = page && wikimediaCandidate(page)
    const file = page && pickWikimediaFile(page)
    if (!candidate || !file) throw new Error('Wikimedia Commons no ha trobat aquest vídeo.')
    if (candidate.duration > WIKI_MAX_SECONDS) throw new Error('Aquest vídeo és massa llarg per a la biblioteca (més de 15 minuts).')
    return { candidate, downloadUrl: file.url }
  }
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
