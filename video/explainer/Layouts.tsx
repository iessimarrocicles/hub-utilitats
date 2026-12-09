import {
  Atom, BookOpen, Brain, Calendar, Camera, ChartBar, ChartLine, ChartPie, CircleCheck, CircleX, ClipboardCheck, Clock, Cloud, Code,
  Coins, Compass, Database, Eye, FileText, Flag, FlaskConical, Gamepad2, Globe, GraduationCap, Handshake, Heart, Hourglass, Infinity,
  Info, Laptop, Leaf, Lightbulb, Lock, Mail, MapPin, Medal, Megaphone, MessageCircle, Music, Palette, PenTool, Puzzle, Recycle, Rocket,
  School, Search, Settings, ShieldCheck, ShoppingCart, Smartphone, Smile, Sparkles, Star, Target, TrendingDown, TrendingUp,
  TriangleAlert, Trophy, User, Users, Video, Wallet, Wrench, Zap, type LucideIcon,
} from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, Easing, Loop, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import type { ExplainerScene, SceneContent } from '../../src/utilities/explainers/types.ts'
import type { StyleTemplate } from '../../src/utilities/tutorials/types.ts'
import { fontFamily } from '../fonts.ts'

const ICON_MAP: Record<string, LucideIcon> = {
  Atom, BookOpen, Brain, Calendar, Camera, ChartBar, ChartLine, ChartPie, CircleCheck, CircleX, ClipboardCheck, Clock, Cloud, Code,
  Coins, Compass, Database, Eye, FileText, Flag, FlaskConical, Gamepad2, Globe, GraduationCap, Handshake, Heart, Hourglass, Infinity,
  Info, Laptop, Leaf, Lightbulb, Lock, Mail, MapPin, Medal, Megaphone, MessageCircle, Music, Palette, PenTool, Puzzle, Recycle, Rocket,
  School, Search, Settings, ShieldCheck, ShoppingCart, Smartphone, Smile, Sparkles, Star, Target, TrendingDown, TrendingUp,
  TriangleAlert, Trophy, User, Users, Video, Wallet, Wrench, Zap,
}

export function Icon({ name, size, color }: { name?: string; size: number; color: string }) {
  const C = (name && ICON_MAP[name]) || Sparkles
  return <C size={size} color={color} strokeWidth={2} />
}

interface Ctx {
  t: StyleTemplate
  frame: number
  fps: number
  vertical: boolean
  /** Segons que dura l'escena. */
  duration: number
  /** Adreça dels fitxers de la biblioteca de clips. */
  clipBase: string
}

/** Entrada amb molla, amb retard en segons. */
const enter = (c: Ctx, delay: number, damping = 16) => spring({ frame: c.frame - Math.round(delay * c.fps), fps: c.fps, config: { damping, mass: 0.7 } })

/** Eixida conjunta als últims instants de l'escena. */
function useExit(c: Ctx) {
  const end = c.duration * c.fps
  return interpolate(c.frame, [end - 0.35 * c.fps, end], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
}

const alpha = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`

function Kicker({ c, text, delay = 0 }: { c: Ctx; text?: string; delay?: number }) {
  if (!text) return null
  const p = enter(c, delay)
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 14,
        fontFamily: fontFamily(c.t.fonts.body),
        fontWeight: 700,
        fontSize: c.vertical ? 30 : 26,
        letterSpacing: '0.18em',
        textTransform: 'uppercase',
        color: c.t.colors.accent,
        opacity: p,
        transform: `translateY(${(1 - p) * 16}px)`,
      }}
    >
      <span style={{ width: 40 * p, height: 4, borderRadius: 2, background: c.t.colors.accent }} />
      {text}
    </div>
  )
}

function Heading({ c, text, size, delay = 0.1, align = 'left' }: { c: Ctx; text?: string; size: number; delay?: number; align?: 'left' | 'center' }) {
  if (!text) return null
  const words = text.split(/\s+/)
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: align === 'center' ? 'center' : 'flex-start', gap: `0 ${size * 0.26}px` }}>
      {words.map((w, i) => {
        const p = enter(c, delay + i * 0.045)
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              fontFamily: fontFamily(c.t.fonts.title),
              fontWeight: 800,
              fontSize: size,
              lineHeight: 1.08,
              letterSpacing: '-0.025em',
              color: c.t.colors.text,
              opacity: p,
              transform: `translateY(${(1 - p) * size * 0.5}px)`,
            }}
          >
            {w}
          </span>
        )
      })}
    </div>
  )
}

function Body({ c, text, delay, size, align = 'left' }: { c: Ctx; text?: string; delay: number; size?: number; align?: 'left' | 'center' }) {
  if (!text) return null
  const p = enter(c, delay)
  return (
    <div
      style={{
        fontFamily: fontFamily(c.t.fonts.body),
        fontSize: size ?? (c.vertical ? 38 : 36),
        lineHeight: 1.4,
        color: c.t.colors.muted,
        maxWidth: 1300,
        textAlign: align,
        opacity: p,
        transform: `translateY(${(1 - p) * 18}px)`,
      }}
    >
      {text}
    </div>
  )
}

function Card({ c, children, style, p }: { c: Ctx; children: ReactNode; style?: CSSProperties; p: number }) {
  return (
    <div
      style={{
        background: alpha(c.t.colors.text, 0.06),
        border: `1px solid ${alpha(c.t.colors.text, 0.12)}`,
        borderRadius: c.t.radius,
        padding: c.vertical ? '26px 30px' : '28px 32px',
        opacity: p,
        transform: `translateY(${(1 - p) * 40}px) scale(${0.96 + 0.04 * p})`,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

function IconBadge({ c, name, size, p }: { c: Ctx; name?: string; size: number; p: number }) {
  return (
    <div
      style={{
        flex: '0 0 auto',
        width: size,
        height: size,
        borderRadius: size * 0.3,
        background: alpha(c.t.colors.accent, 0.16),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transform: `scale(${p}) rotate(${(1 - p) * -25}deg)`,
      }}
    >
      <Icon name={name} size={size * 0.52} color={c.t.colors.accent} />
    </div>
  )
}

/** Separa «87 %» en prefix, número i sufix, per a comptar fins al valor. */
export function splitNumber(value: string): { prefix: string; number: number | null; decimals: number; suffix: string; thousands: string } {
  const m = /^(.*?)(\d[\d.,]*)(.*)$/.exec(value.trim())
  if (!m) return { prefix: value, number: null, decimals: 0, suffix: '', thousands: '' }
  const raw = m[2]
  // «2.400» o «2,400»: separador de milers si va seguit de tres xifres exactes.
  const thousands = /[.,]\d{3}(?!\d)/.test(raw) && !/[.,]\d{1,2}$/.test(raw) ? raw.replace(/\d/g, '').charAt(0) : ''
  const normalized = thousands ? raw.split(thousands).join('') : raw.replace(',', '.')
  const decimals = normalized.includes('.') ? normalized.split('.')[1].length : 0
  return { prefix: m[1], number: Number(normalized), decimals, suffix: m[3], thousands }
}

function formatNumber(n: number, decimals: number, thousands: string): string {
  const fixed = n.toFixed(decimals)
  if (!thousands) return decimals ? fixed.replace('.', ',') : fixed
  const [int, dec] = fixed.split('.')
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, thousands) + (dec ? `,${dec}` : '')
}

// --- Dissenys -----------------------------------------------------------------------

function TitleLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: c.vertical ? 80 : 180, gap: 34 }}>
      <Kicker c={c} text={k.kicker} />
      <Heading c={c} text={k.heading} size={c.vertical ? 92 : 104} align="center" />
      <div style={{ width: 200 * enter(c, 0.5), height: 7, borderRadius: 4, background: c.t.colors.accent }} />
      <Body c={c} text={k.text} delay={0.65} align="center" />
    </AbsoluteFill>
  )
}

function StatementLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: c.vertical ? 80 : '0 220px', gap: 34 }}>
      <Kicker c={c} text={k.kicker} />
      <Heading c={c} text={k.heading} size={c.vertical ? 84 : 92} delay={0.15} />
    </AbsoluteFill>
  )
}

function BulletsLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const items = k.items ?? []
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: c.vertical ? '0 70px' : '0 200px', gap: 40 }}>
      <Heading c={c} text={k.heading} size={c.vertical ? 72 : 70} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: c.vertical ? 26 : 22 }}>
        {items.map((it, i) => {
          const p = enter(c, 0.45 + i * 0.32)
          return (
            <Card key={i} c={c} p={p} style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
              <IconBadge c={c} name={it.icon} size={c.vertical ? 78 : 70} p={enter(c, 0.55 + i * 0.32, 12)} />
              <div>
                <div style={{ fontFamily: fontFamily(c.t.fonts.title), fontWeight: 700, fontSize: c.vertical ? 42 : 38, color: c.t.colors.text }}>{it.title}</div>
                {it.text && <div style={{ fontFamily: fontFamily(c.t.fonts.body), fontSize: c.vertical ? 32 : 28, color: c.t.colors.muted, marginTop: 6 }}>{it.text}</div>}
              </div>
            </Card>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}

function StatLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const v = splitNumber(k.value ?? '')
  const count = interpolate(c.frame, [0.3 * c.fps, 1.8 * c.fps], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) })
  const shown = v.number == null ? k.value : `${v.prefix}${formatNumber(v.number * count, v.decimals, v.thousands)}${v.suffix}`
  const p = enter(c, 0.2, 12)
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: c.vertical ? 70 : 160, gap: 26 }}>
      <Kicker c={c} text={k.kicker} />
      <div
        style={{
          fontFamily: fontFamily(c.t.fonts.title),
          fontWeight: 800,
          fontSize: c.vertical ? 220 : 260,
          lineHeight: 1,
          letterSpacing: '-0.04em',
          color: c.t.colors.accent,
          transform: `scale(${0.7 + 0.3 * p})`,
          opacity: p,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {shown}
      </div>
      <Heading c={c} text={k.heading} size={c.vertical ? 60 : 62} delay={0.9} align="center" />
      <Body c={c} text={k.text} delay={1.2} align="center" />
    </AbsoluteFill>
  )
}

function ComparisonLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const col = (side: 'left' | 'right', data?: { title: string; items: string[] }) => {
    if (!data) return null
    const p = enter(c, side === 'left' ? 0.45 : 0.7)
    const good = side === 'right'
    return (
      <Card c={c} p={p} style={{ flex: 1, transform: `translateX(${(1 - p) * (side === 'left' ? -80 : 80)}px)`, borderTop: `6px solid ${good ? c.t.colors.accent : alpha(c.t.colors.text, 0.35)}` }}>
        <div style={{ fontFamily: fontFamily(c.t.fonts.title), fontWeight: 800, fontSize: c.vertical ? 44 : 42, color: c.t.colors.text, marginBottom: 20 }}>{data.title}</div>
        {data.items.map((it, i) => {
          const q = enter(c, (side === 'left' ? 0.8 : 1.05) + i * 0.22)
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16, opacity: q, transform: `translateY(${(1 - q) * 14}px)` }}>
              <Icon name={good ? 'CircleCheck' : 'CircleX'} size={34} color={good ? c.t.colors.accent : c.t.colors.muted} />
              <span style={{ fontFamily: fontFamily(c.t.fonts.body), fontSize: c.vertical ? 34 : 32, color: c.t.colors.text }}>{it}</span>
            </div>
          )
        })}
      </Card>
    )
  }
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: c.vertical ? '0 60px' : '0 150px', gap: 44 }}>
      <Heading c={c} text={k.heading} size={c.vertical ? 68 : 68} />
      <div style={{ display: 'flex', flexDirection: c.vertical ? 'column' : 'row', gap: 36, alignItems: 'stretch' }}>
        {col('left', k.left)}
        {col('right', k.right)}
      </div>
    </AbsoluteFill>
  )
}

function StepsLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const items = k.items ?? []
  const line = interpolate(c.frame, [0.5 * c.fps, (0.5 + items.length * 0.45) * c.fps], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  if (c.vertical) {
    return (
      <AbsoluteFill style={{ justifyContent: 'center', padding: '0 80px', gap: 46 }}>
        <Heading c={c} text={k.heading} size={70} />
        {items.map((it, i) => {
          const p = enter(c, 0.5 + i * 0.45)
          return (
            <div key={i} style={{ display: 'flex', gap: 30, alignItems: 'flex-start', opacity: p, transform: `translateX(${(1 - p) * -40}px)` }}>
              <StepNumber c={c} n={i + 1} p={p} />
              <div>
                <div style={{ fontFamily: fontFamily(c.t.fonts.title), fontWeight: 700, fontSize: 44, color: c.t.colors.text }}>{it.title}</div>
                {it.text && <div style={{ fontFamily: fontFamily(c.t.fonts.body), fontSize: 32, color: c.t.colors.muted, marginTop: 6 }}>{it.text}</div>}
              </div>
            </div>
          )
        })}
      </AbsoluteFill>
    )
  }
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: '0 140px', gap: 70 }}>
      <Heading c={c} text={k.heading} size={68} />
      <div style={{ position: 'relative', display: 'flex', gap: 40 }}>
        {/* Del centre del primer número al de l'últim: amb n columnes i 40 px d'espai, (100% + 40px) · (n−1)/n. */}
        <div style={{ position: 'absolute', left: 48, top: 46, height: 6, borderRadius: 3, width: `calc((100% + 40px) * ${(items.length - 1) / Math.max(1, items.length)})`, background: alpha(c.t.colors.text, 0.12) }} />
        <div
          style={{
            position: 'absolute',
            left: 48,
            top: 46,
            height: 6,
            borderRadius: 3,
            width: `calc((100% + 40px) * ${((items.length - 1) / Math.max(1, items.length)) * line})`,
            background: c.t.colors.accent,
          }}
        />
        {items.map((it, i) => {
          const p = enter(c, 0.5 + i * 0.45)
          return (
            <div key={i} style={{ position: 'relative', flex: 1, opacity: p, transform: `translateY(${(1 - p) * 30}px)` }}>
              <StepNumber c={c} n={i + 1} p={p} />
              <div style={{ fontFamily: fontFamily(c.t.fonts.title), fontWeight: 700, fontSize: 36, color: c.t.colors.text, marginTop: 26 }}>{it.title}</div>
              {it.text && <div style={{ fontFamily: fontFamily(c.t.fonts.body), fontSize: 26, lineHeight: 1.35, color: c.t.colors.muted, marginTop: 10 }}>{it.text}</div>}
            </div>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}

function StepNumber({ c, n, p }: { c: Ctx; n: number; p: number }) {
  return (
    <div
      style={{
        position: 'relative',
        width: 96,
        height: 96,
        flex: '0 0 auto',
        borderRadius: '50%',
        background: c.t.colors.accent,
        color: c.t.colors.background,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: fontFamily(c.t.fonts.title),
        fontWeight: 800,
        fontSize: 44,
        transform: `scale(${p})`,
        boxShadow: `0 0 0 10px ${alpha(c.t.colors.accent, 0.15)}`,
      }}
    >
      {n}
    </div>
  )
}

function QuoteLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const mark = enter(c, 0, 12)
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: c.vertical ? '0 80px' : '0 240px' }}>
      <div style={{ fontFamily: fontFamily(c.t.fonts.title), fontWeight: 800, fontSize: 260, lineHeight: 0.6, color: c.t.colors.accent, opacity: 0.9 * mark, transform: `scale(${mark})`, transformOrigin: 'left top', height: 130 }}>
        “
      </div>
      <Heading c={c} text={k.quote} size={c.vertical ? 64 : 66} delay={0.25} />
      {k.author && <div style={{ marginTop: 40 }}><Kicker c={c} text={k.author} delay={0.9} /></div>}
    </AbsoluteFill>
  )
}

function IconsLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const items = k.items ?? []
  const cols = c.vertical ? 2 : items.length <= 4 ? items.length : 3
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: c.vertical ? '0 60px' : '0 160px', gap: 50 }}>
      <Heading c={c} text={k.heading} size={c.vertical ? 70 : 68} align="center" />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 30 }}>
        {items.map((it, i) => {
          const p = enter(c, 0.45 + i * 0.22)
          return (
            <Card key={i} c={c} p={p} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
              <IconBadge c={c} name={it.icon} size={c.vertical ? 104 : 96} p={enter(c, 0.55 + i * 0.22, 11)} />
              <div style={{ fontFamily: fontFamily(c.t.fonts.title), fontWeight: 700, fontSize: c.vertical ? 38 : 34, color: c.t.colors.text }}>{it.title}</div>
              {it.text && <div style={{ fontFamily: fontFamily(c.t.fonts.body), fontSize: c.vertical ? 28 : 24, lineHeight: 1.35, color: c.t.colors.muted }}>{it.text}</div>}
            </Card>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}

function BarsLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const items = k.items ?? []
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value ?? 0)))
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: c.vertical ? '0 70px' : '0 200px', gap: 46 }}>
      <Heading c={c} text={k.heading} size={c.vertical ? 68 : 64} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
        {items.map((it, i) => {
          const g = interpolate(c.frame, [(0.5 + i * 0.25) * c.fps, (1.5 + i * 0.25) * c.fps], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
            easing: Easing.out(Easing.cubic),
          })
          const frac = Math.abs(it.value ?? 0) / max
          const best = (it.value ?? 0) === max
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 26, opacity: Math.min(1, g * 3) }}>
              <div style={{ width: c.vertical ? 260 : 340, fontFamily: fontFamily(c.t.fonts.body), fontWeight: 700, fontSize: c.vertical ? 32 : 32, color: c.t.colors.text, textAlign: 'right' }}>{it.title}</div>
              <div style={{ flex: 1, height: c.vertical ? 56 : 60, background: alpha(c.t.colors.text, 0.07), borderRadius: 12, overflow: 'hidden' }}>
                <div style={{ width: `${frac * g * 100}%`, height: '100%', borderRadius: 12, background: best ? c.t.colors.accent : alpha(c.t.colors.accent, 0.55) }} />
              </div>
              <div style={{ width: 150, fontFamily: fontFamily(c.t.fonts.title), fontWeight: 800, fontSize: 38, color: best ? c.t.colors.accent : c.t.colors.text, fontVariantNumeric: 'tabular-nums' }}>
                {formatNumber((it.value ?? 0) * g, Number.isInteger(it.value ?? 0) ? 0 : 1, '.')}
              </div>
            </div>
          )
        })}
      </div>
      <Body c={c} text={k.text} delay={0.6 + items.length * 0.25} size={30} />
    </AbsoluteFill>
  )
}

function TimelineLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const items = k.items ?? []
  const line = interpolate(c.frame, [0.4 * c.fps, (0.4 + items.length * 0.5) * c.fps], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: c.vertical ? '0 80px' : '0 160px', gap: 60 }}>
      <Heading c={c} text={k.heading} size={c.vertical ? 70 : 66} />
      <div style={{ position: 'relative', paddingLeft: 60 }}>
        <div style={{ position: 'absolute', left: 18, top: 10, bottom: 10, width: 6, borderRadius: 3, background: alpha(c.t.colors.text, 0.12) }} />
        <div style={{ position: 'absolute', left: 18, top: 10, width: 6, borderRadius: 3, height: `calc((100% - 20px) * ${line})`, background: c.t.colors.accent }} />
        {items.map((it, i) => {
          const p = enter(c, 0.5 + i * 0.5)
          return (
            <div key={i} style={{ position: 'relative', marginBottom: c.vertical ? 48 : 34, opacity: p, transform: `translateX(${(1 - p) * 40}px)` }}>
              <div style={{ position: 'absolute', left: -56, top: 8, width: 28, height: 28, borderRadius: '50%', background: c.t.colors.accent, boxShadow: `0 0 0 8px ${alpha(c.t.colors.accent, 0.18)}`, transform: `scale(${p})` }} />
              <div style={{ fontFamily: fontFamily(c.t.fonts.body), fontWeight: 800, fontSize: c.vertical ? 30 : 26, letterSpacing: '0.08em', textTransform: 'uppercase', color: c.t.colors.accent }}>{it.title}</div>
              {it.text && <div style={{ fontFamily: fontFamily(c.t.fonts.title), fontWeight: 700, fontSize: c.vertical ? 40 : 38, color: c.t.colors.text, marginTop: 4 }}>{it.text}</div>}
            </div>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}

/** Un clip real a pantalla completa, amb un zoom lent i el títol a baix. */
function ClipLayout({ c, k }: { c: Ctx; k: SceneContent }) {
  const clip = k.clip
  const span = clip ? Math.max(0.5, clip.end - clip.start) : 0
  const spanFrames = Math.max(1, Math.round(span * c.fps))
  const zoom = interpolate(c.frame, [0, c.duration * c.fps], [1, 1.07], { extrapolateRight: 'clamp' })
  const p = enter(c, 0.25)
  const video = clip && (
    <OffthreadVideo
      src={`${c.clipBase}/${encodeURIComponent(clip.file)}`}
      muted
      trimBefore={Math.round(clip.start * c.fps)}
      trimAfter={Math.round(clip.end * c.fps)}
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
    />
  )
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
        {/* Si l'escena dura més que el clip, el clip torna a començar. */}
        {video && (c.duration * c.fps > spanFrames ? <Loop durationInFrames={spanFrames}>{video}</Loop> : video)}
      </AbsoluteFill>
      {(k.heading || k.kicker) && (
        <AbsoluteFill
          style={{
            justifyContent: 'flex-end',
            padding: c.vertical ? '0 70px 420px' : '0 120px 150px',
            background: 'linear-gradient(to top, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.35) 38%, rgba(0,0,0,0) 62%)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: c.vertical ? 940 : 1400, opacity: p }}>
            <Kicker c={c} text={k.kicker} delay={0.2} />
            <Heading c={{ ...c, t: { ...c.t, colors: { ...c.t.colors, text: '#ffffff' } } }} text={k.heading} size={c.vertical ? 76 : 72} delay={0.3} />
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  )
}

const RENDERERS: Record<NonNullable<ExplainerScene['layout']>, (p: { c: Ctx; k: SceneContent }) => ReactNode> = {
  title: TitleLayout,
  statement: StatementLayout,
  bullets: BulletsLayout,
  stat: StatLayout,
  comparison: ComparisonLayout,
  steps: StepsLayout,
  quote: QuoteLayout,
  icons: IconsLayout,
  bars: BarsLayout,
  timeline: TimelineLayout,
  clip: ClipLayout,
}

/** Pinta una escena amb el seu disseny. Sense disseny encara, ensenya la idea visual com a esborrany. */
export function SceneLayout({ scene, t, duration, clipBase = '' }: { scene: ExplainerScene; t: StyleTemplate; duration: number; clipBase?: string }) {
  const frame = useCurrentFrame()
  const { fps, width, height } = useVideoConfig()
  const c: Ctx = { t, frame, fps, vertical: height > width, duration, clipBase }
  const exit = useExit(c)
  const R = scene.layout ? RENDERERS[scene.layout] : null
  return (
    <AbsoluteFill style={{ opacity: exit }}>
      {R && scene.content && (scene.layout !== 'clip' || scene.content.clip) ? (
        <R c={c} k={scene.content} />
      ) : (
        <StatementLayout c={c} k={{ kicker: 'Esborrany', heading: scene.visual || scene.narration }} />
      )}
    </AbsoluteFill>
  )
}
