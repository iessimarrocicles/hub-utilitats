import { Player } from '@remotion/player'
import { ArrowDown, ArrowUp, Check, CheckCircle2, Download, Film, Mic, Plus, RefreshCw, Save, Trash2, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Explainer, SingleScene, singleSceneSeconds } from '../../../video/explainer/Explainer'
import { buildExplainerTimeline } from '../../../video/explainer/timeline'
import { FPS, SIZES } from '../../../video/lib/timeline'
import { Button, Field, Notice, Section } from '../../components/ui'
import { JobProgress } from '../reels/auto/components'
import { tutorialsApi, type TutorialMeta } from '../tutorials/api'
import type { StyleTemplate } from '../tutorials/types'
import { clipFileUrl, clipsApi } from '../clips/api'
import type { Clip } from '../clips/types'
import { serverUrl } from '../reels/auto/api'
import { explainerFileUrl, explainersApi, useExplainerJob } from './api'
import { sceneClipFrom } from './clips'
import { STATUS } from './ExplainersPage'
import { ICONS, LAYOUTS, layoutInfo } from './layouts'
import { SettingsPanel } from './SettingsPanel'
import type { ContentItem, ExplainerInput, ExplainerProject, ExplainerScene, LayoutId, SceneClip, SceneContent } from './types'

type Step = 'guio' | 'escenes' | 'video'

const input = 'w-full rounded-md border border-line bg-sunken px-3 py-2'

export function ExplainerPage() {
  const { id = '' } = useParams()
  const [project, setProject] = useState<ExplainerProject | null>(null)
  const [meta, setMeta] = useState<TutorialMeta | null>(null)
  const [error, setError] = useState('')
  const [step, setStep] = useState<Step | null>(null)

  const load = useCallback(async () => {
    try {
      const [{ project: p, job }, m] = await Promise.all([explainersApi.get(id), tutorialsApi.meta()])
      setProject(p)
      setMeta(m)
      if (job?.status === 'running') setJob(job)
      // Obri el pas on està el vídeo, la primera vegada.
      setStep((s) => s ?? (p.status === 'final' ? 'video' : p.scenes.some((x) => x.layout) ? 'escenes' : 'guio'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const [job, setJob] = useExplainerJob((j) => {
    void load().then(() => {
      if (j.status !== 'done') return
      if (j.kind === 'exp-scenes') setStep('escenes')
      if (j.kind === 'exp-render') setStep('video')
      if (j.kind === 'exp-script') setStep('guio')
    })
  })
  useEffect(() => void load(), [load])

  const run = async (fn: () => Promise<Awaited<ReturnType<typeof explainersApi.scenes>>>) => {
    setError('')
    try {
      setJob(await fn())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (error && !project) return <Notice>{error}</Notice>
  if (!project || !meta || !step) return <p className="text-muted">Carregant…</p>
  const busy = job?.status === 'running'
  const template = meta.templates.find((t) => t.id === project.settings.templateId) ?? meta.templates[0]
  const designed = project.scenes.length > 0 && project.scenes.every((s) => s.layout)

  const steps: { id: Step; label: string; enabled: boolean }[] = [
    { id: 'guio', label: '1 · Guió', enabled: project.scenes.length > 0 },
    { id: 'escenes', label: '2 · Escenes', enabled: designed },
    { id: 'video', label: '3 · Vídeo', enabled: !!project.final },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/videos" className="text-sm text-muted hover:text-ink">
            ← Tots els vídeos
          </Link>
          <h1 className="headline mt-1 text-3xl">{project.title ?? project.name}</h1>
          <p className="max-w-[80ch] text-sm text-muted">{project.prompt}</p>
        </div>
        <span className={`rounded px-2 py-1 text-sm font-semibold ${STATUS[project.status].tone}`}>{STATUS[project.status].label}</span>
      </div>

      <nav className="flex gap-1 border-b border-line" aria-label="Passos">
        {steps.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={!s.enabled}
            onClick={() => setStep(s.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-[15px] disabled:opacity-40 ${step === s.id ? 'border-accent font-semibold' : 'border-transparent text-muted hover:text-ink'}`}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {error && <Notice>{error}</Notice>}
      {project.lastError && !busy && <Notice>{project.lastError}</Notice>}
      {job && <JobProgress job={job} />}
      {project.notices?.map((n) => (
        <Notice key={n}>{n}</Notice>
      ))}

      {step === 'guio' && (
        <ScriptStep
          project={project}
          busy={busy}
          onSaved={setProject}
          onError={setError}
          onRewrite={(change) => run(() => explainersApi.script(project.id, change))}
          onApprove={() => run(() => explainersApi.scenes(project.id))}
        />
      )}
      {step === 'escenes' && designed && (
        <ScenesStep
          project={project}
          meta={meta}
          template={template}
          busy={busy}
          onSaved={setProject}
          onError={setError}
          onRedo={(sceneId, instruction) => run(() => explainersApi.redo(project.id, sceneId, instruction))}
          onVoice={() => run(() => explainersApi.voice(project.id))}
          onRender={() => run(() => explainersApi.render(project.id))}
        />
      )}
      {step === 'video' && project.final && <FinalStep project={project} />}
    </div>
  )
}

// --- 1. Guió -------------------------------------------------------------------------

function ScriptStep({
  project,
  busy,
  onSaved,
  onError,
  onRewrite,
  onApprove,
}: {
  project: ExplainerProject
  busy: boolean
  onSaved: (p: ExplainerProject) => void
  onError: (e: string) => void
  onRewrite: (change: { prompt?: string; audience?: string; minutes?: number }) => void
  onApprove: () => void
}) {
  const [title, setTitle] = useState(project.title ?? '')
  const [summary, setSummary] = useState(project.summary ?? '')
  const [scenes, setScenes] = useState(project.scenes)
  const [dirty, setDirty] = useState(false)
  const [prompt, setPrompt] = useState(project.prompt)
  const [minutes, setMinutes] = useState(project.minutes)
  useEffect(() => {
    setTitle(project.title ?? '')
    setSummary(project.summary ?? '')
    setScenes(project.scenes)
    setDirty(false)
  }, [project.title, project.summary, project.scenes])

  const words = scenes.reduce((n, s) => n + s.narration.split(/\s+/).filter(Boolean).length, 0)
  const change = (fn: (list: ExplainerScene[]) => ExplainerScene[]) => {
    setScenes((l) => fn(structuredClone(l)))
    setDirty(true)
  }
  const save = async () => {
    // Ids correlatius després d'afegir, llevar o reordenar.
    const renumbered = scenes.map((s, i) => ({ ...s, id: `s${i + 1}` }))
    const p = await explainersApi.patch(project.id, { title, summary, scenes: renumbered })
    onSaved(p)
    setDirty(false)
    return p
  }

  return (
    <Section
      title="Guió"
      intro={`${scenes.length} escenes · ${words} paraules (≈ ${(words / 140).toFixed(1)} min de veu). Revisa què es dirà i què es veurà en cada escena.`}
      aside={
        <div className="flex flex-wrap gap-2">
          <Button disabled={!dirty || busy} variant={dirty ? 'primary' : 'ghost'} onClick={() => save().catch((e: Error) => onError(e.message))}>
            <Save size={16} /> Desar
          </Button>
          <Button
            variant="primary"
            disabled={busy || scenes.length === 0}
            onClick={async () => {
              try {
                if (dirty) await save()
                onApprove()
              } catch (e) {
                onError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            <CheckCircle2 size={16} /> Aprovar el guió i generar les escenes
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Títol">
            <input value={title} onChange={(e) => (setTitle(e.target.value), setDirty(true))} className={input} />
          </Field>
          <Field label="Resum (pantalla d’intro)">
            <input value={summary} onChange={(e) => (setSummary(e.target.value), setDirty(true))} className={input} />
          </Field>
        </div>

        <ol className="space-y-3">
          {scenes.map((s, i) => (
            <li key={`${s.id}-${i}`} className="rounded-lg border border-line p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="font-mono text-xs text-muted">Escena {i + 1}</span>
                <div className="ml-auto flex gap-1">
                  <IconBtn label="Pujar" disabled={i === 0} onClick={() => change((l) => ([l[i - 1], l[i]] = [l[i], l[i - 1]], l))}>
                    <ArrowUp size={16} />
                  </IconBtn>
                  <IconBtn label="Baixar" disabled={i === scenes.length - 1} onClick={() => change((l) => ([l[i + 1], l[i]] = [l[i], l[i + 1]], l))}>
                    <ArrowDown size={16} />
                  </IconBtn>
                  <IconBtn label="Esborrar l’escena" danger onClick={() => change((l) => l.filter((_, k) => k !== i))}>
                    <Trash2 size={16} />
                  </IconBtn>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-[3fr_2fr]">
                <Field label="Narració">
                  <textarea rows={3} value={s.narration} onChange={(e) => change((l) => ((l[i].narration = e.target.value), l))} className={input} />
                </Field>
                <Field label="Què es veu">
                  <textarea rows={3} value={s.visual} onChange={(e) => change((l) => ((l[i].visual = e.target.value), l))} className={input} />
                </Field>
              </div>
            </li>
          ))}
        </ol>
        <Button onClick={() => change((l) => [...l, { id: `s${l.length + 1}`, narration: '', visual: '', status: 'pendent' }])}>
          <Plus size={16} /> Afegir una escena
        </Button>

        <div className="rounded-lg border border-dashed border-line p-3">
          <p className="mb-2 text-sm font-semibold">Tornar a escriure el guió</p>
          <div className="grid gap-2 md:grid-cols-[1fr_auto_auto]">
            <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} className={input} />
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="rounded-md border border-line bg-sunken px-3 py-2">
              {[0.5, 1, 1.5, 2, 3, 4, 5, 6].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
            <Button
              disabled={busy}
              onClick={() => {
                if (dirty && !confirm('Perdràs els canvis que no has desat. Continuar?')) return
                onRewrite({ prompt, minutes })
              }}
            >
              <RefreshCw size={16} /> Reescriure
            </Button>
          </div>
        </div>
      </div>
    </Section>
  )
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={`rounded p-1 text-muted disabled:opacity-30 ${danger ? 'hover:text-take-red' : 'hover:text-ink'}`}>
      {children}
    </button>
  )
}

// --- 2. Escenes ------------------------------------------------------------------------

function useInput(project: ExplainerProject, template: StyleTemplate): ExplainerInput {
  return useMemo(
    () => ({
      title: project.title ?? project.name,
      summary: project.summary ?? '',
      scenes: project.scenes,
      audio: (project.audio ?? []).map((a) => ({ ...a, src: explainerFileUrl(project.id, `audio/${a.file}`) })),
      template,
      format: project.settings.format,
      intro: project.settings.intro,
      outro: project.settings.outro,
      captions: project.settings.captions,
      clipBase: `${serverUrl()}/files/clips`,
    }),
    [project, template],
  )
}

function ScenesStep({
  project,
  meta,
  template,
  busy,
  onSaved,
  onError,
  onRedo,
  onVoice,
  onRender,
}: {
  project: ExplainerProject
  meta: TutorialMeta
  template: StyleTemplate
  busy: boolean
  onSaved: (p: ExplainerProject) => void
  onError: (e: string) => void
  onRedo: (sceneId: string, instruction: string) => void
  onVoice: () => void
  onRender: () => void
}) {
  const [settings, setSettings] = useState(project.settings)
  const [showSettings, setShowSettings] = useState(false)
  const [showFull, setShowFull] = useState(false)
  const settingsDirty = JSON.stringify(settings) !== JSON.stringify(project.settings)
  const voiceChanged = JSON.stringify(settings.voice) !== JSON.stringify(project.settings.voice)
  const full = useInput(project, template)
  const approved = project.scenes.filter((s) => s.status === 'aprovada').length
  const audioBy = new Map((project.audio ?? []).map((a) => [a.sceneId, a]))
  const missingVoice = project.scenes.some((s) => !audioBy.has(s.id))

  const saveScene = async (index: number, scene: ExplainerScene) => {
    const scenes = project.scenes.map((s, i) => (i === index ? scene : s))
    try {
      onSaved(await explainersApi.patch(project.id, { scenes }))
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-6">
      <Section
        title="Escenes"
        intro={`${approved} de ${project.scenes.length} aprovades. Mira cada escena amb la seua veu; edita-la, demana-li canvis a Claude o aprova-la.`}
        aside={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setShowSettings((v) => !v)}>Estil, format i veu</Button>
            <Button onClick={() => setShowFull((v) => !v)}>
              <Film size={16} /> {showFull ? 'Amagar' : 'Veure'} el vídeo sencer
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                if (approved < project.scenes.length && !confirm(`Hi ha ${project.scenes.length - approved} escenes sense aprovar. Vols crear el vídeo igualment?`)) return
                onRender()
              }}
            >
              <Check size={16} /> Crear el vídeo
            </Button>
          </div>
        }
      >
        {showSettings && (
          <div className="mb-6 rounded-lg border border-line p-4">
            <SettingsPanel meta={meta} value={settings} onChange={setSettings} sampleText={project.scenes[0]?.narration} />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                disabled={!settingsDirty || busy}
                onClick={async () => {
                  try {
                    onSaved(await explainersApi.patch(project.id, { settings }))
                    if (voiceChanged) onVoice()
                  } catch (e) {
                    onError(e instanceof Error ? e.message : String(e))
                  }
                }}
              >
                <Save size={16} /> Aplicar{voiceChanged ? ' i refer la veu' : ''}
              </Button>
              <span className="text-sm text-muted">L’estil i el format es veuen al moment; canviar de veu la torna a generar.</span>
            </div>
          </div>
        )}
        {missingVoice && (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Notice>Hi ha escenes sense veu (o amb el text canviat). </Notice>
            <Button disabled={busy} onClick={onVoice}>
              <Mic size={16} /> Generar la veu que falta
            </Button>
          </div>
        )}
        {showFull && <Preview component="full" input={full} />}
      </Section>

      {project.scenes.map((s, i) => (
        <SceneCard
          key={s.id}
          index={i}
          scene={s}
          project={project}
          template={template}
          busy={busy}
          onSave={(scene) => saveScene(i, scene)}
          onRedo={(instruction) => onRedo(s.id, instruction)}
          onVoice={onVoice}
        />
      ))}
    </div>
  )
}

function Preview({ component, input, scene }: { component: 'full' | 'scene'; input: ExplainerInput; scene?: ExplainerScene }) {
  const size = SIZES[input.format]
  const vertical = input.format === 'vertical'
  if (component === 'full') {
    const frames = Math.max(1, Math.round(buildExplainerTimeline(input).duration * FPS))
    return (
      <div className="mx-auto overflow-hidden rounded-lg border border-line bg-black" style={{ maxWidth: vertical ? 380 : '100%' }}>
        <Player
          component={Explainer}
          inputProps={input}
          durationInFrames={frames}
          compositionWidth={size.width}
          compositionHeight={size.height}
          fps={FPS}
          controls
          style={{ width: '100%', aspectRatio: `${size.width} / ${size.height}` }}
          acknowledgeRemotionLicense
        />
      </div>
    )
  }
  const audio = input.audio.find((a) => a.sceneId === scene!.id)
  const props = { scene: scene!, audio, template: input.template, captions: input.captions, clipBase: input.clipBase }
  const frames = Math.max(1, Math.round(singleSceneSeconds(props) * FPS))
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-black" style={{ maxWidth: vertical ? 300 : '100%' }}>
      <Player
        component={SingleScene}
        inputProps={props}
        durationInFrames={frames}
        compositionWidth={size.width}
        compositionHeight={size.height}
        fps={FPS}
        controls
        loop
        // Abans de reproduir, ensenya l'escena ja muntada (al principi encara no ha entrat res).
        initialFrame={Math.round(frames * 0.6)}
        style={{ width: '100%', aspectRatio: `${size.width} / ${size.height}` }}
        acknowledgeRemotionLicense
      />
    </div>
  )
}

function SceneCard({
  index,
  scene,
  project,
  template,
  busy,
  onSave,
  onRedo,
  onVoice,
}: {
  index: number
  scene: ExplainerScene
  project: ExplainerProject
  template: StyleTemplate
  busy: boolean
  onSave: (s: ExplainerScene) => Promise<void>
  onRedo: (instruction: string) => void
  onVoice: () => void
}) {
  const [draft, setDraft] = useState(scene)
  const [instruction, setInstruction] = useState('')
  useEffect(() => setDraft(scene), [scene])
  const dirty = JSON.stringify(draft) !== JSON.stringify(scene)
  const narrationChanged = draft.narration !== scene.narration
  const base = useInput(project, template)
  // La previsualització ensenya l'esborrany: els canvis es veuen abans de desar.
  const preview = useMemo(() => ({ ...base, scenes: base.scenes.map((s) => (s.id === draft.id ? draft : s)) }), [base, draft])
  const info = layoutInfo(draft.layout)
  const setContent = (patch: Partial<SceneContent>) => setDraft((d) => ({ ...d, content: { ...(d.content ?? {}), ...patch } }))

  return (
    <section className={`rounded-xl border bg-panel p-4 md:p-5 ${scene.status === 'aprovada' ? 'border-ok' : 'border-line'}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="headline text-xl">Escena {index + 1}</h3>
        <span className="text-sm text-muted">· {info?.name ?? 'sense disseny'}</span>
        {scene.status === 'aprovada' && <span className="rounded bg-ok px-2 py-0.5 text-xs font-semibold text-white">Aprovada</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          {dirty && (
            <Button variant="primary" disabled={busy} onClick={() => onSave({ ...draft, status: 'pendent' }).then(() => narrationChanged && onVoice())}>
              <Save size={16} /> Desar{narrationChanged ? ' i refer la veu' : ''}
            </Button>
          )}
          <Button disabled={busy || dirty} onClick={() => onSave({ ...scene, status: scene.status === 'aprovada' ? 'pendent' : 'aprovada' })}>
            <CheckCircle2 size={16} /> {scene.status === 'aprovada' ? 'Desaprovar' : 'Aprovar'}
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-3">
          <Preview component="scene" input={preview} scene={draft} />
          <Field label="Narració">
            <textarea rows={3} value={draft.narration} onChange={(e) => setDraft({ ...draft, narration: e.target.value })} className={input} />
          </Field>
          <div className="flex gap-2">
            <input
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="Demana un canvi a Claude: «fes-ho amb passos», «menys text», «posa una xifra»…"
              className={input}
            />
            <Button disabled={busy || dirty} onClick={() => (onRedo(instruction), setInstruction(''))}>
              <Wand2 size={16} /> Demanar canvis
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <Field label="Disseny">
            <select value={draft.layout ?? ''} onChange={(e) => setDraft({ ...draft, layout: e.target.value as LayoutId })} className={input}>
              {LAYOUTS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          {info && <p className="text-xs text-muted">{info.use}</p>}
          {info?.fields.includes('clip') && <ClipPicker scene={draft} value={draft.content?.clip} onChange={(clip) => setContent({ clip })} />}
          <ContentEditor fields={info?.fields ?? []} content={draft.content ?? {}} onChange={setContent} layout={draft.layout} />
        </div>
      </div>
    </section>
  )
}

/** Tria el clip d'una escena «Vídeo real»: primer els més semblants al que diu l'escena. */
function ClipPicker({ scene, value, onChange }: { scene: ExplainerScene; value?: SceneClip; onChange: (c: SceneClip) => void }) {
  const [open, setOpen] = useState(!value)
  const [clips, setClips] = useState<Clip[] | null>(null)
  const [order, setOrder] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const search = useCallback(async (text: string) => {
    setBusy(true)
    setError('')
    try {
      const [all, ranked] = await Promise.all([clipsApi.list(), text.trim().length >= 2 ? clipsApi.semantic(text) : Promise.resolve([])])
      setClips(all)
      setOrder(ranked.map((r) => r.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    if (open && clips == null) void search(`${scene.visual} ${scene.narration}`)
  }, [open, clips, scene.visual, scene.narration, search])

  const sorted = useMemo(() => {
    if (!clips) return []
    const pos = new Map(order.map((id, i) => [id, i]))
    // Primer els que ha trobat la cerca, en ordre; després la resta.
    return [...clips].sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9))
  }, [clips, order])

  return (
    <div className="space-y-2 rounded-md border border-line p-3">
      <p className="text-sm font-semibold">Clip</p>
      {value ? (
        <div className="flex items-center gap-3">
          <video src={clipFileUrl(value.file)} muted className="aspect-video w-32 rounded bg-black object-cover" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-semibold">{value.title}</p>
            <p className="truncate text-xs text-muted">{value.credit || 'Material propi'}</p>
          </div>
          <Button onClick={() => setOpen((v) => !v)}>{open ? 'Tancar' : 'Canviar'}</Button>
        </div>
      ) : (
        <p className="text-sm text-muted">Tria un clip de la biblioteca.</p>
      )}
      {open && (
        <div className="space-y-2">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void search(q || `${scene.visual} ${scene.narration}`)
            }}
          >
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca per significat: «alumnes treballant en grup»" className={input} />
            <Button type="submit" disabled={busy}>
              Buscar
            </Button>
          </form>
          {error && <Notice>{error}</Notice>}
          {busy && clips == null && <p className="text-sm text-muted">Buscant els clips que millor encaixen…</p>}
          {clips && clips.length === 0 && (
            <p className="text-sm text-muted">
              La biblioteca és buida. Afig clips a la <Link to="/clips" className="underline">Biblioteca de clips</Link>.
            </p>
          )}
          <ul className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto">
            {/* Amb la biblioteca de TITAN hi ha milers de clips: només els més semblants. */}
            {sorted.slice(0, 60).map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(sceneClipFrom(c))
                    setOpen(false)
                  }}
                  className={`block w-full overflow-hidden rounded border text-left hover:border-accent ${value?.id === c.id ? 'border-accent' : 'border-line'}`}
                >
                  <img src={clipFileUrl(c.thumb)} alt="" loading="lazy" className="aspect-video w-full object-cover" />
                  <span className="block truncate px-1.5 py-1 text-xs">{c.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Edita només els camps que fa servir el disseny triat. */
function ContentEditor({ fields, content, onChange, layout }: { fields: (keyof SceneContent)[]; content: SceneContent; onChange: (p: Partial<SceneContent>) => void; layout?: LayoutId }) {
  const text = (k: 'kicker' | 'heading' | 'text' | 'value' | 'quote' | 'author', label: string, rows = 1) =>
    fields.includes(k) && (
      <Field key={k} label={label}>
        {rows > 1 ? (
          <textarea rows={rows} value={content[k] ?? ''} onChange={(e) => onChange({ [k]: e.target.value })} className={input} />
        ) : (
          <input value={content[k] ?? ''} onChange={(e) => onChange({ [k]: e.target.value })} className={input} />
        )}
      </Field>
    )
  const items = content.items ?? []
  const setItem = (i: number, patch: Partial<ContentItem>) => onChange({ items: items.map((it, k) => (k === i ? { ...it, ...patch } : it)) })
  const side = (k: 'left' | 'right', label: string) =>
    fields.includes(k) && (
      <div key={k} className="rounded-md border border-line p-2">
        <p className="mb-1 text-xs font-semibold text-muted">{label}</p>
        <input value={content[k]?.title ?? ''} onChange={(e) => onChange({ [k]: { title: e.target.value, items: content[k]?.items ?? [] } })} placeholder="Títol" className={`${input} mb-2`} />
        <textarea
          rows={3}
          value={(content[k]?.items ?? []).join('\n')}
          onChange={(e) => onChange({ [k]: { title: content[k]?.title ?? '', items: e.target.value.split('\n') } })}
          placeholder="Un punt per línia"
          className={input}
        />
      </div>
    )

  return (
    <div className="space-y-3">
      {text('kicker', 'Avantítol')}
      {text('heading', 'Títol', 2)}
      {text('value', 'Xifra')}
      {text('quote', 'Cita', 3)}
      {text('author', 'Autor')}
      {text('text', 'Text', 2)}
      {side('left', 'Columna esquerra')}
      {side('right', 'Columna dreta')}
      {fields.includes('items') && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Elements</p>
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border border-line p-2">
              <div className="space-y-1">
                <input value={it.title} onChange={(e) => setItem(i, { title: e.target.value })} placeholder={layout === 'timeline' ? 'Data o etapa' : 'Títol'} className={input} />
                <input value={it.text ?? ''} onChange={(e) => setItem(i, { text: e.target.value || undefined })} placeholder="Text (opcional)" className={input} />
                <div className="flex gap-2">
                  {layout !== 'timeline' && layout !== 'steps' && (
                    <select value={it.icon ?? ''} onChange={(e) => setItem(i, { icon: e.target.value || undefined })} className={input}>
                      <option value="">(sense icona)</option>
                      {ICONS.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  )}
                  {layout === 'bars' && (
                    <input type="number" value={it.value ?? 0} onChange={(e) => setItem(i, { value: Number(e.target.value) })} className={`${input} w-28`} aria-label="Valor" />
                  )}
                </div>
              </div>
              <IconBtn label="Llevar l’element" danger onClick={() => onChange({ items: items.filter((_, k) => k !== i) })}>
                <Trash2 size={16} />
              </IconBtn>
            </div>
          ))}
          {items.length < 6 && (
            <Button onClick={() => onChange({ items: [...items, { title: '' }] })}>
              <Plus size={16} /> Afegir un element
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

// --- 3. Vídeo --------------------------------------------------------------------------

function FinalStep({ project }: { project: ExplainerProject }) {
  const f = project.final!
  const v = f.updatedAt
  return (
    <Section
      title="Vídeo final"
      intro={`${Math.round(f.duration)} s · ${f.lufs != null ? `${f.lufs.toFixed(1)} LUFS` : 'volum sense mesurar'} · subtítols a part. Si canvies escenes, torna a «Crear el vídeo».`}
    >
      <video controls src={explainerFileUrl(project.id, f.file, v)} poster={explainerFileUrl(project.id, f.thumb, v)} className="w-full rounded-lg bg-black">
        <track kind="subtitles" srcLang="es" label="Español" src={explainerFileUrl(project.id, f.vtt, v)} />
      </video>
      <div className="mt-3 flex flex-wrap gap-2">
        {[
          { file: f.file, label: 'Vídeo (MP4)' },
          { file: f.srt, label: 'Subtítols (SRT)' },
          { file: f.vtt, label: 'Subtítols (VTT)' },
          { file: f.thumb, label: 'Miniatura' },
          ...(f.credits ? [{ file: f.credits, label: 'Crèdits dels clips' }] : []),
        ].map((d) => (
          <a key={d.file} href={explainerFileUrl(project.id, d.file, v)} download={d.file}>
            <Button>
              <Download size={16} /> {d.label}
            </Button>
          </a>
        ))}
      </div>
    </Section>
  )
}
