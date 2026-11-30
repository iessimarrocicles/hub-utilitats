import { Clapperboard, Sparkles, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Field, Notice, Section } from '../../components/ui'
import { useServer } from '../reels/auto/api'
import { JobProgress, ServerStatus } from '../reels/auto/components'
import { tutorialsApi, type TutorialMeta } from '../tutorials/api'
import { explainerFileUrl, explainersApi, useExplainerJob } from './api'
import { defaultSettings, SettingsPanel } from './SettingsPanel'
import type { ExplainerProject, ExplainerSettings, ExplainerStatus } from './types'

export const STATUS: Record<ExplainerStatus, { label: string; tone: string }> = {
  nou: { label: 'Escrivint el guió', tone: 'bg-take-amber text-black' },
  guio: { label: 'Guió per validar', tone: 'bg-accent text-accent-ink' },
  escenes: { label: 'Escenes per validar', tone: 'bg-accent text-accent-ink' },
  generant: { label: 'Creant el vídeo', tone: 'bg-take-amber text-black' },
  final: { label: 'Vídeo fet', tone: 'bg-ok text-white' },
  error: { label: 'Error', tone: 'bg-take-red text-white' },
}

export function ExplainersLayoutHeader() {
  return (
    <header className="mb-8">
      <h1 className="display text-5xl md:text-7xl">Vídeos des d’un prompt</h1>
      <p className="mt-2 max-w-[64ch] text-muted">
        Explica de què vols el vídeo. Claude escriu el guió i tu el valides; després dissenya cada escena amb motion graphics i veu, les revises
        una a una, i finalment es crea el vídeo.
      </p>
    </header>
  )
}

export function ExplainersPage() {
  const server = useServer()
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ExplainersLayoutHeader />
      <ServerStatus state={server.state} health={server.health} permission={server.permission} onRetry={() => void server.check()} />
      {server.state === 'online' && <Content />}
    </div>
  )
}

function Content() {
  const [list, setList] = useState<ExplainerProject[]>([])
  const [meta, setMeta] = useState<TutorialMeta | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const [l, m] = await Promise.all([explainersApi.list(), tutorialsApi.meta()])
      setList(l)
      setMeta(m)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => void load(), [load])

  return (
    <>
      {error && <Notice>{error}</Notice>}
      {meta && <NewExplainer meta={meta} />}
      <Section title="Els teus vídeos">
        {list.length === 0 ? (
          <p className="text-muted">Encara no n’hi ha cap.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {list.map((p) => (
              <li key={p.id} className="flex overflow-hidden rounded-lg border border-line bg-sunken">
                <Link to={`/videos/${p.id}`} className="flex min-w-0 flex-1 gap-3 p-3 hover:bg-panel">
                  <div className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded bg-panel">
                    {p.final ? <img src={explainerFileUrl(p.id, p.final.thumb, p.final.updatedAt)} alt="" className="h-full w-full object-cover" /> : <Clapperboard className="text-muted" />}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{p.title ?? p.name}</p>
                    <p className="truncate text-sm text-muted">{p.prompt}</p>
                    <span className={`mt-1 inline-block rounded px-2 py-0.5 text-xs font-semibold ${STATUS[p.status].tone}`}>{STATUS[p.status].label}</span>
                  </div>
                </Link>
                <button
                  type="button"
                  className="px-3 text-muted hover:text-take-red"
                  aria-label={`Esborrar ${p.name}`}
                  onClick={async () => {
                    if (!confirm(`Vols esborrar «${p.title ?? p.name}» i tots els seus fitxers?`)) return
                    try {
                      await explainersApi.remove(p.id)
                      await load()
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e))
                    }
                  }}
                >
                  <Trash2 size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}

function NewExplainer({ meta }: { meta: TutorialMeta }) {
  const navigate = useNavigate()
  const [prompt, setPrompt] = useState('')
  const [audience, setAudience] = useState('')
  const [name, setName] = useState('')
  const [minutes, setMinutes] = useState(2)
  const [settings, setSettings] = useState<ExplainerSettings>(() => defaultSettings(meta))
  const [showSettings, setShowSettings] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<string | null>(null)
  const [job, setJob] = useExplainerJob((j) => {
    if (j.status === 'done' && created) navigate(`/videos/${created}`)
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    try {
      const j = await explainersApi.create({ name, prompt, audience, minutes, settings })
      setCreated(j.projectId ?? null)
      setJob(j)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Section title="Nou vídeo" intro="Primer rebràs el guió per a validar-lo. Res no es grava ni es renderitza fins que no ho aproves.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="De què ha de tractar el vídeo?" hint="Com més concret, millor: tema, missatge principal, què ha d’aprendre o fer qui el veja.">
          <textarea
            required
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Per exemple: Explica a l’alumnat de 2n d’ESO per què és important reciclar, com separar els residus en els quatre contenidors i tres errors habituals."
            className="w-full rounded-md border border-line bg-sunken px-3 py-2"
          />
        </Field>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Públic i to (opcional)">
            <input value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="Alumnat de 12-14 anys; proper i motivador" className="w-full rounded-md border border-line bg-sunken px-3 py-2" />
          </Field>
          <Field label="Nom (opcional)">
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border border-line bg-sunken px-3 py-2" />
          </Field>
          <Field label={`Durada màxima: ${minutes} min`}>
            <input type="range" min={0.5} max={6} step={0.5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="w-full" />
          </Field>
        </div>
        <button type="button" className="text-sm font-semibold text-accent" onClick={() => setShowSettings((v) => !v)}>
          {showSettings ? 'Amagar' : 'Triar'} l’estil, el format i la veu (també es pot canviar després)
        </button>
        {showSettings && <SettingsPanel meta={meta} value={settings} onChange={setSettings} />}
        <div>
          <Button type="submit" variant="primary" disabled={job?.status === 'running'}>
            <Sparkles size={16} /> Escriure el guió
          </Button>
        </div>
      </form>
      {error && (
        <div className="mt-3">
          <Notice>{error}</Notice>
        </div>
      )}
      {job && (
        <div className="mt-4">
          <JobProgress job={job} />
        </div>
      )}
    </Section>
  )
}
