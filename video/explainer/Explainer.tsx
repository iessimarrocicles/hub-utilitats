import { useMemo } from 'react'
import { AbsoluteFill, Html5Audio, Sequence, interpolate, useCurrentFrame, useVideoConfig } from 'remotion'
import type { ExplainerInput, ExplainerScene } from '../../src/utilities/explainers/types.ts'
import type { SceneAudio, Storyboard, StyleTemplate } from '../../src/utilities/tutorials/types.ts'
import { Backdrop, Intro, Outro } from '../components/Cards.tsx'
import { fontFamily, loadTemplateFonts } from '../fonts.ts'
import { FPS } from '../lib/timeline.ts'
import { videoCredits } from '../../src/utilities/explainers/clips.ts'
import { SceneLayout } from './Layouts.tsx'
import { buildExplainerTimeline, SCENE_VOICE_DELAY, sceneDuration } from './timeline.ts'

const frames = (s: number) => Math.round(s * FPS)

/** El vídeo complet: intro, escenes amb la seua veu i tancament. */
export function Explainer(input: ExplainerInput) {
  const timeline = useMemo(() => buildExplainerTimeline(input), [input])
  const t = input.template
  loadTemplateFonts([t.fonts.title, t.fonts.body])
  const board = { title: input.title, summary: input.summary } as Storyboard
  const sceneBy = new Map(input.scenes.map((s) => [s.id, s]))

  return (
    <AbsoluteFill style={{ background: t.colors.background }}>
      <Backdrop t={t} />
      {timeline.segments.map((seg, i) => (
        <Sequence key={i} from={frames(seg.from)} durationInFrames={Math.max(1, frames(seg.duration))} premountFor={30}>
          {seg.kind === 'intro' && <Intro t={t} board={board} duration={seg.duration} kicker="En pocos minutos" />}
          {seg.kind === 'credits' && <Credits t={t} lines={videoCredits(input.scenes)} duration={seg.duration} />}
          {seg.kind === 'outro' && <Outro t={t} board={board} duration={seg.duration} closing="¡Gracias por verlo!" />}
          {seg.kind === 'scene' && (
            <SceneFrame
              scene={sceneBy.get(seg.sceneId!)!}
              t={t}
              duration={seg.duration}
              audio={input.audio.find((a) => a.sceneId === seg.sceneId)}
              captions={input.captions}
              first={i === 0}
              clipBase={input.clipBase}
            />
          )}
        </Sequence>
      ))}
      {timeline.voices.map((v) => (
        <Sequence key={v.sceneId} from={frames(v.at)} durationInFrames={Math.max(1, frames(v.duration) + 6)}>
          <Html5Audio src={v.src} />
        </Sequence>
      ))}
      <Progress segments={timeline.segments} total={timeline.duration} t={t} />
    </AbsoluteFill>
  )
}

/** Una escena amb la seua entrada, subtítols i (en la previsualització) la seua veu. */
function SceneFrame({
  scene,
  t,
  duration,
  audio,
  captions,
  first,
  clipBase,
}: {
  scene: ExplainerScene
  t: StyleTemplate
  duration: number
  audio?: SceneAudio
  captions: boolean
  first?: boolean
  clipBase?: string
}) {
  const frame = useCurrentFrame()
  const { fps, width } = useVideoConfig()
  const p = first ? 1 : interpolate(frame, [0, 0.4 * fps], [0, 1], { extrapolateRight: 'clamp', easing: (x) => 1 - Math.pow(1 - x, 3) })
  let style: React.CSSProperties = { opacity: p }
  if (t.transition === 'slide') style = { ...style, transform: `translateX(${(1 - p) * width * 0.05}px)` }
  if (t.transition === 'zoom') style = { ...style, transform: `scale(${1.04 - 0.04 * p})` }
  if (t.transition === 'wipe') style = { clipPath: `inset(0 ${(1 - p) * 100}% 0 0)` }
  return (
    <AbsoluteFill style={style}>
      <SceneLayout scene={scene} t={t} duration={duration} clipBase={clipBase} />
      {captions && audio && <Captions audio={audio} t={t} />}
    </AbsoluteFill>
  )
}

/** Subtítols per blocs curts amb la paraula que sona ressaltada. */
function Captions({ audio, t }: { audio: SceneAudio; t: StyleTemplate }) {
  const frame = useCurrentFrame()
  const { fps, width, height } = useVideoConfig()
  const vertical = height > width
  const local = frame / fps - SCENE_VOICE_DELAY
  if (local < 0 || local > audio.duration + 0.2) return null
  const maxChars = vertical ? 26 : 50
  const chunks: (typeof audio.words)[] = []
  let cur: typeof audio.words = []
  for (const w of audio.words) {
    const len = cur.reduce((n, x) => n + x.w.length + 1, 0)
    if (cur.length && (len + w.w.length > maxChars || /[.!?]$/.test(cur.at(-1)!.w))) {
      chunks.push(cur)
      cur = []
    }
    cur.push(w)
  }
  if (cur.length) chunks.push(cur)
  const chunk = chunks.find((c) => local <= c.at(-1)!.end + 0.25) ?? chunks.at(-1)
  if (!chunk) return null
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: vertical ? 160 : 60 }}>
      <div
        style={{
          maxWidth: vertical ? 960 : 1500,
          padding: t.captions.box ? '10px 24px' : 0,
          borderRadius: 14,
          background: t.captions.box ? 'rgba(10,12,20,0.72)' : 'transparent',
          textAlign: 'center',
          fontFamily: fontFamily(t.fonts.body),
          fontWeight: 700,
          fontSize: vertical ? t.captions.size * 1.1 : t.captions.size * 0.85,
          lineHeight: 1.25,
          color: '#fff',
          textShadow: t.captions.box ? 'none' : '0 3px 12px rgba(0,0,0,0.9)',
        }}
      >
        {chunk.map((w, i) => (
          <span key={i} style={{ color: local >= w.start && local < w.end + 0.08 ? t.colors.accent : '#fff' }}>
            {w.w}
            {i < chunk.length - 1 ? ' ' : ''}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  )
}

/** Crèdits dels clips reals que s'han usat. */
function Credits({ t, lines, duration }: { t: StyleTemplate; lines: string[]; duration: number }) {
  const frame = useCurrentFrame()
  const { fps, width, height } = useVideoConfig()
  const vertical = height > width
  const opacity = interpolate(frame, [0, 0.4 * fps, (duration - 0.4) * fps, duration * fps], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const size = Math.max(22, Math.min(vertical ? 34 : 32, 420 / Math.max(1, lines.length)))
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: vertical ? '0 80px' : '0 200px', opacity }}>
      <div
        style={{
          fontFamily: fontFamily(t.fonts.body),
          fontWeight: 700,
          fontSize: vertical ? 30 : 26,
          letterSpacing: '0.18em',
          textTransform: 'uppercase',
          color: t.colors.accent,
          marginBottom: 36,
        }}
      >
        Vídeos
      </div>
      {lines.map((l, i) => {
        const p = interpolate(frame, [(0.2 + i * 0.08) * fps, (0.6 + i * 0.08) * fps], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
        return (
          <div
            key={l}
            style={{ fontFamily: fontFamily(t.fonts.body), fontSize: size, lineHeight: 1.45, color: t.colors.text, textAlign: 'center', opacity: p, transform: `translateY(${(1 - p) * 12}px)` }}
          >
            {l}
          </div>
        )
      })}
    </AbsoluteFill>
  )
}

function Progress({ segments, total, t }: { segments: ReturnType<typeof buildExplainerTimeline>['segments']; total: number; t: StyleTemplate }) {
  const frame = useCurrentFrame()
  const now = frame / FPS
  const scenes = segments.filter((s) => s.kind === 'scene')
  if (!scenes.some((s) => now >= s.from && now < s.from + s.duration)) return null
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, display: 'flex', gap: 3, background: 'rgba(0,0,0,0.12)' }}>
      {scenes.map((s, i) => {
        const fill = Math.min(1, Math.max(0, (now - s.from) / s.duration))
        return (
          <div key={i} style={{ width: `${(s.duration / total) * 100}%`, position: 'relative', background: 'rgba(255,255,255,0.22)' }}>
            <div style={{ position: 'absolute', inset: 0, width: `${fill * 100}%`, background: t.colors.accent }} />
          </div>
        )
      })}
    </div>
  )
}

/** Previsualització d'una sola escena amb la seua veu, per a validar-la. */
export type SingleSceneInput = {
  scene: ExplainerScene
  audio?: SceneAudio & { src: string }
  template: StyleTemplate
  captions: boolean
  clipBase?: string
}

export function singleSceneSeconds(input: Pick<SingleSceneInput, 'scene' | 'audio'>): number {
  return sceneDuration(input.scene.narration, input.audio?.duration)
}

export function SingleScene({ scene, audio, template, captions, clipBase }: SingleSceneInput) {
  loadTemplateFonts([template.fonts.title, template.fonts.body])
  const duration = singleSceneSeconds({ scene, audio })
  return (
    <AbsoluteFill style={{ background: template.colors.background }}>
      <Backdrop t={template} />
      <SceneFrame scene={scene} t={template} duration={duration} audio={audio} captions={captions} first clipBase={clipBase} />
      {audio && (
        <Sequence from={frames(SCENE_VOICE_DELAY)}>
          <Html5Audio src={audio.src} />
        </Sequence>
      )}
    </AbsoluteFill>
  )
}
