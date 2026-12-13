import { Clock, Gauge, GitBranch, Hash, LogIn, Network, Search, Sparkles, Timer, Users } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { EntityGraph } from '../components/explorer/EntityGraph'
import { TimeScrubber } from '../components/explorer/TimeScrubber'
import { Badge, Button, Card, CardHeader, CountUp, Empty, ErrorBanner, Field, Reveal, SkeletonLines, Spotlight, cx, inputCls, outcomeTone } from '../components/ui'
import { cleanFact, fmtDate, tacticLabel } from '../lib/format'
import { useAction, useApi, useAppData } from '../lib/hooks'
import type { Channels, MemoryView, RecallResp } from '../lib/types'

const EXAMPLES = [
  { q: 'Who approves discounts?', v: 'v01', asOf: '' },
  { q: 'Who approves discounts?', v: 'v01', asOf: '2026-01-01' },
  { q: 'Which tactic backfired?', v: null, asOf: '' },
  { q: 'Multi-year commitment outcome', v: 'v05', asOf: '' },
]

const CH: { k: keyof Channels; label: string; icon: typeof Search; tip: string; on: string; dot: string }[] = [
  { k: 'semantic', label: 'Semantic', icon: Sparkles, tip: 'Embedding similarity', on: 'border-mem/40 bg-mem/15 text-mem', dot: 'bg-mem' },
  { k: 'bm25', label: 'Keyword', icon: Hash, tip: 'BM25 full-text match', on: 'border-accent/40 bg-accent/15 text-accent', dot: 'bg-accent' },
  { k: 'graph', label: 'Graph', icon: GitBranch, tip: 'Reached via linked entities', on: 'border-mem2/40 bg-mem2/15 text-mem2', dot: 'bg-mem2' },
  { k: 'temporal', label: 'Temporal', icon: Clock, tip: 'Matched the time constraint', on: 'border-warn/40 bg-warn/15 text-warn', dot: 'bg-warn' },
]
const TYPE_TONE: Record<string, 'accent' | 'neutral' | 'warn'> = { observation: 'accent', world: 'neutral', experience: 'warn' }
const today = () => new Date().toISOString().slice(0, 10)

export default function Explorer() {
  const { vendors, vendorName } = useAppData()
  const [q, setQ] = useState('Who approves discounts?')
  const [vid, setVid] = useState<string>('v01')
  const [asOf, setAsOf] = useState('')
  const rec = useAction<object, RecallResp>('/memory/recall')
  const search = (query = q, v = vid, a = asOf) => query.trim() && rec.run({ query, vendor_id: v || null, as_of: a || null, limit: 20 })
  useEffect(() => { search() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Date span for the time-travel slider: the scoped vendor's episodes, else every result date seen so far.
  const mem = useApi<MemoryView>(vid ? `/memory/${vid}` : null)
  const [seen, setSeen] = useState<string[]>([])
  useEffect(() => {
    const ds = (rec.data?.results ?? []).map((r) => r.date?.slice(0, 10)).filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d))
    if (ds.length) setSeen((s) => [...new Set([...s, ...ds])])
  }, [rec.data])
  const marks = useMemo(() => (vid && mem.data
    ? mem.data.episodes.map((e) => ({ date: e.date.slice(0, 10), outcome: e.outcome }))
    : seen.map((d) => ({ date: d }))), [vid, mem.data, seen])
  const now = today()
  const min = useMemo(() => {
    const ds = [...marks.map((m) => m.date), ...seen, ...(asOf ? [asOf] : [])].filter((d) => d < now).sort()
    return ds[0] ?? `${+now.slice(0, 4) - 1}${now.slice(4)}`
  }, [marks, seen, asOf, now])

  const s = rec.data?.summary
  const maxScore = Math.max(1e-9, ...(rec.data?.results ?? []).map((r) => r.score))

  return (
    <div className="space-y-6">
      <section aria-label="Recall query" className="ring-mem bg-hero-mem relative overflow-hidden rounded-3xl p-5 shadow-glow-mem sm:p-7">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-mem2/15 blur-3xl" />
        <div className="relative">
          <div className="text-gradient-mem text-[11px] font-semibold uppercase tracking-[0.16em]">Memory explorer</div>
          <h2 className="mt-1 font-display text-[24px] font-semibold tracking-tight sm:text-[30px]">Ask the memory bank anything</h2>
          <p className="mt-1 max-w-2xl text-[13px] text-muted">Raw Hindsight recall: four search channels, fused and reranked. No LLM involved.</p>

          <form className="mt-5 grid gap-3 md:grid-cols-[minmax(0,1fr)_220px_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); search() }}>
            <Field label="Recall query">
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mem" />
                <input className={cx(inputCls, 'h-11 rounded-2xl bg-panel/60 pl-10 text-[14px]')} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask the memory bank anything…" />
              </div>
            </Field>
            <Field label="Scope">
              <select className={cx(inputCls, 'h-11 rounded-2xl bg-panel/60')} value={vid} onChange={(e) => setVid(e.target.value)}>
                <option value="">All vendors (bank-wide)</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </Field>
            <Button variant="primary" type="submit" disabled={rec.loading} className="h-11 rounded-2xl px-6">{rec.loading ? 'Recalling…' : 'Recall'}</Button>
          </form>

          <div className="mt-4 rounded-2xl border border-line/70 bg-panel/40 px-3 pt-3 backdrop-blur-md sm:px-4">
            <TimeScrubber value={asOf} min={min} max={now} marks={marks} onChange={setAsOf} onCommit={(a) => search(q, vid, a)} />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-2xs text-faint">Try:</span>
            {EXAMPLES.map((x, i) => (
              <button key={i} onClick={() => { setQ(x.q); setVid(x.v ?? ''); setAsOf(x.asOf); search(x.q, x.v ?? '', x.asOf) }}
                className="rounded-full border border-mem/30 bg-gradient-to-r from-mem/15 to-mem2/10 px-3 py-1 text-xs text-fg/90 shadow-[0_0_14px_-6px_rgb(var(--mem)/.8)] transition-all hover:-translate-y-px hover:border-mem/60 hover:shadow-glow-mem">
                {x.q}<span className="text-muted">{x.v ? ` · ${vendorName(x.v).split(' ')[0]}` : ' · all'}{x.asOf ? ` · as of ${x.asOf.slice(0, 7)}` : ''}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {rec.error && <ErrorBanner error={rec.error} onRetry={() => search()} />}

      {s && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatTile i={0} icon={<Search size={13} />} label="Returned" value={<CountUp value={s.returned} />} />
          <StatTile i={1} icon={<Network size={13} />} label="Nodes visited" value={<CountUp value={s.visited} />} />
          <StatTile i={2} icon={<LogIn size={13} />} label="Entry points" value={<CountUp value={s.entry_points} />} />
          <StatTile i={3} icon={<Timer size={13} />} label="Latency" value={<><CountUp value={s.ms} /><span className="ml-1 text-[14px] text-muted">ms</span></>} />
          <StatTile i={4} icon={<Clock size={13} />} label="Time constraint" small className="col-span-2 sm:col-span-1"
            value={s.temporal_constraint ? fmtDate(s.temporal_constraint) : 'none'} on={!!s.temporal_constraint} />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card pad={false} className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div className="font-display text-[15px] font-semibold">Results</div>
            <div className="flex flex-wrap items-center gap-3 text-2xs text-faint">
              {CH.map(({ k, label, tip, dot }) => <span key={k} title={tip} className="flex items-center gap-1"><i className={cx('h-1.5 w-1.5 rounded-full', dot)} />{label}</span>)}
              <span className="hidden md:inline">· rank per channel, fused (RRF) then cross-encoder reranked</span>
            </div>
          </div>
          {rec.loading && !rec.data ? <div className="p-5"><SkeletonLines n={8} /></div> : !rec.data?.results.length ? (
            <div className="p-5"><Empty title="No memories matched" sub={asOf ? 'Nothing was recorded before that date for this scope.' : 'Try a broader query or the whole bank.'} /></div>
          ) : (
            <ol className={cx('divide-y divide-line transition-opacity', rec.loading && 'opacity-60')}>
              {rec.data.results.map((r, i) => (
                <li key={r.id}>
                  <Reveal i={Math.min(i, 12)} className="grid gap-3 px-4 py-3.5 transition-colors hover:bg-subtle/30 sm:grid-cols-[28px_minmax(0,1fr)_auto]">
                    <span className="num hidden pt-0.5 font-display text-[15px] font-semibold text-faint sm:block">{i + 1}</span>
                    <div className="min-w-0">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={TYPE_TONE[r.type] ?? 'neutral'}>{r.type}</Badge>
                        {r.date && <span className="num font-mono text-2xs text-muted">{fmtDate(r.date)}</span>}
                        {!vid && r.vendor_id && <span className="text-2xs text-muted">· {vendorName(r.vendor_id)}</span>}
                        {r.tactic && <Badge>{tacticLabel(r.tactic)}</Badge>}
                        {r.outcome && <Badge tone={outcomeTone(r.outcome)} dot>{r.outcome}</Badge>}
                      </div>
                      <p className="text-[13px] leading-5">{cleanFact(r.text)}</p>
                      {r.entities.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">{r.entities.slice(0, 5).map((e) => <span key={e} className="rounded-md bg-subtle/70 px-1.5 py-0.5 text-[10.5px] text-muted">{e}</span>)}</div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 sm:w-[184px] sm:flex-col sm:items-stretch sm:gap-2">
                      <div className="grid grid-cols-4 gap-1" role="list" aria-label="Retrieval channels">
                        {CH.map(({ k, icon: I, label, on }) => {
                          const rank = r.channels[k]
                          return (
                            <span key={k} role="listitem" title={rank ? `${label} rank ${rank}` : `${label}: not found`} aria-label={rank ? `${label} rank ${rank}` : `${label}: not found`}
                              className={cx('num inline-flex h-6 min-w-[40px] items-center justify-center gap-1 rounded-lg border px-1 font-mono text-[10.5px]',
                                rank ? on : 'border-dashed border-line text-faint/50')}>
                              <I size={10} aria-hidden />{rank ?? '–'}
                            </span>
                          )
                        })}
                      </div>
                      <div className="flex min-w-[120px] flex-1 items-center gap-2" title={`score ${r.score.toFixed(3)}`}>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
                          <div className="h-full rounded-full bg-gradient-mem shadow-[0_0_8px_rgb(var(--mem)/.6)] transition-[width] duration-700" style={{ width: `${Math.max(3, (r.score / maxScore) * 100)}%` }} />
                        </div>
                        <span className="num font-mono text-2xs text-faint">score <b className="text-fg">{r.score.toFixed(2)}</b></span>
                      </div>
                      {r.rrf_rank && r.rerank_rank && r.rrf_rank !== r.rerank_rank
                        ? <div className="num font-mono text-2xs text-faint">fused #{r.rrf_rank} → reranked <b className={r.rerank_rank < r.rrf_rank ? 'text-ok' : 'text-warn'}>#{r.rerank_rank}</b></div> : null}
                    </div>
                  </Reveal>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader icon={<Users size={15} className="text-mem" />} title="Entities in results" sub="From Hindsight’s entity graph" />
            {rec.data?.entities.length ? <EntityGraph entities={rec.data.entities} query={q} />
              : <p className="text-xs text-muted">{rec.loading ? 'Loading…' : 'None.'}</p>}
          </Card>
          <Card className="text-xs leading-5 text-muted">
            <div className="mb-2 flex items-center gap-2 font-display text-[14px] font-semibold text-fg"><Gauge size={14} className="text-mem" />How recall works</div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {CH.map(({ k, label, icon: I, on }) => <span key={k} className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px]', on)}><I size={10} />{label}</span>)}
            </div>
            Hindsight searches four ways in parallel: embeddings, BM25 keywords, the entity graph and time. It fuses the ranks, then a cross-encoder reranks the merged list.
            <b className="text-fg"> As of</b> sets the query timestamp, so you see what the team knew on that date.
            None of this calls an LLM.
          </Card>
        </div>
      </div>
    </div>
  )
}

function StatTile({ icon, label, value, i, small, on, className }: { icon: ReactNode; label: string; value: ReactNode; i: number; small?: boolean; on?: boolean; className?: string }) {
  return (
    <Reveal i={i} className={cx('[&>div]:h-full', className)}>
      <Spotlight tone={on ? 'mem' : 'accent'} className={cx('p-4', on && 'ring-mem !border-transparent shadow-glow-mem')}>
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted"><span className="text-mem">{icon}</span>{label}</div>
        <div className={cx('num mt-2 font-display font-semibold leading-none tracking-tight', small ? 'text-[20px]' : 'text-[30px]', on ? 'text-gradient-mem' : 'text-fg')}>{value}</div>
      </Spotlight>
    </Reveal>
  )
}
