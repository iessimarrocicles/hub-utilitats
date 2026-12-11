import { Check, ExternalLink, Film, HardDrive, KeyRound, Library, Loader2, Plus, Scissors, Search, Sparkles, Star, Trash2, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Button, Field, Notice, Section } from '../../components/ui'
import { useServer } from '../reels/auto/api'
import { formatSeconds, JobProgress, ServerStatus } from '../reels/auto/components'
import type { Job } from '../reels/auto/types'
import { clipFileUrl, clipsApi, formatBytes } from './api'
import { OWN_LICENSES, type Clip, type ClipCandidate, type ClipsMeta, type StockSource } from './types'

const input = 'w-full rounded-md border border-line bg-sunken px-3 py-2'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const SOURCE_LABEL: Record<Clip['source'], string> = { pexels: 'Pexels', pixabay: 'Pixabay', wikimedia: 'Wikimedia', youtube: 'YouTube', propi: 'Propi', titan: 'TITAN' }

export function ClipsPage() {
  const server = useServer()
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="mb-8">
        <h1 className="display text-5xl md:text-7xl">Biblioteca de clips</h1>
        <p className="mt-2 max-w-[64ch] text-muted">
          Busca vídeos amb llicència lliure a Pexels, Pixabay, Wikimedia Commons i YouTube (només Creative Commons), o puja els teus, i guarda’ls per a usar-los en els
          vídeos fets des d’un prompt. Els vídeos llargs es poden dividir en escenes, i Claude els pot mirar i posar-los títol i etiquetes. Cada clip recorda d’on ve i a
          qui s’ha de citar.
        </p>
      </header>
      <ServerStatus state={server.state} health={server.health} permission={server.permission} onRetry={() => void server.check()} />
      {server.state === 'online' && <Content />}
    </div>
  )
}

/** Segueix diversos treballs alhora (importacions en paral·lel). */
function useJobs(onDone: () => void) {
  const [jobs, setJobs] = useState<Record<string, Job>>({})
  const done = useRef(onDone)
  done.current = onDone
  const running = Object.entries(jobs).filter(([, j]) => j.status === 'running')
  const runningKey = running.map(([k]) => k).join(',')
  useEffect(() => {
    if (!runningKey) return
    const t = setInterval(async () => {
      const updates: Record<string, Job> = {}
      let finished = false
      for (const [k, j] of Object.entries(jobs)) {
        if (j.status !== 'running') continue
        try {
          updates[k] = await clipsApi.job(j.id)
        } catch (e) {
          updates[k] = { ...j, status: 'error', error: errText(e) }
        }
        if (updates[k].status !== 'running') finished = true
      }
      setJobs((prev) => ({ ...prev, ...updates }))
      if (finished) done.current()
    }, 1500)
    return () => clearInterval(t)
  }, [runningKey, jobs])
  const track = useCallback((key: string, job: Job) => setJobs((prev) => ({ ...prev, [key]: job })), [])
  return { jobs, track }
}

type Tab = 'biblioteca' | 'buscar' | 'pujar'

function Content() {
  const [meta, setMeta] = useState<ClipsMeta | null>(null)
  const [clips, setClips] = useState<Clip[]>([])
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('biblioteca')
  const load = useCallback(async () => {
    try {
      const [m, l] = await Promise.all([clipsApi.meta(), clipsApi.list()])
      setMeta(m)
      setClips(l)
    } catch (e) {
      setError(errText(e))
    }
  }, [])
  useEffect(() => void load(), [load])
  const { jobs, track } = useJobs(() => void load())
  const anyKey = meta && Object.values(meta.sources).some((s) => s.ready)

  const tabs: { id: Tab; label: string; icon: typeof Film }[] = [
    { id: 'biblioteca', label: `La teua biblioteca${meta ? ` (${meta.count})` : ''}`, icon: Library },
    { id: 'buscar', label: 'Buscar clips', icon: Search },
    { id: 'pujar', label: 'Pujar un vídeo', icon: Upload },
  ]

  return (
    <>
      {error && <Notice>{error}</Notice>}
      {meta && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
          <HardDrive size={16} /> Els clips es guarden a <code className="font-mono">{meta.dir}</code> · ocupen {formatBytes(meta.bytes)}
          {meta.freeBytes != null && <> · queden {formatBytes(meta.freeBytes)} lliures al disc</>}
        </p>
      )}
      {meta && <TitanPanel meta={meta} jobs={jobs} track={track} />}
      {meta && <KeysPanel meta={meta} onSaved={load} />}
      <nav className="flex flex-wrap gap-2" aria-label="Seccions de la biblioteca">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold ${tab === t.id ? 'bg-accent text-accent-ink' : 'border border-line bg-panel hover:border-accent'}`}
          >
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </nav>
      {/* Els clips de TITAN es gestionen al servidor: ací només es llisten els locals. */}
      {tab === 'biblioteca' && (
        <LibraryTab clips={clips.filter((c) => c.source !== 'titan')} onChange={load} onSearch={() => setTab('buscar')} jobs={jobs} track={track} />
      )}
      {tab === 'buscar' &&
        (anyKey ? <SearchTab meta={meta} jobs={jobs} track={track} /> : <Notice>No hi ha cap font disponible.</Notice>)}
      {tab === 'pujar' && <UploadTab jobs={jobs} track={track} />}
    </>
  )
}

/** La biblioteca del servidor TITAN: estat i sincronització. Els seus clips tenen prioritat als vídeos. */
function TitanPanel({ meta, jobs, track }: { meta: ClipsMeta; jobs: Record<string, Job>; track: (key: string, job: Job) => void }) {
  const [error, setError] = useState('')
  const t = meta.titan
  if (!t?.enabled) return null
  const job = jobs['titan-sync']
  const when = t.syncedAt ? new Date(t.syncedAt).toLocaleString('ca-ES', { dateStyle: 'medium', timeStyle: 'short' }) : null
  return (
    <Section
      title="Biblioteca de TITAN"
      intro={
        <>
          Els clips de <code className="font-mono">{t.host}:{t.dir}</code> tenen prioritat quan es trien clips per als vídeos. El catàleg es llig per SSH i cada vídeo
          només es copia quan es fa servir.
        </>
      }
      aside={
        <Button
          variant={t.count ? 'ghost' : 'primary'}
          disabled={job?.status === 'running'}
          onClick={async () => {
            setError('')
            try {
              track('titan-sync', await clipsApi.syncTitan())
            } catch (e) {
              setError(errText(e))
            }
          }}
        >
          <Library size={16} /> {t.count ? 'Sincronitzar' : 'Connectar i llegir el catàleg'}
        </Button>
      }
    >
      <p className="text-sm text-muted">
        {t.count ? `${t.count.toLocaleString('ca-ES')} clips · última sincronització: ${when}` : 'Encara no s’ha llegit el catàleg. La primera vegada tarda uns minuts (miniatures i cerca per significat).'}
      </p>
      {error && (
        <div className="mt-2">
          <Notice>{error}</Notice>
        </div>
      )}
      {job && (
        <div className="mt-3">
          <JobProgress job={job} />
        </div>
      )}
    </Section>
  )
}

function KeysPanel({ meta, onSaved }: { meta: ClipsMeta; onSaved: () => void }) {
  const missing = (Object.keys(meta.sources) as StockSource[]).filter((s) => meta.sources[s].needsKey && !meta.sources[s].ready)
  if (missing.length === 0) return null
  return (
    <Section
      title="Claus de les fonts"
      intro="Wikimedia Commons ja funciona sense clau. Pexels, Pixabay i YouTube donen una clau gratuïta: crea un compte, demana la clau d’API i enganxa-la ací. Es guarda només al teu ordinador (.env)."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {missing.map((s) => (
          <KeyForm key={s} source={s} info={meta.sources[s]} onSaved={onSaved} />
        ))}
      </div>
    </Section>
  )
}

function KeyForm({ source, info, onSaved }: { source: StockSource; info: ClipsMeta['sources'][StockSource]; onSaved: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await clipsApi.saveKey(source, key.trim())
      onSaved()
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={save} className="space-y-2 rounded-lg border border-line bg-sunken p-4">
      <p className="font-semibold">{info.name}</p>
      {source === 'pexels' && <p className="text-sm text-muted">Ara mateix Pexels no dona claus noves. Quan les tornen a obrir, només caldrà enganxar-la ací.</p>}
      {source === 'youtube' && (
        <ol className="list-decimal space-y-0.5 pl-5 text-sm text-muted">
          <li>A Google Cloud Console, crea un projecte (o tria’n un).</li>
          <li>Activa la «YouTube Data API v3».</li>
          <li>A «Credencials», crea una «Clau d’API» i copia-la.</li>
          <li>Dona per a unes 100 cerques al dia. Només es busquen vídeos Creative Commons.</li>
        </ol>
      )}
      <a href={info.keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-accent">
        Aconseguir la clau <ExternalLink size={14} />
      </a>
      <div className="flex gap-2">
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Enganxa la clau" className={input} aria-label={`Clau de ${info.name}`} />
        <Button type="submit" variant="primary" disabled={busy || key.trim().length < 10}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />} Desar
        </Button>
      </div>
      {error && <Notice>{error}</Notice>}
    </form>
  )
}

// --- Cerca --------------------------------------------------------------------

function SearchTab({ meta, jobs, track }: { meta: ClipsMeta; jobs: Record<string, Job>; track: (k: string, j: Job) => void }) {
  const [q, setQ] = useState('')
  const [source, setSource] = useState<'' | StockSource>('')
  const [results, setResults] = useState<ClipCandidate[]>([])
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function run(nextPage: number) {
    setBusy(true)
    setError('')
    try {
      const r = await clipsApi.search(q.trim(), nextPage, source || undefined)
      setResults((prev) => (nextPage === 1 ? r.results : [...prev, ...r.results]))
      setPage(nextPage)
      setDone(r.results.length === 0)
      const errs = Object.entries(r.errors)
      if (errs.length) setError(errs.map(([s, m]) => `${SOURCE_LABEL[s as StockSource]}: ${m}`).join(' · '))
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Buscar clips" intro="Totes les fonts tenen llicència per a reutilitzar els vídeos; els de Wikimedia i YouTube obliguen a citar l’autor, i els crèdits es posaran sols. Els de YouTube solen ser llargs: després els pots dividir en escenes. En anglés trobaràs molts més resultats (classroom, teacher, laptop…).">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void run(1)
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Per exemple: students working on laptops" className="min-w-0 flex-1 basis-64 rounded-md border border-line bg-sunken px-3 py-2" aria-label="Què busques" />
        <select value={source} onChange={(e) => setSource(e.target.value as '' | StockSource)} className="rounded-md border border-line bg-sunken px-3 py-2" style={{ width: 'auto' }} aria-label="Font">
          <option value="">Totes les fonts</option>
          {(Object.keys(meta.sources) as StockSource[])
            .filter((s) => meta.sources[s].ready)
            .map((s) => (
              <option key={s} value={s}>
                {meta.sources[s].name}
              </option>
            ))}
        </select>
        <Button type="submit" variant="primary" disabled={busy || q.trim().length < 2}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Buscar
        </Button>
      </form>
      {error && (
        <div className="mt-3">
          <Notice>{error}</Notice>
        </div>
      )}
      {results.length > 0 && (
        <>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((c) => {
              const key = `${c.source}:${c.sourceId}`
              return <CandidateCard key={key} c={c} job={jobs[key]} onImport={async () => track(key, await clipsApi.import(c))} />
            })}
          </ul>
          {!done && (
            <div className="mt-4 text-center">
              <Button onClick={() => void run(page + 1)} disabled={busy}>
                {busy && <Loader2 size={16} className="animate-spin" />} Més resultats
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  )
}

function CandidateCard({ c, job, onImport }: { c: ClipCandidate; job?: Job; onImport: () => Promise<void> }) {
  const [hover, setHover] = useState(false)
  const [error, setError] = useState('')
  const added = c.inLibrary || job?.status === 'done'
  return (
    <li className="overflow-hidden rounded-lg border border-line bg-sunken">
      <div className="relative aspect-video bg-panel" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        {hover && c.preview ? (
          <video src={c.preview} autoPlay muted loop playsInline className="h-full w-full object-cover" />
        ) : (
          <img src={c.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
        )}
        <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 font-mono text-xs text-white">{formatSeconds(c.duration)}</span>
        <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white">{SOURCE_LABEL[c.source]}</span>
      </div>
      <div className="space-y-2 p-3">
        <p className="truncate font-semibold" title={c.title}>
          {c.title}
        </p>
        <p className="truncate text-xs text-muted">
          {c.width > 0 && `${c.width}×${c.height} · `}de{' '}
          {c.authorUrl ? (
            <a href={c.authorUrl} target="_blank" rel="noreferrer" className="underline">
              {c.author}
            </a>
          ) : (
            c.author
          )}{' '}
          ·{' '}
          <a href={c.license.url} target="_blank" rel="noreferrer" className="underline">
            {c.license.name}
          </a>
        </p>
        {job?.status === 'running' ? (
          <JobProgress job={job} />
        ) : added ? (
          <p className="inline-flex items-center gap-1 text-sm font-semibold text-ok">
            <Check size={16} /> A la biblioteca
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              onClick={async () => {
                setError('')
                try {
                  await onImport()
                } catch (e) {
                  setError(errText(e))
                }
              }}
            >
              <Plus size={16} /> Afegir
            </Button>
            <a href={c.pageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
              Original <ExternalLink size={14} />
            </a>
          </div>
        )}
        {job?.status === 'error' && <JobProgress job={job} />}
        {error && <Notice>{error}</Notice>}
      </div>
    </li>
  )
}

// --- Biblioteca -----------------------------------------------------------------

type Track = (k: string, j: Job) => void

function LibraryTab({ clips, onChange, onSearch, jobs, track }: { clips: Clip[]; onChange: () => void; onSearch: () => void; jobs: Record<string, Job>; track: Track }) {
  const [filter, setFilter] = useState('')
  const [tagError, setTagError] = useState('')
  const [semantic, setSemantic] = useState(false)
  const [ranked, setRanked] = useState<Map<string, number> | null>(null)
  const [searching, setSearching] = useState(false)
  const pending = clips.filter((c) => !c.autoTagged).length

  async function searchMeaning() {
    if (filter.trim().length < 2) return setRanked(null)
    setSearching(true)
    setTagError('')
    try {
      const r = await clipsApi.semantic(filter.trim())
      setRanked(new Map(r.map((x) => [x.id, x.score])))
    } catch (e) {
      setTagError(errText(e))
    } finally {
      setSearching(false)
    }
  }
  const tagAll = jobs['tag-all']
  const [onlyFav, setOnlyFav] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const shown = useMemo(() => {
    if (semantic && ranked) {
      // Per significat: els que s'assemblen, del més semblant al menys.
      return clips.filter((c) => ranked.has(c.id) && (!onlyFav || c.favorite)).sort((a, b) => ranked.get(b.id)! - ranked.get(a.id)!)
    }
    const words = semantic ? [] : filter.toLowerCase().split(/\s+/).filter(Boolean)
    return clips.filter((c) => {
      if (onlyFav && !c.favorite) return false
      const hay = `${c.title} ${c.description} ${c.tags.join(' ')} ${c.author ?? ''}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [clips, filter, onlyFav, semantic, ranked])
  const current = clips.find((c) => c.id === open)

  if (clips.length === 0) {
    return (
      <Section title="La teua biblioteca">
        <p className="text-muted">Encara no hi ha cap clip.</p>
        <div className="mt-3">
          <Button variant="primary" onClick={onSearch}>
            <Search size={16} /> Buscar el primer
          </Button>
        </div>
      </Section>
    )
  }

  return (
    <Section title="La teua biblioteca">
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (semantic) void searchMeaning()
        }}
      >
        <input
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            if (semantic) setRanked(null)
          }}
          placeholder={semantic ? 'Descriu què busques i prem Intro: «alumnes treballant en grup»' : 'Filtra per títol, etiqueta o autor'}
          className="min-w-0 flex-1 basis-64 rounded-md border border-line bg-sunken px-3 py-2"
          aria-label="Filtrar clips"
        />
        <label className="inline-flex items-center gap-2 text-sm" title="Troba clips pel que volen dir, encara que no tinguen les mateixes paraules, i en qualsevol idioma">
          <input
            type="checkbox"
            checked={semantic}
            onChange={(e) => {
              setSemantic(e.target.checked)
              setRanked(null)
            }}
          />{' '}
          Per significat
        </label>
        {semantic && (
          <Button type="submit" disabled={searching || filter.trim().length < 2}>
            {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Buscar
          </Button>
        )}
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyFav} onChange={(e) => setOnlyFav(e.target.checked)} /> Només preferits
        </label>
        {pending > 0 && tagAll?.status !== 'running' && (
          <Button
            onClick={async () => {
              setTagError('')
              try {
                track('tag-all', await clipsApi.tagPending())
              } catch (e) {
                setTagError(errText(e))
              }
            }}
            title="Claude mira cada clip i n’escriu el títol, la descripció i les etiquetes"
          >
            <Sparkles size={16} /> Etiquetar amb Claude ({pending} {pending === 1 ? 'pendent' : 'pendents'})
          </Button>
        )}
      </form>
      {semantic && searching && ranked == null && <p className="mt-2 text-sm text-muted">La primera cerca tarda uns segons: s’està preparant el model.</p>}
      {tagAll && tagAll.status !== 'done' && (
        <div className="mt-3">
          <JobProgress job={tagAll} />
        </div>
      )}
      {tagError && (
        <div className="mt-3">
          <Notice>{tagError}</Notice>
        </div>
      )}
      {current && (
        <div className="mt-4">
          <ClipDetail key={current.id} clip={current} clips={clips} onClose={() => setOpen(null)} onChange={onChange} onOpen={setOpen} jobs={jobs} track={track} />
        </div>
      )}
      <ul className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => setOpen(c.id)}
              className={`block w-full overflow-hidden rounded-lg border text-left hover:border-accent ${open === c.id ? 'border-accent' : 'border-line'} bg-sunken`}
            >
              <div className="relative aspect-video bg-panel">
                <img src={clipFileUrl(c.thumb)} alt="" loading="lazy" className="h-full w-full object-cover" />
                <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 font-mono text-xs text-white">
                  {formatSeconds(c.outPoint != null || c.inPoint != null ? (c.outPoint ?? c.duration) - (c.inPoint ?? 0) : c.duration)}
                </span>
                {c.favorite && <Star size={16} className="absolute left-1 top-1 fill-take-amber text-take-amber" />}
                {c.autoTagged && <Sparkles size={14} className="absolute right-1 top-1 text-white drop-shadow" aria-label="Etiquetat per Claude" />}
              </div>
              <div className="p-2">
                <p className="truncate text-sm font-semibold">{c.title}</p>
                <p className="truncate text-xs text-muted">
                  {SOURCE_LABEL[c.source]}
                  {c.tags.length > 0 && ` · ${c.tags.slice(0, 4).join(', ')}`}
                </p>
              </div>
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="mt-4 text-muted">Cap clip coincideix amb el filtre.</p>}
      {semantic && !ranked && filter.trim().length >= 2 && !searching && <p className="mt-2 text-sm text-muted">Prem Intro o «Buscar» per a buscar per significat.</p>}
    </Section>
  )
}

function ClipDetail({
  clip,
  clips,
  onClose,
  onChange,
  onOpen,
  jobs,
  track,
}: {
  clip: Clip
  clips: Clip[]
  onClose: () => void
  onChange: () => void
  onOpen: (id: string) => void
  jobs: Record<string, Job>
  track: Track
}) {
  const video = useRef<HTMLVideoElement>(null)
  const parent = clip.parentId ? clips.find((c) => c.id === clip.parentId) : undefined
  const tagJob = jobs[`tag:${clip.id}`]
  const scenesJob = jobs[`scenes:${clip.id}`]
  const splitJob = jobs[`split:${clip.id}`]
  const working = [tagJob, scenesJob, splitJob, jobs['tag-all']].some((j) => j?.status === 'running')
  async function start(key: string, call: () => Promise<Job>) {
    setError('')
    try {
      track(key, await call())
    } catch (e) {
      setError(errText(e))
    }
  }
  const [title, setTitle] = useState(clip.title)
  const [tags, setTags] = useState(clip.tags.join(', '))
  const [description, setDescription] = useState(clip.description)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  // Quan Claude canvia el clip, els camps es posen al dia.
  useEffect(() => {
    setTitle(clip.title)
    setTags(clip.tags.join(', '))
    setDescription(clip.description)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.title, clip.tags.join(','), clip.description])

  async function patch(change: Parameters<typeof clipsApi.patch>[1]) {
    setError('')
    setSaved(false)
    try {
      await clipsApi.patch(clip.id, change)
      setSaved(true)
      onChange()
    } catch (e) {
      setError(errText(e))
    }
  }
  const now = () => Math.round((video.current?.currentTime ?? 0) * 10) / 10
  const playRange = () => {
    const v = video.current
    if (!v) return
    v.currentTime = clip.inPoint ?? 0
    void v.play()
  }
  // Atura la reproducció en arribar al final marcat.
  const onTime = () => {
    const v = video.current
    if (v && clip.outPoint != null && v.currentTime >= clip.outPoint && !v.paused) v.pause()
  }

  return (
    <div className="grid gap-4 rounded-lg border border-accent bg-sunken p-4 lg:grid-cols-[3fr_2fr]">
      <div className="space-y-2">
        <video ref={video} src={clipFileUrl(clip.file)} controls onTimeUpdate={onTime} className="aspect-video w-full rounded bg-black" />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">Tros bo:</span>
          <span className="font-mono">
            {formatSeconds(clip.inPoint ?? 0)} – {formatSeconds(clip.outPoint ?? clip.duration)}
          </span>
          <Button onClick={() => void patch({ inPoint: now() })}>Inici ací</Button>
          <Button onClick={() => void patch({ outPoint: now() })}>Final ací</Button>
          <Button onClick={playRange}>Reproduir el tros</Button>
          {(clip.inPoint != null || clip.outPoint != null) && <Button onClick={() => void patch({ inPoint: null, outPoint: null })}>Tot el clip</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
          <Button onClick={() => void start(`tag:${clip.id}`, () => clipsApi.tag(clip.id))} disabled={working}>
            <Sparkles size={16} /> {clip.autoTagged ? 'Tornar a etiquetar amb Claude' : 'Etiquetar amb Claude'}
          </Button>
          <Button onClick={() => void start(`scenes:${clip.id}`, () => clipsApi.scenes(clip.id))} disabled={working}>
            <Scissors size={16} /> {clip.scenes ? 'Tornar a buscar escenes' : 'Dividir en escenes'}
          </Button>
        </div>
        {[tagJob, scenesJob, splitJob].map((j) => j && j.status !== 'done' && <JobProgress key={j.id} job={j} />)}
        {clip.scenes && clip.scenes.length > 0 && (
          <ScenesPanel
            key={clip.scenes.map((s) => s.start).join(',')}
            clip={clip}
            clips={clips}
            busy={working}
            onOpen={onOpen}
            onSeek={(t) => {
              const v = video.current
              if (v) {
                v.currentTime = t
                void v.play()
              }
            }}
            onSplit={(idx) => void start(`split:${clip.id}`, () => clipsApi.split(clip.id, idx))}
          />
        )}
      </div>
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => void patch({ favorite: !clip.favorite })}
            className="inline-flex items-center gap-1 text-sm font-semibold"
            aria-pressed={clip.favorite}
          >
            <Star size={18} className={clip.favorite ? 'fill-take-amber text-take-amber' : 'text-muted'} /> {clip.favorite ? 'Preferit' : 'Marcar com a preferit'}
          </button>
          <button type="button" onClick={onClose} className="text-muted hover:text-ink" aria-label="Tancar">
            <X size={20} />
          </button>
        </div>
        <Field label="Títol">
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
        </Field>
        <Field label="Etiquetes" hint="Separades per comes. Serviran per a trobar el clip quan es faça un vídeo.">
          <input value={tags} onChange={(e) => setTags(e.target.value)} className={input} />
        </Field>
        <Field label="Descripció">
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={input} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => void patch({ title, tags: tags.split(','), description })}>
            Desar
          </Button>
          {saved && <span className="text-sm text-ok">Desat</span>}
          <Button
            variant="danger"
            className="ml-auto"
            onClick={async () => {
              if (!confirm(`Vols esborrar «${clip.title}» de la biblioteca?`)) return
              try {
                await clipsApi.remove(clip.id)
                onClose()
                onChange()
              } catch (e) {
                setError(errText(e))
              }
            }}
          >
            <Trash2 size={16} /> Esborrar
          </Button>
        </div>
        {error && <Notice>{error}</Notice>}
        <dl className="space-y-1 border-t border-line pt-3 text-sm">
          <div>
            <dt className="inline font-semibold">Llicència: </dt>
            <dd className="inline">
              {clip.license.url ? (
                <a href={clip.license.url} target="_blank" rel="noreferrer" className="underline">
                  {clip.license.name}
                </a>
              ) : (
                clip.license.name
              )}
              {clip.license.attributionRequired && ' (cal citar l’autor)'}
            </dd>
          </div>
          {clip.attribution && (
            <div>
              <dt className="inline font-semibold">Crèdit: </dt>
              <dd className="inline">{clip.attribution}</dd>
            </div>
          )}
          {parent && (
            <div>
              <dt className="inline font-semibold">Escena de: </dt>
              <dd className="inline">
                <button type="button" className="underline" onClick={() => onOpen(parent.id)}>
                  {parent.title}
                </button>
              </dd>
            </div>
          )}
          <div>
            <dt className="inline font-semibold">Vídeo: </dt>
            <dd className="inline">
              {clip.width}×{clip.height}, {formatSeconds(clip.duration)}
              {clip.sourceUrl && (
                <>
                  {' · '}
                  <a href={clip.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                    original a {SOURCE_LABEL[clip.source]}
                  </a>
                </>
              )}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  )
}

function ScenesPanel({
  clip,
  clips,
  busy,
  onSeek,
  onSplit,
  onOpen,
}: {
  clip: Clip
  clips: Clip[]
  busy: boolean
  onSeek: (t: number) => void
  onSplit: (indices: number[]) => void
  onOpen: (id: string) => void
}) {
  const scenes = clip.scenes ?? []
  const exists = new Set(clips.map((c) => c.id))
  const made = (i: number) => !!scenes[i].clipId && exists.has(scenes[i].clipId!)
  const free = scenes.map((_, i) => i).filter((i) => !made(i))
  const [picked, setPicked] = useState<Set<number>>(() => new Set(free))
  const toggle = (i: number) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  const chosen = free.filter((i) => picked.has(i))
  return (
    <div className="space-y-2 rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">
          {scenes.length} {scenes.length === 1 ? 'escena' : 'escenes'}
        </p>
        <span className="text-sm text-muted">Tria les que vols com a clips separats. Fes clic a la imatge per a veure-la.</span>
        {free.length > 0 && (
          <button type="button" className="text-sm underline" onClick={() => setPicked(new Set(chosen.length === free.length ? [] : free))}>
            {chosen.length === free.length ? 'Cap' : 'Totes'}
          </button>
        )}
      </div>
      <ul className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
        {scenes.map((s, i) => (
          <li key={s.thumb} className={`overflow-hidden rounded border ${picked.has(i) && !made(i) ? 'border-accent' : 'border-line'}`}>
            <button type="button" onClick={() => onSeek(s.start)} className="block w-full" aria-label={`Veure l’escena ${i + 1}`}>
              <img src={clipFileUrl(s.thumb)} alt="" loading="lazy" className="aspect-video w-full object-cover" />
            </button>
            <div className="flex items-center gap-1 px-1.5 py-1 text-xs">
              {made(i) ? (
                <button type="button" className="inline-flex items-center gap-1 font-semibold text-ok" onClick={() => onOpen(s.clipId!)}>
                  <Check size={12} /> Clip fet
                </button>
              ) : (
                <label className="inline-flex items-center gap-1">
                  <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} /> {i + 1}
                </label>
              )}
              <span className="ml-auto font-mono text-muted">{formatSeconds(s.end - s.start)}</span>
            </div>
          </li>
        ))}
      </ul>
      {free.length > 0 && (
        <Button variant="primary" disabled={busy || chosen.length === 0} onClick={() => onSplit(chosen)}>
          <Scissors size={16} /> Crear {chosen.length} {chosen.length === 1 ? 'clip' : 'clips'}
        </Button>
      )}
    </div>
  )
}

// --- Pujada -----------------------------------------------------------------------

function UploadTab({ jobs, track }: { jobs: Record<string, Job>; track: (k: string, j: Job) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState('')
  const [author, setAuthor] = useState('')
  const [license, setLicense] = useState(OWN_LICENSES[0].id)
  const [sourceUrl, setSourceUrl] = useState('')
  const [error, setError] = useState('')
  const [jobKey, setJobKey] = useState<string | null>(null)
  const job = jobKey ? jobs[jobKey] : undefined
  const needsAuthor = OWN_LICENSES.find((l) => l.id === license)?.attributionRequired

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!file) return
    setError('')
    try {
      const j = await clipsApi.upload(file, { title, tags, author, license, sourceUrl })
      const key = `pujada:${j.id}`
      track(key, j)
      setJobKey(key)
      setFile(null)
      setTitle('')
      setTags('')
    } catch (err) {
      setError(errText(err))
    }
  }

  return (
    <Section title="Pujar un vídeo" intro="Gravacions teues o vídeos amb llicència lliure (Creative Commons) que ja tingues. Es converteixen a 1080p i es guarden a la biblioteca.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Vídeo">
          <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block" />
        </Field>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Títol (opcional)">
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
          </Field>
          <Field label="Etiquetes" hint="Separades per comes.">
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="aula, alumnes, ordinador" className={input} />
          </Field>
          <Field label="Llicència">
            <select value={license} onChange={(e) => setLicense(e.target.value)} className={input}>
              {OWN_LICENSES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={needsAuthor ? 'Autor (obligatori)' : 'Autor (opcional)'}>
            <input value={author} onChange={(e) => setAuthor(e.target.value)} required={needsAuthor} className={input} />
          </Field>
          {license !== 'propi' && (
            <Field label="Adreça de l’original (opcional)">
              <input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} className={input} />
            </Field>
          )}
        </div>
        <Button type="submit" variant="primary" disabled={!file || job?.status === 'running'}>
          <Upload size={16} /> Afegir a la biblioteca
        </Button>
      </form>
      {error && (
        <div className="mt-3">
          <Notice>{error}</Notice>
        </div>
      )}
      {job && (
        <div className="mt-4">
          {job.status === 'done' ? (
            <p className="inline-flex items-center gap-1 font-semibold text-ok">
              <Check size={16} /> Afegit a la biblioteca
            </p>
          ) : (
            <JobProgress job={job} />
          )}
        </div>
      )}
    </Section>
  )
}
