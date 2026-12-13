import { useReducedMotion } from 'framer-motion'
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export type CurveRow = { ep: number; on: number; off: number | undefined; gap: number }
export type ChartColors = { mem: string; mem2: string; faint: string; line: string; muted: string; fg: string }

type TipProps = { active?: boolean; label?: number; payload?: { payload: CurveRow }[] }

/** Glass tooltip: both arms and the gap for the hovered negotiation. */
function GlassTip({ active, payload, label }: TipProps) {
  const r = payload?.[0]?.payload
  if (!active || !r) return null
  const d = r.off == null ? null : r.on - r.off
  return (
    <div className="glass rounded-xl px-3 py-2.5 text-xs shadow-pop">
      <div className="mb-1.5 font-display text-[13px] font-semibold text-fg">Negotiation {label}</div>
      <div className="num space-y-1">
        <div className="flex items-center justify-between gap-6"><span className="flex items-center gap-1.5 text-muted"><i className="h-2 w-2 rounded-full bg-gradient-mem" />Memory ON</span><b className="text-gradient-mem">{r.on.toFixed(1)}%</b></div>
        {r.off != null && <div className="flex items-center justify-between gap-6"><span className="flex items-center gap-1.5 text-muted"><i className="h-2 w-2 rounded-full bg-faint" />Memory OFF</span><b className="text-muted">{r.off.toFixed(1)}%</b></div>}
        {d != null && <div className="mt-1 border-t border-line pt-1 text-right font-semibold text-fg">{d < 0 ? '−' : '+'}{Math.abs(d).toFixed(1)} pts</div>}
      </div>
    </div>
  )
}

/**
 * Savings per negotiation, memory vs baseline. The band between the two lines is shaded; `sel` is the
 * negotiation picked in the stepper, highlighted on both lines. Clicking the chart picks a negotiation.
 */
export function SavingsChart({ rows, c, sel, onSelect }: { rows: CurveRow[]; c: ChartColors; sel: number; onSelect: (i: number) => void }) {
  const still = useReducedMotion() ?? false
  const last = rows.length - 1
  const pick = rows[sel]
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 12, right: 14, left: -8, bottom: 4 }}
        onClick={(e) => { if (e && typeof e.activeTooltipIndex === 'number') onSelect(e.activeTooltipIndex) }}>
        <defs>
          <linearGradient id="cv-stroke" gradientUnits="userSpaceOnUse" x1="0%" x2="100%" y1="0" y2="0">
            <stop offset="0" stopColor={c.mem} /><stop offset="1" stopColor={c.mem2} />
          </linearGradient>
          <linearGradient id="cv-gap" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={c.mem} stopOpacity={0.32} /><stop offset="1" stopColor={c.mem2} stopOpacity={0.06} />
          </linearGradient>
          <filter id="cv-glow" x="-10%" y="-30%" width="120%" height="160%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <CartesianGrid stroke={c.line} strokeOpacity={0.6} vertical={false} />
        <XAxis dataKey="ep" tick={{ fill: c.muted, fontSize: 11 }} tickLine={false} axisLine={{ stroke: c.line }} label={{ value: 'Negotiation #', position: 'insideBottomRight', offset: -2, fill: c.faint, fontSize: 11 }} />
        <YAxis domain={[0, 100]} tick={{ fill: c.muted, fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} width={44} />
        <ReferenceLine y={85} stroke={c.faint} strokeDasharray="4 4" label={{ value: 'win ≥ 85%', fill: c.faint, fontSize: 10, position: 'insideTopLeft' }} />
        {pick && <ReferenceLine x={pick.ep} stroke={c.mem} strokeOpacity={0.35} strokeDasharray="2 4" />}
        <Tooltip content={<GlassTip />} cursor={{ stroke: c.line, strokeWidth: 1 }} />
        <Area dataKey="off" stackId="gap" stroke="none" fill="transparent" fillOpacity={0} tooltipType="none" legendType="none" activeDot={false} isAnimationActive={false} />
        <Area dataKey="gap" stackId="gap" stroke="none" fill="url(#cv-gap)" tooltipType="none" legendType="none" activeDot={false} isAnimationActive={!still} animationDuration={1400} />
        <Line name="Memory OFF" dataKey="off" stroke={c.faint} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2.5, fill: c.faint, strokeWidth: 0 }} activeDot={{ r: 4 }}
          isAnimationActive={!still} animationDuration={1200} />
        <Line name="Memory ON" dataKey="on" stroke="url(#cv-stroke)" strokeWidth={3} filter="url(#cv-glow)" activeDot={{ r: 5, fill: c.mem2, stroke: c.fg, strokeWidth: 1.5 }}
          isAnimationActive={!still} animationDuration={1400}
          dot={(p: { cx?: number; cy?: number; index?: number }) => {
            const { cx = 0, cy = 0, index = 0 } = p
            if (index !== last) return <circle key={index} cx={cx} cy={cy} r={2.5} fill={c.mem} />
            return (
              <g key={index}>
                <circle cx={cx} cy={cy} r={11} fill={c.mem2} opacity={0.18} />
                <circle cx={cx} cy={cy} r={5} fill={c.mem2} style={{ filter: `drop-shadow(0 0 6px ${c.mem2})` }} />
              </g>
            )
          }} />
        {pick && pick.off != null && <ReferenceDot x={pick.ep} y={pick.off} r={5} fill={c.faint} stroke={c.fg} strokeWidth={1.5} isFront />}
        {pick && <ReferenceDot x={pick.ep} y={pick.on} r={6} fill={c.mem} stroke={c.fg} strokeWidth={1.5} isFront style={{ filter: `drop-shadow(0 0 6px ${c.mem})` }} />}
      </ComposedChart>
    </ResponsiveContainer>
  )
}
