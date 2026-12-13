import { motion, useReducedMotion } from 'framer-motion'
import { Ban, BookMarked, Brain, DollarSign, FileText, GitCompare, Grid3x3, History, Layers, Lightbulb, Tag, Trophy, UserCheck, UserRound, Users } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { TacticHeatmap } from '../components/vendor/TacticHeatmap'
import { Timeline } from '../components/vendor/Timeline'
import { Avatar, Card, CardHeader, Empty, ErrorBanner, GlowStat, Markdown, Reveal, Ring, Segmented, Skeleton, SkeletonLines, Spotlight, cx, inputCls } from '../components/ui'
import { api } from '../lib/api'
import { diffLines } from '../lib/diff'
import { cleanFact, fmtDate, pct, tacticLabel, timeAgo, usd } from '../lib/format'
import { useApi, useAppData } from '../lib/hooks'
import { takeParam } from '../lib/nav'
import type { Episode, MemoryView, PlaybookHistory, RecallResp } from '../lib/types'

/** Plain counting over the retained episodes: which tactic wins, which one backfires, who signs off. */
function glance(eps: Episode[]) {
  const by = new Map<string, { tactic: string; tried: number; won: number; lost: number; bestWon: number }>()
  for (const e of eps) {
    const t = by.get(e.tactic_used) ?? { tactic: e.tactic_used, tried: 0, won: 0, lost: 0, bestWon: 0 }
    t.tried++
    if (e.outcome === 'won') { t.won++; t.bestWon = Math.max(t.bestWon, e.final_discount) }
    if (e.outcome === 'lost') t.lost++
    by.set(e.tactic_used, t)
  }
  const all = [...by.values()]
  const works = all.filter((t) => t.won > 0).sort((a, b) => b.won - a.won || b.bestWon - a.bestWon)[0] ?? null
  const avoid = all.filter((t) => t.lost > 0 && t.won === 0).sort((a, b) => b.lost - a.lost)[0] ?? null
  const decides = eps.filter((e) => e.decision_maker_seen).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
  return { works, avoid, decides }
}

function Tile({ tone, icon, label, value, sub, visual }: { tone: 'ok' | 'bad' | 'neutral'; icon: ReactNode; label: string; value: string; sub?: string; visual?: ReactNode }) {
  return (
    <Spotlight tone={tone === 'ok' ? 'ok' : tone === 'bad' ? 'accent' : 'mem'} className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className={cx('flex items-center gap-2 text-xs font-medium', tone === 'ok' ? 'text-ok' : tone === 'bad' ? 'text-bad' : 'text-mem')}>
            <span className={cx('grid h-6 w-6 place-items-center rounded-lg ring-1', tone === 'ok' ? 'bg-ok/10 ring-ok/30' : tone === 'bad' ? 'bg-bad/10 ring-bad/30' : 'bg-mem-soft ring-mem/30')}>{icon}</span>
            {label}
          </div>
          <div className="mt-2.5 break-words font-display text-[17px] font-semibold leading-6 tracking-tight text-fg">{value}</div>
          {sub && <div className="num mt-0.5 text-xs text-muted">{sub}</div>}
        </div>
        {visual}
      </div>
    </Spotlight>
  )
}

export default function VendorMemory() {
  const { vendors } = useAppData()
  const [vid, setVid] = useState<string>(() => takeParam('vendor') ?? 'v01')
  useEffect(() => {
    const h = (e: Event) => { const id = (e as CustomEvent).detail; if (typeof id === 'string' && id) setVid(id) }
    addEventListener('precedent:vendor', h)
    return () => removeEventListener('precedent:vendor', h)
  }, [])
  const mem = useApi<MemoryView>(`/memory/${vid}`)
  const hist = useApi<PlaybookHistory>(`/memory/${vid}/playbook/history`)
  const [people, setPeople] = useState<RecallResp['entities'] | null>(null)
  useEffect(() => {
    setPeople(null)
    api<RecallResp>('/memory/recall', { query: 'who approves discounts, contacts and decision makers', vendor_id: vid, as_of: null, limit: 25 })
      .then((r) => setPeople(r.entities), () => setPeople([]))
  }, [vid])

  const eps = useMemo(() => [...(mem.data?.episodes ?? [])].sort((a, b) => a.date.localeCompare(b.date)), [mem.data])
  const obs = mem.data?.observations ?? []
  const won = eps.filter((e) => e.outcome === 'won').length
  const best = eps.reduce((m, e) => Math.max(m, e.final_discount), 0)
  const vendor = vendors.find((v) => v.id === vid)
  const g = useMemo(() => glance(eps), [eps])
  const versions = hist.data ? (hist.data.versions?.length ?? 0) + (hist.data.current?.content ? 1 : 0) : null
  const winRate = eps.length ? won / eps.length : 0
  const maxPeople = people?.reduce((m, p) => Math.max(m, p.count), 1) ?? 1

  return (
    <div className="grid gap-6 lg:grid-cols-[232px_minmax(0,1fr)]">
      <div className="lg:hidden">
        <select className={inputCls} value={vid} onChange={(e) => setVid(e.target.value)} aria-label="Vendor">
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </div>
      <nav aria-label="Vendors" className="hidden lg:block">
        <div className="glass sticky top-20 space-y-0.5 rounded-2xl p-2 shadow-card">
          <div className="flex items-center justify-between px-2 pb-2 pt-1 text-xs font-medium text-faint">
            <span>{vendors.length} vendors</span><span className="font-mono text-[10px]">episodes</span>
          </div>
          {vendors.map((v) => {
            const cur = v.id === vid
            return (
              <button key={v.id} onClick={() => setVid(v.id)} aria-current={cur}
                className={cx('relative flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] transition-colors',
                  cur ? 'ring-mem bg-mem-soft/50 font-medium text-fg shadow-glow-mem' : 'text-muted hover:bg-subtle/70 hover:text-fg')}>
                <Avatar name={v.name} size={26} />
                <span className="min-w-0 flex-1 truncate">{v.name}</span>
                {cur && mem.data && eps.length > 0
                  ? <Ring value={winRate} size={22} stroke={3} tone="ok" label={`Win rate ${won} of ${eps.length}`}><span /></Ring>
                  : <span className="num font-mono text-2xs text-faint">{v.episodes}</span>}
              </button>
            )
          })}
        </div>
      </nav>

      <div className="min-w-0 space-y-6">
        <Reveal key={vid}>
          <div className="flex items-center gap-4">
            <Avatar name={vendor?.name ?? vid} size={56} />
            <div className="min-w-0">
              <div className="text-gradient-mem text-[11px] font-semibold uppercase tracking-[0.14em]">Vendor memory</div>
              <h2 className="break-words font-display text-[28px] font-semibold leading-tight tracking-tight sm:text-[36px]">{vendor?.name ?? vid}</h2>
            </div>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Vendor details">
            {vendor?.category && <Chip icon={<Tag size={12} />}>{vendor.category}</Chip>}
            {vendor?.contact && <Chip icon={<UserRound size={12} />}>{vendor.contact}</Chip>}
            {vendor && <Chip icon={<DollarSign size={12} />}><span className="num">List {usd(vendor.list_price_usd_annual)}/yr</span></Chip>}
            <Chip icon={<Brain size={12} />} mem><span className="font-mono">vendor:{vid}</span></Chip>
          </ul>
        </Reveal>
        {mem.error && <ErrorBanner error={mem.error} onRetry={mem.reload} />}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Reveal i={0} className="[&>div]:h-full"><GlowStat label="Episodes" icon={<History size={13} />} value={mem.data ? eps.length : '–'} sub="retained negotiations"
            spark={eps.length > 1 ? eps.map((e) => e.final_discount) : undefined} /></Reveal>
          <Reveal i={1} className="[&>div]:h-full"><GlowStat label="Facts" icon={<FileText size={13} />} value={mem.data?.facts ?? '–'} sub="extracted by Hindsight" /></Reveal>
          <Reveal i={2} className="[&>div]:h-full"><GlowStat label="Observations" icon={<Lightbulb size={13} />} value={mem.data ? obs.length : '–'} sub="consolidated beliefs" /></Reveal>
          <Reveal i={3} className="[&>div]:h-full">
            <Spotlight tone="ok" className="h-full p-4 sm:p-5">
              <div className="flex items-center gap-2 text-xs font-medium text-muted"><Trophy size={13} />Win rate</div>
              <div className="mt-2 flex items-center gap-3">
                {mem.data && eps.length ? (
                  <Ring value={winRate} size={56} stroke={5} tone="ok" label={`Won ${won} of ${eps.length}`}>
                    <span className="num font-display text-[13px] font-semibold">{Math.round(winRate * 100)}%</span>
                  </Ring>
                ) : <span className="font-display text-[40px] font-semibold leading-none text-faint">–</span>}
                <div className="num text-xs text-muted">{mem.data ? <><b className="text-[15px] text-ok">{won}</b>/{eps.length} won<br />best {pct(best, 0)} off</> : 'won / tried'}</div>
              </div>
            </Spotlight>
          </Reveal>
          <Reveal i={4} className="col-span-2 sm:col-span-1 [&>div]:h-full">
            <GlowStat label="Playbook versions" icon={<Layers size={13} />} value={versions ?? '–'}
              sub={hist.data?.current?.refreshed_at ? `refreshed ${timeAgo(hist.data.current.refreshed_at)}` : 'mental model'} />
          </Reveal>
        </div>

        {(mem.loading || eps.length > 0) && (
          <section aria-label="At a glance">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <h3 className="font-display text-[17px] font-semibold tracking-tight">At a glance</h3>
              <span className="text-xs text-muted">Counted from the retained episodes, not written by the LLM.</span>
            </div>
            {mem.loading ? (
              <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[104px] rounded-2xl" />)}</div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <Reveal i={0}><Tile tone="ok" icon={<Trophy size={13} aria-hidden />} label="Works best"
                  value={g.works ? tacticLabel(g.works.tactic) : 'No tactic has won yet'}
                  sub={g.works ? `won ${g.works.won} of ${g.works.tried} · best ${pct(g.works.bestWon)} off` : undefined}
                  visual={g.works ? <Ring value={g.works.won / g.works.tried} size={52} stroke={5} tone="ok" label={`won ${g.works.won} of ${g.works.tried}`}>
                    <span className="num font-display text-[12px] font-semibold">{g.works.won}/{g.works.tried}</span></Ring> : undefined} /></Reveal>
                <Reveal i={1}><Tile tone="bad" icon={<Ban size={13} aria-hidden />} label="Avoid"
                  value={g.avoid ? tacticLabel(g.avoid.tactic) : 'Nothing has backfired yet'}
                  sub={g.avoid ? `lost ${g.avoid.lost} of ${g.avoid.tried}` : undefined}
                  visual={g.avoid ? <Ring value={g.avoid.lost / g.avoid.tried} size={52} stroke={5} tone="bad" label={`lost ${g.avoid.lost} of ${g.avoid.tried}`}>
                    <span className="num font-display text-[12px] font-semibold">{g.avoid.lost}/{g.avoid.tried}</span></Ring> : undefined} /></Reveal>
                <Reveal i={2}><Tile tone="neutral" icon={<UserCheck size={13} aria-hidden />} label="Who decides"
                  value={g.decides?.decision_maker_seen ?? 'Not recorded yet'}
                  sub={g.decides ? `seen ${fmtDate(g.decides.date)}` : undefined}
                  visual={g.decides?.decision_maker_seen ? <Avatar name={g.decides.decision_maker_seen} size={44} /> : undefined} /></Reveal>
              </div>
            )}
          </section>
        )}

        {eps.length > 0 && (
          <Card>
            <CardHeader icon={<Grid3x3 size={15} className="text-mem" />} title="Tactic heatmap" sub="Each column is one negotiation, oldest first. The lit cell is the tactic used, coloured by outcome." />
            <TacticHeatmap episodes={eps} />
          </Card>
        )}

        <Card>
          <CardHeader icon={<History size={15} className="text-mem" />} title="Negotiation timeline" sub="Every episode retained for this vendor, oldest first. Select one to read the call notes." />
          {mem.loading ? <SkeletonLines n={6} /> : eps.length ? <Timeline episodes={eps} />
            : <Empty title="No episodes yet" sub="Log a negotiation outcome from the Brief page and it appears here." />}
        </Card>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Playbook hist={hist.data} loading={hist.loading} error={hist.error} fallback={mem.data?.mental_model ?? null} />
          <div className="space-y-6">
            <Card>
              <CardHeader icon={<Users size={15} className="text-mem" />} title="People & roles" sub="Entities Hindsight linked to this vendor’s memories, sized by mentions" />
              {!people ? <SkeletonLines n={2} /> : people.length ? (
                <ul className="flex flex-wrap items-center gap-1.5">
                  {people.slice(0, 16).map((p, i) => {
                    const k = p.count / maxPeople
                    return (
                      <motion.li key={p.name} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.03 }}
                        className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1', k > 0.66 ? 'border-mem/40 bg-mem-soft/60 text-fg shadow-glow-mem' : k > 0.33 ? 'border-mem/25 bg-mem-soft/30 text-fg' : 'border-line bg-subtle/50 text-muted')}
                        style={{ fontSize: `${11 + k * 4}px` }}>
                        {p.name}<span className="num font-mono text-[10px] text-faint">{p.count}</span>
                      </motion.li>
                    )
                  })}
                </ul>
              ) : <p className="text-xs text-muted">No entities returned.</p>}
            </Card>
            <Card>
              <CardHeader icon={<Lightbulb size={15} className="text-mem" />} title="Observations" sub="Durable beliefs consolidated from several facts" />
              {mem.loading ? <SkeletonLines n={5} /> : obs.length ? (
                <ul className="max-h-[360px] space-y-2 overflow-y-auto pr-1 scroll-thin">
                  {obs.slice(0, 12).map((o, i) => (
                    <li key={i} className="flex gap-2.5 rounded-xl border border-line bg-panel/30 px-3 py-2 text-xs leading-5">
                      {o.proof_count > 0
                        ? <span className="num mt-0.5 h-fit shrink-0 rounded-md bg-gradient-to-r from-mem/25 to-mem2/25 px-1.5 font-mono text-[10px] font-semibold text-fg ring-1 ring-mem/40" title={`${o.proof_count} supporting facts`}>×{o.proof_count}</span>
                        : <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-faint" />}
                      <span>{cleanFact(o.text)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-muted">No observations yet.</p>}
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}

function Chip({ icon, children, mem }: { icon: ReactNode; children: ReactNode; mem?: boolean }) {
  return (
    <li className={cx('inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs backdrop-blur-md',
      mem ? 'border-mem/35 bg-mem-soft/60 text-fg' : 'border-line bg-panel/50 text-muted')}>
      <span className={cx('shrink-0', mem ? 'text-mem' : 'text-faint')} aria-hidden>{icon}</span>
      <span className="min-w-0 truncate">{children}</span>
    </li>
  )
}

function Playbook({ hist, loading, error, fallback }: { hist: PlaybookHistory | null; loading: boolean; error: string | null; fallback: string | null }) {
  const still = useReducedMotion()
  const [view, setView] = useState<'current' | 'history'>('current')
  const versions = useMemo(() => {
    if (!hist) return []
    const v = (hist.versions ?? []).map((x, i) => ({ ...x, label: `v${i + 1}` }))
    if (hist.current?.content) v.push({ at: hist.current.refreshed_at ?? '', content: hist.current.content, sources: { world: 0, observation: 0, experience: 0 }, label: `v${v.length + 1}` })
    return v
  }, [hist])
  const [pick, setPick] = useState<number | null>(null)
  useEffect(() => { setPick(null); setView('current') }, [hist])
  const cur = hist?.current?.content ?? fallback
  const base = pick ?? Math.max(0, versions.length - 2)
  const diff = useMemo(() => (versions.length > 1 ? diffLines(versions[base].content, versions[versions.length - 1].content) : []), [versions, base])
  const added = diff.filter((d) => d.kind === 'add').length
  const removed = diff.filter((d) => d.kind === 'del').length

  return (
    <Card className="ring-mem !border-transparent">
      <CardHeader icon={<span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-mem text-bg shadow-glow-mem"><BookMarked size={14} /></span>} title="Negotiation playbook"
        sub="A Hindsight mental model, rewritten automatically after each consolidation"
        right={<Segmented label="Playbook view" value={view} onChange={setView}
          options={[{ value: 'current', label: 'Current' }, { value: 'history', label: <span className="flex items-center gap-1"><GitCompare size={12} />History</span> }]} />} />
      {error && !cur && <ErrorBanner error={error} />}
      {loading && !cur ? <SkeletonLines n={10} /> : view === 'current' ? (
        cur ? (
          <div className="max-h-[560px] overflow-y-auto rounded-xl border border-line bg-panel/30 p-4 pr-3 scroll-thin
            [&_h1]:bg-gradient-to-r [&_h1]:from-mem [&_h1]:to-mem2 [&_h1]:bg-clip-text [&_h1]:font-display [&_h1]:text-transparent
            [&_h2]:bg-gradient-to-r [&_h2]:from-mem [&_h2]:to-mem2 [&_h2]:bg-clip-text [&_h2]:font-display [&_h2]:text-transparent
            [&_h3]:border-l-2 [&_h3]:border-mem [&_h3]:pl-2 [&_h3]:font-display">
            <Markdown>{cur}</Markdown>
          </div>
        ) : <Empty title="No playbook yet" sub="It appears after the first consolidation." />
      ) : versions.length === 0 ? <Empty title="No playbook versions yet" sub="The first version is written after this vendor’s memories are consolidated." />
        : versions.length < 2 ? <Empty title="Only one version so far" sub="History appears once the playbook has been refreshed after new outcomes." /> : (
        <div className="space-y-3">
          <ol className="flex flex-wrap items-center gap-1.5" aria-label="Versions">
            {versions.map((v, i) => (
              <li key={i}>
                <button disabled={i === versions.length - 1} onClick={() => setPick(i)} aria-pressed={i === base}
                  className={cx('rounded-lg border px-2 py-1 text-left text-xs transition-colors',
                    i === versions.length - 1 ? 'border-mem/40 bg-mem-soft text-mem shadow-glow-mem' : i === base ? 'border-fg/30 bg-subtle font-medium' : 'border-line hover:bg-subtle')}>
                  <span className="font-mono font-semibold">{v.label}</span>
                  <span className="num ml-1.5 text-faint">{v.at ? new Date(v.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  {v.sources.world + v.sources.observation > 0 && <span className="num ml-1.5 text-faint">· {v.sources.world + v.sources.observation} src</span>}
                </button>
              </li>
            ))}
          </ol>
          <div className="flex items-center gap-2 text-xs text-muted">
            Comparing <b className="font-mono text-fg">{versions[base].label}</b> → <b className="font-mono text-mem">{versions[versions.length - 1].label}</b>
            <span className="num font-mono text-ok">+{added}</span><span className="num font-mono text-bad">−{removed}</span>
          </div>
          <div key={base} className="max-h-[480px] overflow-auto rounded-xl border border-line bg-subtle/30 py-2 font-mono text-[11.5px] leading-5 scroll-thin">
            {diff.map((d, i) => (
              <motion.div key={i} initial={still || d.kind === 'same' ? false : { opacity: 0, x: d.kind === 'add' ? -10 : 10 }} animate={{ opacity: 1, x: 0 }}
                transition={{ delay: still ? 0 : Math.min(i, 40) * 0.012, duration: 0.3 }}
                className={cx('whitespace-pre-wrap px-3', d.kind === 'add' && 'border-l-2 border-ok bg-ok/10 text-fg', d.kind === 'del' && 'border-l-2 border-bad/70 bg-bad/[0.07] text-muted line-through decoration-bad/40')}>
                <span className="mr-2 select-none text-faint">{d.kind === 'add' ? '+' : d.kind === 'del' ? '−' : ' '}</span>{d.text || ' '}
              </motion.div>
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}
