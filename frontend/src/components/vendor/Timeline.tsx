import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronDown, UserCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { fmtDate, pct, tacticLabel } from '../../lib/format'
import type { Episode } from '../../lib/types'
import { Badge, cx, outcomeTone } from '../ui'

const DOT: Record<string, string> = {
  won: 'bg-ok shadow-glow-ok',
  partial: 'bg-warn shadow-[0_0_0_1px_rgb(var(--warn)/.35),0_8px_26px_-8px_rgb(var(--warn)/.6)]',
  lost: 'bg-bad shadow-[0_0_0_1px_rgb(var(--bad)/.35),0_8px_26px_-8px_rgb(var(--bad)/.6)]',
}
const TEXT: Record<string, string> = { won: 'text-ok', partial: 'text-warn', lost: 'text-bad' }

/** Every retained episode, oldest first. A horizontal track from `sm`, a vertical list on phones. Click a node for the notes. */
export function Timeline({ episodes }: { episodes: Episode[] }) {
  const still = useReducedMotion()
  const eps = useMemo(() => [...episodes].sort((a, b) => a.date.localeCompare(b.date)), [episodes])
  const [open, setOpen] = useState<number | null>(null)
  useEffect(() => setOpen(null), [episodes])
  const sel = open !== null ? eps[open] : null

  return (
    <div>
      {/* Horizontal track */}
      <div className="hidden sm:block">
        <div className="overflow-x-auto pb-2 scroll-thin">
          <ol className="relative flex min-w-max gap-0 px-2 before:absolute before:inset-x-0 before:top-[117px] before:h-px before:bg-gradient-to-r before:from-transparent before:via-line2 before:to-transparent" aria-label="Negotiation timeline">
            {eps.map((e, i) => (
              <motion.li key={i} className="relative flex w-[212px] flex-col items-center"
                initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: still ? 0 : Math.min(i, 12) * 0.05 }}>
                <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} aria-controls="timeline-notes"
                  className={cx('group flex h-[100px] w-[200px] flex-col rounded-xl border p-2.5 text-left transition-all',
                    open === i ? 'border-mem/50 bg-mem-soft/40 shadow-glow-mem' : 'border-line bg-panel/40 hover:-translate-y-0.5 hover:border-line2')}>
                  <span className="flex items-center justify-between gap-1">
                    <span className="truncate font-display text-[13px] font-semibold">{tacticLabel(e.tactic_used)}</span>
                    <Badge tone={outcomeTone(e.outcome)}>{e.outcome}</Badge>
                  </span>
                  <span className="num mt-1.5 font-mono text-[11px] text-muted">{pct(e.ask_discount)} → <b className={cx('text-[14px]', TEXT[e.outcome] ?? 'text-fg')}>{pct(e.final_discount, 1)}</b></span>
                  {e.decision_maker_seen
                    ? <span className="mt-auto flex items-center gap-1 truncate text-2xs text-faint"><UserCheck size={11} className="shrink-0" /><span className="truncate">{e.decision_maker_seen}</span></span>
                    : <span className="mt-auto text-2xs text-faint">approver not recorded</span>}
                </button>
                <span aria-hidden className="h-[10px] w-px bg-line2" />
                <span aria-hidden className={cx('relative h-3.5 w-3.5 rounded-full ring-4 ring-bg transition-transform', DOT[e.outcome] ?? 'bg-faint', open === i && 'scale-125')} />
                <span className="num mt-2 font-mono text-[11px] text-muted">{fmtDate(e.date)}</span>
              </motion.li>
            ))}
          </ol>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          {sel && (
            <motion.div key={open} id="timeline-notes" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
              transition={{ duration: still ? 0 : 0.25 }} className="overflow-hidden">
              <div className="mt-3 rounded-xl border border-line bg-panel/50 p-3.5">
                <div className="num mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <b className="text-fg">{fmtDate(sel.date)}</b> · {tacticLabel(sel.tactic_used)}{sel.buyer ? ` · buyer ${sel.buyer}` : ''}
                </div>
                <p className="text-[13px] leading-6">{sel.notes}</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Vertical fallback for phones */}
      <ol className="relative space-y-0 before:absolute before:bottom-2 before:left-[6px] before:top-2 before:w-px before:bg-line2 sm:hidden" aria-label="Negotiation timeline">
        {eps.map((e, i) => (
          <li key={i} className="relative py-2 pl-7">
            <span aria-hidden className={cx('absolute left-0 top-[14px] h-3.5 w-3.5 rounded-full ring-4 ring-bg', DOT[e.outcome] ?? 'bg-faint')} />
            <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="w-full text-left">
              <span className="num block font-mono text-[11px] text-muted">{fmtDate(e.date)}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold">{tacticLabel(e.tactic_used)}</span>
                <Badge tone={outcomeTone(e.outcome)}>{e.outcome}</Badge>
                <ChevronDown size={14} className={cx('ml-auto text-faint transition-transform', open === i && 'rotate-180')} aria-hidden />
              </span>
              <span className="num mt-0.5 block font-mono text-xs text-muted">asked {pct(e.ask_discount)} → got <b className="text-fg">{pct(e.final_discount, 1)}</b>
                {e.decision_maker_seen && <span className="font-sans text-faint"> · {e.decision_maker_seen}</span>}</span>
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden text-xs leading-5 text-muted"><span className="block pt-1.5">{e.notes}</span></motion.p>
              )}
            </AnimatePresence>
          </li>
        ))}
      </ol>
    </div>
  )
}
