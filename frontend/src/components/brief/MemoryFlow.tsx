import { motion, useReducedMotion } from 'framer-motion'
import { BookMarked, BrainCircuit, Check, CircleOff, FileText, LineChart, Loader2, Search, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cx } from '../ui'

type Node = { key: string; label: string; step: string; icon: typeof Search }

const ON: Node[] = [
  { key: 'score', label: 'Scoreboard', step: 'Counting tactic wins and losses in code', icon: Trophy },
  { key: 'recall', label: 'Recall', step: 'Recalling memories from Hindsight', icon: Search },
  { key: 'playbook', label: 'Playbook', step: 'Reading the vendor playbook', icon: BookMarked },
  { key: 'reflect', label: 'Reflect', step: 'Reflecting across past negotiations', icon: BrainCircuit },
  { key: 'bench', label: 'Benchmarks', step: 'Checking market benchmarks', icon: LineChart },
  { key: 'brief', label: 'Brief', step: 'Writing the brief and checking every citation', icon: FileText },
]
const OFF: Node[] = [
  { key: 'bench', label: 'Benchmarks', step: 'Checking market benchmarks', icon: LineChart },
  { key: 'brief', label: 'Brief', step: 'Writing the brief from general knowledge', icon: FileText },
]

type St = 'done' | 'active' | 'todo'

/** Shown while a run is in flight: the agent's usual steps as a pipeline, advanced on a timer.
 *  The real tool trace arrives with the brief. */
export function MemoryFlow({ mode }: { mode: 'on' | 'off' }) {
  const nodes = mode === 'on' ? ON : OFF
  const [at, setAt] = useState(0)
  useEffect(() => {
    setAt(0)
    const t = setInterval(() => setAt((x) => Math.min(x + 1, nodes.length - 1)), mode === 'on' ? 1700 : 2200)
    return () => clearInterval(t)
  }, [mode, nodes.length])
  const isOn = mode === 'on'
  const st = (i: number): St => (i < at ? 'done' : i === at ? 'active' : 'todo')

  return (
    <div role="status" aria-live="polite">
      {!isOn && (
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-dashed border-line2 px-2.5 py-1 text-2xs font-medium text-faint">
          <CircleOff size={12} aria-hidden />Memory tools off
        </div>
      )}
      <ol className={cx('flex flex-col sm:flex-row sm:items-start', !isOn && 'sm:max-w-[260px]')} aria-label="Agent steps">
        {nodes.map((n, i) => (
          <FlowItem key={n.key} node={n} state={st(i)} on={isOn} incoming={i > 0 ? st(i) : null} first={i === 0} />
        ))}
      </ol>
      <p className={cx('mt-4 text-[13px] font-medium', isOn ? 'text-fg' : 'text-muted')}>
        <span className="sr-only">Step {at + 1} of {nodes.length}: </span>{nodes[at].step}…
      </p>
      <p className="mt-1 text-2xs text-faint">The agent&rsquo;s usual steps. Its real tool trace appears with the brief.</p>
    </div>
  )
}

function FlowItem({ node, state, on, incoming, first }: { node: Node; state: St; on: boolean; incoming: St | null; first: boolean }) {
  return (
    <>
      {!first && incoming && <Edge state={incoming} on={on} />}
      <li className="flex items-center gap-3 sm:w-[62px] sm:shrink-0 sm:flex-col sm:gap-1.5">
        <Dot node={node} state={state} on={on} />
        <span className={cx('text-[12px] font-medium sm:text-center sm:text-[10.5px] sm:leading-tight',
          state === 'active' ? (on ? 'text-fg' : 'text-muted') : state === 'done' ? 'text-muted' : 'text-faint')}>
          {node.label}<span className="sr-only">{state === 'done' ? ' (done)' : state === 'active' ? ' (in progress)' : ''}</span>
        </span>
      </li>
    </>
  )
}

function Dot({ node, state, on }: { node: Node; state: St; on: boolean }) {
  const still = useReducedMotion()
  const I = node.icon
  return (
    <span className="relative grid h-9 w-9 shrink-0 place-items-center">
      {state === 'active' && on && !still && (
        <motion.span aria-hidden className="absolute inset-0 rounded-full bg-gradient-mem"
          initial={{ opacity: 0.5, scale: 1 }} animate={{ opacity: 0, scale: 1.7 }} transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }} />
      )}
      <span className={cx('relative grid h-9 w-9 place-items-center rounded-full transition-all duration-500',
        state === 'done' && (on ? 'bg-gradient-mem text-bg' : 'bg-faint/70 text-bg'),
        state === 'active' && (on ? 'bg-mem-soft text-mem shadow-glow-mem ring-1 ring-mem/60' : 'bg-subtle text-muted ring-1 ring-line2'),
        state === 'todo' && 'border border-dashed border-line2 text-faint')}>
        {state === 'done' ? <Check size={15} strokeWidth={3} aria-hidden />
          : state === 'active' && node.key === 'brief' ? <Loader2 size={16} className="animate-spin" aria-hidden />
          : <I size={15} aria-hidden />}
      </span>
    </span>
  )
}

/** Connector between two nodes: vertical on phones, horizontal from `sm`. The active edge carries a travelling particle. */
function Edge({ state, on }: { state: St; on: boolean }) {
  const still = useReducedMotion()
  const col = state === 'todo' ? 'rgb(var(--line2))' : on ? (state === 'active' ? 'rgb(var(--mem2))' : 'rgb(var(--mem))') : 'rgb(var(--faint))'
  const dashed = state !== 'done'
  const line = (h: boolean) => (
    <>
      <line x1={h ? 0 : 1} y1={h ? 1 : 0} x2={h ? '100%' : 1} y2={h ? 1 : '100%'} stroke={col} strokeWidth="2" strokeLinecap="round"
        className={cx(state === 'active' && 'flow')} strokeDasharray={dashed && state !== 'active' ? '3 5' : undefined}
        style={state === 'done' && on ? { filter: 'drop-shadow(0 0 3px rgb(var(--mem) / .7))' } : undefined} />
      {state === 'active' && !still && (
        <circle r="3.2" cx={h ? 0 : 1} cy={h ? 1 : 0} fill={on ? 'rgb(var(--mem2))' : 'rgb(var(--muted))'} style={{ filter: `drop-shadow(0 0 4px ${col})` }}>
          <animate attributeName={h ? 'cx' : 'cy'} values="0%;100%" dur="1.1s" repeatCount="indefinite" />
        </circle>
      )}
    </>
  )
  return (
    <li aria-hidden className="relative ml-[17px] h-6 w-[2px] sm:ml-0 sm:mt-[17px] sm:h-[2px] sm:w-auto sm:min-w-[10px] sm:flex-1">
      <svg className="absolute inset-0 h-full w-full overflow-visible sm:hidden">{line(false)}</svg>
      <svg className="absolute inset-0 hidden h-full w-full overflow-visible sm:block">{line(true)}</svg>
    </li>
  )
}
