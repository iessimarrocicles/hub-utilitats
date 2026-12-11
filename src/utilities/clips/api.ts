import { serverUrl } from '../reels/auto/api'
import type { Job } from '../reels/auto/types'
import type { Clip, ClipCandidate, ClipsMeta, StockSource } from './types'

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

export type ClipChange = Partial<Pick<Clip, 'title' | 'description' | 'tags' | 'favorite'>> & { inPoint?: number | null; outPoint?: number | null }

export const clipsApi = {
  meta: () => request<ClipsMeta>('/api/clips/meta'),
  list: () => request<Clip[]>('/api/clips'),
  syncTitan: () => request<Job>('/api/clips/titan/sync', json('POST', {})),
  semantic: (q: string) => request<{ id: string; score: number }[]>(`/api/clips/semantic?q=${encodeURIComponent(q)}`),
  saveKey: (source: StockSource, key: string) => request<{ ok: true }>(`/api/clips/keys/${source}`, json('PUT', { key })),
  search: (q: string, page = 1, source?: StockSource) =>
    request<{ results: ClipCandidate[]; errors: Partial<Record<StockSource, string>> }>(
      `/api/clips/search?q=${encodeURIComponent(q)}&page=${page}${source ? `&source=${source}` : ''}`,
    ),
  import: (c: Pick<ClipCandidate, 'source' | 'sourceId'>) => request<Job>('/api/clips/import', json('POST', { source: c.source, sourceId: c.sourceId })),
  upload: (file: File, fields: { title: string; tags: string; author: string; license: string; sourceUrl: string }) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.append(k, v)
    form.append('file', file)
    return request<Job>('/api/clips/upload', { method: 'POST', body: form })
  },
  patch: (id: string, change: ClipChange) => request<Clip>(`/api/clips/${id}`, json('PATCH', change)),
  remove: (id: string) => request<{ ok: true }>(`/api/clips/${id}`, { method: 'DELETE' }),
  scenes: (id: string) => request<Job>(`/api/clips/${id}/scenes`, { method: 'POST' }),
  split: (id: string, scenes: number[]) => request<Job>(`/api/clips/${id}/split`, json('POST', { scenes })),
  tag: (id: string) => request<Job>(`/api/clips/${id}/tag`, { method: 'POST' }),
  tagPending: () => request<Job>('/api/clips/tag-pending', { method: 'POST' }),
  job: (id: string) => request<Job>(`/api/jobs/${id}`),
}

export const clipFileUrl = (file: string) => `${serverUrl()}/files/clips/${encodeURIComponent(file)}`

export function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1).replace('.', ',')} GB`
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`
  return `${Math.round(n / 1024)} KB`
}
