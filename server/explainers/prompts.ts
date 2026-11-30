import { ICONS, LAYOUTS } from '../../src/utilities/explainers/layouts.ts'
import type { ExplainerProject, ExplainerScene } from '../../src/utilities/explainers/types.ts'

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

const layoutList = () => LAYOUTS.map((l) => `- ${l.id} (${l.name}): ${l.use}`).join('\n')

export function scriptPrompt(p: Pick<ExplainerProject, 'prompt' | 'audience' | 'minutes'>): string {
  return `Eres guionista de vídeos explicativos con motion graphics (texto animado, iconos, esquemas, cifras; sin imágenes reales ni personas). Escribe el guion de un vídeo en castellano.

TEMA Y PETICIÓN DEL USUARIO:
${p.prompt.trim()}

PÚBLICO Y TONO: ${p.audience.trim() || 'público general; tono claro y cercano'}

DURACIÓN: ${p.minutes} minutos como máximo, unas 140 palabras por minuto de narración.

CÓMO ESCRIBIRLO
- Divide el vídeo en escenas cortas: cada una, una sola idea, 1-3 frases de narración (entre 15 y 45 palabras).
- La primera escena engancha (una pregunta, una cifra o un problema). La última cierra con la idea principal o una llamada a la acción.
- Narración: castellano natural para leer en voz alta, frases cortas, segunda persona cuando encaje. Escribe los números y las siglas como se pronuncian. Nada de acotaciones ni emojis.
- "visual": describe en una frase qué se ve en pantalla. Debe poderse hacer con uno de estos diseños (nómbralo):
${layoutList()}
- Varía los diseños: no repitas el mismo en escenas seguidas.
- No inventes datos concretos (cifras, fechas, citas) si no son conocidos y verificables; si los usas, que sean redondos y prudentes.
- "title": 8 palabras como máximo. "summary": una frase de 25 palabras como máximo para la portada.`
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

export const CONTENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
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

const SCENE_DESIGN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['layout', 'content'],
  properties: { layout: { enum: LAYOUTS.map((l) => l.id) }, content: CONTENT_SCHEMA },
}

export const DESIGN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['scenes'],
  properties: { scenes: { type: 'array', items: SCENE_DESIGN_SCHEMA } },
} as const

export interface DesignResult {
  scenes: { layout: ExplainerScene['layout']; content: NonNullable<ExplainerScene['content']> }[]
}

const designRules = () => `DISEÑOS DISPONIBLES (campos que usa cada uno):
${LAYOUTS.map((l) => `- ${l.id}: ${l.use} Campos: ${l.fields.join(', ')}${l.items ? `; items: ${l.items[0]}-${l.items[1]}` : ''}.`).join('\n')}

REGLAS DE TEXTO EN PANTALLA (se leen mientras suena la voz, deben ser muy breves):
- heading: 8 palabras como máximo. kicker: 1-3 palabras. text: 14 palabras como máximo.
- items[].title: 4 palabras como máximo; items[].text: 10 palabras como máximo.
- En pantalla no repitas la narración: resume sus ideas clave.
- icon: el que mejor represente cada idea, de la lista permitida.
- bars: cada item con value numérico; timeline: la fecha o etapa en items[].title y el hecho en items[].text.
- stat: value es la cifra tal como se muestra («87 %», «3x», «2.400»).
- comparison: left es lo malo / lo de antes; right lo bueno / lo de ahora.
- Rellena solo los campos que usa el diseño elegido. Todo en castellano.`

export function designPrompt(p: Pick<ExplainerProject, 'title' | 'scenes'>): string {
  return `Diseña cada escena de un vídeo explicativo con motion graphics titulado «${p.title ?? ''}». Para cada escena elige el diseño que mejor cuente su idea visual y escribe el texto que aparecerá en pantalla.

ESCENAS (en orden; devuelve exactamente ${p.scenes.length}, en el mismo orden):
${p.scenes.map((s, i) => `${i + 1}. Narración: ${s.narration}\n   Idea visual: ${s.visual}`).join('\n')}

${designRules()}
- Respeta el diseño que nombra la idea visual salvo que otro encaje claramente mejor. Varía: no pongas el mismo diseño en escenas seguidas.`
}

// --- 3. Refer una escena ------------------------------------------------------------

export const REDO_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['narration', 'visual', 'layout', 'content'],
  properties: { narration: STR, visual: STR, layout: { enum: LAYOUTS.map((l) => l.id) }, content: CONTENT_SCHEMA },
} as const

export interface RedoResult {
  narration: string
  visual: string
  layout: ExplainerScene['layout']
  content: NonNullable<ExplainerScene['content']>
}

export function redoPrompt(p: Pick<ExplainerProject, 'title' | 'scenes'>, index: number, instruction: string): string {
  const s = p.scenes[index]
  const around = (i: number) => (p.scenes[i] ? `${p.scenes[i].narration}` : '(ninguna)')
  return `Rehaz una escena de un vídeo explicativo con motion graphics titulado «${p.title ?? ''}», siguiendo la indicación del usuario.

ESCENA ANTERIOR: ${around(index - 1)}
ESCENA SIGUIENTE: ${around(index + 1)}

ESCENA ACTUAL
- Narración: ${s.narration}
- Idea visual: ${s.visual}
- Diseño: ${s.layout ?? '(sin diseño)'}
- Contenido: ${JSON.stringify(s.content ?? {})}

INDICACIÓN DEL USUARIO: ${instruction.trim() || 'Mejora el diseño para que sea más claro y visual.'}

Cambia la narración solo si la indicación lo pide o es imprescindible; si no, devuélvela igual, palabra por palabra.

${designRules()}`
}
