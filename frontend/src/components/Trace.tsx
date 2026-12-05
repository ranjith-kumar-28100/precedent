import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronRight, Wrench } from 'lucide-react'
import { useState } from 'react'
import type { TraceStep } from '../lib/types'
import { cx } from './ui'

const show = (v: unknown) => {
  if (v === '' || v === null || v === undefined) return ''
  if (typeof v === 'string') {
    try { const o = JSON.parse(v); return Object.keys(o).length ? JSON.stringify(o) : '' } catch { return v }
  }
  return JSON.stringify(v)
}

/** Memory tools get the memory colour; everything else is a plain tool call. */
const isMemTool = (t: string) => /recall|reflect|playbook|scoreboard|memory|mental/i.test(t)

export function Trace({ steps, label = 'Agent trace' }: { steps: TraceStep[]; label?: string }) {
  const [open, setOpen] = useState(false)
  const still = useReducedMotion()
  if (!steps.length) return null
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel/30">
      <button onClick={() => setOpen(!open)} aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-muted hover:text-fg">
        <ChevronRight size={14} className={cx('transition-transform duration-200', open && 'rotate-90')} />
        <Wrench size={13} />{label}
        <span className="ml-auto hidden items-center gap-1 sm:flex" aria-hidden>
          {steps.slice(0, 12).map((s) => <span key={s.step} className={cx('h-1.5 w-1.5 rounded-full', isMemTool(s.tool) ? 'bg-mem shadow-[0_0_6px_rgb(var(--mem))]' : 'bg-faint')} />)}
        </span>
        <span className="num ml-auto font-mono text-faint sm:ml-2">{steps.length} tool calls</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ol key="t" initial={still ? false : { height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={still ? undefined : { height: 0, opacity: 0 }}
            className="relative border-t border-line px-3 py-2 before:absolute before:bottom-4 before:left-[19px] before:top-4 before:w-px before:bg-gradient-to-b before:from-mem/60 before:via-line2 before:to-transparent">
            {steps.map((s, i) => (
              <motion.li key={s.step} initial={still ? false : { opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: still ? 0 : i * 0.04 }}
                className="relative flex gap-3 py-1.5 pl-1">
                <span className={cx('num relative mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full font-mono text-[10px]',
                  isMemTool(s.tool) ? 'bg-gradient-mem text-bg' : 'bg-subtle text-muted ring-1 ring-line2')}>{s.step}</span>
                <div className="min-w-0 text-xs">
                  <span className={cx('font-mono font-medium', isMemTool(s.tool) ? 'text-mem' : 'text-fg')}>{s.tool}</span>
                  {show(s.args) && <span className="ml-1.5 break-all font-mono text-faint">{show(s.args).slice(0, 120)}</span>}
                  {show(s.result) && <div className="mt-0.5 line-clamp-2 break-words text-muted">→ {show(s.result).slice(0, 240)}</div>}
                </div>
              </motion.li>
            ))}
          </motion.ol>
        )}
      </AnimatePresence>
    </div>
  )
}
