import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Brain, CalendarClock, MessageSquareText, Sparkles, Target, Trophy } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react'
import type { Route } from '../components/Layout'
import { Avatar, Button, Empty, ErrorBanner, GlowStat, Reveal, Ring, SectionTitle, Skeleton, SkeletonLines, Spotlight, CountUp, cx } from '../components/ui'
import { fmtDate, ms, tacticLabel, timeAgo } from '../lib/format'
import { useApi, useAppData } from '../lib/hooks'
import { openDeal, openVendor } from '../lib/nav'
import type { EvalResp, Ledger, LedgerOp, Overview, OverviewVendor } from '../lib/types'

type Go = (r: Route) => void
const DAY = 864e5

/** Whole days from today (local midnight) to an ISO date; negative when past. */
function daysUntil(iso: string, now: number) {
  const t0 = new Date(now)
  t0.setHours(0, 0, 0, 0)
  return Math.round((new Date(iso + 'T00:00:00').getTime() - t0.getTime()) / DAY)
}
const countdown = (d: number) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : d > 0 ? `in ${d} days` : d === -1 ? '1 day overdue' : `${-d} days overdue`)
const rolling = (xs: number[], k = 3) => xs.map((_, i) => { const w = xs.slice(Math.max(0, i - k + 1), i + 1); return w.reduce((a, b) => a + b, 0) / w.length })

/** Re-render every `ms` so countdowns and relative times stay live. */
function useNow(every = 60_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t) }, [every])
  return now
}

export default function Home({ go }: { go: Go }) {
  const ov = useApi<Overview>('/overview')
  const now = useNow()
  const d = ov.data
  const nextDeal = d ? d.due.find((x) => daysUntil(x.deadline, now) >= 0) ?? d.due[0] : undefined

  return (
    <div className="space-y-6 sm:space-y-8">
      <Reveal i={0}><Hero data={d} go={go} nextDeal={nextDeal?.vendor_id} /></Reveal>
      {ov.error && <ErrorBanner error={ov.error} onRetry={ov.reload} />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Reveal i={1} className="min-w-0 lg:col-span-8">
          <Constellation data={d} go={go} />
        </Reveal>
        <Reveal i={2} className="min-w-0 lg:col-span-4">
          <SidePanel data={d} go={go} />
        </Reveal>

        <Reveal i={3} className="min-w-0 lg:col-span-12">
          <DueSoon data={d} go={go} now={now} />
        </Reveal>

        <Reveal i={4} className="min-w-0 lg:col-span-7">
          <Heatmap data={d} go={go} />
        </Reveal>
        <Reveal i={5} className="min-w-0 lg:col-span-5">
          <LiveFeed go={go} />
        </Reveal>

        <Reveal i={6} className="min-w-0 lg:col-span-12">
          <Teaser go={go} />
        </Reveal>
      </div>
    </div>
  )
}

// ---- 1. Hero --------------------------------------------------------------------------------------------------------

function Hero({ data, go, nextDeal }: { data: Overview | null; go: Go; nextDeal?: string }) {
  const { health } = useAppData()
  const mems = health?.bank_stats?.memories
  const months = data?.months ?? []
  const perMonth = months.map((m) => m.won + m.partial + m.lost)
  const winShare = rolling(months.map((m, i) => (perMonth[i] ? m.won / perMonth[i] : 0)))
  const avgDisc = rolling(months.map((m) => m.avg_discount))

  return (
    <section aria-labelledby="home-hero" className="bg-hero-mem ring-mem relative overflow-hidden rounded-3xl border border-line p-5 shadow-card sm:p-8 lg:p-10">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gradient-mem opacity-25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-mem2/20 blur-3xl" />
      <div className="relative">
        <div className="inline-flex items-center gap-2 rounded-full border border-mem/25 bg-mem-soft/70 px-3 py-1">
          <span aria-hidden className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mem2 opacity-60 motion-reduce:animate-none" /><span className="relative h-2 w-2 rounded-full bg-mem2" /></span>
          <span className="text-gradient-mem text-[11px] font-semibold uppercase tracking-[0.14em]">Negotiation memory</span>
        </div>
        <h1 id="home-hero" className="mt-4 max-w-3xl font-display text-[34px] font-semibold leading-[1.05] tracking-tight text-fg sm:text-[46px] lg:text-[54px]">
          Every deal you’ve done, <span className="text-gradient-mem">working for the next one.</span>
        </h1>
        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-muted sm:text-[15px]">
          Precedent remembers what each vendor conceded, which tactics moved them and who signs off, then briefs you before the next call.
        </p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Button variant="primary" className="h-10 px-5" disabled={!nextDeal} onClick={() => nextDeal && openDeal(nextDeal, go)}>
            <Sparkles size={15} aria-hidden />Prepare the next brief
          </Button>
          <Button className="h-10 px-5" onClick={() => { location.hash = 'chat'; go('chat') }}>
            <MessageSquareText size={15} aria-hidden />Ask memory
          </Button>
        </div>

        <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <GlowStat icon={<Brain size={14} className="text-mem" />} label="Memories in the bank"
            value={mems != null ? <CountUp value={mems} /> : '–'} sub="facts and observations in Hindsight" />
          <GlowStat icon={<CalendarClock size={14} className="text-mem" />} label="Negotiations remembered"
            value={data ? <CountUp value={data.totals.episodes} /> : '–'} spark={perMonth}
            sub={data ? `across ${data.totals.vendors} vendors, per month` : 'loading…'} />
          <GlowStat tone="ok" icon={<Trophy size={14} className="text-ok" />} label="Win rate"
            value={data ? <><CountUp value={data.totals.win_rate * 100} />%</> : '–'} spark={winShare}
            sub={data ? `${data.totals.wins} won · ${data.totals.partial} partial · ${data.totals.lost} lost` : 'loading…'} />
          <GlowStat tone="accent" icon={<Target size={14} className="text-accent" />} label="Best discount captured"
            value={data ? <><CountUp value={data.totals.best_discount * 100} />%</> : '–'} spark={avgDisc}
            sub={data ? `median ${(data.totals.median_discount * 100).toFixed(0)}% · trend is the monthly average` : 'loading…'} />
        </div>
      </div>
    </section>
  )
}

// ---- 2. Vendor constellation -----------------------------------------------------------------------------------------

type Node = { v: OverviewVendor; x: number; y: number; r: number; i: number }
type Sector = { key: string; label: string; a0: number; a1: number }
type Geo = { W: number; H: number; cx: number; cy: number; sx: number; rings: [number, number]; arc: number; k: number; font: number; orb: number }

const GEO_WIDE: Geo = { W: 1000, H: 640, cx: 500, cy: 320, sx: 1.42, rings: [165, 240], arc: 282, k: 1, font: 1, orb: 44 }
const GEO_NARROW: Geo = { W: 600, H: 720, cx: 300, cy: 360, sx: 1, rings: [150, 232], arc: 272, k: 1.35, font: 1.6, orb: 50 }

function layout(vendors: OverviewVendor[], g: Geo) {
  const groups = new Map<string, { label: string; vs: OverviewVendor[] }>()
  for (const v of vendors) {
    const key = v.category.trim().toLowerCase()
    const grp = groups.get(key) ?? { label: v.category.trim(), vs: [] }
    grp.vs.push(v)
    groups.set(key, grp)
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].vs.length - a[1].vs.length || a[0].localeCompare(b[0]))
  const per = (2 * Math.PI) / Math.max(1, vendors.length)
  let a = -Math.PI / 2 - ((ordered[0]?.[1].vs.length ?? 0) * per) / 2
  const nodes: Node[] = [], sectors: Sector[] = []
  let i = 0
  for (const [key, grp] of ordered) {
    const span = grp.vs.length * per
    sectors.push({ key, label: grp.label, a0: a, a1: a + span })
    grp.vs.sort((p, q) => q.episodes - p.episodes || p.name.localeCompare(q.name)).forEach((v, j) => {
      const ang = a + ((j + 0.5) / grp.vs.length) * span
      const R = g.rings[(i + j) % 2]
      nodes.push({ v, i: i + j, x: g.cx + R * g.sx * Math.cos(ang), y: g.cy + R * Math.sin(ang), r: (10 + 6 * Math.sqrt(v.episodes)) * g.k })
    })
    i += grp.vs.length
    a += span
  }
  return { nodes, sectors }
}

function arcPath(g: Geo, R: number, a0: number, a1: number, reverse = false) {
  const p = (t: number) => `${(g.cx + R * g.sx * Math.cos(t)).toFixed(1)},${(g.cy + R * Math.sin(t)).toFixed(1)}`
  const large = a1 - a0 > Math.PI ? 1 : 0
  return reverse ? `M${p(a1)} A${R * g.sx},${R} 0 ${large} 0 ${p(a0)}` : `M${p(a0)} A${R * g.sx},${R} 0 ${large} 1 ${p(a1)}`
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const o = new ResizeObserver(([e]) => setW(e.contentRect.width))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return [ref, w] as const
}

function Constellation({ data, go }: { data: Overview | null; go: Go }) {
  const [ref, cw] = useWidth<HTMLDivElement>()
  const still = useReducedMotion()
  const uid = useId().replace(/:/g, '')
  const g = cw && cw < 560 ? GEO_NARROW : GEO_WIDE
  const { nodes, sectors } = useMemo(() => layout(data?.vendors ?? [], g), [data, g])
  const [hover, setHover] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const active = hover ?? focus
  const maxEp = Math.max(1, ...nodes.map((n) => n.v.episodes))
  const act = nodes.find((n) => n.v.id === active)
  const scale = cw / g.W
  const key = (e: RKeyboardEvent, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openVendor(id, go) }
  }

  return (
    <section aria-labelledby="home-constellation" className="glass relative h-full overflow-hidden rounded-3xl p-4 shadow-card sm:p-5">
      <SectionTitle eyebrow="Vendor constellation" title={<span id="home-constellation">Everyone memory knows</span>}
        right={<span className="text-xs text-muted">Hover or focus a vendor · Enter to open</span>} />
      <div ref={ref} className="relative w-full">
        {!data ? <Skeleton className="aspect-[1000/640] w-full rounded-2xl" /> : !nodes.length ? (
          <Empty title="No vendors yet" sub="Add a vendor and log a negotiation; it appears here." />
        ) : (
          <>
            <svg viewBox={`0 0 ${g.W} ${g.H}`} className="block h-auto w-full" role="group" aria-label={`${nodes.length} vendors around Precedent's memory, grouped by category`}>
              <defs>
                <radialGradient id={`orb${uid}`} cx="35%" cy="30%" r="75%">
                  <stop offset="0" stopColor="rgb(var(--mem2))" />
                  <stop offset=".55" stopColor="rgb(var(--mem))" />
                  <stop offset="1" stopColor="rgb(var(--mem) / .35)" />
                </radialGradient>
                <radialGradient id={`halo${uid}`}>
                  <stop offset="0" stopColor="rgb(var(--mem) / .45)" />
                  <stop offset="1" stopColor="rgb(var(--mem) / 0)" />
                </radialGradient>
                <radialGradient id={`node${uid}`} cx="35%" cy="30%" r="80%">
                  <stop offset="0" stopColor="rgb(var(--mem2) / .55)" />
                  <stop offset="1" stopColor="rgb(var(--mem) / .18)" />
                </radialGradient>
                <filter id={`glow${uid}`} x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="6" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
                </filter>
              </defs>

              {/* orbit rings */}
              {g.rings.map((R) => (
                <ellipse key={R} cx={g.cx} cy={g.cy} rx={R * g.sx} ry={R} fill="none" stroke="rgb(var(--line2) / .5)" strokeDasharray="2 6" />
              ))}

              {/* category sectors */}
              {sectors.map((s) => {
                const mid = (s.a0 + s.a1) / 2, bottom = Math.sin(mid) > 0.15, pad = 0.05
                return (
                  <g key={s.key} aria-hidden>
                    <path d={arcPath(g, g.arc, s.a0 + pad, s.a1 - pad)} fill="none" stroke="rgb(var(--mem) / .35)" strokeWidth={1.5} strokeLinecap="round" />
                    <path id={`lbl${uid}${s.key.replace(/\W/g, '')}`} d={arcPath(g, g.arc + (bottom ? 16 * g.font : 8), s.a0, s.a1, bottom)} fill="none" />
                    <text fill="rgb(var(--faint))" fontSize={10 * g.font} letterSpacing="0.14em" style={{ textTransform: 'uppercase' }} fontWeight={600}>
                      <textPath href={`#lbl${uid}${s.key.replace(/\W/g, '')}`} startOffset="50%" textAnchor="middle">{s.label}</textPath>
                    </text>
                  </g>
                )
              })}

              {/* memory links */}
              {nodes.map((n) => {
                const on = n.v.id === active
                return (
                  <motion.line key={`l${n.v.id}`} x1={g.cx} y1={g.cy} x2={n.x} y2={n.y} className="flow"
                    stroke={on ? 'rgb(var(--mem2))' : 'rgb(var(--mem))'} strokeWidth={on ? 2.2 : 1.2}
                    initial={still ? false : { opacity: 0 }}
                    animate={{ opacity: on ? 0.95 : active ? 0.12 : 0.18 + 0.5 * (n.v.episodes / maxEp) }}
                    transition={{ duration: 0.4, delay: still || active ? 0 : 0.35 + n.i * 0.05 }} />
                )
              })}

              {/* centre: Precedent's memory */}
              <g aria-hidden>
                <circle cx={g.cx} cy={g.cy} r={g.orb * 2.2} fill={`url(#halo${uid})`} />
                {!still && (
                  <circle cx={g.cx} cy={g.cy} r={g.orb} fill="none" stroke="rgb(var(--mem2) / .6)" strokeWidth={2}>
                    <animate attributeName="r" from={g.orb} to={g.orb * 1.9} dur="3s" repeatCount="indefinite" />
                    <animate attributeName="opacity" from="0.7" to="0" dur="3s" repeatCount="indefinite" />
                  </circle>
                )}
                <circle cx={g.cx} cy={g.cy} r={g.orb} fill={`url(#orb${uid})`} filter={`url(#glow${uid})`} />
                <Brain x={g.cx - 13 * g.k} y={g.cy - 19 * g.k} width={26 * g.k} height={26 * g.k} color="white" strokeWidth={1.8} />
                <text x={g.cx} y={g.cy + 21 * g.k} textAnchor="middle" fill="white" fontSize={9.5 * g.font} fontWeight={600} letterSpacing="0.08em">MEMORY</text>
              </g>

              {/* vendors */}
              {nodes.map((n) => {
                const on = n.v.id === active, dim = !!active && !on
                const rr = n.r + 3.5 * g.k, c = 2 * Math.PI * rr
                const initials = n.v.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
                return (
                  <motion.g key={n.v.id} role="button" tabIndex={0} className="cursor-pointer outline-none"
                    aria-label={`${n.v.name}, ${n.v.category}: won ${n.v.wins} of ${n.v.episodes}${n.v.best_tactic ? `, best tactic ${tacticLabel(n.v.best_tactic)}` : ''}. Open vendor memory.`}
                    initial={still ? false : { x: g.cx, y: g.cy, opacity: 0 }}
                    animate={{ x: n.x, y: n.y, opacity: dim ? 0.55 : 1 }}
                    transition={still ? { duration: 0 } : { type: 'spring', stiffness: 120, damping: 16, delay: 0.15 + n.i * 0.05, opacity: { duration: 0.3, delay: active ? 0 : 0.15 + n.i * 0.05 } }}
                    onMouseEnter={() => setHover(n.v.id)} onMouseLeave={() => setHover(null)}
                    onFocus={() => setFocus(n.v.id)} onBlur={() => setFocus(null)}
                    onClick={() => openVendor(n.v.id, go)} onKeyDown={(e) => key(e, n.v.id)}>
                    <g style={{ transform: `scale(${on ? 1.18 : 1})`, transition: still ? undefined : 'transform .25s cubic-bezier(.2,.7,.2,1)' }}>
                      {on && <circle r={rr + 10} fill={`url(#halo${uid})`} />}
                      {focus === n.v.id && <circle r={rr + 7} fill="none" stroke="rgb(var(--accent))" strokeWidth={2} strokeDasharray="3 3" />}
                      <circle r={rr} fill="none" stroke="rgb(var(--line2))" strokeWidth={2.5 * g.k} />
                      {n.v.win_rate > 0 && (
                        <circle r={rr} fill="none" stroke="rgb(var(--ok))" strokeWidth={2.5 * g.k} strokeLinecap="round" transform="rotate(-90)"
                          strokeDasharray={`${c * n.v.win_rate} ${c}`} style={{ filter: 'drop-shadow(0 0 3px rgb(var(--ok) / .7))' }} />
                      )}
                      <circle r={n.r} fill={`url(#node${uid})`} stroke="rgb(var(--mem) / .55)" strokeWidth={1} />
                      <text textAnchor="middle" dy="0.35em" fill="rgb(var(--fg))" fontSize={Math.max(9, n.r * 0.62)} fontWeight={600} className="font-display" pointerEvents="none">{initials}</text>
                    </g>
                    {g === GEO_WIDE && (
                      <text y={rr + (on ? 20 : 15)} textAnchor="middle" fill={on ? 'rgb(var(--fg))' : 'rgb(var(--muted))'} fontSize={11} fontWeight={500} pointerEvents="none">{n.v.name.split(/\s+/)[0]}</text>
                    )}
                  </motion.g>
                )
              })}
            </svg>

            <AnimatePresence>
              {act && cw > 0 && (
                <div key={act.v.id} className="pointer-events-none absolute z-10 w-60"
                  style={{
                    left: Math.min(Math.max(act.x * scale, 128), cw - 128),
                    top: act.y * scale,
                    transform: act.y / g.H < 0.4 ? `translate(-50%, ${(act.r + 14) * scale + 10}px)` : `translate(-50%, calc(-100% - ${(act.r + 14) * scale + 10}px))`,
                  }}>
                <motion.div role="tooltip" initial={still ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
                  className="glass rounded-2xl p-3 text-xs shadow-pop">
                  <div className="flex items-center gap-2">
                    <Avatar name={act.v.name} size={28} />
                    <div className="min-w-0">
                      <div className="truncate font-display text-[13.5px] font-semibold text-fg">{act.v.name}</div>
                      <div className="truncate text-2xs text-faint">{act.v.category}</div>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1">
                    <span className="text-faint">Record</span><span className="text-fg">won <b className="text-ok">{act.v.wins}</b> of {act.v.episodes}</span>
                    <span className="text-faint">Best tactic</span><span className="truncate text-fg">{act.v.best_tactic ? tacticLabel(act.v.best_tactic) : 'none yet'}</span>
                    <span className="text-faint">Avoid</span><span className={cx('truncate', act.v.avoid_tactic ? 'text-bad' : 'text-muted')}>{act.v.avoid_tactic ? tacticLabel(act.v.avoid_tactic) : 'nothing has backfired'}</span>
                    <span className="text-faint">Last deal</span><span className="text-fg">{fmtDate(act.v.last_date)}</span>
                  </div>
                </motion.div>
                </div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
    </section>
  )
}

function SidePanel({ data, go }: { data: Overview | null; go: Go }) {
  const top = useMemo(() => (data?.vendors ?? []).filter((v) => v.episodes >= 3)
    .sort((a, b) => b.win_rate - a.win_rate || b.episodes - a.episodes || b.best_discount - a.best_discount).slice(0, 3), [data])
  const t = data?.totals
  const mix = t && t.episodes ? [
    { k: 'Won', n: t.wins, c: 'bg-ok' }, { k: 'Partial', n: t.partial, c: 'bg-warn' }, { k: 'Lost', n: t.lost, c: 'bg-bad' },
  ] : []

  return (
    <div className="flex h-full flex-col gap-5">
      <section aria-labelledby="home-legend" className="glass rounded-3xl p-4 shadow-card sm:p-5">
        <h2 id="home-legend" className="font-display text-[16px] font-semibold tracking-tight">Reading the map</h2>
        <ul className="mt-3 space-y-2.5 text-xs text-muted">
          <li className="flex items-center gap-3">
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden><circle cx="14" cy="14" r="11" fill="none" stroke="rgb(var(--line2))" strokeWidth="2.5" /><circle cx="14" cy="14" r="11" fill="none" stroke="rgb(var(--ok))" strokeWidth="2.5" strokeDasharray={`${2 * Math.PI * 11 * 0.6} 100`} transform="rotate(-90 14 14)" strokeLinecap="round" /></svg>
            <span><b className="font-medium text-fg">Lime arc</b> shows the share of negotiations won</span>
          </li>
          <li className="flex items-center gap-3">
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden><circle cx="9" cy="16" r="5" fill="rgb(var(--mem) / .4)" /><circle cx="19" cy="12" r="8" fill="rgb(var(--mem) / .4)" /></svg>
            <span><b className="font-medium text-fg">Bigger node</b>, more negotiations remembered</span>
          </li>
          <li className="flex items-center gap-3">
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden><line x1="2" y1="14" x2="26" y2="14" stroke="rgb(var(--mem))" strokeWidth="1.6" className="flow" /></svg>
            <span><b className="font-medium text-fg">Brighter link</b>, more history flowing into the next brief</span>
          </li>
        </ul>
        {t ? (
          <div className="mt-4">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-subtle" role="img" aria-label={`Outcomes: ${t.wins} won, ${t.partial} partial, ${t.lost} lost`}>
              {mix.map((m) => <div key={m.k} className={m.c} style={{ width: `${(m.n / t.episodes) * 100}%` }} />)}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-2xs text-muted">
              {mix.map((m) => <span key={m.k} className="inline-flex items-center gap-1.5"><span aria-hidden className={cx('h-1.5 w-1.5 rounded-full', m.c)} />{m.k} <b className="num font-medium text-fg">{m.n}</b></span>)}
            </div>
          </div>
        ) : <Skeleton className="mt-4 h-2 w-full" />}
      </section>

      <section aria-labelledby="home-top" className="glass flex-1 rounded-3xl p-4 shadow-card sm:p-5">
        <h2 id="home-top" className="flex items-center gap-2 font-display text-[16px] font-semibold tracking-tight"><Trophy size={15} className="text-ok" aria-hidden />Top performers</h2>
        <p className="mt-0.5 text-xs text-muted">Highest win rate, at least 3 negotiations</p>
        <ul className="mt-3 space-y-2">
          {!data ? [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-14 w-full rounded-2xl" /></li>) : !top.length ? (
            <li className="text-xs text-muted">Not enough history yet.</li>
          ) : top.map((v, i) => (
            <li key={v.id}>
              <button onClick={() => openVendor(v.id, go)}
                className="group flex w-full items-center gap-3 rounded-2xl border border-line bg-panel/40 p-2.5 text-left transition-colors hover:border-line2 hover:bg-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <span className="num w-4 text-center font-display text-[13px] font-semibold text-faint">{i + 1}</span>
                <Avatar name={v.name} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-fg">{v.name}</span>
                  <span className="block truncate text-2xs text-muted">won {v.wins} of {v.episodes}{v.best_tactic ? ` · ${tacticLabel(v.best_tactic)}` : ''}</span>
                </span>
                <Ring value={v.win_rate} size={42} stroke={4} tone="ok" label={`${v.name} win rate`} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

// ---- 3. Due soon ------------------------------------------------------------------------------------------------------

function DueSoon({ data, go, now }: { data: Overview | null; go: Go; now: number }) {
  const next = (data?.due ?? []).slice(0, 3)
  return (
    <section aria-labelledby="home-due">
      <SectionTitle eyebrow="Due soon" title={<span id="home-due">Next deals on the calendar</span>}
        right={data && data.due.length > 3 ? <Button size="sm" variant="ghost" onClick={() => { location.hash = 'brief'; go('brief') }}>All {data.due.length} deals<ArrowRight size={13} aria-hidden /></Button> : undefined} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {!data ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-[178px] w-full rounded-2xl" />) : !next.length ? (
          <div className="md:col-span-3"><Empty title="Nothing on the calendar" sub="Upcoming deals appear here with a countdown." /></div>
        ) : next.map((u) => {
          const days = daysUntil(u.deadline, now)
          const tone = days < 0 ? 'bad' : days <= 14 ? 'warn' : 'ok'
          const left = Math.max(0, Math.min(1, days / 60))
          return (
            <Spotlight key={u.vendor_id + u.deadline} as="button" tone="accent" onClick={() => openDeal(u.vendor_id, go)}
              aria-label={`${u.name}: ${u.objective}. Due ${countdown(days)}. Prepare brief.`}
              className="w-full p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:p-5">
              <div className="flex items-center gap-3">
                <Avatar name={u.name} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-[15px] font-semibold text-fg">{u.name}</div>
                  <div className="text-2xs text-faint">{fmtDate(u.deadline)}</div>
                </div>
                <span className={cx('num shrink-0 rounded-full border px-2 py-0.5 text-2xs font-semibold',
                  tone === 'bad' ? 'border-bad/30 bg-bad/10 text-bad' : tone === 'warn' ? 'border-warn/30 bg-warn/10 text-warn' : 'border-ok/30 bg-ok/10 text-ok')}>
                  {countdown(days)}
                </span>
              </div>
              <p className="mt-3 line-clamp-2 min-h-[40px] text-[13px] leading-5 text-muted">{u.objective}</p>
              <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-subtle" aria-hidden>
                <div className={cx('h-full rounded-full', tone === 'bad' ? 'bg-bad' : tone === 'warn' ? 'bg-warn' : 'bg-gradient-mem')} style={{ width: `${Math.max(3, left * 100)}%` }} />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="text-faint">{days < 0 ? 'past deadline' : `${Math.round(left * 100)}% of 60-day window left`}</span>
                <span className="inline-flex items-center gap-1 font-medium text-accent transition-transform group-hover:translate-x-0.5">Prepare brief<ArrowRight size={13} aria-hidden /></span>
              </div>
            </Spotlight>
          )
        })}
      </div>
    </section>
  )
}

// ---- 4. Tactic heatmap --------------------------------------------------------------------------------------------------

function Heatmap({ data, go }: { data: Overview | null; go: Go }) {
  const rows = useMemo(() => (data?.vendors ?? []).filter((v) => v.episodes > 0).sort((a, b) => b.episodes - a.episodes || a.name.localeCompare(b.name)), [data])
  const cell = useMemo(() => new Map((data?.grid ?? []).map((c) => [`${c.vendor_id}|${c.tactic}`, c])), [data])
  const [hot, setHot] = useState<string | null>(null)
  const describe = (v: OverviewVendor, t: string) => {
    const c = cell.get(`${v.id}|${t}`)
    const short = v.name.split(/\s+/)[0]
    return c ? `${tacticLabel(t)} with ${short}: won ${c.wins} of ${c.tries}, best ${Math.round(c.best * 100)}%${c.lost ? `, lost ${c.lost}` : ''}` : `${tacticLabel(t)} with ${short}: never tried`
  }
  const hotText = hot ? (() => { const [vid, t] = hot.split('|'); const v = rows.find((r) => r.id === vid); return v ? describe(v, t) : null })() : null

  return (
    <section aria-labelledby="home-heat" className="glass h-full rounded-3xl p-4 shadow-card sm:p-5">
      <SectionTitle eyebrow="What works where" title={<span id="home-heat">Tactics across vendors</span>} />
      {!data ? <div className="space-y-2">{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-7 w-full" />)}</div> : !rows.length ? (
        <Empty title="No negotiations yet" sub="Log an outcome and the tactic grid fills in." />
      ) : (
        <>
          <div className="scroll-thin -mx-1 overflow-x-auto px-1 pb-1">
            <table className="w-full min-w-[620px] border-separate border-spacing-1 text-left text-xs">
              <caption className="sr-only">Result of each tactic with each vendor</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-40 px-1 pb-1 text-2xs font-medium text-faint">Vendor</th>
                  {data.tactics.map((t) => <th key={t} scope="col" className="px-1 pb-1 text-center text-2xs font-medium leading-tight text-faint">{tacticLabel(t)}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.id}>
                    <th scope="row" className="max-w-[160px] pr-2 font-normal">
                      <button onClick={() => openVendor(v.id, go)} className="flex w-full items-center gap-2 rounded-lg px-1 py-0.5 text-left text-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                        <Avatar name={v.name} size={20} /><span className="truncate">{v.name}</span>
                      </button>
                    </th>
                    {data.tactics.map((t) => {
                      const k = `${v.id}|${t}`, c = cell.get(k)
                      const bg = !c ? undefined : c.wins ? `rgb(var(--ok) / ${(0.18 + 0.62 * (c.wins / c.tries)).toFixed(2)})` : c.lost ? 'rgb(var(--bad) / .38)' : 'rgb(var(--warn) / .28)'
                      return (
                        <td key={t} tabIndex={0} title={describe(v, t)} aria-label={describe(v, t)}
                          onMouseEnter={() => setHot(k)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(k)} onBlur={() => setHot(null)}
                          className={cx('h-7 rounded-md text-center font-mono text-2xs transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                            c ? 'text-fg hover:scale-110' : 'border border-dashed border-line bg-subtle/30 text-transparent', hot === k && 'scale-110 ring-1 ring-fg/40')}
                          style={bg ? { background: bg, boxShadow: c?.wins ? `0 0 ${Math.round(10 * c.wins / c.tries)}px rgb(var(--ok) / .35)` : undefined } : undefined}>
                          {c ? `${c.wins}/${c.tries}` : '·'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-2xs text-muted">
            <span aria-live="polite" className="min-h-[16px] text-fg">{hotText ?? <span className="text-faint">Hover a cell for the record · cells show wins / tries</span>}</span>
            <span className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: 'rgb(var(--ok) / .7)' }} />won</span>
              <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: 'rgb(var(--warn) / .3)' }} />partial only</span>
              <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: 'rgb(var(--bad) / .4)' }} />only losses</span>
              <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2.5 w-2.5 rounded-sm border border-dashed border-line" />untried</span>
            </span>
          </div>
        </>
      )}
    </section>
  )
}

// ---- 5. Live memory feed --------------------------------------------------------------------------------------------

const dotOf = (o: LedgerOp) => {
  if (!o.ok) return 'bg-bad'
  if (o.op === 'recall') return 'bg-accent'
  if (o.op === 'retain' || o.op === 'reflect' || o.op.includes('mental_model')) return 'bg-mem'
  return 'bg-faint'
}

function LiveFeed({ go }: { go: Go }) {
  const { vendorName } = useAppData()
  const led = useApi<Ledger>('/ledger?limit=6')
  const still = useReducedMotion()
  useNow(5000)
  useEffect(() => { const t = setInterval(led.reload, 5000); return () => clearInterval(t) }, [led.reload])
  // Several calls can share a second, op and vendor (a brief runs two recalls at once), so number repeats to keep keys unique.
  const ops = useMemo(() => {
    const seen = new Map<string, number>()
    return (led.data?.ops ?? []).slice(0, 6).map((o) => {
      const b = `${o.t}|${o.op}|${o.vendor_id}`, n = seen.get(b) ?? 0
      seen.set(b, n + 1)
      return { ...o, key: `${b}|${n}` }
    })
  }, [led.data])

  return (
    <section aria-labelledby="home-feed" className="glass flex h-full flex-col rounded-3xl p-4 shadow-card sm:p-5">
      <SectionTitle eyebrow="Live" title={<span id="home-feed" className="inline-flex items-center gap-2">Memory activity
        <span aria-hidden className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-60 motion-reduce:animate-none" /><span className="relative h-2 w-2 rounded-full bg-ok" /></span></span>}
        right={<button onClick={() => { location.hash = 'activity'; go('activity') }} className="inline-flex items-center gap-1 rounded-lg text-xs font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">See all activity<ArrowRight size={13} aria-hidden /></button>} />
      {led.error && !led.data && <ErrorBanner error={led.error} onRetry={led.reload} />}
      {!led.data && !led.error ? <SkeletonLines n={6} /> : led.data && !ops.length ? (
        <Empty title="No memory calls yet" sub="Open a brief or a vendor and Hindsight calls stream in here." />
      ) : (
        <ul className="flex-1 space-y-1.5" aria-live="polite" aria-label="Latest Hindsight operations">
          <AnimatePresence initial={false}>
            {ops.map((o) => (
              <motion.li key={o.key} layout={!still}
                initial={still ? false : { opacity: 0, y: -10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}
                transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                className="flex items-center gap-3 rounded-xl border border-line/70 bg-panel/40 px-3 py-2">
                <span aria-hidden className={cx('h-2 w-2 shrink-0 rounded-full', dotOf(o))} style={{ boxShadow: '0 0 8px currentColor' }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className={cx('font-mono text-xs font-medium', o.ok ? 'text-fg' : 'text-bad')}>{o.op}</span>
                    <span className="truncate text-xs text-muted">{o.vendor_id ? vendorName(o.vendor_id) : 'bank-wide'}</span>
                  </span>
                  <span className="block truncate text-2xs text-faint" title={o.error ?? o.detail}>{o.error ?? o.detail}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="num block font-mono text-2xs text-fg">{ms(o.ms)}</span>
                  <span className="block text-2xs text-faint">{timeAgo(o.t)}</span>
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  )
}

// ---- 6. Memory pays off -------------------------------------------------------------------------------------------------

function Teaser({ go }: { go: Go }) {
  const ev = useApi<EvalResp>('/eval/cached')
  const still = useReducedMotion()
  const uid = useId().replace(/:/g, '')
  const s = ev.data?.series
  const last5 = (arr: { savings_pct: number }[]) => arr.slice(-5).reduce((a, b) => a + b.savings_pct, 0) / Math.min(5, arr.length || 1)
  const gap = s && s.memory.length && s.baseline.length ? last5(s.memory) - last5(s.baseline) : null

  const W = 560, H = 180, P = { l: 30, r: 10, t: 12, b: 20 }
  const n = Math.max(s?.memory.length ?? 0, s?.baseline.length ?? 0)
  const X = (i: number) => P.l + (n > 1 ? i / (n - 1) : 0) * (W - P.l - P.r)
  const Y = (v: number) => P.t + (1 - v / 100) * (H - P.t - P.b)
  const line = (arr: { savings_pct: number }[]) => arr.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.savings_pct).toFixed(1)}`).join(' ')
  const shade = s ? `${line(s.memory)} ${[...s.baseline].map((p, i) => [i, p] as const).reverse().map(([i, p]) => `L${X(i).toFixed(1)},${Y(p.savings_pct).toFixed(1)}`).join(' ')} Z` : ''
  const lastM = s?.memory[s.memory.length - 1], lastB = s?.baseline[s.baseline.length - 1]

  return (
    <section aria-labelledby="home-teaser" className="glass ring-mem relative overflow-hidden rounded-3xl p-4 shadow-card sm:p-6">
      <div aria-hidden className="pointer-events-none absolute -left-20 -top-20 h-56 w-56 rounded-full bg-mem/15 blur-3xl" />
      <div className="relative grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="text-gradient-mem text-[11px] font-semibold uppercase tracking-[0.14em]">Memory pays off</div>
          <h2 id="home-teaser" className="mt-1 font-display text-[24px] font-semibold leading-tight tracking-tight sm:text-[28px]">Same agent. The one with memory keeps getting better.</h2>
          {ev.error ? <div className="mt-3"><ErrorBanner error={ev.error} onRetry={ev.reload} /></div> : gap !== null ? (
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <span className="num inline-flex items-center gap-1.5 rounded-full border border-mem/25 bg-mem-soft px-3 py-1 text-[15px] font-semibold tracking-tight text-mem shadow-glow-mem">
                <Sparkles size={14} aria-hidden />
                <span aria-hidden>{gap < 0 ? '−' : '+'}<CountUp value={Math.abs(gap)} decimals={1} /> pts with memory</span>
                <span className="sr-only">{`${gap < 0 ? 'minus' : 'plus'} ${Math.abs(gap).toFixed(1)} points with memory`}</span>
              </span>
              <span className="text-xs text-muted">mean of the last 5 negotiations</span>
            </div>
          ) : <Skeleton className="mt-4 h-8 w-56 rounded-full" />}
          <p className="mt-3 text-xs text-faint">Simulated negotiations, one run. Savings as % of each vendor’s best possible discount.</p>
          <Button className="mt-4" onClick={() => { location.hash = 'curve'; go('curve') }}>See the learning curve<ArrowRight size={14} aria-hidden /></Button>
        </div>
        <div className="min-w-0 lg:col-span-7">
          {!s ? <Skeleton className="aspect-[560/180] w-full rounded-2xl" /> : (
            <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img"
              aria-label={`Savings per negotiation: memory ends at ${lastM?.savings_pct.toFixed(0)}%, baseline at ${lastB?.savings_pct.toFixed(0)}%`}>
              <defs>
                <linearGradient id={`tl${uid}`} x1="0" x2="1"><stop offset="0" stopColor="rgb(var(--mem))" /><stop offset="1" stopColor="rgb(var(--mem2))" /></linearGradient>
                <linearGradient id={`tf${uid}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="rgb(var(--mem) / .28)" /><stop offset="1" stopColor="rgb(var(--mem2) / .06)" /></linearGradient>
              </defs>
              {[0, 50, 100].map((v) => (
                <g key={v}>
                  <line x1={P.l} x2={W - P.r} y1={Y(v)} y2={Y(v)} stroke="rgb(var(--line))" strokeDasharray={v ? '2 5' : undefined} />
                  <text x={P.l - 6} y={Y(v)} dy="0.35em" textAnchor="end" fontSize="10" fill="rgb(var(--faint))">{v}%</text>
                </g>
              ))}
              <motion.path d={shade} fill={`url(#tf${uid})`} initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6, duration: 0.6 }} />
              <path d={line(s.baseline)} fill="none" stroke="rgb(var(--muted))" strokeWidth="1.8" strokeDasharray="5 4" />
              <motion.path d={line(s.memory)} fill="none" stroke={`url(#tl${uid})`} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                style={{ filter: 'drop-shadow(0 0 6px rgb(var(--mem) / .6))' }}
                initial={still ? false : { pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 1.4, ease: [0.2, 0.7, 0.2, 1] }} />
              {lastM && <circle cx={X(s.memory.length - 1)} cy={Y(lastM.savings_pct)} r="4.5" fill="rgb(var(--mem2))" style={{ filter: 'drop-shadow(0 0 6px rgb(var(--mem2)))' }} />}
              {lastB && <circle cx={X(s.baseline.length - 1)} cy={Y(lastB.savings_pct)} r="3.5" fill="rgb(var(--muted))" />}
              <text x={P.l} y={H - 4} fontSize="10" fill="rgb(var(--faint))">negotiation 1</text>
              <text x={W - P.r} y={H - 4} fontSize="10" textAnchor="end" fill="rgb(var(--faint))">{n}</text>
            </svg>
          )}
          <div className="mt-2 flex gap-4 text-2xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4 rounded bg-gradient-mem" />Memory ON</span>
            <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0 w-4 border-t border-dashed border-muted" />Memory OFF</span>
          </div>
        </div>
      </div>
    </section>
  )
}
