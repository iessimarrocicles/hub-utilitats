import { Volume2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Field, Notice } from '../../components/ui'
import { serverFileUrl, tutorialsApi, type TutorialMeta } from '../tutorials/api'
import type { TtsEngineId, VideoFormat } from '../tutorials/types'
import type { ExplainerSettings } from './types'

const FORMATS: { id: VideoFormat; label: string }[] = [
  { id: '1080p', label: '16:9 · 1080p' },
  { id: '4k', label: '16:9 · 4K' },
  { id: 'vertical', label: '9:16 · vertical' },
]

export const defaultSettings = (meta: TutorialMeta): ExplainerSettings => {
  const t = meta.templates[0]
  return { templateId: t.id, format: t.format === 'vertical' ? 'vertical' : '1080p', voice: { ...t.voice }, intro: true, outro: true, captions: true, useClips: true }
}

/** Plantilla, format, veu i peces opcionals. Es fa servir en crear el vídeo i en el pas d'escenes. */
export function SettingsPanel({
  meta,
  value,
  onChange,
  sampleText,
}: {
  meta: TutorialMeta
  value: ExplainerSettings
  onChange: (s: ExplainerSettings) => void
  sampleText?: string
}) {
  const [eleven, setEleven] = useState<{ id: string; name: string; detail: string }[]>([])
  const [studio, setStudio] = useState<{ id: string; name: string }[]>([])
  const [sample, setSample] = useState({ url: '', loading: false, error: '' })
  const engine = value.voice.engine

  useEffect(() => {
    if (engine === 'elevenlabs' && meta.engines.elevenlabs?.ready && eleven.length === 0) tutorialsApi.elevenVoices().then(setEleven).catch(() => {})
    if (engine === 'voicestudio' && meta.engines.voicestudio?.ready && studio.length === 0) tutorialsApi.voicestudioVoices().then(setStudio).catch(() => {})
  }, [engine, meta.engines, eleven.length, studio.length])

  const voicesFor = (e: TtsEngineId): { id: string; name: string }[] =>
    e === 'kokoro'
      ? meta.kokoroVoices
      : e === 'f5'
        ? meta.f5Voices.map((v) => ({ id: v, name: v }))
        : e === 'elevenlabs'
          ? eleven.map((v) => ({ id: v.id, name: `${v.name}${v.detail ? ` · ${v.detail}` : ''}` }))
          : studio

  const set = (patch: Partial<ExplainerSettings>) => onChange({ ...value, ...patch })
  const setVoice = (patch: Partial<ExplainerSettings['voice']>) => set({ voice: { ...value.voice, ...patch } })
  const ready = meta.engines[engine]?.ready
  // Les veus d'ElevenLabs i VoiceStudio arriben més tard: tria la primera quan arriben.
  const list = voicesFor(engine)
  useEffect(() => {
    if (list.length && !list.some((v) => v.id === value.voice.voice)) setVoice({ voice: list[0].id })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.length, engine])

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-sm font-semibold">Plantilla d’estil</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {meta.templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => set({ templateId: t.id, format: t.format === 'vertical' ? 'vertical' : value.format === 'vertical' ? '1080p' : value.format })}
              className={`flex items-center gap-3 rounded-lg border p-2 text-left ${t.id === value.templateId ? 'border-accent ring-2 ring-accent' : 'border-line hover:border-accent'}`}
            >
              <span className="h-10 w-14 shrink-0 rounded" style={{ background: `linear-gradient(135deg, ${t.colors.background}, ${t.colors.background2})`, boxShadow: `inset 0 -6px 0 ${t.colors.accent}` }} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{t.name}</span>
                <span className="block truncate text-xs text-muted">{t.fonts.title}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Format">
          <div className="flex flex-wrap gap-2">
            {FORMATS.map((f) => (
              <label key={f.id} className={`cursor-pointer rounded-md border px-3 py-2 text-sm ${value.format === f.id ? 'border-accent bg-accent/10 font-semibold' : 'border-line'}`}>
                <input type="radio" className="sr-only" checked={value.format === f.id} onChange={() => set({ format: f.id })} />
                {f.label}
              </label>
            ))}
          </div>
        </Field>
        <Field label="Peces">
          <div className="flex flex-wrap gap-4 pt-2 text-sm">
            {(
              [
                ['intro', 'Intro amb el títol'],
                ['outro', 'Tancament'],
                ['captions', 'Subtítols'],
                ['useClips', 'Vídeos reals (biblioteca de TITAN primer)'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" checked={!!value[k]} onChange={(e) => set({ [k]: e.target.checked })} />
                {label}
              </label>
            ))}
          </div>
        </Field>
      </div>

      <Field label="Com es genera la veu">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(meta.engines) as TtsEngineId[]).map((e) => (
            <label
              key={e}
              title={meta.engines[e].detail}
              className={`cursor-pointer rounded-md border px-3 py-2 text-sm ${engine === e ? 'border-accent bg-accent/10 font-semibold' : 'border-line'} ${meta.engines[e].ready ? '' : 'opacity-60'}`}
            >
              <input type="radio" className="sr-only" checked={engine === e} onChange={() => setVoice({ engine: e, voice: voicesFor(e)[0]?.id ?? '' })} />
              {meta.engineNames[e]}
            </label>
          ))}
        </div>
      </Field>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Veu">
          <select value={value.voice.voice} onChange={(e) => setVoice({ voice: e.target.value })} className="w-full rounded-md border border-line bg-sunken px-3 py-2">
            {list.length === 0 && <option value="">(cap veu disponible)</option>}
            {list.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Velocitat: ${value.voice.speed.toFixed(2)}×`}>
          <input type="range" min={0.8} max={1.2} step={0.05} value={value.voice.speed} onChange={(e) => setVoice({ speed: Number(e.target.value) })} className="w-full" />
        </Field>
        <div className="flex items-end">
          <Button
            disabled={!ready || sample.loading || !value.voice.voice}
            onClick={async () => {
              setSample({ url: '', loading: true, error: '' })
              try {
                const r = await tutorialsApi.voiceSample(value.voice, sampleText)
                setSample({ url: serverFileUrl(r.url), loading: false, error: '' })
              } catch (e) {
                setSample({ url: '', loading: false, error: e instanceof Error ? e.message : String(e) })
              }
            }}
          >
            <Volume2 size={16} /> {sample.loading ? 'Generant…' : 'Escoltar una mostra'}
          </Button>
        </div>
      </div>
      {sample.url && <audio controls autoPlay src={sample.url} className="w-full" />}
      {sample.error && <Notice>{sample.error}</Notice>}
      {!ready && <Notice>{meta.engines[engine]?.detail}. Configura-ho a Videotutorials → Veus.</Notice>}
    </div>
  )
}
