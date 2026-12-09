/** Lògica pura per a dividir un clip en escenes a partir dels canvis de pla. */

export interface Span {
  start: number
  end: number
}

/** Moments de tall de l'eixida de «select='gt(scene,X)',showinfo» d'ffmpeg. */
export function parseShowinfoCuts(stderr: string): number[] {
  const cuts: number[] = []
  for (const m of stderr.matchAll(/pts_time:\s*([\d.]+)/g)) {
    const t = Number(m[1])
    if (Number.isFinite(t)) cuts.push(t)
  }
  return [...new Set(cuts)].sort((a, b) => a - b)
}

export interface SceneOptions {
  /** Les escenes més curtes s'ajunten amb la del costat. */
  minLength?: number
  /** Com a màxim tantes escenes: s'ajunten les més curtes. */
  max?: number
}

/**
 * Converteix els talls en trossos [inici, final). Els trossos massa curts s'ajunten amb
 * el veí més curt, perquè un pla de mig segon no serveix com a clip.
 */
export function scenesFromCuts(cuts: number[], duration: number, opts: SceneOptions = {}): Span[] {
  const minLength = opts.minLength ?? 2
  const max = Math.max(1, opts.max ?? 60)
  if (!(duration > 0)) return []
  const points = [0, ...cuts.filter((t) => t > 0.05 && t < duration - 0.05).sort((a, b) => a - b), duration]
  let spans: Span[] = []
  for (let i = 0; i < points.length - 1; i++) {
    if (points[i + 1] > points[i]) spans.push({ start: points[i], end: points[i + 1] })
  }
  const len = (s: Span) => s.end - s.start
  /** Ajunta el tros i amb el veí més curt. */
  const mergeAt = (i: number) => {
    const left = i > 0 ? spans[i - 1] : null
    const right = i < spans.length - 1 ? spans[i + 1] : null
    if (!left && !right) return
    if (left && (!right || len(left) <= len(right))) {
      left.end = spans[i].end
      spans.splice(i, 1)
    } else if (right) {
      right.start = spans[i].start
      spans.splice(i, 1)
    }
  }
  // Primer els massa curts, del més curt al més llarg.
  for (;;) {
    let shortest = -1
    for (let i = 0; i < spans.length; i++) {
      if (len(spans[i]) < minLength && (shortest < 0 || len(spans[i]) < len(spans[shortest]))) shortest = i
    }
    if (shortest < 0 || spans.length === 1) break
    mergeAt(shortest)
  }
  // Després, si n'hi ha massa, els més curts que queden.
  while (spans.length > max) {
    let shortest = 0
    for (let i = 1; i < spans.length; i++) if (len(spans[i]) < len(spans[shortest])) shortest = i
    mergeAt(shortest)
  }
  spans = spans.map((s) => ({ start: round(s.start), end: round(s.end) }))
  return spans
}

const round = (t: number) => Math.round(t * 100) / 100

/** On mirar un clip per a descriure'l: uns quants fotogrames repartits pel tros bo. */
export function sampleTimes(start: number, end: number, n = 4): number[] {
  const span = Math.max(0, end - start)
  if (span === 0) return [start]
  return Array.from({ length: n }, (_, i) => round(start + (span * (i + 0.5)) / n))
}
