/**
 * Paquets de marca: vídeos fixos d'una institució que obrin i tanquen el videotutorial.
 * Els fitxers són material de tercers: viuen a documentacio/<carpeta>/ (no es publica) i el servidor local els serveix.
 */
export interface BrandPack {
  id: string
  name: string
  description: string
  /** Carpeta dins de documentacio/. */
  dir: string
  /** Capçalera, al principi de tot. */
  intro?: { file: string; seconds: number }
  /** Crèdits, al final de tot. */
  outro?: { file: string; seconds: number }
}

export const BRAND_PACKS: BrandPack[] = [
  {
    id: 'cefire-ia',
    name: 'CEFIRE · IA i PC',
    description: 'Per als cursos del CEFIRE d’IA: capçalera CEFIRE IAYPC al principi i els crèdits (opció 05) al final.',
    dir: 'plantilla-cefire',
    // Durades mesurades amb ffprobe (10,00 s a 25 fps i 3,92 s a 24 fps, 1920×1080 amb so).
    intro: { file: 'CABECERA_CEFIRE_IAYPC.mp4', seconds: 10 },
    outro: { file: 'CRÉDITOS_OPCIÓN_05.mp4', seconds: 3.92 },
  },
]

export const findBrandPack = (id: string | undefined): BrandPack | undefined => (id ? BRAND_PACKS.find((b) => b.id === id) : undefined)

/** Camí servit pel servidor local per a un fitxer del paquet (sense l'origen). */
export const brandFilePath = (pack: BrandPack, file: string) => `/files/brand/${pack.id}/${encodeURIComponent(file)}`
