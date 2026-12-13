import { Clock, RotateCcw } from 'lucide-react'
import { useId } from 'react'
import { fmtDate } from '../../lib/format'
import { cx } from '../ui'

const DAY = 864e5
const toMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10)
const MARK: Record<string, string> = { won: 'bg-ok', partial: 'bg-warn', lost: 'bg-bad' }

/** Time-travel slider. The right end is "now" (`value` = ''); anywhere else is an ISO date passed as `as_of`.
 *  `onCommit` fires when the user lets go (pointer up, or a key press), so dragging doesn't fire a query per day. */
export function TimeScrubber({ value, min, max, marks, onChange, onCommit }: {
  value: string; min: string; max: string; marks: { date: string; outcome?: string | null }[]
  onChange: (v: string) => void; onCommit: (v: string) => void
}) {
  const id = useId()
  const lo = toMs(min), hi = Math.max(toMs(max), lo + DAY)
  const days = Math.round((hi - lo) / DAY)
  const at = value ? Math.max(0, Math.min(days, Math.round((toMs(value) - lo) / DAY))) : days
  const p = days ? at / days : 1
  const fromIdx = (i: number) => (i >= days ? '' : toIso(lo + i * DAY))
  const label = value ? fmtDate(value) : 'Now'
  const commit = (e: { currentTarget: HTMLInputElement }) => onCommit(fromIdx(+e.currentTarget.value))
  const years: number[] = []
  for (let y = new Date(lo).getUTCFullYear() + 1; Date.UTC(y, 0, 1) < hi; y++) years.push(y)

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="flex items-center gap-1.5 text-xs font-medium text-faint"><Clock size={12} />As of (time travel)</label>
        <button type="button" onClick={() => { onChange(''); onCommit('') }} disabled={!value}
          className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium transition-colors',
            value ? 'bg-accent-soft text-accent ring-1 ring-accent/30 hover:brightness-125' : 'text-faint')}>
          <RotateCcw size={11} />Now
        </button>
      </div>
      <div className="relative px-2 pb-6 pt-8">
        {/* Floating label over the thumb */}
        <div aria-hidden className="pointer-events-none absolute top-0 transition-[left] duration-75"
          style={{ left: `calc(${p * 100}% + ${8 - p * 16}px)`, transform: `translateX(${-p * 100}%)` }}>
          <span className={cx('num block whitespace-nowrap rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold shadow-pop',
            value ? 'bg-gradient-mem text-bg' : 'bg-subtle text-fg ring-1 ring-line2')}>{label}</span>
        </div>
        <div className="relative">
          {/* Episode / result dates as ticks on the track */}
          <div aria-hidden className="pointer-events-none absolute inset-x-2 top-1/2 h-0">
            {marks.map((m, i) => {
              const k = (toMs(m.date) - lo) / (hi - lo)
              if (!(k >= 0 && k <= 1)) return null
              return <span key={i} title={m.date} className={cx('absolute -top-[9px] h-[18px] w-[3px] -translate-x-1/2 rounded-full opacity-80', (m.outcome && MARK[m.outcome]) || 'bg-mem2/70', toMs(m.date) > (value ? toMs(value) : hi) && 'opacity-25')} style={{ left: `${k * 100}%` }} />
            })}
          </div>
          <input id={id} type="range" min={0} max={days} step={1} value={at}
            aria-valuetext={value ? `As of ${fmtDate(value)}` : 'Now, no time constraint'}
            onChange={(e) => onChange(fromIdx(+e.target.value))} onPointerUp={commit} onKeyUp={commit}
            className="relative h-2 w-full cursor-pointer appearance-none rounded-full bg-transparent
              [&::-moz-range-thumb]:h-[18px] [&::-moz-range-thumb]:w-[18px] [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-bg [&::-moz-range-thumb]:bg-mem2
              [&::-webkit-slider-thumb]:h-[18px] [&::-webkit-slider-thumb]:w-[18px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-bg [&::-webkit-slider-thumb]:bg-mem2 [&::-webkit-slider-thumb]:shadow-[0_0_0_4px_rgb(var(--mem2)/.25),0_0_16px_rgb(var(--mem2)/.8)]"
            style={{ background: `linear-gradient(90deg, rgb(var(--mem)) 0%, rgb(var(--mem2)) ${p * 100}%, rgb(var(--line)) ${p * 100}%)` }} />
        </div>
        <div aria-hidden className="num absolute inset-x-2 bottom-0 flex justify-between font-mono text-[10px] text-faint">
          <span>{fmtDate(min)}</span>
          <span className="pointer-events-none absolute inset-x-0">
            {years.map((y) => {
              const k = (Date.UTC(y, 0, 1) - lo) / (hi - lo)
              return k > 0.14 && k < 0.86 ? <span key={y} className="absolute -translate-x-1/2" style={{ left: `${k * 100}%` }}>{y}</span> : null
            })}
          </span>
          <span>Today</span>
        </div>
      </div>
    </div>
  )
}
