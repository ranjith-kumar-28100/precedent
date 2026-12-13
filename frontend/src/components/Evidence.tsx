import { BookMarked, Lightbulb, Quote, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Fragment, useEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cleanFact, fmtDate } from '../lib/format'
import type { Citation } from '../lib/types'
import { Badge, Markdown, cx } from './ui'

const KIND: Record<string, { label: string; icon: typeof Quote }> = {
  fact: { label: 'Fact', icon: Quote },
  observation: { label: 'Observation', icon: Lightbulb },
  mental_model: { label: 'Playbook', icon: BookMarked },
}

/** Evidence chip. With `cite`, hovering or focusing it previews the memory; clicking opens the full evidence list. */
export function CiteChip({ id, onClick, active, cite }: { id: string; onClick?: (id: string) => void; active?: boolean; cite?: Citation }) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const show = (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, innerWidth - 328))
    setPos(r.bottom + 190 > innerHeight ? { left, bottom: innerHeight - r.top + 6 } : { left, top: r.bottom + 6 })
  }
  const hide = () => setPos(null)
  const k = cite ? KIND[cite.kind] ?? KIND.fact : null
  return (
    <>
      <button type="button" onClick={() => onClick?.(id)}
        onMouseEnter={cite ? show : undefined} onMouseLeave={hide} onFocus={cite ? show : undefined} onBlur={hide}
        className={cx('mx-0.5 inline-flex h-[18px] -translate-y-px items-center rounded-md px-1 align-middle font-mono text-[10.5px] font-semibold ring-1 transition-all duration-200',
          active ? 'bg-gradient-mem text-bg ring-mem2/60 shadow-glow-mem'
            : 'bg-gradient-to-r from-mem/25 to-mem2/25 text-fg ring-mem/40 shadow-[0_0_10px_-2px_rgb(var(--mem)/.55)] hover:bg-gradient-mem hover:text-bg hover:shadow-glow-mem')}
        aria-label={`Show evidence ${id}`}>{id}</button>
      {pos && cite && k && createPortal(
        <div role="tooltip" style={pos} className="rise pointer-events-none fixed z-[60] w-80">
          <div className="ring-mem rounded-xl bg-panel bg-gradient-to-br from-mem/10 to-mem2/5 p-3 text-left shadow-glow-mem">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[11px] font-semibold text-mem">{cite.id}</span>
            <Badge tone={cite.kind === 'mental_model' ? 'mem' : 'neutral'}><k.icon size={11} />{k.label}</Badge>
            {cite.date && <span className="num text-2xs text-faint">{fmtDate(cite.date)}</span>}
          </div>
          <p className="line-clamp-5 text-[12.5px] font-normal leading-5 text-fg">{cleanFact(cite.text)}</p>
          <p className="text-gradient-mem mt-1.5 text-2xs font-medium">Memory from Hindsight · click to see all evidence</p>
          </div>
        </div>, document.body)}
    </>
  )
}

/** Turn "… [m2][m4] …" into text with clickable evidence chips. */
export function Cited({ text, onCite, active, cites }: { text: string; onCite?: (id: string) => void; active?: string | null; cites?: Citation[] }): ReactNode {
  const parts = text.split(/\[(m\d+)\]/g)
  return parts.map((p, i) => (i % 2
    ? <CiteChip key={i} id={p} onClick={onCite} active={active === p} cite={cites?.find((c) => c.id === p)} />
    : <Fragment key={i}>{p}</Fragment>))
}

export function EvidenceItem({ c, active, vendorName, i }: { c: Citation; active?: boolean; vendorName?: string; i?: number }) {
  const still = useReducedMotion()
  const k = KIND[c.kind] ?? KIND.fact
  const I = k.icon
  return (
    <motion.li id={`ev-${c.id}`} initial={still || i === undefined ? false : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }}
      transition={{ delay: still || i === undefined ? 0 : 0.05 + Math.min(i, 10) * 0.035 }} className={cx('rounded-xl border p-3 transition-all duration-300', active ? 'ring-mem border-transparent bg-mem-soft/50 shadow-glow-mem' : 'border-line bg-panel/50 hover:border-line2')}>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        <span className="rounded-md bg-gradient-to-r from-mem/25 to-mem2/25 px-1 font-mono text-[11px] font-semibold text-fg ring-1 ring-mem/40">{c.id}</span>
        <Badge tone={c.kind === 'mental_model' ? 'mem' : 'neutral'}><I size={11} />{k.label}</Badge>
        {c.date && <span className="num text-2xs text-faint">{fmtDate(c.date)}</span>}
        {vendorName && <span className="text-2xs text-muted">· {vendorName}</span>}
      </div>
      {c.kind === 'mental_model' && c.text.includes('\n') ? <Markdown className="!text-[12.5px] !leading-5">{c.text}</Markdown>
        : <p className="text-[12.5px] leading-5 text-fg">{cleanFact(c.text)}</p>}
    </motion.li>
  )
}

export function EvidenceDrawer({ open, onClose, citations, active, title, vendorName }: {
  open: boolean; onClose: () => void; citations: Citation[]; active: string | null; title: string; vendorName?: (id: string | null | undefined) => string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', k)
    ref.current?.focus()
    return () => removeEventListener('keydown', k)
  }, [open, onClose])
  useEffect(() => {
    if (open && active) document.getElementById(`ev-${active}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [open, active])
  const t = still ? { duration: 0 } : { type: 'spring' as const, stiffness: 320, damping: 34 }
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div className="absolute inset-0 bg-bg/60 backdrop-blur-sm" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: still ? 0 : 0.2 }} />
          <motion.div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Evidence"
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={t}
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-line bg-panel/80 shadow-pop outline-none backdrop-blur-2xl">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-mem/15 to-transparent" />
            <div className="relative flex items-center justify-between border-b border-line px-4 py-3.5">
              <div>
                <div className="text-gradient-mem font-display text-[16px] font-semibold">Evidence from Hindsight</div>
                <div className="num text-xs text-muted">{title} · {citations.length} memories</div>
              </div>
              <button onClick={onClose} aria-label="Close evidence" className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-fg"><X size={16} /></button>
            </div>
            <ul className="relative flex-1 space-y-2 overflow-y-auto p-4 scroll-thin">
              {citations.map((c, i) => (
                <EvidenceItem key={c.id} i={i} c={c} active={c.id === active} vendorName={vendorName && (c.vendor || c.vendor_id) ? vendorName(c.vendor || c.vendor_id) : undefined} />
              ))}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
