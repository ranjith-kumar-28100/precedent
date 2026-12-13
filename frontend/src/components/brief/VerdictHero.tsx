import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion'
import { ArrowRight, FileCheck2, Sparkles } from 'lucide-react'
import type { PointerEvent, ReactNode } from 'react'
import { tacticLabel, usd } from '../../lib/format'
import type { BriefResp } from '../../lib/types'
import { CountUp, Ring } from '../ui'

/** The headline of a comparison: what reading memory changed, in numbers taken from the two briefs. */
export function VerdictHero({ on, off, listPrice, onEvidence }: { on: BriefResp; off: BriefResp; listPrice?: number; onEvidence: () => void }) {
  const still = useReducedMotion()
  const mx = useMotionValue(0), my = useMotionValue(0)
  const sx = useSpring(mx, { stiffness: 140, damping: 18 }), sy = useSpring(my, { stiffness: 140, damping: 18 })
  const rotateY = useTransform(sx, [-0.5, 0.5], [-4, 4])
  const rotateX = useTransform(sy, [-0.5, 0.5], [4, -4])
  const move = (e: PointerEvent<HTMLElement>) => {
    if (still || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    mx.set((e.clientX - r.left) / r.width - 0.5); my.set((e.clientY - r.top) / r.height - 0.5)
  }
  const leave = () => { mx.set(0); my.set(0) }

  const conf = (b: BriefResp) => Math.round(Math.max(...b.brief.tactics.map((t) => t.confidence), 0) * 100)
  const a = off.brief.recommended_opening_ask_pct, b = on.brief.recommended_opening_ask_pct
  const extra = listPrice && b > a ? Math.round((listPrice * (b - a)) / 100) : 0
  const leadOn = on.brief.tactics[0]?.tactic, leadOff = off.brief.tactics[0]?.tactic
  const n = on.citations.length
  const cOn = conf(on), cOff = conf(off)

  return (
    <div style={{ perspective: 1400 }}>
      <motion.section aria-label="What memory changed" onPointerMove={move} onPointerLeave={leave}
        initial={still ? false : { opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
        style={still ? undefined : { rotateX, rotateY, transformStyle: 'preserve-3d' }}
        className="ring-mem bg-hero-mem relative overflow-hidden rounded-3xl shadow-glow-mem">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-mem2/20 blur-3xl" />
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-center lg:p-8">
          <div className="min-w-0">
            <div className="text-gradient-mem flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em]">
              <Sparkles size={13} className="text-mem" aria-hidden />What memory changed
            </div>
            <div className="mt-3 text-[13px] font-medium text-muted">Opening ask, % off list</div>
            <div className="num mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
              {a !== b && (<>
                <span className="font-display text-[32px] font-semibold tracking-tight text-faint line-through decoration-2 sm:text-[40px]" aria-label={`without memory ${a}%`}>{a}%</span>
                <ArrowRight size={28} className="text-mem2" aria-hidden />
              </>)}
              <span className="text-gradient-mem font-display text-[56px] font-bold leading-[0.95] tracking-tighter drop-shadow-[0_0_24px_rgb(var(--mem)/.35)] sm:text-[72px]"
                aria-label={`with memory ${b}%`}><CountUp value={b} />%</span>
              {a === b && <span className="rounded-full border border-line bg-subtle/70 px-2.5 py-1 text-xs font-medium text-muted">same as without memory</span>}
            </div>
            <p className="mt-4 max-w-xl text-[14.5px] leading-6 text-fg/90">
              {extra > 0
                ? <>With memory the agent asks for <b className="num font-semibold text-fg">{usd(extra)} more per year</b>{listPrice ? <> off the {usd(listPrice)} list price</> : null}, </>
                : b < a ? <>With memory the agent asks for less than its blind guess, </> : <>Same ask as the blind guess, but now </>}
              {n > 0
                ? <>backed by <button type="button" onClick={onEvidence}
                    className="num inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-mem/25 to-mem2/25 px-2 py-0.5 font-semibold text-fg ring-1 ring-mem/40 transition hover:shadow-glow-mem">
                    <FileCheck2 size={13} aria-hidden />{n} cited {n === 1 ? 'memory' : 'memories'}</button> of past negotiations.</>
                : <>with no cited memories yet for this vendor.</>}
            </p>
          </div>

          <dl className="grid grid-cols-3 gap-2 sm:gap-3" style={still ? undefined : { transform: 'translateZ(30px)' }}>
            <Tile k="Confidence" sub={`was ${cOff}%`}>
              <Ring value={cOn / 100} size={68} stroke={6} label={`Confidence ${cOn}%, was ${cOff}%`}>
                <span className="num font-display text-[15px] font-semibold"><CountUp value={cOn} />%</span>
              </Ring>
            </Tile>
            <Tile k="Evidence" sub={`was ${off.citations.length}`}>
              <span className="num text-gradient-mem font-display text-[44px] font-semibold leading-[68px] tracking-tight"><CountUp value={n} /></span>
            </Tile>
            <Tile k="Lead tactic" sub={leadOn === leadOff ? (n > 0 ? 'same pick, now evidenced' : 'same pick') : `was ${tacticLabel(leadOff)}`}>
              <span className="grid min-h-[68px] place-items-center font-display text-[15px] font-semibold leading-tight text-fg sm:text-[17px]">{tacticLabel(leadOn)}</span>
            </Tile>
          </dl>
        </div>
      </motion.section>
    </div>
  )
}

function Tile({ k, sub, children }: { k: string; sub: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-center rounded-2xl border border-line/80 bg-panel/50 px-1.5 py-3 text-center backdrop-blur-md">
      <dt className="text-[11px] font-medium text-faint">{k}</dt>
      <dd className="mt-1.5">{children}</dd>
      <dd className="num mt-1 text-2xs text-faint">{sub}</dd>
    </div>
  )
}
