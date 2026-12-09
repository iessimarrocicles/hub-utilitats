import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Clip } from '../../src/utilities/clips/types.ts'
import { askClaude } from '../claude.ts'
import type { JobContext } from '../jobs.ts'
import { extractFrame } from '../media.ts'
import { sampleTimes } from './scenes.ts'
import { MEDIA_DIR, TMP } from './store.ts'

export interface TagResult {
  title: string
  description: string
  tags: string[]
}

const TAG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'tags'],
  properties: {
    title: { type: 'string', description: 'Títol curt en valencià, màxim 60 caràcters.' },
    description: { type: 'string', description: 'Una o dues frases en valencià que descriuen el que es veu.' },
    tags: { type: 'array', items: { type: 'string' }, minItems: 4, maxItems: 20 },
  },
}

function tagPrompt(clip: Clip, frames: string[]): string {
  return [
    'Descriu un clip de vídeo d’una biblioteca de recursos per a fer vídeos educatius.',
    `Mira aquests fotogrames, en ordre, amb l’eina Read: ${frames.join(', ')}.`,
    '',
    'Dades que ja té el clip (poden ser pobres o estar en anglés):',
    `- Títol: ${clip.title}`,
    clip.description ? `- Descripció: ${clip.description}` : '',
    clip.tags.length ? `- Etiquetes: ${clip.tags.join(', ')}` : '',
    `- Durada: ${Math.round((clip.outPoint ?? clip.duration) - (clip.inPoint ?? 0))} s`,
    '',
    'Torna:',
    '- title: un títol curt i concret en valencià (normativa AVL) que diga què es veu. Sense cometes.',
    '- description: una o dues frases en valencià que descriguen l’acció, el lloc, les persones o objectes i el pla',
    '  (pla general, primer pla, picat…). Ha de servir per a decidir si el clip encaixa amb una frase d’un guió.',
    '- tags: entre 8 i 16 etiquetes en minúscules, curtes (1–3 paraules). Posa-hi les principals en valencià i també',
    '  el seu equivalent en anglés (per exemple «aula» i «classroom»). Inclou el tipus de pla i l’ambient si és clar.',
    'Descriu només el que es veu. No inventes noms de persones ni de llocs.',
  ]
    .filter((l) => l !== '')
    .join('\n')
}

/** Mira uns quants fotogrames del clip i en proposa títol, descripció i etiquetes. */
export async function describeClip(clip: Clip, ctx: JobContext, progress: [number, number] = [0, 1]): Promise<TagResult> {
  const dir = path.join(TMP, `tag-${clip.id}`)
  await mkdir(dir, { recursive: true })
  try {
    const [a, b] = progress
    ctx.stage('Traient fotogrames del clip', a)
    const times = sampleTimes(clip.inPoint ?? 0, clip.outPoint ?? clip.duration, 4)
    const frames: string[] = []
    for (const [i, t] of times.entries()) {
      const name = `f${i + 1}.jpg`
      await extractFrame(path.join(MEDIA_DIR, clip.file), t, path.join(dir, name), 512)
      frames.push(name)
    }
    ctx.stage('Claude està mirant el clip', a + (b - a) * 0.2)
    const { output } = await askClaude<TagResult>({
      prompt: tagPrompt(clip, frames),
      schema: TAG_SCHEMA,
      cwd: dir,
      tools: ['Read'],
      timeoutMs: 5 * 60_000,
    })
    return output
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Aplica la proposta de Claude: les etiquetes s'afegeixen a les que hi havia. */
export function applyTags(c: Clip, r: TagResult): void {
  const title = r.title.trim().replace(/^["«]|["»]$/g, '').slice(0, 160)
  // El títol que posa la persona en pujar un vídeo propi es respecta.
  if (title && c.source !== 'propi') c.title = title
  c.description = r.description.trim().slice(0, 1000)
  const tags = [...r.tags, ...c.tags].map((t) => t.trim().toLowerCase().slice(0, 40)).filter(Boolean)
  c.tags = [...new Set(tags)].slice(0, 30)
  c.autoTagged = true
}
