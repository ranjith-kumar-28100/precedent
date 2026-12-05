import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowUp, BookOpenCheck, Check, CircleOff, Eraser, Layers, Loader2, MessageSquareQuote, Sparkles, TrendingUp, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CiteChip, EvidenceDrawer } from '../components/Evidence'
import { LogoMark } from '../components/Logo'
import { Trace } from '../components/Trace'
import { Badge, Button, ErrorBanner, Kbd, Reveal, Segmented, Skeleton, cx, inputCls } from '../components/ui'
import { api } from '../lib/api'
import { ms } from '../lib/format'
import { useApi, useAppData } from '../lib/hooks'
import type { ChatResp, Suggestions } from '../lib/types'

// Shown if the suggestions endpoint is unreachable.
const SUGGS = [
  'Which tactic has backfired most often, and with whom?',
  'Which vendors changed owner or contact recently?',
  'What works best with Kestrel Alloys?',
  'Summarise every vendor where a competing quote beat 15%',
]

type Msg = { role: 'user' | 'assistant'; content: string; resp?: ChatResp }

function Answer({ resp, onCite }: { resp: ChatResp; onCite: (id: string) => void }) {
  const md = resp.answer.replace(/\[(m\d+)\]/g, '[$1](#cite-$1)')
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
        a: ({ href, children }) => href?.startsWith('#cite-')
          ? <CiteChip id={href.slice(6)} onClick={onCite} cite={resp.citations.find((c) => c.id === href.slice(6))} />
          : <a href={href} target="_blank" rel="noreferrer">{children}</a>,
      }}>{md}</ReactMarkdown>
    </div>
  )
}

// The agent's usual order of work, advanced on a timer while the request is in flight. Not live events:
// the real tool calls are shown under "Tools used" once the answer arrives.
const STEPS = ['Recalling memories from Hindsight', 'Counting outcomes in the structured metadata', 'Writing the answer and citing sources']

function Waiting({ memory }: { memory: boolean }) {
  const [step, setStep] = useState(0)
  const still = useReducedMotion()
  useEffect(() => {
    if (!memory) return
    const t = setInterval(() => setStep((n) => Math.min(n + 1, STEPS.length - 1)), 1500)
    return () => clearInterval(t)
  }, [memory])
  const bar = (
    <div aria-hidden className="relative h-1 w-full overflow-hidden rounded-full bg-subtle">
      {memory && <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-mem opacity-30 transition-[width] duration-700 ease-out" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />}
      <motion.div className={cx('absolute inset-y-0 w-1/3 rounded-full', memory ? 'bg-gradient-mem shadow-[0_0_12px_rgb(var(--mem2)/.8)]' : 'bg-faint')}
        initial={{ x: '-100%' }} animate={still ? { x: '100%' } : { x: ['-100%', '300%'] }}
        transition={still ? { duration: 0 } : { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }} />
    </div>
  )
  if (!memory) return <div role="status" className="space-y-2"><p className="text-xs text-faint">Thinking without memory…</p>{bar}</div>
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{STEPS[step]}…</span>
      {bar}
      <ol aria-hidden className="space-y-1.5">
        {STEPS.map((label, i) => (
          <li key={label} className={cx('flex items-center gap-2.5 text-xs transition-colors duration-500', i < step ? 'text-muted' : i === step ? 'text-fg' : 'text-faint/60')}>
            <span className={cx('grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-all duration-500',
              i < step ? 'border-ok/40 bg-ok/10 text-ok' : i === step ? 'border-mem/50 bg-mem-soft text-mem shadow-[0_0_12px_rgb(var(--mem)/.5)]' : 'border-line text-faint')}>
              {i < step ? <Check size={11} /> : i === step ? <Loader2 size={11} className="animate-spin motion-reduce:animate-none" /> : <span className="num font-mono text-[9px]">{i + 1}</span>}
            </span>
            {label}{i === step && '…'}
          </li>
        ))}
      </ol>
    </div>
  )
}

const SUGG_ICONS = [TrendingUp, Users, BookOpenCheck, Layers, MessageSquareQuote]

export default function Chat() {
  const { vendors, vendorName, refreshHealth, canAct } = useAppData()
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [mem, setMem] = useState<'on' | 'off'>('on')
  const [scope, setScope] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [drawer, setDrawer] = useState<{ resp: ChatResp; id: string } | null>(null)
  const suggs = useApi<Suggestions>(`/chat/suggestions${scope ? `?vendor_id=${encodeURIComponent(scope)}` : ''}`)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) }, [msgs, busy])

  const send = async (q = text) => {
    q = q.trim()
    if (!q || busy || !canAct) return
    const next: Msg[] = [...msgs, { role: 'user', content: q }]
    setMsgs(next); setText(''); setBusy(true); setErr(null)
    try {
      const resp = await api<ChatResp>('/chat', { messages: next.map(({ role, content }) => ({ role, content })), vendor_id: scope || null, use_memory: mem === 'on' })
      setMsgs([...next, { role: 'assistant', content: resp.answer, resp }])
      refreshHealth()
    } catch (e) {
      setErr(String((e as Error).message)); setMsgs(msgs); setText(q)
    } finally { setBusy(false) }
  }

  // Empty state: hero, input and suggestions sit together in the middle. After the first message the
  // input sticks to the bottom. The form stays the same child of the same parent so focus is kept.
  const empty = !msgs.length && !busy
  const still = useReducedMotion()
  const enter = still ? false : { opacity: 0, y: 12, filter: 'blur(3px)' }
  const shown = { opacity: 1, y: 0, filter: 'blur(0px)' }
  const ease = [0.2, 0.7, 0.2, 1] as const
  const avatar = <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-line bg-panel/80 shadow-card"><LogoMark size={18} /></div>

  return (
    <div className="mx-auto flex min-h-[calc(100vh-8rem)] max-w-3xl flex-col">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented label="Memory" value={mem} onChange={setMem} options={[
          { value: 'on', label: <span className="flex items-center gap-1"><Sparkles size={12} className={mem === 'on' ? 'text-mem' : ''} />Memory ON</span> },
          { value: 'off', label: <span className="flex items-center gap-1"><CircleOff size={12} />Memory OFF</span> }]} />
        <select aria-label="Scope" className={cx(inputCls, '!h-8 !w-44 text-xs sm:!w-52')} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">All vendors</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" disabled={!msgs.length || busy} onClick={() => { setMsgs([]); setErr(null) }}><Eraser size={13} />Clear</Button>
      </div>

      <div className={empty ? 'mt-auto space-y-5' : 'flex-1 space-y-6'}>
        {empty && (
          <div className="relative flex flex-col items-center px-2 text-center">
            <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-48 w-72 -translate-x-1/2 rounded-full bg-mem/20 blur-3xl" />
            <Reveal i={0} className="relative">
              <div className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-panel/70 shadow-glow-mem"><LogoMark size={32} /></div>
            </Reveal>
            <Reveal i={1} className="relative">
              <h2 className="mt-5 font-display text-[30px] font-semibold leading-[1.1] tracking-tight sm:text-[40px]">
                Ask the <span className="text-gradient-mem">negotiation memory</span>
              </h2>
            </Reveal>
            <Reveal i={2} className="relative">
              <p className="mx-auto mt-3 max-w-md text-[13.5px] leading-6 text-muted">
                Answers come from Hindsight recall across every vendor, with exact counts from the structured outcome metadata. Every claim cites its memory.
              </p>
            </Reveal>
          </div>
        )}
        <AnimatePresence initial={false}>
          {msgs.map((m, i) => m.role === 'user' ? (
            <motion.div key={i} initial={enter} animate={shown} transition={{ duration: 0.35, ease }} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-accent to-mem px-4 py-2.5 text-[13.5px] leading-6 text-accent-fg shadow-glow-accent">{m.content}</div>
            </motion.div>
          ) : (
            <motion.div key={i} initial={enter} animate={shown} transition={{ duration: 0.45, ease }} className="flex gap-3">
              {avatar}
              <div className={cx('glass relative min-w-0 flex-1 space-y-3 overflow-hidden rounded-2xl rounded-tl-md p-3.5 shadow-card sm:p-4',
                m.resp!.use_memory && 'shadow-[0_12px_40px_-20px_rgb(var(--mem)/.6)]')}>
                <span aria-hidden className={cx('absolute inset-y-0 left-0 w-[3px]', m.resp!.use_memory ? 'bg-gradient-to-b from-mem to-mem2 shadow-[0_0_12px_rgb(var(--mem)/.8)]' : 'bg-line2')} />
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={m.resp!.use_memory ? 'mem' : 'neutral'}>{m.resp!.use_memory ? <><Sparkles size={11} />Memory ON</> : <><CircleOff size={11} />Memory OFF</>}</Badge>
                  {m.resp!.citations.length > 0 && (
                    <button onClick={() => setDrawer({ resp: m.resp!, id: m.resp!.citations[0].id })}
                      className="num inline-flex items-center gap-1.5 rounded-full border border-mem/30 bg-mem-soft px-2.5 py-0.5 text-2xs font-semibold text-mem shadow-[0_0_14px_-2px_rgb(var(--mem)/.55)] transition-all hover:border-mem/60 hover:shadow-[0_0_18px_rgb(var(--mem)/.7)]">
                      <BookOpenCheck size={11} aria-hidden />{m.resp!.citations.length} sources
                    </button>
                  )}
                  <span className="num ml-auto font-mono text-2xs text-faint">{ms(m.resp!.latency_ms)}</span>
                </div>
                <div className={m.resp!.use_memory ? '' : '[&_.md]:text-muted'}><Answer resp={m.resp!} onCite={(id) => setDrawer({ resp: m.resp!, id })} /></div>
                <Trace steps={m.resp!.trace} label="Tools used" />
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {busy && (
          <motion.div initial={enter} animate={shown} transition={{ duration: 0.35, ease }} className="flex gap-3">
            {avatar}
            <div className={cx('glass min-w-0 flex-1 space-y-3 rounded-2xl rounded-tl-md p-3.5 sm:p-4', mem === 'on' && 'ring-mem')}>
              <div className="space-y-2"><Skeleton className="h-3.5 w-3/4" /><Skeleton className="h-3.5 w-1/2" /></div>
              <Waiting memory={mem === 'on'} />
            </div>
          </motion.div>
        )}
        {err && <ErrorBanner error={err} onRetry={() => send()} />}
        <div ref={end} />
      </div>

      <form className={empty ? 'rise mt-2' : 'sticky bottom-0 mt-5 bg-gradient-to-t from-bg via-bg to-transparent pb-2 pt-4'} onSubmit={(e) => { e.preventDefault(); send() }}>
        <div className={cx('glass flex items-end gap-2 rounded-2xl p-2 transition-shadow duration-300 focus-within:border-mem/50',
          mem === 'on' ? 'ring-mem shadow-glow-mem focus-within:shadow-[0_0_0_1px_rgb(var(--mem)/.5),0_14px_50px_-10px_rgb(var(--mem)/.75)]' : 'shadow-card focus-within:ring-2 focus-within:ring-accent/20')}>
          <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message"
            disabled={!canAct} title={!canAct ? 'Your role can view this, not run it' : undefined}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            placeholder={mem === 'on' ? `Ask about ${scope ? vendorName(scope) : 'any vendor'}…` : 'Memory is off: general advice only'}
            className={cx('max-h-40 flex-1 resize-none bg-transparent px-2 py-2 text-[13.5px] placeholder:text-faint focus:outline-none disabled:cursor-not-allowed disabled:opacity-60', empty ? 'min-h-[52px]' : 'min-h-[36px]')} />
          <Button variant="primary" type="submit" disabled={!text.trim() || busy || !canAct} aria-label="Send" className="h-9 w-9 shrink-0 !px-0"><ArrowUp size={16} /></Button>
        </div>
        <p className="mt-1.5 text-center text-2xs text-faint"><Kbd>Enter</Kbd> to send · <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> new line</p>
      </form>
      {empty && (
        <div className="mb-auto mt-5 grid w-full gap-2.5 pb-6 sm:grid-cols-2">
          {suggs.loading
            ? [0, 1, 2, 3].map((i) => (
              <div key={i} aria-hidden className="glass space-y-2 rounded-2xl px-3.5 py-3"><Skeleton className="h-3 w-5/6" /><Skeleton className="h-3 w-1/2" /></div>
            ))
            : (suggs.data?.questions ?? SUGGS).map((s, i) => {
              const I = SUGG_ICONS[i % SUGG_ICONS.length]
              return (
                <Reveal key={s} i={i + 3}>
                  <button onClick={() => send(s)} disabled={!canAct}
                    title={!canAct ? 'Your role can view this, not run it' : undefined}
                    className="glass group flex h-full w-full items-start gap-3 rounded-2xl px-3.5 py-3 text-left text-[13px] leading-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-mem/40 hover:shadow-[0_10px_30px_-12px_rgb(var(--mem)/.6)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:border-line disabled:hover:shadow-none">
                    <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-mem-soft text-mem shadow-[0_0_12px_-2px_rgb(var(--mem)/.5)] transition-shadow group-hover:shadow-[0_0_16px_rgb(var(--mem)/.7)]"><I size={14} /></span>
                    <span className="min-w-0 pt-1">{s}</span>
                  </button>
                </Reveal>
              )
            })}
        </div>
      )}

      {drawer && <EvidenceDrawer open onClose={() => setDrawer(null)} citations={drawer.resp.citations} active={drawer.id} title="Chat answer" vendorName={vendorName} />}
    </div>
  )
}
