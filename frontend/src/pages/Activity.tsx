import { BookMarked, Brain, Database, RefreshCw, Search } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Card, CountUp, Empty, ErrorBanner, GlowStat, Reveal, Segmented, SkeletonLines, cx } from '../components/ui'
import { fmtTime, ms, timeAgo } from '../lib/format'
import { useApi, useAppData } from '../lib/hooks'
import type { Ledger, LedgerOp, OpCounts } from '../lib/types'

const KINDS: { k: keyof OpCounts; label: string; icon: typeof Search; desc: string }[] = [
  { k: 'retain', label: 'Retain', icon: Database, desc: 'Episodes written, facts extracted' },
  { k: 'recall', label: 'Recall', icon: Search, desc: 'Multi-channel memory search' },
  { k: 'reflect', label: 'Reflect', icon: Brain, desc: 'Reasoning over memories' },
  { k: 'mental_model', label: 'Mental models', icon: BookMarked, desc: 'Playbook reads and history' },
]
const kindOf = (op: string): keyof OpCounts =>
  op === 'retain' || op === 'recall' || op === 'reflect' ? op : op.includes('mental_model') ? 'mental_model' : 'other'

const REFRESH_S = 10

// Violet = operations that write to or reason over memory; indigo = recall (the fast read path); coral = failed.
const kindTone = (o: LedgerOp) => {
  if (!o.ok) return { dot: 'bg-bad shadow-[0_0_8px_rgb(var(--bad)/.8)]', text: 'text-bad', bar: 'bg-bad shadow-[0_0_10px_rgb(var(--bad)/.7)]' }
  const k = kindOf(o.op)
  if (k === 'recall') return { dot: 'bg-accent shadow-[0_0_8px_rgb(var(--accent)/.8)]', text: 'text-accent', bar: 'bg-accent shadow-[0_0_10px_rgb(var(--accent)/.7)]' }
  if (k === 'other') return { dot: 'bg-faint', text: 'text-fg', bar: 'bg-faint' }
  return { dot: 'bg-mem shadow-[0_0_8px_rgb(var(--mem)/.8)]', text: 'text-mem', bar: 'bg-gradient-mem shadow-[0_0_10px_rgb(var(--mem)/.7)]' }
}

export default function Activity() {
  const { vendorName } = useAppData()
  const led = useApi<Ledger>('/ledger?limit=100')
  const [filter, setFilter] = useState<'all' | keyof OpCounts>('all')
  const [left, setLeft] = useState(REFRESH_S)
  const still = useReducedMotion()
  // One-second tick drives the visible countdown; at zero the ledger reloads (same 10 s cadence as before).
  const leftRef = useRef(REFRESH_S)
  const { reload } = led
  useEffect(() => {
    const t = setInterval(() => {
      leftRef.current = leftRef.current <= 1 ? REFRESH_S : leftRef.current - 1
      if (leftRef.current === REFRESH_S) reload()
      setLeft(leftRef.current)
    }, 1000)
    return () => clearInterval(t)
  }, [reload])
  const refresh = () => { leftRef.current = REFRESH_S; setLeft(REFRESH_S); reload() }
  const ops = useMemo(() => (led.data?.ops ?? []).filter((o) => filter === 'all' || kindOf(o.op) === filter), [led.data, filter])
  // Stable keys so rows already on screen keep their identity when newer ones arrive on top.
  const keys = useMemo(() => {
    const seen = new Map<string, number>()
    return ops.map((o) => {
      const b = `${o.t}|${o.op}`, n = seen.get(b) ?? 0
      seen.set(b, n + 1)
      return `${b}|${n}`
    })
  }, [ops])
  // Log scale: recall is tens of ms, reflect is seconds, so a linear bar would flatten everything but the slowest.
  const maxLog = useMemo(() => Math.log10(Math.max(1, ...ops.map((o) => o.ms)) + 1), [ops])
  const barPct = (n: number) => Math.min(100, Math.max(4, maxLog > 0 ? (Math.log10(Math.max(0, n) + 1) / maxLog) * 100 : 4))
  const failed = led.data?.ops.filter((o) => !o.ok).length ?? 0
  const okOf = (k: keyof OpCounts) => (led.data?.ops ?? []).filter((o) => kindOf(o.op) === k && o.ok)
  const avg = (k: keyof OpCounts) => {
    const xs = okOf(k)
    return xs.length ? Math.round(xs.reduce((a, b) => a + b.ms, 0) / xs.length) : null
  }
  // Oldest → newest latency of the listed ops of one kind, for the tile sparkline.
  const spark = (k: keyof OpCounts) => okOf(k).map((o) => o.ms).reverse()

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        {KINDS.map(({ k, label, icon: I, desc }, i) => {
          const a = avg(k), sp = spark(k)
          return (
            <Reveal key={k} i={i} className="h-full [&>*]:h-full">
              <GlowStat tone={k === 'recall' ? 'accent' : 'mem'} label={label}
                icon={<span className={cx('grid h-6 w-6 place-items-center rounded-lg', k === 'recall' ? 'bg-accent-soft text-accent' : 'bg-mem-soft text-mem')}><I size={13} /></span>}
                value={led.data ? <CountUp value={led.data.counts[k]} /> : '–'}
                spark={sp.length > 1 ? sp : undefined}
                sub={<span className="flex flex-wrap items-center justify-between gap-x-2"><span>{desc}</span>{a !== null && <span className="num font-mono text-2xs text-faint">avg {ms(a)}</span>}</span>} />
            </Reveal>
          )
        })}
      </div>

      <Reveal i={4}>
      <Card pad={false} className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="font-display text-[16px] font-semibold tracking-tight">Operation log</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-ok/30 bg-ok/10 px-2 py-0.5 text-2xs font-medium text-ok">
                <span aria-hidden className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-70 motion-reduce:animate-none" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-ok" />
                </span>
                Live<span className="num font-mono text-faint" aria-hidden>· {left}s</span>
              </span>
            </div>
            <div className="mt-0.5 text-xs text-muted">Every call this server made to Hindsight, newest first{failed ? ` · ${failed} failed` : ''}. Refreshes every 10 s.</div>
          </div>
          <div className="flex max-w-full items-center gap-2 overflow-x-auto">
            <Segmented label="Filter" value={filter} onChange={setFilter} options={[
              { value: 'all', label: 'All' }, { value: 'recall', label: 'Recall' }, { value: 'retain', label: 'Retain' },
              { value: 'reflect', label: 'Reflect' }, { value: 'mental_model', label: 'Models' }]} />
            <Button size="sm" variant="ghost" onClick={refresh} aria-label="Refresh"><RefreshCw size={13} className={cx(led.loading && 'animate-spin')} /></Button>
          </div>
        </div>
        <div aria-hidden className="h-px w-full overflow-hidden bg-line">
          <div className="h-full bg-gradient-mem transition-[width] duration-1000 ease-linear" style={{ width: `${((REFRESH_S - left) / REFRESH_S) * 100}%` }} />
        </div>
        {led.error && <div className="p-4"><ErrorBanner error={led.error} onRetry={refresh} /></div>}
        {!led.data && led.loading ? <div className="p-5"><SkeletonLines n={8} /></div> : !ops.length ? (
          <div className="p-5"><Empty title="No operations yet" sub="Open a brief, the vendor memory or the explorer and calls appear here." /></div>
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-xs font-medium text-faint">
                  <th className="px-4 py-2 font-medium">Time</th><th className="px-2 py-2 font-medium">Operation</th>
                  <th className="px-2 py-2 font-medium">Vendor</th><th className="px-2 py-2 font-medium">Detail</th>
                  <th className="px-2 py-2 text-right font-medium">Latency</th><th className="px-4 py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                {ops.map((o, i) => { const tone = kindTone(o); return (
                  <motion.tr key={keys[i]} layout={!still}
                    initial={still ? false : { opacity: 0, x: -14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={still ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
                    className={cx('border-b border-line/70 transition-colors last:border-b-0', o.ok ? 'hover:bg-subtle/50' : 'bg-bad/[0.07] shadow-[inset_2px_0_0_rgb(var(--bad))] hover:bg-bad/10')}>
                    <td className="num whitespace-nowrap px-4 py-2 font-mono text-xs text-muted" title={timeAgo(o.t)}>{fmtTime(o.t)}</td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium">
                        <span aria-hidden className={cx('h-1.5 w-1.5 shrink-0 rounded-full', tone.dot)} /><span className={tone.text}>{o.op}</span>
                      </span>
                    </td>
                    <td className="max-w-[160px] truncate px-2 py-2 text-xs text-muted">{o.vendor_id ? vendorName(o.vendor_id) : 'bank-wide'}</td>
                    <td className="max-w-[340px] px-2 py-2 text-xs text-muted">
                      <div className="truncate" title={o.detail}>{o.detail}</div>
                      {o.error && <div className="truncate text-bad" title={o.error}>{o.error}</div>}
                    </td>
                    <td className="num whitespace-nowrap px-2 py-2 text-right font-mono text-xs">
                      <span className="inline-flex items-center justify-end gap-2">
                        <span aria-hidden className="hidden h-1.5 w-20 shrink-0 rounded-full bg-subtle sm:block">
                          <span className={cx('block h-full rounded-full transition-[width] duration-700 ease-out', tone.bar)} style={{ width: `${barPct(o.ms)}%` }} />
                        </span>
                        <span className="min-w-[3.25rem]">{ms(o.ms)}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right"><Badge tone={o.ok ? 'ok' : 'bad'} dot>{o.ok ? 'ok' : 'failed'}</Badge></td>
                  </motion.tr>
                ) })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}
      </Card>
      </Reveal>
    </div>
  )
}
