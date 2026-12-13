import { CircleOff, FlaskConical, Info, Sparkles, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { FreshRunButton, FreshRunPanel, useFreshRun } from '../components/curve/FreshRun'
import { NegotiationStepper } from '../components/curve/NegotiationStepper'
import { SavingsChart, type CurveRow } from '../components/curve/SavingsChart'
import { Card, CardHeader, CountUp, ErrorBanner, GlowStat, Reveal, Skeleton, Spotlight } from '../components/ui'
import { useApi } from '../lib/hooks'
import type { EvalResp } from '../lib/types'

/** Read a CSS colour token so the chart follows the theme. */
const tok = (n: string) => `rgb(${getComputedStyle(document.documentElement).getPropertyValue(`--${n}`).trim().split(' ').join(',')})`

function useThemeTick() {
  const [t, setT] = useState(0)
  useEffect(() => {
    const o = new MutationObserver(() => setT((x) => x + 1))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => o.disconnect()
  }, [])
  return t
}

export default function Curve() {
  const ev = useApi<EvalResp>('/eval/cached')
  useThemeTick()
  const [pick, setPick] = useState<number | null>(null)
  const run = useFreshRun(ev.reload)
  // While a fresh run is going, the chart follows its partial series as each negotiation round finishes.
  const live = run.running && run.job && run.job.series.memory.length ? run.job.series : null
  const s = live ?? ev.data?.series
  // `gap` is stacked on top of the baseline so the band between the two lines can be shaded.
  const rows: CurveRow[] = s ? s.memory.map((m, i) => {
    const off = s.baseline[i]?.savings_pct
    return { ep: m.episode, on: m.savings_pct, off, gap: off == null ? 0 : Math.max(0, m.savings_pct - off) }
  }) : []
  const last5 = (arr: { savings_pct: number }[]) => arr.slice(-5).reduce((a, b) => a + b.savings_pct, 0) / Math.min(5, arr.length || 1)
  const firstWin = s?.memory.find((m) => Number(m.won) > 0)?.episode
  const finalWins = (arr?: { won: number | boolean }[]) => (arr?.length ? Number(arr[arr.length - 1].won) : 0)
  const allWon = s?.memory.find((m) => Number(m.won) === finalWins(s.memory))?.episode
  const gap = s && s.memory.length && s.baseline.length ? last5(s.memory) - last5(s.baseline) : null
  const c = { mem: tok('mem'), mem2: tok('mem2'), faint: tok('faint'), line: tok('line'), muted: tok('muted'), fg: tok('fg') }
  const sel = pick == null || pick >= rows.length ? rows.length - 1 : pick
  const vendors = ev.data?.vendors ?? 3

  return (
    <div className="space-y-5">
      {ev.error && <ErrorBanner error={ev.error} onRetry={ev.reload} />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Reveal i={0} className="h-full [&>*]:h-full">
          <GlowStat icon={<Sparkles size={13} className="text-mem" />} label="Memory ON · last 5" tone="mem"
            value={s ? <><CountUp value={last5(s.memory)} decimals={1} />%</> : '–'} sub="of max possible discount"
            spark={s ? s.memory.map((m) => m.savings_pct) : undefined} />
        </Reveal>
        <Reveal i={1} className="h-full">
          <Spotlight tone="accent" className="h-full p-4 sm:p-5">
            <div className="flex items-center gap-2 text-xs font-medium text-muted"><CircleOff size={13} />Memory OFF · last 5</div>
            <div className="num mt-2 font-display text-[40px] font-semibold leading-none tracking-tight text-muted">{s ? <><CountUp value={last5(s.baseline)} decimals={1} />%</> : '–'}</div>
            <div className="mt-2 text-xs text-muted">same agent, no memory</div>
          </Spotlight>
        </Reveal>
        <Reveal i={2} className="h-full [&>*]:h-full">
          <GlowStat icon={<Trophy size={13} className="text-ok" />} label="Vendors won" tone="ok"
            value={s ? <><CountUp value={finalWins(s.memory)} /><span className="text-[20px] text-muted"> of {vendors}</span></> : '–'}
            sub={firstWin ? `first at negotiation ${firstWin}, all ${finalWins(s?.memory)} by ${allWon}; baseline ${finalWins(s?.baseline)}` : ''} />
        </Reveal>
        <Reveal i={3} className="h-full [&>*]:h-full">
          <GlowStat icon={<FlaskConical size={13} className="text-accent" />} label="Setup" tone="accent"
            value={s ? `${ev.data?.episodes ?? s.memory.length} × ${vendors}` : '–'} sub="negotiations × simulated vendors" />
        </Reveal>
      </div>

      <Reveal i={4}>
        <Card className="relative overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-mem/10 blur-3xl" />
          <CardHeader title="Savings captured per negotiation" sub="Mean across vendors, % of each vendor’s best possible discount. Starts from an empty memory bank."
            right={<FreshRunButton run={run} />} />
          <FreshRunPanel run={run} />
          <div className="relative mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {gap !== null ? (
              <div className="rise flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="ring-mem num inline-flex items-center gap-2 rounded-full bg-mem-soft/70 px-4 py-1.5 font-display text-[20px] font-semibold tracking-tight shadow-glow-mem">
                  <Sparkles size={17} aria-hidden className="text-mem" />
                  <span aria-hidden className="text-gradient-mem">{gap < 0 ? '−' : '+'}<CountUp value={Math.abs(gap)} decimals={1} /> pts with memory</span>
                  <span className="sr-only">{`${gap < 0 ? 'minus' : 'plus'} ${Math.abs(gap).toFixed(1)} points with memory`}</span>
                </span>
                <span className="text-xs text-muted">mean of the last 5 negotiations</span>
              </div>
            ) : <span />}
            <div className="flex items-center gap-4 text-xs text-muted" aria-hidden>
              <span className="flex items-center gap-1.5"><i className="h-[3px] w-5 rounded-full bg-gradient-mem shadow-[0_0_8px_rgb(var(--mem)/.7)]" />Memory ON</span>
              <span className="flex items-center gap-1.5"><i className="w-5 border-t-2 border-dashed border-faint" />Memory OFF</span>
            </div>
          </div>
          <div className="relative h-[300px] sm:h-[340px]">
            {!s ? <Skeleton className="h-full w-full" /> : <SavingsChart rows={rows} c={c} sel={sel} onSelect={setPick} />}
          </div>
          {rows.length > 0 && <NegotiationStepper rows={rows} sel={sel} onSelect={setPick} />}
        </Card>
      </Reveal>

      <div className="grid gap-5 md:grid-cols-2">
        <Reveal i={5} className="h-full"><Card className="h-full">
          <CardHeader icon={<FlaskConical size={15} className="text-mem" />} title="How it was measured" />
          <ul className="space-y-1.5 text-xs leading-5 text-muted">
            <li>Each simulated vendor has hidden rules: one tactic works, one backfires, and a discount floor. The agent never sees them.</li>
            <li>Both arms use the same model, prompt and loop. Only memory differs: the ON arm retains every outcome into Hindsight and recalls it next time.</li>
            <li>Score = discount achieved ÷ the vendor’s maximum. “Won” means at least 85% of the maximum.</li>
          </ul>
        </Card></Reveal>
        <Reveal i={6} className="h-full"><Card className="h-full">
          <CardHeader icon={<Info size={15} className="text-warn" />} title="Limits, stated plainly" />
          <ul className="space-y-1.5 text-xs leading-5 text-muted">
            <li>One run, three vendors, one seed. No confidence intervals.</li>
            <li>The simulator and the opening-ask rule are ours. This shows the memory loop works under that model, not real-world savings.</li>
            <li>One of the three vendors was never solved by either arm.</li>
          </ul>
        </Card></Reveal>
      </div>
    </div>
  )
}
