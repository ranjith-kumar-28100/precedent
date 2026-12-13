import { motion, useReducedMotion } from 'framer-motion'
import { useMemo, useState } from 'react'
import { fmtDate, pct, tacticLabel } from '../../lib/format'
import type { Episode } from '../../lib/types'
import { cx } from '../ui'

const CELL: Record<string, string> = {
  won: 'bg-ok shadow-[0_0_10px_-1px_rgb(var(--ok)/.8)]',
  partial: 'bg-warn shadow-[0_0_10px_-1px_rgb(var(--warn)/.7)]',
  lost: 'bg-bad shadow-[0_0_10px_-1px_rgb(var(--bad)/.7)]',
}

/** Rows = tactics tried, columns = episodes in date order. Each episode lights the cell of the tactic it used. */
export function TacticHeatmap({ episodes }: { episodes: Episode[] }) {
  const still = useReducedMotion()
  const eps = useMemo(() => [...episodes].sort((a, b) => a.date.localeCompare(b.date)), [episodes])
  const rows = useMemo(() => {
    const m = new Map<string, { tactic: string; won: number; partial: number; lost: number; tried: number }>()
    for (const e of eps) {
      const r = m.get(e.tactic_used) ?? { tactic: e.tactic_used, won: 0, partial: 0, lost: 0, tried: 0 }
      r.tried++
      if (e.outcome === 'won') r.won++; else if (e.outcome === 'lost') r.lost++; else if (e.outcome === 'partial') r.partial++
      m.set(e.tactic_used, r)
    }
    return [...m.values()].sort((a, b) => b.tried - a.tried || b.won - a.won)
  }, [eps])
  const [hover, setHover] = useState<number | null>(null)
  const h = hover !== null ? eps[hover] : null

  if (!eps.length) return null
  return (
    <div>
      <div className="overflow-x-auto pb-1 scroll-thin">
        <table className="border-separate border-spacing-[3px] text-xs" aria-label="Tactic outcomes by episode">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-panel/80 pr-2 text-left text-2xs font-medium text-faint backdrop-blur">Tactic</th>
              {eps.map((e, i) => {
                const y = e.date.slice(0, 4), newYear = i === 0 || eps[i - 1].date.slice(0, 4) !== y
                return (
                  <th key={i} scope="col" className={cx('num h-5 w-[22px] min-w-[22px] p-0 align-bottom font-mono text-[9.5px] font-normal', hover === i ? 'text-fg' : 'text-faint')}>
                    <span className="sr-only">{fmtDate(e.date)}</span>
                    <span aria-hidden>{newYear ? `'${y.slice(2)}` : ''}</span>
                  </th>
                )
              })}
              <th scope="col" className="pl-3 text-left text-2xs font-medium text-faint">Totals</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={r.tactic}>
                <th scope="row" className="sticky left-0 z-10 max-w-[150px] truncate bg-panel/80 pr-2 text-left font-medium text-muted backdrop-blur">{tacticLabel(r.tactic)}</th>
                {eps.map((e, i) => {
                  const hit = e.tactic_used === r.tactic
                  return (
                    <td key={i} className="p-0">
                      {hit ? (
                        <motion.button type="button" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                          initial={still ? false : { scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                          transition={{ delay: still ? 0 : 0.03 * i + 0.04 * ri, type: 'spring', stiffness: 380, damping: 22 }}
                          aria-label={`${fmtDate(e.date)}: ${tacticLabel(e.tactic_used)}, ${e.outcome}, asked ${pct(e.ask_discount)} got ${pct(e.final_discount, 1)}`}
                          className={cx('block h-[22px] w-[22px] rounded-md transition-transform hover:scale-110', CELL[e.outcome] ?? 'bg-faint', hover === i && 'ring-2 ring-fg/70')} />
                      ) : (
                        <span aria-hidden className={cx('block h-[22px] w-[22px] rounded-md border border-line/70', hover === i ? 'bg-subtle' : 'bg-subtle/30')} />
                      )}
                    </td>
                  )
                })}
                <td className="whitespace-nowrap pl-3">
                  <div className="flex items-center gap-2">
                    <div className="flex h-1.5 w-16 overflow-hidden rounded-full bg-subtle" aria-hidden>
                      <span className="bg-ok" style={{ width: `${(r.won / r.tried) * 100}%` }} />
                      <span className="bg-warn" style={{ width: `${(r.partial / r.tried) * 100}%` }} />
                      <span className="bg-bad" style={{ width: `${(r.lost / r.tried) * 100}%` }} />
                    </div>
                    <span className="num font-mono text-[11px] text-muted">
                      <b className="text-ok">{r.won}</b>/<b className="text-warn">{r.partial}</b>/<b className="text-bad">{r.lost}</b>
                      <span className="text-faint"> of {r.tried}</span>
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex min-h-[20px] flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs" aria-live="polite">
        {h ? (
          <span className="num text-muted"><b className="text-fg">{fmtDate(h.date)}</b> · {tacticLabel(h.tactic_used)} · <span className={h.outcome === 'won' ? 'text-ok' : h.outcome === 'lost' ? 'text-bad' : 'text-warn'}>{h.outcome}</span> · asked {pct(h.ask_discount)} → got <b className="text-fg">{pct(h.final_discount, 1)}</b></span>
        ) : <span className="text-faint">Hover or focus a cell to see the discount.</span>}
        <span className="flex items-center gap-3 text-2xs text-faint">
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-ok" />won</span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-warn" />partial</span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-bad" />lost</span>
          <span className="font-mono">W/P/L</span>
        </span>
      </div>
    </div>
  )
}
