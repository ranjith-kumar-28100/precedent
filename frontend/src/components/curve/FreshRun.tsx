import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, CircleDollarSign, Clock, FlaskConical, Lock, Play, Square, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../lib/api'
import { useAppData } from '../../lib/hooks'
import type { EvalEstimate, EvalJob } from '../../lib/types'
import { Button, ErrorBanner, Segmented, cx } from '../ui'

const money = (n: number) => (n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`)
const mins = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`)

type Size = { episodes: number; vendors: number }

/**
 * Fresh learning-curve run, in three states: the header button, a confirm panel that shows what the run will cost
 * before anything is spent, and live progress (spend so far, steps, stop). `onLive` streams the partial series to
 * the chart; `onFinished` reloads the published curve.
 */
export function useFreshRun(onFinished: () => void) {
  const { canAct, refreshHealth } = useAppData()
  const [size, setSize] = useState<Size>({ episodes: 10, vendors: 3 })
  const [est, setEst] = useState<EvalEstimate | null>(null)
  const [estErr, setEstErr] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const [job, setJob] = useState<EvalJob | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [estimateAtStart, setEstimateAtStart] = useState<EvalEstimate | null>(null)

  const loadEstimate = useCallback(() => {
    api<EvalEstimate>(`/eval/estimate?episodes=${size.episodes}&vendors=${size.vendors}`)
      .then((e) => { setEst(e); setEstErr(null); if (e.running) setJobId((j) => j ?? e.running) }, (e) => setEstErr(String(e.message ?? e)))
  }, [size])
  useEffect(() => { loadEstimate() }, [loadEstimate])

  // Poll the job while it runs.
  const finished = useRef(false)
  useEffect(() => {
    if (!jobId) return
    finished.current = false
    let live = true
    const tick = async () => {
      try {
        const j = await api<EvalJob>(`/eval/${jobId}`)
        if (!live) return
        setJob(j)
        refreshHealth()
        if (j.status !== 'running' && !finished.current) { finished.current = true; onFinished(); loadEstimate() }
      } catch (e) { if (live) setErr(String((e as Error).message ?? e)) }
    }
    tick()
    const t = setInterval(() => { if (!finished.current) tick() }, 2000)
    return () => { live = false; clearInterval(t) }
  }, [jobId, onFinished, refreshHealth, loadEstimate])

  const start = async () => {
    setErr(null)
    try {
      setEstimateAtStart(est)
      const r = await api<{ job_id: string }>('/eval/run', { fresh: true, ...size })
      setOpen(false); setJob(null); setJobId(r.job_id)
    } catch (e) { setErr(String((e as Error).message ?? e)) }
  }
  const stop = async () => { if (jobId) { try { await api(`/eval/${jobId}/cancel`, {}) } catch (e) { setErr(String((e as Error).message ?? e)) } } }
  const dismiss = () => { setJobId(null); setJob(null); setEstimateAtStart(null) }

  const running = job?.status === 'running' || (!!jobId && !job)
  return { canAct, size, setSize, est, estErr, open, setOpen, job, jobId, running, err, start, stop, dismiss, estimateAtStart }
}

type Run = ReturnType<typeof useFreshRun>

export function FreshRunButton({ run }: { run: Run }) {
  const { est, canAct, running, open, setOpen } = run
  const why = !est ? 'Checking whether fresh runs are enabled…'
    : !est.enabled ? 'Fresh runs are off on the server. Set ALLOW_FRESH_EVAL=1 in .env and restart the API.'
    : !canAct ? 'Only negotiators and admins can start a run.' : ''
  if (why) return <span title={why}><Button size="sm" disabled><Lock size={12} />Run fresh evaluation</Button></span>
  return (
    <Button size="sm" variant={open ? 'secondary' : 'primary'} disabled={running} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="fresh-run-panel">
      <FlaskConical size={13} />{running ? 'Running…' : open ? 'Close' : 'Run fresh evaluation'}
    </Button>
  )
}

export function FreshRunPanel({ run }: { run: Run }) {
  const { open, est, estErr, size, setSize, start, err, job, jobId, stop, dismiss, setOpen, estimateAtStart } = run
  return (
    <AnimatePresence initial={false}>
      {open && est && (
        <motion.div key="confirm" id="fresh-run-panel" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25 }} className="overflow-hidden">
          <Confirm est={est} size={size} setSize={setSize} onRun={start} onCancel={() => setOpen(false)} err={err ?? estErr} />
        </motion.div>
      )}
      {jobId && (
        <motion.div key="progress" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25 }} className="overflow-hidden">
          <Progress job={job} est={estimateAtStart} onStop={stop} onDismiss={dismiss} err={err} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Confirm({ est, size, setSize, onRun, onCancel, err }: {
  est: EvalEstimate; size: Size; setSize: (s: Size) => void; onRun: () => void; onCancel: () => void; err: string | null
}) {
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); try { await onRun() } finally { setBusy(false) } }
  return (
    <section aria-label="Before you run" className="ring-mem mb-4 rounded-2xl bg-mem-soft/30 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-gradient-mem text-[11px] font-semibold uppercase tracking-[0.14em]">Before you run</div>
          <h3 className="mt-0.5 font-display text-[18px] font-semibold tracking-tight">Estimated cost of a fresh evaluation</h3>
          <p className="mt-1 max-w-xl text-xs leading-5 text-muted">
            Each step runs the same agent twice on a simulated vendor, with and without memory, then retains the outcome into a new Hindsight bank.
            Nothing is spent until you press Run.
          </p>
        </div>
        <div className="text-right">
          <div className="num font-display text-[40px] font-semibold leading-none tracking-tight text-gradient-mem">≈ {money(est.total_usd)}</div>
          <div className="num mt-1 text-xs text-muted">likely {money(est.low_usd)} – {money(est.high_usd)}</div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
        <span className="text-muted">Size</span>
        <Segmented label="Negotiations per vendor" value={String(size.episodes)} onChange={(v) => setSize({ ...size, episodes: +v })}
          options={[{ value: '3', label: '3 negotiations' }, { value: '5', label: '5' }, { value: '10', label: '10 (published)' }]} />
        <Segmented label="Simulated vendors" value={String(size.vendors)} onChange={(v) => setSize({ ...size, vendors: +v })}
          options={[{ value: '1', label: '1 vendor' }, { value: '2', label: '2' }, { value: '3', label: '3' }]} />
      </div>

      <dl className="mt-4 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <Line icon={<CircleDollarSign size={13} />} label={`Agent · ${est.agent.model}`} value={money(est.agent.usd)}
          sub={`${est.briefs} briefs, ~${est.agent_calls} calls, ~${Math.round(est.agent.tokens_in / 1000)}k in / ${Math.round(est.agent.tokens_out / 1000)}k out tokens`} />
        <Line icon={<CircleDollarSign size={13} />} label={`Hindsight · ${est.hindsight.model}`} value={money(est.hindsight.usd)}
          sub={`${est.retains} retains: extraction, consolidation, playbook refresh`} />
        <Line icon={<Clock size={13} />} label="Time" value={`~${est.minutes} min`} sub={`${est.steps} steps of ~${Math.round((est.minutes * 60) / Math.max(1, est.steps))} s`} />
        <Line icon={<CircleDollarSign size={13} />} label="Agent budget left" value={money(est.budget_left_usd)} sub="AGENT_BUDGET_USD minus this session's spend" tone={est.fits_budget ? undefined : 'warn'} />
      </dl>

      <ul className="mt-3 space-y-1 text-2xs leading-4 text-muted">
        <li>• {est.agent.basis === 'measured' ? 'Agent cost is priced from the briefs this server has already run.' : 'Agent cost uses a typical brief size; run one brief first for an estimate measured on your model.'} Prices: ${est.agent.price_in}/${est.agent.price_out} (agent), ${est.hindsight.price_in}/${est.hindsight.price_out} (Hindsight) per million tokens.</li>
        <li>• Hindsight’s calls are estimated, not metered, and are not covered by the agent budget cap.</li>
        {est.replaces && <li>• When it finishes, the new curve replaces the published one ({new Date(est.replaces).toLocaleString()}); the old result is kept as a backup file.</li>}
      </ul>
      {!est.fits_budget && (
        <p className="mt-3 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />At the high end this could exceed the agent budget left; the run would stop part-way. Pick a smaller size or raise AGENT_BUDGET_USD.
        </p>
      )}
      {err && <div className="mt-3"><ErrorBanner error={err} /></div>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={run} disabled={busy}><Play size={13} />{busy ? 'Starting…' : `Run for about ${money(est.total_usd)}`}</Button>
        <Button variant="ghost" onClick={onCancel}><X size={13} />Not now</Button>
      </div>
    </section>
  )
}

function Line({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: string; sub: string; tone?: 'warn' }) {
  return (
    <div className={cx('rounded-xl border bg-panel/50 px-3 py-2.5', tone === 'warn' ? 'border-warn/40' : 'border-line')}>
      <dt className="flex items-center gap-1.5 text-muted">{icon}<span className="truncate">{label}</span></dt>
      <dd className={cx('num mt-1 font-display text-[18px] font-semibold', tone === 'warn' ? 'text-warn' : 'text-fg')}>{value}</dd>
      <dd className="mt-0.5 text-2xs leading-4 text-faint">{sub}</dd>
    </div>
  )
}

function Progress({ job, est, onStop, onDismiss, err }: { job: EvalJob | null; est: EvalEstimate | null; onStop: () => void; onDismiss: () => void; err: string | null }) {
  const [now, setNow] = useState(Date.now())
  const active = !job || job.status === 'running'
  useEffect(() => { if (!active) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [active])  // clock stops with the run
  const p = job?.progress ?? 0
  const elapsed = job?.started_at ? now / 1000 - job.started_at : 0
  const eta = p > 0.02 ? (elapsed / p) * (1 - p) : null
  const status = job?.status ?? 'running'
  const tone = status === 'done' ? 'ok' : status === 'error' ? 'bad' : status === 'cancelled' ? 'warn' : 'mem'
  return (
    <section aria-label="Fresh evaluation progress" aria-live="polite" className={cx('mb-4 rounded-2xl border p-4 sm:p-5',
      tone === 'mem' ? 'ring-mem border-transparent bg-mem-soft/30' : tone === 'ok' ? 'border-ok/40 bg-ok/10' : tone === 'bad' ? 'border-bad/40 bg-bad/10' : 'border-warn/40 bg-warn/10')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold">
          {status === 'running' && <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mem2 opacity-60" /><span className="relative h-2.5 w-2.5 rounded-full bg-mem2" /></span>}
          {status === 'done' && <CheckCircle2 size={16} className="text-ok" />}
          {(status === 'error' || status === 'cancelled') && <AlertTriangle size={16} className={tone === 'bad' ? 'text-bad' : 'text-warn'} />}
          {status === 'running' ? (job?.cancelling ? 'Stopping after the current step…' : 'Fresh evaluation running') : status === 'done' ? 'Fresh evaluation finished: the curve below is the new result'
            : status === 'cancelled' ? 'Stopped. The published curve was left unchanged' : 'The run stopped with an error'}
        </div>
        {status === 'running'
          ? <Button size="sm" variant="secondary" onClick={onStop} disabled={job?.cancelling}><Square size={11} />Stop run</Button>
          : <Button size="sm" variant="ghost" onClick={onDismiss}><X size={12} />Dismiss</Button>}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}>
        <motion.div className="h-full rounded-full bg-gradient-mem shadow-[0_0_12px_rgb(var(--mem)/.6)]" animate={{ width: `${Math.max(2, p * 100)}%` }} transition={{ duration: 0.6 }} />
      </div>
      <dl className="num mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        <div><dt className="text-muted">Steps</dt><dd className="font-semibold text-fg">{job?.done ?? 0} of {job?.total ?? est?.steps ?? '…'}</dd></div>
        <div><dt className="text-muted">Elapsed</dt><dd className="font-semibold text-fg">{mins(elapsed)}{eta !== null && status === 'running' ? ` · ~${mins(eta)} left` : ''}</dd></div>
        <div><dt className="text-muted">Agent spend (metered)</dt><dd className="font-semibold text-fg">{money(job?.spend_usd ?? 0)}{est ? <span className="font-normal text-muted"> of ~{money(est.agent.usd)}</span> : null}</dd></div>
        <div><dt className="text-muted">Hindsight (estimated)</dt><dd className="font-semibold text-fg">{est ? `~${money(est.hindsight.usd * p)}` : '…'}</dd></div>
      </dl>
      {job?.error && <p className="mt-2 break-words text-xs text-bad">{job.error}</p>}
      {err && <div className="mt-2"><ErrorBanner error={err} /></div>}
    </section>
  )
}
