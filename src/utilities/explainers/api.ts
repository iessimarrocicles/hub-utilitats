import { useEffect, useRef, useState } from 'react'
import { serverUrl } from '../reels/auto/api'
import type { Job } from '../reels/auto/types'
import type { ExplainerProject, ExplainerScene, ExplainerSettings } from './types'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${serverUrl()}${path}`, init)
  } catch {
    throw new Error('No hi ha connexió amb el servidor local. Comprova que està en marxa.')
  }
  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    /* sense JSON */
  }
  if (!res.ok) throw new Error((data as { error?: string } | null)?.error || `El servidor ha respost amb l’error ${res.status}.`)
  return data as T
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const explainersApi = {
  list: () => request<ExplainerProject[]>('/api/explainers'),
  create: (input: { name: string; prompt: string; audience: string; minutes: number; settings: ExplainerSettings }) => request<Job>('/api/explainers', json('POST', input)),
  get: (id: string) => request<{ project: ExplainerProject; job: Job | null }>(`/api/explainers/${id}`),
  patch: (
    id: string,
    change: Partial<Pick<ExplainerProject, 'name' | 'title' | 'summary' | 'prompt' | 'audience' | 'minutes'>> & { scenes?: ExplainerScene[]; settings?: Partial<ExplainerSettings> },
  ) => request<ExplainerProject>(`/api/explainers/${id}`, json('PATCH', change)),
  remove: (id: string) => request<{ ok: true }>(`/api/explainers/${id}`, { method: 'DELETE' }),
  script: (id: string, change: { prompt?: string; audience?: string; minutes?: number }) => request<Job>(`/api/explainers/${id}/script`, json('POST', change)),
  scenes: (id: string) => request<Job>(`/api/explainers/${id}/scenes`, json('POST', {})),
  redo: (id: string, sceneId: string, instruction: string) => request<Job>(`/api/explainers/${id}/scenes/${sceneId}/redo`, json('POST', { instruction })),
  voice: (id: string) => request<Job>(`/api/explainers/${id}/voice`, json('POST', {})),
  render: (id: string) => request<Job>(`/api/explainers/${id}/render`, json('POST', {})),
  job: (jobId: string) => request<Job>(`/api/jobs/${jobId}`),
}

export function explainerFileUrl(id: string, file: string, version?: string): string {
  return `${serverUrl()}/files/explainers/${id}/${file.split('/').map(encodeURIComponent).join('/')}${version ? `?v=${encodeURIComponent(version)}` : ''}`
}

/** Segueix un treball fins que acaba. */
export function useExplainerJob(onFinish: (job: Job) => void) {
  const [job, setJob] = useState<Job | null>(null)
  const finish = useRef(onFinish)
  finish.current = onFinish
  useEffect(() => {
    if (!job || job.status !== 'running') return
    const t = setInterval(async () => {
      try {
        const next = await explainersApi.job(job.id)
        setJob(next)
        if (next.status !== 'running') finish.current(next)
      } catch (e) {
        const failed: Job = { ...job, status: 'error', error: e instanceof Error ? e.message : String(e) }
        setJob(failed)
        finish.current(failed)
      }
    }, 1500)
    return () => clearInterval(t)
  }, [job])
  return [job, setJob] as const
}
