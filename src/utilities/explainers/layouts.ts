import type { LayoutId, SceneContent } from './types'

export interface LayoutInfo {
  id: LayoutId
  name: string
  /** Quan convé usar-lo (també és la instrucció per a Claude). */
  use: string
  /** Camps de SceneContent que fa servir. */
  fields: (keyof SceneContent)[]
  /** Nombre d'elements de «items» recomanat. */
  items?: [number, number]
}

/** Catàleg de dissenys d'escena. L'ordre és el de la interfície. */
export const LAYOUTS: LayoutInfo[] = [
  { id: 'title', name: 'Títol', use: 'Obrir el vídeo o un bloc nou: un títol gran i una línia de context.', fields: ['kicker', 'heading', 'text'] },
  { id: 'statement', name: 'Idea clau', use: 'Una sola frase potent que resumeix la idea de l’escena; les paraules entren una a una.', fields: ['kicker', 'heading'] },
  { id: 'bullets', name: 'Llista', use: 'Enumerar 3-5 punts amb una icona cadascun.', fields: ['heading', 'items'], items: [3, 5] },
  { id: 'stat', name: 'Xifra', use: 'Destacar una dada numèrica que impacta; la xifra compta fins al valor.', fields: ['kicker', 'value', 'heading', 'text'] },
  { id: 'comparison', name: 'Comparació', use: 'Abans/després, avantatges/inconvenients o dues opcions enfrontades.', fields: ['heading', 'left', 'right'] },
  { id: 'steps', name: 'Passos', use: 'Un procés ordenat de 3-5 passos numerats.', fields: ['heading', 'items'], items: [3, 5] },
  { id: 'quote', name: 'Cita', use: 'Una cita textual o una frase d’una persona, amb l’autor.', fields: ['quote', 'author'] },
  { id: 'icons', name: 'Graella d’icones', use: 'Presentar 4-6 conceptes curts, cadascun amb una icona.', fields: ['heading', 'items'], items: [4, 6] },
  { id: 'bars', name: 'Gràfic de barres', use: 'Comparar quantitats de 3-6 elements (value numèric a cada item).', fields: ['heading', 'items', 'text'], items: [3, 6] },
  { id: 'timeline', name: 'Línia de temps', use: 'Fets o etapes en ordre cronològic (3-5), amb la data o etapa a title.', fields: ['heading', 'items'], items: [3, 5] },
  {
    id: 'clip',
    name: 'Vídeo real',
    use: 'Un clip de vídeo real de la biblioteca a pantalla completa, amb un títol curt a sobre. Per a mostrar persones, llocs, accions o objectes reals.',
    fields: ['kicker', 'heading', 'clip'],
  },
]

/** Dissenys que no depenen de la biblioteca de clips. */
export const GRAPHIC_LAYOUTS = LAYOUTS.filter((l) => l.id !== 'clip')

/** Icones que pot triar Claude. Noms de lucide-react. */
export const ICONS = [
  'Lightbulb', 'Rocket', 'Target', 'Users', 'User', 'GraduationCap', 'BookOpen', 'School', 'Brain', 'Sparkles',
  'Zap', 'ShieldCheck', 'Lock', 'Clock', 'Calendar', 'ChartBar', 'ChartLine', 'ChartPie', 'TrendingUp', 'TrendingDown',
  'Trophy', 'Medal', 'Star', 'Heart', 'Smile', 'MessageCircle', 'Mail', 'Globe', 'MapPin', 'Search',
  'Settings', 'Wrench', 'Code', 'Laptop', 'Smartphone', 'Cloud', 'Database', 'FileText', 'ClipboardCheck', 'CircleCheck',
  'CircleX', 'TriangleAlert', 'Info', 'Leaf', 'Recycle', 'Coins', 'Wallet', 'ShoppingCart', 'Gamepad2', 'Music',
  'Camera', 'Video', 'Palette', 'PenTool', 'Puzzle', 'Handshake', 'Megaphone', 'Flag', 'Compass', 'Infinity',
  'Atom', 'FlaskConical', 'Hourglass', 'Eye',
] as const

export const layoutInfo = (id: LayoutId | undefined) => LAYOUTS.find((l) => l.id === id)
