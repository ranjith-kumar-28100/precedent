import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { CurveRow } from './SavingsChart'
import { CountUp, cx } from '../ui'

/** Scrub through the negotiations; the picked one is highlighted on the chart and its numbers shown here. */
export function NegotiationStepper({ rows, sel, onSelect }: { rows: CurveRow[]; sel: number; onSelect: (i: number) => void }) {
  const r = rows[sel]
  if (!r) return null
  const d = r.off == null ? null : r.on - r.off
  const step = (n: number) => onSelect(Math.max(0, Math.min(rows.length - 1, sel + n)))
  const navBtn = 'grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-panel/60 text-muted transition-colors hover:border-line2 hover:text-fg disabled:opacity-40'
  return (
    <div className="mt-4 rounded-xl border border-line bg-subtle/40 p-3 sm:p-4">
      <p className="sr-only" aria-live="polite">{`Negotiation ${r.ep}: memory on ${r.on.toFixed(1)}%${r.off == null ? '' : `, memory off ${r.off.toFixed(1)}%, gap ${d! < 0 ? 'minus' : 'plus'} ${Math.abs(d!).toFixed(1)} points`}`}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
          <button type="button" className={navBtn} onClick={() => step(-1)} disabled={sel === 0} aria-label="Previous negotiation"><ChevronLeft size={15} /></button>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Negotiation number</span>
            <input type="range" min={0} max={rows.length - 1} step={1} value={sel} onChange={(e) => onSelect(Number(e.target.value))}
              aria-valuetext={`Negotiation ${r.ep}`}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line accent-[rgb(var(--mem))]"
              style={{ background: `linear-gradient(90deg, rgb(var(--mem)), rgb(var(--mem2)) ${rows.length > 1 ? (sel / (rows.length - 1)) * 100 : 100}%, rgb(var(--line)) 0)` }} />
            <span aria-hidden className="mt-1.5 flex justify-between font-mono text-[10px] text-faint">
              {rows.map((x, i) => <span key={x.ep} className={cx(i === sel && 'font-semibold text-mem')}>{x.ep}</span>)}
            </span>
          </label>
          <button type="button" className={navBtn} onClick={() => step(1)} disabled={sel === rows.length - 1} aria-label="Next negotiation"><ChevronRight size={15} /></button>
        </div>
        <div className="num flex flex-wrap items-end gap-x-3.5 gap-y-2 sm:gap-5" aria-hidden>
          <div>
            <div className="text-2xs text-faint">Negotiation</div>
            <div className="font-display text-[18px] sm:text-[22px] font-semibold leading-none">#{r.ep}</div>
          </div>
          <div>
            <div className="text-2xs text-faint">Memory ON</div>
            <div className="text-gradient-mem font-display text-[18px] sm:text-[22px] font-semibold leading-none"><CountUp value={r.on} decimals={1} duration={400} />%</div>
          </div>
          <div>
            <div className="text-2xs text-faint">Memory OFF</div>
            <div className="font-display text-[18px] sm:text-[22px] font-semibold leading-none text-muted">{r.off == null ? '–' : <><CountUp value={r.off} decimals={1} duration={400} />%</>}</div>
          </div>
          {d != null && (
            <div>
              <div className="text-2xs text-faint">Gap</div>
              <div className={cx('font-display text-[18px] sm:text-[22px] font-semibold leading-none', d > 0 ? 'text-ok' : d < 0 ? 'text-bad' : 'text-muted')}>
                {d < 0 ? '−' : '+'}{Math.abs(d).toFixed(1)}<span className="ml-0.5 text-xs font-medium">pts</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
