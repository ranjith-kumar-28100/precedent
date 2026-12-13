import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { BrainCircuit, CalendarClock, CheckCircle2, CircleOff, DollarSign, FileCheck2, History, Play, Plus, ShieldAlert, Sparkles, Tag, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AddVendorPanel } from '../components/AddVendor'
import { MemoryFlow } from '../components/brief/MemoryFlow'
import { VerdictHero } from '../components/brief/VerdictHero'
import { Cited, EvidenceDrawer } from '../components/Evidence'
import { Trace } from '../components/Trace'
import { VerifyCard } from '../components/Verify'
import { Avatar, Badge, Button, Card, CardHeader, Empty, ErrorBanner, Field, Meter, Reveal, Ring, SkeletonLines, Spotlight, cx, inputCls } from '../components/ui'
import { api } from '../lib/api'
import { cleanFact, fmtDate, ms, tacticLabel, usd } from '../lib/format'
import { useApi, useAppData } from '../lib/hooks'
import { takeParam } from '../lib/nav'
import type { BriefResp, Citation, Upcoming, Vendor } from '../lib/types'

type Run = { data: BriefResp | null; error: string | null; loading: boolean }
const idle: Run = { data: null, error: null, loading: false }

/** "in 31 days" / "today" / "3 days ago" for a deal deadline. */
function dueIn(deadline: string): { label: string; soon: boolean } | null {
  const d = new Date(deadline.length === 10 ? deadline + 'T00:00:00' : deadline)
  if (isNaN(+d)) return null
  const days = Math.round((+d - new Date().setHours(0, 0, 0, 0)) / 864e5)
  return { label: days === 0 ? 'today' : days > 0 ? `in ${days} day${days === 1 ? '' : 's'}` : `${-days} day${days === -1 ? '' : 's'} ago`, soon: days <= 14 }
}

/** A newly added vendor has nothing on the calendar yet; give it a first negotiation so a brief can be generated. */
function firstDeal(v: Vendor): Upcoming {
  const due = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
  return {
    vendor_id: v.id, deadline: due,
    objective: `First negotiation with ${v.name}: agree a discount off the ${usd(v.list_price_usd_annual)}/yr list price`,
    context: `New ${v.category} vendor${v.contact && v.contact !== 'unknown' ? `; contact ${v.contact}` : ''}. No negotiation history in memory yet.`,
  }
}

export default function BriefPage() {
  const app = useAppData()
  const { refreshHealth, canAct } = app
  const up = useApi<Upcoming[]>('/upcoming')
  const [sel, setSel] = useState(0)
  const [on, setOn] = useState<Run>(idle)
  const [off, setOff] = useState<Run>(idle)
  const [drawer, setDrawer] = useState<string | null | false>(false)
  // Vendors added on this page: kept locally so their card renders before GET /vendors has refreshed.
  const [added, setAdded] = useState<Vendor[]>([])
  const [adding, setAdding] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  // Deep link from Home / the command palette: `?deal=<vendor_id>` on mount, `precedent:deal` while mounted.
  const [want, setWant] = useState<string | null>(() => takeParam('deal'))
  const vendors = useMemo(() => [...app.vendors, ...added.filter((a) => !app.vendors.some((v) => v.id === a.id))], [app.vendors, added])
  const vendorName = useCallback((id: string | null | undefined) => (id && added.find((a) => a.id === id)?.name) || app.vendorName(id), [added, app])
  const deals = useMemo(() => up.data && [...up.data, ...added.filter((a) => !up.data!.some((u) => u.vendor_id === a.id)).map(firstDeal)], [up.data, added])
  const deal = deals?.[sel]
  const vendor = vendors.find((v) => v.id === deal?.vendor_id)

  useEffect(() => {
    const h = (e: Event) => setWant(String((e as CustomEvent).detail ?? ''))
    addEventListener('precedent:deal', h)
    return () => removeEventListener('precedent:deal', h)
  }, [])
  useEffect(() => {
    if (!want || !deals) return
    const i = deals.findIndex((d) => d.vendor_id === want)
    if (i >= 0) setSel(i)
    setWant(null)
  }, [want, deals])

  const onAdded = (v: Vendor) => {
    setAdded((a) => [...a, v])
    setSel(deals?.length ?? 0)
    setAdding(false)
    setNote(`Added ${v.name}. No negotiation history yet — generate a brief to see a cold start, then log an outcome.`)
  }
  useEffect(() => { document.getElementById(`deal-${sel}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }) }, [sel, deals?.length])

  useEffect(() => { setOn(idle); setOff(idle) }, [sel])

  const run = useCallback(async (mode: 'both' | 'on' | 'off') => {
    if (!deal) return
    const go = async (use_memory: boolean, set: (r: Run) => void) => {
      set({ data: null, error: null, loading: true })
      try {
        set({ data: await api<BriefResp>('/brief', { vendor_id: deal.vendor_id, objective: deal.objective, context: deal.context, use_memory }), error: null, loading: false })
      } catch (e) { set({ data: null, error: String((e as Error).message), loading: false }) }
    }
    if (mode !== 'on') setOff(idle)
    if (mode !== 'off') setOn(idle)
    await Promise.all([mode !== 'off' && go(true, setOn), mode !== 'on' && go(false, setOff)])
    refreshHealth()
  }, [deal, refreshHealth])

  const busy = on.loading || off.loading
  const due = deal && dueIn(deal.deadline)
  return (
    <div className="space-y-6">
      <section aria-label="Upcoming negotiations">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-gradient-mem text-[11px] font-semibold uppercase tracking-[0.14em]">On the calendar</div>
            <h2 className="mt-0.5 font-display text-[20px] font-semibold tracking-tight">Upcoming negotiations</h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="num text-xs text-muted">{deals?.length ?? 0} scheduled</span>
            <Button size="sm" onClick={() => { setAdding((a) => !a); setNote(null) }} aria-expanded={adding} aria-controls="add-vendor-panel"
              disabled={!canAct} title={!canAct ? 'Your role can view this, not run it' : undefined}>
              <Plus size={13} />Add vendor
            </Button>
          </div>
        </div>
        {up.error && <ErrorBanner error={up.error} onRetry={up.reload} />}
        <div className={cx('-mx-1 -my-2 flex snap-x gap-3 overflow-x-auto px-1 py-2 scroll-thin', (deals?.length ?? 0) > 4 && 'fade-r pr-10')}>
          {(deals ?? Array.from({ length: 4 }, () => null)).map((u, i) => {
            const d = u && dueIn(u.deadline)
            const on = i === sel && !!u
            return (
              <Spotlight key={i} as="button" id={`deal-${i}`} disabled={!u} onClick={() => setSel(i)} aria-pressed={on} tone={on ? 'mem' : 'accent'}
                className={cx('w-[264px] shrink-0 snap-start p-3.5 text-left', on && 'ring-mem !border-transparent shadow-glow-mem')}>
                {u ? (<>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={vendorName(u.vendor_id)} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className={cx('truncate font-display text-[14px] font-semibold', on && 'text-fg')}>{vendorName(u.vendor_id)}</div>
                      <div className="num mt-0.5 flex items-center gap-1.5 text-2xs text-faint">
                        {added.some((a) => a.id === u.vendor_id)
                          ? <Badge tone="accent">New</Badge>
                          : <>{fmtDate(u.deadline)}{d && <span className={cx('rounded-full px-1.5 font-medium', d.soon ? 'bg-warn/10 text-warn' : 'bg-subtle text-muted')}>{d.label}</span>}</>}
                      </div>
                    </div>
                    {on && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-mem2 shadow-[0_0_10px_rgb(var(--mem2))]" />}
                  </div>
                  <p className="mt-2.5 line-clamp-2 text-xs leading-[18px] text-muted">{u.objective}</p>
                </>) : <SkeletonLines n={2} />}
              </Spotlight>
            )
          })}
        </div>
      </section>

      <AnimatePresence initial={false}>
        {adding && (
          <motion.div key="add" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <AddVendorPanel id="add-vendor-panel" onClose={() => setAdding(false)} onAdded={onAdded} />
          </motion.div>
        )}
      </AnimatePresence>
      {note && (
        <div role="status" className="rise flex items-start gap-2.5 rounded-2xl border border-ok/30 bg-ok/[0.07] px-3.5 py-3 text-[13px] text-ok shadow-glow-ok backdrop-blur">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">{note}</div>
          <button type="button" onClick={() => setNote(null)} aria-label="Dismiss" className="rounded p-0.5 text-ok/80 hover:bg-ok/10 hover:text-ok"><X size={14} /></button>
        </div>
      )}

      {deal && (
        <Reveal key={`head-${deal.vendor_id}`}>
          <Card className="sm:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 space-y-3">
                <div className="flex items-center gap-3.5">
                  <Avatar name={vendorName(deal.vendor_id)} size={44} />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">Next negotiation</div>
                    <h2 className="font-display text-[26px] font-semibold leading-tight tracking-tight sm:text-[32px]">{vendorName(deal.vendor_id)}</h2>
                  </div>
                </div>
                <p className="text-[15.5px] font-medium leading-6">{deal.objective}</p>
                <p className="max-w-2xl text-[13px] leading-5 text-muted">{deal.context}</p>
                <ul className="flex flex-wrap gap-2 pt-1" aria-label="Vendor facts">
                  {vendor && <Chip icon={<Tag size={12} />}>{vendor.category}</Chip>}
                  {vendor && <Chip icon={<History size={12} />} mem={vendor.episodes > 0}><span className="num">{vendor.episodes} past negotiation{vendor.episodes === 1 ? '' : 's'}</span></Chip>}
                  {vendor && <Chip icon={<UserRound size={12} />}>{vendor.contact}</Chip>}
                  {vendor && <Chip icon={<DollarSign size={12} />}><span className="num">List {usd(vendor.list_price_usd_annual)}/yr</span></Chip>}
                  <Chip icon={<CalendarClock size={12} />} warn={due?.soon}>
                    <span className="num">Deadline {fmtDate(deal.deadline)}{due ? ` · ${due.label}` : ''}</span>
                  </Chip>
                </ul>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button variant="primary" onClick={() => run('both')} disabled={busy || !canAct}><Play size={14} />Compare memory ON vs OFF</Button>
                <Button onClick={() => run('on')} disabled={busy || !canAct}>ON only</Button>
              </div>
            </div>
          </Card>
        </Reveal>
      )}

      {on.data && off.data && <VerdictHero on={on.data} off={off.data} listPrice={vendor?.list_price_usd_annual} onEvidence={() => setDrawer(null)} />}

      {!on.data && !on.loading && !off.data && !off.loading && !on.error && !off.error ? (
        <Empty icon={<BrainCircuit size={22} />} title="Run the same agent twice"
          sub="Same model, same prompt, same tools. The only difference: one run can read Hindsight memory of past negotiations with this vendor." />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <BriefCol mode="off" run={off} onCite={() => {}} onRerun={() => run('off')} />
          <BriefCol mode="on" run={on} onCite={(id) => setDrawer(id)} onRerun={() => run('on')} />
        </div>
      )}

      {on.data && (
        <EvidenceDrawer open={drawer !== false} onClose={() => setDrawer(false)} citations={on.data.citations}
          active={drawer || null} title={vendorName(on.data.vendor_id)} />
      )}
      {deal && <OutcomeForm key={deal.vendor_id} vendorId={deal.vendor_id} vendorLabel={vendorName(deal.vendor_id)} />}
    </div>
  )
}

function Chip({ icon, children, mem, warn }: { icon: ReactNode; children: ReactNode; mem?: boolean; warn?: boolean }) {
  return (
    <li className={cx('inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs backdrop-blur-md',
      mem ? 'border-mem/35 bg-mem-soft/60 text-fg' : warn ? 'border-warn/35 bg-warn/10 text-warn' : 'border-line bg-panel/50 text-muted')}>
      <span className={cx('shrink-0', mem ? 'text-mem' : warn ? 'text-warn' : 'text-faint')} aria-hidden>{icon}</span>
      <span className="min-w-0 truncate">{children}</span>
    </li>
  )
}

function EvidencePeek({ cites, onCite }: { cites: Citation[]; onCite: (id: string) => void }) {
  if (!cites.length) return null
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-gradient-mem flex items-center gap-1.5 text-xs font-semibold"><FileCheck2 size={12} className="text-mem" />Evidence from memory</div>
        {cites.length > 3 && <button type="button" onClick={() => onCite(cites[0].id)} className="num text-xs font-medium text-mem hover:underline">See all {cites.length}</button>}
      </div>
      <ul className="space-y-1.5">
        {cites.slice(0, 3).map((c, i) => (
          <li key={c.id}><Reveal i={i}>
            <button type="button" onClick={() => onCite(c.id)}
              className="group flex w-full gap-2.5 rounded-xl border border-line bg-panel/40 px-3 py-2 text-left transition-all hover:border-mem/50 hover:bg-mem-soft/40 hover:shadow-glow-mem">
              <span className="mt-0.5 h-fit rounded-md bg-gradient-to-r from-mem/30 to-mem2/30 px-1 font-mono text-[10.5px] font-semibold text-fg ring-1 ring-mem/40">{c.id}</span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-xs leading-5 text-fg">{cleanFact(c.text)}</span>
                {c.date && <span className="num text-2xs text-faint">{fmtDate(c.date)}</span>}
              </span>
            </button>
          </Reveal></li>
        ))}
      </ul>
    </div>
  )
}

function BriefCol({ mode, run, onCite, onRerun }: { mode: 'on' | 'off'; run: Run; onCite: (id: string) => void; onRerun: () => void }) {
  const isOn = mode === 'on'
  const still = useReducedMotion()
  const b = run.data?.brief
  const top = b ? Math.max(...b.tactics.map((t) => t.confidence), 0) : 0
  const cites = run.data?.citations ?? []
  return (
    <Card pad={false} className={cx('flex flex-col overflow-hidden',
      isOn ? 'order-first ring-mem !border-transparent shadow-glow-mem lg:order-none' : 'opacity-[.82] shadow-none saturate-[.35] transition-[opacity,filter] hover:opacity-100 hover:saturate-100')}>
      <div className={cx('flex items-center justify-between gap-2 border-b px-4 py-3', isOn ? 'border-mem/20 bg-gradient-to-r from-mem/20 via-mem/5 to-mem2/15' : 'border-line bg-subtle/40')}>
        <div className="flex min-w-0 items-center gap-2">
          {isOn
            ? <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-mem text-bg shadow-glow-mem"><Sparkles size={14} /></span>
            : <span className="grid h-7 w-7 place-items-center rounded-lg border border-dashed border-line2 text-faint"><CircleOff size={14} /></span>}
          <span className={cx('font-display text-[15px] font-semibold', isOn ? 'text-gradient-mem' : 'text-muted')}>Memory {isOn ? 'ON' : 'OFF'}</span>
          <span className="hidden truncate text-xs text-muted sm:inline">{isOn ? '· reads Hindsight' : '· same agent, no memory tools'}</span>
        </div>
        {run.data && <span className="num font-mono text-2xs text-faint">{ms(run.data.latency_ms)}</span>}
      </div>
      <div className="flex-1 space-y-4 p-4 sm:p-5">
        {run.error && <ErrorBanner error={run.error} />}
        {run.loading && <MemoryFlow mode={mode} />}
        {b && run.data && (<div className="rise space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="text-xs font-medium text-faint">Opening ask</div>
              <div className={cx('num mt-0.5 font-display font-semibold tracking-tight', isOn ? 'text-[34px] leading-tight text-fg' : 'text-2xl text-muted')}>{b.recommended_opening_ask_pct}%</div>
            </div>
            <div>
              <div className="text-xs font-medium text-faint">Confidence</div>
              <div className={cx('num mt-0.5 font-display font-semibold tracking-tight', isOn ? 'text-gradient-mem text-[34px] leading-tight' : 'text-2xl text-muted')}>{Math.round(top * 100)}%</div>
            </div>
            <div>
              <div className="text-xs font-medium text-faint">Evidence</div>
              <div className="mt-1.5">
                {run.data.citations.length
                  ? <button onClick={() => onCite('m1')} className="num inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-mem/25 to-mem2/25 px-2 py-0.5 text-[13.5px] font-semibold text-fg ring-1 ring-mem/40 transition hover:shadow-glow-mem"><FileCheck2 size={14} className="text-mem" />{run.data.citations.length} cited</button>
                  : <Badge tone="neutral">No evidence</Badge>}
              </div>
            </div>
          </div>

          <p className={cx('text-[13.5px] leading-6', !isOn && 'text-muted')}><Cited text={b.summary} onCite={onCite} cites={cites} /></p>

          <div className="rounded-xl border border-line bg-panel/40 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-faint"><UserRound size={12} />Who really decides</div>
            <div className={cx('mt-1 text-[13px] font-medium', !isOn && 'text-muted')}><Cited text={b.decision_maker} onCite={onCite} cites={cites} /></div>
            <div className="mt-1 text-xs leading-5 text-muted"><Cited text={b.vendor_profile} onCite={onCite} cites={cites} /></div>
          </div>

          {!!b.needs_verification?.length && (
            <VerifyCard key={b.needs_verification.map((v) => v.claim).join('|')} vendorId={run.data.vendor_id} items={b.needs_verification} onRerun={onRerun} />
          )}

          <div>
            <div className="mb-2 text-xs font-medium text-faint">Tactics, ranked</div>
            {isOn ? (
              <ol className="space-y-2">
                {b.tactics.map((t, i) => (
                  <motion.li key={t.tactic + i} initial={still ? false : { opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: still ? 0 : 0.08 * i, duration: 0.4 }}
                    className={cx('rounded-xl border p-3', i === 0 ? 'ring-mem !border-transparent bg-mem-soft/40 shadow-glow-mem' : 'border-line bg-panel/30')}>
                    <div className="flex items-start gap-3">
                      <Ring value={t.confidence} size={44} stroke={4} tone={i === 0 ? 'mem' : 'accent'} label={`${tacticLabel(t.tactic)} confidence ${Math.round(t.confidence * 100)}%`}>
                        <span className="num font-mono text-[10.5px] font-semibold">{Math.round(t.confidence * 100)}</span>
                      </Ring>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="num font-mono text-[11px] text-faint">#{i + 1}</span>
                          <span className="font-display text-[14px] font-semibold">{tacticLabel(t.tactic)}</span>
                          {i === 0 && <Badge tone="mem">Lead</Badge>}
                        </div>
                        <p className="mt-1 text-xs leading-5 text-muted"><Cited text={t.why} onCite={onCite} cites={cites} /></p>
                      </div>
                    </div>
                  </motion.li>
                ))}
              </ol>
            ) : (
              <ol className="divide-y divide-line rounded-xl border border-line">
                {b.tactics.map((t, i) => (
                  <li key={t.tactic + i} className="px-3 py-2">
                    <div className="flex items-center gap-3">
                      <span className="num w-3 font-mono text-xs text-faint">{i + 1}</span>
                      <span className="flex-1 text-[13px] font-medium text-muted">{tacticLabel(t.tactic)}</span>
                      <span className="hidden w-20 sm:block"><Meter value={t.confidence} tone="muted" /></span>
                      <span className="num w-8 text-right font-mono text-xs text-muted">{Math.round(t.confidence * 100)}%</span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 pl-6 text-xs text-faint" title={t.why}>{t.why}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {b.watch_outs.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-warn/90"><ShieldAlert size={12} />Watch-outs</div>
              <ul className="space-y-1.5">
                {b.watch_outs.map((w, i) => <li key={i} className="flex gap-2 text-xs leading-5"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-warn shadow-[0_0_6px_rgb(var(--warn))]" /><span><Cited text={w} onCite={onCite} cites={cites} /></span></li>)}
              </ul>
            </div>
          )}
          {isOn && <EvidencePeek cites={run.data.citations} onCite={onCite} />}
          {run.data.trace && <Trace steps={run.data.trace} />}
        </div>)}
      </div>
    </Card>
  )
}

const TACTICS = ['competing_quote', 'multi_year', 'volume_commit', 'quarter_end_timing', 'escalate_to_exec', 'payment_terms']

function OutcomeForm({ vendorId, vendorLabel }: { vendorId: string; vendorLabel: string }) {
  const { refreshHealth, refreshVendors, canAct } = useAppData()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ tactic_used: 'competing_quote', ask: '15', got: '12', outcome: 'won', notes: '' })
  const [state, setState] = useState<'idle' | 'saving' | 'done' | string>('idle')
  const valid = useMemo(() => +f.ask >= 0 && +f.got >= 0 && f.notes.trim().length > 5, [f])
  const save = async () => {
    setState('saving')
    try {
      await api('/outcome', { vendor_id: vendorId, tactic_used: f.tactic_used, ask_discount: +f.ask / 100, final_discount: +f.got / 100, outcome: f.outcome, notes: f.notes })
      setState('done'); refreshHealth(); refreshVendors()
    } catch (e) { setState(String((e as Error).message)) }
  }
  const OUT: Record<string, string> = { won: 'text-ok', partial: 'text-warn', lost: 'text-bad' }
  return (
    <Card>
      <CardHeader icon={<span className="grid h-6 w-6 place-items-center rounded-lg bg-accent-soft text-accent"><History size={13} /></span>} title="Log the outcome"
        sub={`Retained to Hindsight as a new episode for ${vendorLabel}. The playbook re-consolidates from it.`}
        right={<Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : 'Open form'}</Button>} />
      <AnimatePresence initial={false}>
        {open && (
          <motion.form key="f" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
            className="grid gap-3 overflow-hidden p-0.5 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => { e.preventDefault(); if (valid) save() }}>
            <Field label="Tactic used">
              <select className={inputCls} value={f.tactic_used} onChange={(e) => setF({ ...f, tactic_used: e.target.value })}>
                {TACTICS.map((t) => <option key={t} value={t}>{tacticLabel(t)}</option>)}
              </select>
            </Field>
            <Field label="Asked (% off)"><input className={inputCls} inputMode="decimal" value={f.ask} onChange={(e) => setF({ ...f, ask: e.target.value })} /></Field>
            <Field label="Got (% off)"><input className={inputCls} inputMode="decimal" value={f.got} onChange={(e) => setF({ ...f, got: e.target.value })} /></Field>
            <Field label="Outcome">
              <select className={cx(inputCls, OUT[f.outcome])} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })}>
                {['won', 'partial', 'lost'].map((o) => <option key={o}>{o}</option>)}
              </select>
            </Field>
            <Field label="Call notes" className="sm:col-span-2 lg:col-span-4">
              <textarea className={cx(inputCls, 'h-20 py-2')} placeholder="Who approved, what they said, what moved them…" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
            </Field>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
              <Button variant="primary" type="submit" disabled={!valid || state === 'saving' || !canAct}>{state === 'saving' ? 'Retaining…' : 'Retain to memory'}</Button>
              {state === 'done' && <span className="text-xs text-ok">Retained. Hindsight will extract facts and refresh the playbook.</span>}
              {state !== 'idle' && state !== 'saving' && state !== 'done' && <span className="text-xs text-bad">{state}</span>}
              <span className="ml-auto text-2xs text-faint">Uses the LLM for fact extraction</span>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </Card>
  )
}
