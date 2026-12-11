import { GRAPHIC_LAYOUTS, ICONS, LAYOUTS } from '../../src/utilities/explainers/layouts.ts'
import type { ExplainerProject, ExplainerScene, SceneContent } from '../../src/utilities/explainers/types.ts'

/** Un clip de la biblioteca tal com el veu Claude. */
export interface ClipHint {
  id: string
  title: string
  description: string
  seconds: number
}

const layoutsFor = (withClips: boolean) => (withClips ? LAYOUTS : GRAPHIC_LAYOUTS)
const hintLine = (c: ClipHint) => `[${c.id}] ${c.title}${c.description ? ` — ${c.description}` : ''} (${Math.round(c.seconds)} s)`

// --- 1. Guió --------------------------------------------------------------------

export const SCRIPT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'summary', 'scenes'],
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    scenes: {
      type: 'array',
      minItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['narration', 'visual'],
        properties: { narration: { type: 'string' }, visual: { type: 'string' } },
      },
    },
  },
} as const

export interface ScriptResult {
  title: string
  summary: string
  scenes: { narration: string; visual: string }[]
}

const layoutList = (withClips: boolean) => layoutsFor(withClips).map((l) => `- ${l.id} (${l.name}): ${l.use}`).join('\n')

/** Si hi ha clips, Claude sap quins vídeos reals té a mà per a planificar les escenes. */
function clipsForScript(clips: ClipHint[]): string {
  return `

CLIPS DE VÍDEO REAL DISPONIBLES (los más relacionados con el tema):
${clips.map(hintLine).join('\n')}
- Este vídeo se monta SOBRE TODO con vídeo real: planifica con el diseño "clip" al menos la mitad de las escenas, las que hablen de algo que se vea en uno de estos clips (personas, lugares, máquinas, acciones, ambientes). Nombra el clip en "visual".
- Los clips cuyo id empieza por "titan-" son de la biblioteca propia: úsalos antes que los demás.
- Reserva los motion graphics para lo que un vídeo no cuenta bien: cifras, listas, pasos, comparaciones y la idea final.
- Puedes poner dos escenas de clip seguidas si encaja; intenta que cada clip dure al menos lo que su narración.`
}

export function scriptPrompt(p: Pick<ExplainerProject, 'prompt' | 'audience' | 'minutes'>, clips: ClipHint[] = []): string {
  const withClips = clips.length > 0
  return `Eres guionista de vídeos explicativos${withClips ? ' montados sobre todo con clips de vídeo real de una biblioteca, combinados con motion graphics (texto animado, iconos, esquemas, cifras)' : ' con motion graphics (texto animado, iconos, esquemas, cifras; sin imágenes reales ni personas)'}. Escribe el guion de un vídeo en castellano.

TEMA Y PETICIÓN DEL USUARIO:
${p.prompt.trim()}

PÚBLICO Y TONO: ${p.audience.trim() || 'público general; tono claro y cercano'}

DURACIÓN: ${p.minutes} minutos como máximo, unas 140 palabras por minuto de narración.

CÓMO ESCRIBIRLO
- Divide el vídeo en escenas cortas: cada una, una sola idea, 1-3 frases de narración (entre 15 y 45 palabras).
- La primera escena engancha (una pregunta, una cifra o un problema). La última cierra con la idea principal o una llamada a la acción.
- Narración: castellano natural para leer en voz alta, frases cortas, segunda persona cuando encaje. Escribe los números y las siglas como se pronuncian. Nada de acotaciones ni emojis.
- "visual": describe en una frase qué se ve en pantalla. Debe poderse hacer con uno de estos diseños (nómbralo):
${layoutList(withClips)}
- Varía los diseños: no repitas el mismo en escenas seguidas.
- No inventes datos concretos (cifras, fechas, citas) si no son conocidos y verificables; si los usas, que sean redondos y prudentes.
- "title": 8 palabras como máximo. "summary": una frase de 25 palabras como máximo para la portada.${withClips ? clipsForScript(clips) : ''}`
}

// --- 2. Disseny de les escenes ------------------------------------------------------

const STR = { type: 'string' }
const ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: { title: STR, text: STR, icon: { enum: [...ICONS] }, value: { type: 'number' } },
}
const SIDE_SCHEMA = { type: 'object', additionalProperties: false, required: ['title', 'items'], properties: { title: STR, items: { type: 'array', items: STR } } }

export const CONTENT_SCHEMA = contentSchema(false)

function contentSchema(withClips: boolean) {
  return {
  type: 'object',
  additionalProperties: false,
  properties: {
    ...(withClips ? { clipId: STR } : {}),
    kicker: STR,
    heading: STR,
    text: STR,
    items: { type: 'array', items: ITEM_SCHEMA, maxItems: 6 },
    value: STR,
    left: SIDE_SCHEMA,
    right: SIDE_SCHEMA,
    quote: STR,
    author: STR,
  },
  }
}

/** El contingut tal com el torna Claude: amb l'id del clip triat, que després es resol. */
export type DesignedContent = SceneContent & { clipId?: string }

export function designSchema(withClips: boolean) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['scenes'],
    properties: {
      scenes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['layout', 'content'],
          properties: { layout: { enum: layoutsFor(withClips).map((l) => l.id) }, content: contentSchema(withClips) },
        },
      },
    },
  }
}

export const DESIGN_SCHEMA = designSchema(false)

export interface DesignResult {
  scenes: { layout: ExplainerScene['layout']; content: DesignedContent }[]
}

const designRules = (withClips = false) => `DISEÑOS DISPONIBLES (campos que usa cada uno):
${layoutsFor(withClips).map((l) => `- ${l.id}: ${l.use} Campos: ${l.fields.join(', ')}${l.items ? `; items: ${l.items[0]}-${l.items[1]}` : ''}.`).join('\n')}

REGLAS DE TEXTO EN PANTALLA (se leen mientras suena la voz, deben ser muy breves):
- heading: 8 palabras como máximo. kicker: 1-3 palabras. text: 14 palabras como máximo.
- items[].title: 4 palabras como máximo; items[].text: 10 palabras como máximo.
- En pantalla no repitas la narración: resume sus ideas clave.
- icon: el que mejor represente cada idea, de la lista permitida.
- bars: cada item con value numérico; timeline: la fecha o etapa en items[].title y el hecho en items[].text.
- stat: value es la cifra tal como se muestra («87 %», «3x», «2.400»).
- comparison: left es lo malo / lo de antes; right lo bueno / lo de ahora.
- Rellena solo los campos que usa el diseño elegido. Todo en castellano.${
  withClips
    ? `
- clip: pon en clipId el id (entre corchetes) de uno de los clips propuestos para ESA escena, el que mejor muestre lo que dice la narración.
  El vídeo se monta sobre todo con vídeo real: usa "clip" en al menos la mitad de las escenas que tengan clips propuestos que encajen razonablemente.
  Prioriza los clips cuyo id empieza por "titan-" (biblioteca propia) y los que duran al menos lo que la narración de la escena.
  Si ningún clip encaja, elige otro diseño. heading: 6 palabras como máximo; kicker opcional. No repitas el mismo clip en dos escenas.`
    : ''
}`

const candidatesFor = (list: ClipHint[] | undefined) =>
  list?.length ? `\n   Clips propuestos: ${list.map(hintLine).join('; ')}` : ''

export function designPrompt(p: Pick<ExplainerProject, 'title' | 'scenes'>, candidates: ClipHint[][] = []): string {
  const withClips = candidates.some((c) => c.length > 0)
  return `Diseña cada escena de un vídeo explicativo con motion graphics titulado «${p.title ?? ''}». Para cada escena elige el diseño que mejor cuente su idea visual y escribe el texto que aparecerá en pantalla.

ESCENAS (en orden; devuelve exactamente ${p.scenes.length}, en el mismo orden):
${p.scenes.map((s, i) => `${i + 1}. Narración: ${s.narration}\n   Idea visual: ${s.visual}${candidatesFor(candidates[i])}`).join('\n')}

${designRules(withClips)}
- Respeta el diseño que nombra la idea visual salvo que otro encaje claramente mejor. Varía los diseños gráficos: no pongas el mismo en escenas seguidas (dos clips seguidos sí).`
}

// --- 3. Refer una escena ------------------------------------------------------------

export function redoSchema(withClips: boolean) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['narration', 'visual', 'layout', 'content'],
    properties: { narration: STR, visual: STR, layout: { enum: layoutsFor(withClips).map((l) => l.id) }, content: contentSchema(withClips) },
  }
}

export const REDO_SCHEMA = redoSchema(false)

export interface RedoResult {
  narration: string
  visual: string
  layout: ExplainerScene['layout']
  content: DesignedContent
}

export function redoPrompt(p: Pick<ExplainerProject, 'title' | 'scenes'>, index: number, instruction: string, candidates: ClipHint[] = []): string {
  const withClips = candidates.length > 0
  const s = p.scenes[index]
  const around = (i: number) => (p.scenes[i] ? `${p.scenes[i].narration}` : '(ninguna)')
  return `Rehaz una escena de un vídeo explicativo con motion graphics titulado «${p.title ?? ''}», siguiendo la indicación del usuario.

ESCENA ANTERIOR: ${around(index - 1)}
ESCENA SIGUIENTE: ${around(index + 1)}

ESCENA ACTUAL
- Narración: ${s.narration}
- Idea visual: ${s.visual}
- Diseño: ${s.layout ?? '(sin diseño)'}
- Contenido: ${JSON.stringify(s.content?.clip ? { ...s.content, clip: undefined, clipId: s.content.clip.id } : (s.content ?? {}))}${candidatesFor(candidates)}

INDICACIÓN DEL USUARIO: ${instruction.trim() || 'Mejora el diseño para que sea más claro y visual.'}

Cambia la narración solo si la indicación lo pide o es imprescindible; si no, devuélvela igual, palabra por palabra.

${designRules(withClips)}`
}
