import { Clapperboard, Film, MonitorPlay, Sparkles, type LucideIcon } from 'lucide-react'

/**
 * Totes les utilitats del hub. Per a afegir-ne una de nova:
 * crea la carpeta a src/utilities/<id>, afig-la ací i registra la ruta a App.tsx.
 */
export interface Utility {
  id: string
  name: string
  description: string
  path: string
  icon: LucideIcon
}

export const UTILITIES: Utility[] = [
  {
    id: 'reels',
    name: 'Edició de reels',
    description: 'Prepara els teus reels per a Claude Code: fitxa de marca, prompts d’edició, revisions i els 29 efectes.',
    path: '/reels',
    icon: Clapperboard,
  },
  {
    id: 'tutorials',
    name: 'Videotutorials',
    description: 'Dona una adreça web i obtín un videotutorial amb guió, veu, zooms i motion graphics.',
    path: '/tutorials',
    icon: MonitorPlay,
  },
  {
    id: 'videos',
    name: 'Vídeos des d’un prompt',
    description: 'Explica de què vols el vídeo: valides el guió, després cada escena amb motion graphics i veu, i es crea el vídeo.',
    path: '/videos',
    icon: Sparkles,
  },
  {
    id: 'clips',
    name: 'Biblioteca de clips',
    description: 'Busca vídeos amb llicència lliure a Pexels i Pixabay o puja els teus, i guarda’ls per als vídeos des d’un prompt.',
    path: '/clips',
    icon: Film,
  },
]
