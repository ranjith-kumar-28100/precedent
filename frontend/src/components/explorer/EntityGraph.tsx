import { motion, useReducedMotion } from 'framer-motion'
import { useId, useState } from 'react'

/** Query at the centre, the entities found in the results around it. Node size follows its mention count. */
export function EntityGraph({ entities, query }: { entities: { name: string; count: number }[]; query: string }) {
  const still = useReducedMotion()
  const gid = useId().replace(/:/g, '')
  const [hover, setHover] = useState<number | null>(null)
  const list = entities.slice(0, 14)
  const max = Math.max(1, ...list.map((e) => e.count))
  const W = 360, H = 300, cx = W / 2, cy = H / 2, R = 96
  const nodes = list.map((e, i) => {
    const a = (i / list.length) * Math.PI * 2 - Math.PI / 2
    const r = 4.5 + 9 * Math.sqrt(e.count / max)
    return { ...e, a, r, x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R }
  })
  const h = hover !== null ? nodes[hover] : null
  const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" aria-hidden onMouseLeave={() => setHover(null)}>
        <defs>
          <radialGradient id={`c${gid}`}><stop offset="0" stopColor="rgb(var(--mem2))" /><stop offset="1" stopColor="rgb(var(--mem))" /></radialGradient>
          <linearGradient id={`e${gid}`} gradientUnits="userSpaceOnUse" x1={cx - R} y1={cy} x2={cx + R} y2={cy}>
            <stop offset="0" stopColor="rgb(var(--mem))" /><stop offset="1" stopColor="rgb(var(--mem2))" />
          </linearGradient>
        </defs>
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="rgb(var(--line))" strokeDasharray="2 5" />
        {nodes.map((n, i) => (
          <line key={`l${i}`} x1={cx} y1={cy} x2={n.x} y2={n.y} strokeLinecap="round"
            stroke={hover === i ? `url(#e${gid})` : 'rgb(var(--line2))'} strokeWidth={hover === i ? 2 : 1}
            className={hover === i ? 'flow' : undefined} opacity={hover === null || hover === i ? 1 : 0.3} />
        ))}
        <circle cx={cx} cy={cy} r={30} fill={`url(#c${gid})`} opacity=".18" />
        <circle cx={cx} cy={cy} r={21} fill={`url(#c${gid})`} style={{ filter: 'drop-shadow(0 0 12px rgb(var(--mem) / .7))' }} />
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize="8" fontWeight="600" fill="rgb(var(--bg))" letterSpacing=".08em">QUERY</text>
        <text x={cx} y={cy + 44} textAnchor="middle" fontSize="9.5" fill="rgb(var(--muted))">{short(query, 34)}</text>
        {nodes.map((n, i) => {
          const on = hover === i, dim = hover !== null && !on
          const right = Math.cos(n.a) > 0.25, left = Math.cos(n.a) < -0.25
          const lx = n.x + Math.cos(n.a) * (n.r + 6), ly = n.y + Math.sin(n.a) * (n.r + 6) + 3
          return (
            <motion.g key={n.name} onMouseEnter={() => setHover(i)} style={{ cursor: 'default' }}
              initial={still ? false : { opacity: 0, scale: 0.4 }} animate={{ opacity: dim ? 0.35 : 1, scale: 1 }}
              transition={{ delay: still ? 0 : 0.04 * i, type: 'spring', stiffness: 260, damping: 20 }}>
              <circle cx={n.x} cy={n.y} r={n.r + 8} fill="transparent" />
              <circle cx={n.x} cy={n.y} r={n.r} fill={on ? `url(#c${gid})` : 'rgb(var(--mem-soft))'} stroke={on ? 'rgb(var(--mem2))' : 'rgb(var(--mem) / .7)'} strokeWidth="1.5"
                style={on ? { filter: 'drop-shadow(0 0 8px rgb(var(--mem2) / .9))' } : undefined} />
              <text x={lx} y={ly} fontSize="9.5" fontWeight={on ? 600 : 400} fill={on ? 'rgb(var(--fg))' : 'rgb(var(--muted))'}
                textAnchor={right ? 'start' : left ? 'end' : 'middle'}>{short(n.name, on ? 28 : 15)}</text>
            </motion.g>
          )
        })}
      </svg>
      <p className="num mt-1 min-h-[18px] text-center text-xs text-muted" aria-hidden>
        {h ? <><b className="text-fg">{h.name}</b> · {h.count} mention{h.count === 1 ? '' : 's'}</> : 'Hover a node. Bigger means more mentions.'}
      </p>
      <ul className="sr-only">
        {list.map((e) => <li key={e.name}>{e.name}: {e.count} mention{e.count === 1 ? '' : 's'}</li>)}
      </ul>
    </div>
  )
}
