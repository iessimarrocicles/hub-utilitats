/** Tipus compartits de «Vídeos des d'un prompt»: servidor (server/explainers), interfície i composició (video/explainer). */
import type { SceneAudio, StyleTemplate, VideoFormat, VoiceOptions } from '../tutorials/types'

/** Dissenys d'escena disponibles. Claude en tria un per escena i n'emplena els camps. */
export type LayoutId = 'title' | 'statement' | 'bullets' | 'stat' | 'comparison' | 'steps' | 'quote' | 'icons' | 'bars' | 'timeline' | 'clip'

export interface ContentItem {
  title: string
  text?: string
  /** Nom d'una icona del catàleg (lucide). */
  icon?: string
  /** Només per a «bars»: valor numèric. */
  value?: number
}

/** Camps d'una escena. Cada disseny n'usa uns quants (vegeu LAYOUTS). */
export interface SceneContent {
  kicker?: string
  heading?: string
  text?: string
  items?: ContentItem[]
  /** «stat»: la xifra («87 %», «3x», «2.400»). */
  value?: string
  /** «comparison»: les dues columnes. */
  left?: { title: string; items: string[] }
  right?: { title: string; items: string[] }
  /** «quote» */
  quote?: string
  author?: string
  /** «clip»: vídeo real de la biblioteca de clips. */
  clip?: SceneClip
}

/** Un clip de la biblioteca dins d'una escena. Porta les dades dels crèdits perquè el vídeo no depenga de la biblioteca. */
export interface SceneClip {
  id: string
  file: string
  title: string
  /** Tros del clip que es mostra, en segons. */
  start: number
  end: number
  /** Línia dels crèdits finals («Autor · Pexels»). Buida si no cal citar ningú. */
  credit: string
}

export type SceneStatus = 'pendent' | 'aprovada'

export interface ExplainerScene {
  id: string
  /** Text que es llegeix en veu alta (castellà). */
  narration: string
  /** Idea visual de l'escena, en paraules: és el que es valida al guió. */
  visual: string
  /** Disseny i continguts: arriben en el pas «Escenes». */
  layout?: LayoutId
  content?: SceneContent
  status: SceneStatus
}

export type ExplainerStatus = 'nou' | 'guio' | 'escenes' | 'generant' | 'final' | 'error'

export interface ExplainerSettings {
  templateId: string
  format: VideoFormat
  voice: VoiceOptions
  /** Intro amb el títol, tancament i subtítols. */
  intro: boolean
  outro: boolean
  captions: boolean
  /** Usar vídeos reals de la biblioteca de clips en algunes escenes. */
  useClips?: boolean
}

export interface ExplainerProject {
  id: string
  name: string
  prompt: string
  /** Per a qui és el vídeo i to (opcional). */
  audience: string
  minutes: number
  status: ExplainerStatus
  createdAt: string
  updatedAt: string
  settings: ExplainerSettings
  title?: string
  summary?: string
  scenes: ExplainerScene[]
  audio?: SceneAudio[]
  final?: { file: string; srt: string; vtt: string; thumb: string; credits?: string; duration: number; lufs: number | null; updatedAt: string }
  lastError?: string
  notices?: string[]
}

export type ExplainerJobKind = 'exp-script' | 'exp-scenes' | 'exp-scene' | 'exp-voice' | 'exp-render'

/** Tot el que necessita la composició. Àlies de tipus perquè Remotion demana Record<string, unknown>. */
export type ExplainerInput = {
  title: string
  summary: string
  scenes: ExplainerScene[]
  audio: (SceneAudio & { src: string })[]
  template: StyleTemplate
  format: VideoFormat
  intro: boolean
  outro: boolean
  captions: boolean
  /** Adreça de la carpeta de fitxers de la biblioteca de clips. */
  clipBase: string
}
