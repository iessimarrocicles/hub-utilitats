/** Biblioteca de clips: vídeos curts amb llicència per a usar als vídeos fets des d'un prompt. */

export type StockSource = 'pexels' | 'pixabay' | 'wikimedia'
export type ClipSource = StockSource | 'propi'

export interface ClipLicense {
  name: string
  url?: string
  /** Si la llicència obliga a citar l'autor (CC BY…). Els crèdits es posen igualment. */
  attributionRequired: boolean
}

export interface Clip {
  id: string
  title: string
  description: string
  tags: string[]
  source: ClipSource
  sourceId?: string
  /** Pàgina original del vídeo. */
  sourceUrl?: string
  author?: string
  authorUrl?: string
  license: ClipLicense
  /** Text per als crèdits del vídeo. */
  attribution: string
  /** Fitxers dins de la carpeta de la biblioteca. */
  file: string
  thumb: string
  duration: number
  width: number
  height: number
  /** Tros bo del clip, en segons. */
  inPoint?: number
  outPoint?: number
  favorite: boolean
  addedAt: string
}

/** Un resultat de cerca, encara no descarregat. */
export interface ClipCandidate {
  source: StockSource
  sourceId: string
  title: string
  tags: string[]
  thumb: string
  /** Versió lleugera per a la vista prèvia. */
  preview?: string
  duration: number
  width: number
  height: number
  author: string
  authorUrl?: string
  pageUrl: string
  license: ClipLicense
  /** Id del clip si ja és a la biblioteca. */
  inLibrary?: string
}

export interface ClipsMeta {
  dir: string
  sources: Record<StockSource, { ready: boolean; name: string; needsKey: boolean; keyUrl?: string }>
  count: number
  bytes: number
  freeBytes: number | null
}

export type ClipJobKind = 'clip-import'

export const OWN_LICENSES: (ClipLicense & { id: string })[] = [
  { id: 'propi', name: 'Material propi', attributionRequired: false },
  { id: 'cc0', name: 'CC0 (domini públic)', url: 'https://creativecommons.org/publicdomain/zero/1.0/deed.ca', attributionRequired: false },
  { id: 'cc-by', name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/deed.ca', attributionRequired: true },
  { id: 'cc-by-sa', name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.ca', attributionRequired: true },
]
