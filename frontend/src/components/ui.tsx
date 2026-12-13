import { AlertTriangle, Inbox } from 'lucide-react'
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type MouseEvent as RMouseEvent, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Tone = 'neutral' | 'accent' | 'mem' | 'ok' | 'warn' | 'bad'
const TONE: Record<Tone, string> = {
  neutral: 'bg-subtle/80 text-muted border-line',
  accent: 'bg-accent-soft text-accent border-accent/25',
  mem: 'bg-mem-soft text-mem border-mem/25',
  ok: 'bg-ok/10 text-ok border-ok/25',
  warn: 'bg-warn/10 text-warn border-warn/25',
  bad: 'bg-bad/10 text-bad border-bad/25',
}

export function Badge({ tone = 'neutral', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-medium whitespace-nowrap', TONE[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

export const outcomeTone = (o: string | null | undefined): Tone => (o === 'won' ? 'ok' : o === 'lost' ? 'bad' : o === 'partial' ? 'warn' : 'neutral')

export function Card({ children, className, pad = true }: { children: ReactNode; className?: string; pad?: boolean }) {
  return <section className={cx('glass rounded-2xl shadow-card', pad && 'p-4 sm:p-5', className)}>{children}</section>
}

export function CardHeader({ title, sub, right, icon }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 font-display text-[16px] font-semibold tracking-tight text-fg">{icon}{title}</h3>
        {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost'; size?: 'sm' | 'md' }
export function Button({ variant = 'secondary', size = 'md', className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-all duration-200 active:scale-[.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
        size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-4 text-[13px]',
        variant === 'primary' && 'bg-gradient-to-r from-accent to-mem text-accent-fg shadow-glow-accent hover:brightness-110',
        variant === 'secondary' && 'border border-line bg-panel/60 text-fg hover:border-line2 hover:bg-subtle',
        variant === 'ghost' && 'text-muted hover:bg-subtle hover:text-fg',
        className,
      )}
    />
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl border border-line bg-subtle/70 p-0.5">
      {options.map((o) => (
        <button
          key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cx('h-7 rounded-lg px-2.5 text-xs font-medium transition-colors',
            value === o.value ? 'bg-panel text-fg shadow-card ring-1 ring-line2' : 'text-muted hover:text-fg')}
        >{o.label}</button>
      ))}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cx('relative overflow-hidden rounded-md bg-subtle', className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-panel/60 to-transparent" />
    </div>
  )
}

export function SkeletonLines({ n = 4 }: { n?: number }) {
  return <div className="space-y-2.5">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className={cx('h-3.5', i === n - 1 ? 'w-2/3' : 'w-full')} />)}</div>
}

export function Empty({ title, sub, icon }: { title: string; sub?: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line2 px-6 py-10 text-center">
      <div className="grid h-11 w-11 place-items-center rounded-full bg-mem-soft text-mem">{icon ?? <Inbox size={20} />}</div>
      <p className="text-[13px] font-medium text-fg">{title}</p>
      {sub && <p className="max-w-sm text-xs text-muted">{sub}</p>}
    </div>
  )
}

export function ErrorBanner({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-bad/30 bg-bad/10 px-3 py-2.5 text-[13px] text-bad">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 break-words">{error}</div>
      {onRetry && <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button>}
    </div>
  )
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'accent' | 'mem' | 'muted' }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium text-faint">{label}</div>
      <div className={cx('num mt-1 font-display text-[30px] font-semibold leading-none tracking-tight', tone === 'accent' ? 'text-accent' : tone === 'mem' ? 'text-gradient-mem' : tone === 'muted' ? 'text-muted' : 'text-fg')}>{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  )
}

export function Meter({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'mem' | 'muted' }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle" role="meter" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx('h-full rounded-full transition-[width] duration-700 ease-out', tone === 'accent' ? 'bg-accent' : tone === 'mem' ? 'bg-gradient-mem shadow-[0_0_12px_rgb(var(--mem)/.6)]' : 'bg-faint')} style={{ width: `${Math.max(2, value * 100)}%` }} />
    </div>
  )
}

export function Markdown({ children, className }: { children: string; className?: string }) {
  return <div className={cx('md', className)}><ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown></div>
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-xs font-medium text-faint">{label}</span>
      {children}
    </label>
  )
}

export const inputCls = 'h-9 w-full min-w-0 rounded-xl border border-line bg-panel/70 px-3 text-[13px] text-fg placeholder:text-faint hover:border-line2 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20'

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-subtle px-1 font-mono text-[10px] text-muted">{children}</kbd>
}


/** Animates a number from 0 (or its previous value) to `value`. Skipped when the user prefers reduced motion. */
export function CountUp({ value, decimals = 0, duration = 900 }: { value: number; decimals?: number; duration?: number }) {
  const [n, setN] = useState(value)
  const from = useRef(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(value); from.current = value; return }
    const a = from.current, t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / duration), e = 1 - Math.pow(1 - k, 3)
      setN(a + (value - a) * e)
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])
  return <>{n.toFixed(decimals)}</>
}

/** Initials on a colour derived from the name, so each vendor is recognisable at a glance. */
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean)
  const initials = ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase()
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-xl font-display font-semibold"
      style={{ width: size, height: size, fontSize: size * 0.4, background: `linear-gradient(135deg, hsl(${h} 85% 62% / .28), hsl(${(h + 50) % 360} 85% 55% / .14))`, color: `hsl(${h} 90% 70%)`, boxShadow: `inset 0 0 0 1px hsl(${h} 80% 65% / .3)` }}>
      {initials}
    </span>
  )
}


// ---- Dark-glow primitives ----------------------------------------------------------------------------------------

/** Fade-and-rise on mount. `i` staggers siblings (0, 1, 2…). Instant when the user prefers reduced motion. */
export function Reveal({ children, i = 0, className, ...p }: { children: ReactNode; i?: number; className?: string } & Omit<HTMLMotionProps<'div'>, 'children'>) {
  const still = useReducedMotion()
  return (
    <motion.div className={className} initial={still ? false : { opacity: 0, y: 14, filter: 'blur(4px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.5, delay: still ? 0 : i * 0.06, ease: [0.2, 0.7, 0.2, 1] }} {...p}>
      {children}
    </motion.div>
  )
}

/** Glass card with a soft glow that follows the cursor. Use for interactive tiles. */
export function Spotlight({ children, className, tone = 'mem', as: Tag = 'div', ...p }: {
  children: ReactNode; className?: string; tone?: 'mem' | 'ok' | 'accent'; as?: 'div' | 'button' | 'a'
} & Record<string, unknown>) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const move = (e: RMouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setPos({ x: e.clientX - r.left, y: e.clientY - r.top })
  }
  const Comp = Tag as 'div'
  return (
    <Comp {...p} onMouseMove={move} onMouseLeave={() => setPos(null)}
      className={cx('glass group relative overflow-hidden rounded-2xl shadow-card transition-[border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-line2', className)}>
      <span aria-hidden className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={pos ? { background: `radial-gradient(260px circle at ${pos.x}px ${pos.y}px, rgb(var(--${tone}) / .16), transparent 70%)` } : undefined} />
      <div className="relative">{children}</div>
    </Comp>
  )
}

/** Tiny inline SVG trend line. `values` are plotted left to right, scaled to their own min/max. */
export function Sparkline({ values, width = 96, height = 28, tone = 'mem', className }: {
  values: number[]; width?: number; height?: number; tone?: 'mem' | 'ok' | 'accent' | 'bad'; className?: string
}) {
  const id = useId().replace(/:/g, '')
  if (values.length < 2) return <svg width={width} height={height} className={className} aria-hidden />
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1, pad = 3
  const pts = values.map((v, i) => [pad + (i / (values.length - 1)) * (width - pad * 2), height - pad - ((v - lo) / span) * (height - pad * 2)] as const)
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const [ex, ey] = pts[pts.length - 1]
  const c = `rgb(var(--${tone}))`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden>
      <defs>
        <linearGradient id={`sf${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".35" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient>
        <linearGradient id={`ss${id}`} x1="0" x2="1"><stop offset="0" stopColor={tone === 'mem' ? 'rgb(var(--mem))' : c} /><stop offset="1" stopColor={tone === 'mem' ? 'rgb(var(--mem2))' : c} /></linearGradient>
      </defs>
      <path d={`${d} L${ex},${height} L${pts[0][0]},${height} Z`} fill={`url(#sf${id})`} />
      <path d={d} fill="none" stroke={`url(#ss${id})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={ex} cy={ey} r="2.6" fill={tone === 'mem' ? 'rgb(var(--mem2))' : c} style={{ filter: `drop-shadow(0 0 4px ${c})` }} />
    </svg>
  )
}

/** Radial progress (0..1) with the value in the middle. Gradient stroke for memory, solid for the others. */
export function Ring({ value, size = 64, stroke = 6, tone = 'mem', label, children }: {
  value: number; size?: number; stroke?: number; tone?: 'mem' | 'ok' | 'warn' | 'bad' | 'accent' | 'muted'; label?: string; children?: ReactNode
}) {
  const id = useId().replace(/:/g, '')
  const still = useReducedMotion()
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, value))
  const col = tone === 'muted' ? 'rgb(var(--faint))' : `rgb(var(--${tone}))`
  return (
    <div className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role="meter"
      aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        <defs><linearGradient id={`rg${id}`} x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="rgb(var(--mem))" /><stop offset="1" stopColor="rgb(var(--mem2))" /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line))" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone === 'mem' ? `url(#rg${id})` : col} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} initial={still ? false : { strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - v) }}
          transition={{ duration: 1.1, ease: [0.2, 0.7, 0.2, 1] }}
          style={{ filter: tone === 'muted' ? undefined : `drop-shadow(0 0 5px ${tone === 'mem' ? 'rgb(var(--mem) / .6)' : col})` }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children ?? <span className="num font-display text-[13px] font-semibold">{Math.round(v * 100)}%</span>}</div>
    </div>
  )
}

/** Hero number: label, big gradient value, caption and an optional sparkline. */
export function GlowStat({ label, value, sub, spark, tone = 'mem', icon }: {
  label: string; value: ReactNode; sub?: ReactNode; spark?: number[]; tone?: 'mem' | 'ok' | 'accent'; icon?: ReactNode
}) {
  return (
    <Spotlight tone={tone} className="p-4 sm:p-5">
      <div className="flex items-center gap-2 text-xs font-medium text-muted">{icon}{label}</div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div className={cx('num font-display text-[34px] font-semibold leading-none tracking-tight sm:text-[40px]', tone === 'mem' ? 'text-gradient-mem' : tone === 'ok' ? 'text-ok' : 'text-accent')}>{value}</div>
        {spark && <Sparkline values={spark} tone={tone} className="max-w-full" />}
      </div>
      {sub && <div className="mt-2 text-xs text-muted">{sub}</div>}
    </Spotlight>
  )
}

/** Page section heading with an eyebrow, used to break long pages into chapters. */
export function SectionTitle({ eyebrow, title, right }: { eyebrow?: string; title: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="text-gradient-mem text-[11px] font-semibold uppercase tracking-[0.14em]">{eyebrow}</div>}
        <h2 className="mt-0.5 font-display text-[20px] font-semibold tracking-tight">{title}</h2>
      </div>
      {right}
    </div>
  )
}
