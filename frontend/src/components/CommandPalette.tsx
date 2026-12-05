import { AnimatePresence, motion } from 'framer-motion'
import { CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppData } from '../lib/hooks'
import { openVendor } from '../lib/nav'
import { NAV, type Route } from './Layout'
import { Avatar, cx } from './ui'

type Item = { key: string; label: string; hint: string; kind: 'page' | 'vendor'; run: () => void }

/** Ctrl/Cmd+K: jump to any page, or straight to a vendor's memory. Arrow keys to move, Enter to go, Esc to close. */
export function CommandPalette({ open, onClose, go }: { open: boolean; onClose: () => void; go: (r: Route) => void }) {
  const { vendors, isAdmin } = useAppData()
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setQ(''); setAt(0); setTimeout(() => input.current?.focus(), 10) } }, [open])

  const items = useMemo<Item[]>(() => {
    const nav = (r: Route) => { location.hash = r; go(r); onClose() }
    const pages: Item[] = NAV.filter((n) => n.id !== 'users' || isAdmin)
      .map((n) => ({ key: `p-${n.id}`, label: n.label, hint: n.hint, kind: 'page', run: () => nav(n.id) }))
    const vs: Item[] = vendors.map((v) => ({
      key: `v-${v.id}`, label: v.name, hint: `${v.category} · ${v.episodes} past negotiations`, kind: 'vendor',
      run: () => { openVendor(v.id, go); onClose() },
    }))
    const t = q.trim().toLowerCase()
    return [...pages, ...vs].filter((i) => !t || i.label.toLowerCase().includes(t) || i.hint.toLowerCase().includes(t)).slice(0, 12)
  }, [q, vendors, isAdmin, go, onClose])
  useEffect(() => { setAt(0) }, [q])

  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(a + 1, items.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter') items[at]?.run()
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[14vh]" onKeyDown={key}>
          <motion.div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.div role="dialog" aria-label="Jump to" initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18 }} className="glass ring-mem relative w-full max-w-xl overflow-hidden rounded-2xl shadow-pop">
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search size={16} className="text-mem2" />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jump to a page or vendor…" aria-label="Search"
                role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[at] ? `pi-${items[at].key}` : undefined}
                className="h-12 flex-1 bg-transparent text-[14px] text-fg placeholder:text-faint focus:outline-none" />
              <kbd className="rounded-md border border-line bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted">Esc</kbd>
            </div>
            <ul id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-2 scroll-thin">
              {!items.length && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches “{q}”.</li>}
              {items.map((i, n) => (
                <li key={i.key} id={`pi-${i.key}`} role="option" aria-selected={n === at} onMouseEnter={() => setAt(n)} onClick={i.run}
                  className={cx('flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2', n === at ? 'bg-mem/15 ring-1 ring-mem/30' : '')}>
                  {i.kind === 'vendor'
                    ? <Avatar name={i.label} size={26} />
                    : (() => { const N = NAV.find((x) => `p-${x.id}` === i.key)!; return <span className="grid h-[26px] w-[26px] place-items-center rounded-xl bg-subtle text-mem2"><N.icon size={14} /></span> })()}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-fg">{i.label}</span>
                    <span className="block truncate text-2xs text-muted">{i.hint}</span>
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-faint">{i.kind}</span>
                  {n === at && <CornerDownLeft size={13} className="text-muted" />}
                </li>
              ))}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
