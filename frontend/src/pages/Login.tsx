import { FileText, Lock, LogIn, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LogoMark } from '../components/Logo'
import { Button, Reveal, cx, inputCls } from '../components/ui'
import { ApiError, api } from '../lib/api'
import type { AuthUser } from '../lib/types'

const FEATURES: { icon: typeof FileText; text: string }[] = [
  { icon: FileText, text: 'Briefs that cite the memory behind every claim' },
  { icon: ShieldCheck, text: 'Stale or uncited facts flagged before you rely on them' },
  { icon: RefreshCw, text: 'Playbooks rewritten after every outcome' },
]

/** The measured result, shown on the brand panel and (compact) under the form on small screens. */
function ResultFigure({ compact }: { compact?: boolean }) {
  return (
    <figure className={cx('glass ring-mem rounded-2xl', compact ? 'p-4' : 'p-5 shadow-glow-mem')}>
      <div className={cx('num flex flex-wrap items-end', compact ? 'gap-x-6 gap-y-3' : 'gap-x-10 gap-y-4')}>
        <div>
          <div className={cx('text-gradient-mem font-display font-semibold leading-none tracking-tight', compact ? 'text-[34px]' : 'text-[52px]')}>75.6%</div>
          <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-mem"><Sparkles size={12} aria-hidden />with memory</div>
        </div>
        <div>
          <div className={cx('font-display font-semibold leading-none tracking-tight text-muted', compact ? 'text-[34px]' : 'text-[52px]')}>39.9%</div>
          <div className="mt-2 text-xs font-medium text-muted">without memory</div>
        </div>
      </div>
      <figcaption className="mt-4 border-t border-line pt-3 text-xs leading-5 text-muted">
        of the best possible discount captured: last 5 of 10 simulated negotiations, one run
      </figcaption>
    </figure>
  )
}

/** Brand panel beside the form. Shown from `lg` up; the tokens inside resolve to the dark palette in both themes. */
function BrandPanel() {
  return (
    <aside aria-label="About Precedent" className="side-dark relative z-[1] hidden overflow-hidden border-r border-line bg-bg/70 text-fg lg:flex lg:w-[50%] lg:max-w-[680px] lg:flex-col lg:justify-between lg:gap-10 lg:p-12 xl:p-16">
      <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-mem/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-mem2/10 blur-3xl" />
      <Reveal i={0} className="relative flex items-center gap-2.5">
        <LogoMark size={32} />
        <span className="font-display text-[18px] font-semibold tracking-tight">Precedent</span>
      </Reveal>

      <div className="relative max-w-[32rem]">
        <Reveal i={1}>
          <h2 className="font-display text-[40px] font-semibold leading-[1.06] tracking-tight xl:text-[48px]">
            Every negotiation makes the <span className="text-gradient-mem">next one better.</span>
          </h2>
        </Reveal>
        <Reveal i={2}>
          <p className="mt-4 text-[15px] leading-6 text-muted">A buyer-side procurement-negotiation agent that remembers every past deal in Hindsight.</p>
        </Reveal>
        <Reveal i={3} className="mt-9"><ResultFigure /></Reveal>
      </div>

      <ul className="relative space-y-3">
        {FEATURES.map(({ icon: I, text }, i) => (
          <Reveal key={text} i={4 + i}>
            <li className="flex items-center gap-3 text-[13.5px] text-muted">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-mem/30 bg-mem-soft text-mem shadow-[0_0_16px_-2px_rgb(var(--mem)/.55)]"><I size={15} aria-hidden /></span>
              {text}
            </li>
          </Reveal>
        ))}
      </ul>
    </aside>
  )
}

// Focus glow for the sign-in fields (on top of the shared input style).
const glow = '!h-10 focus:!border-mem/60 focus:!ring-mem/25 focus:shadow-[0_0_24px_-6px_rgb(var(--mem)/.7)] transition-shadow'

export default function Login({ onSignedIn }: { onSignedIn: (u: AuthUser) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { first.current?.focus() }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) return
    setBusy(true); setError(null)
    try {
      onSignedIn(await api<AuthUser>('/auth/login', { username: username.trim(), password }))
    } catch (err) {
      setPassword('')
      setError(err instanceof ApiError ? err.detail : 'Could not reach the server.')
    } finally { setBusy(false) }
  }

  return (
    <div className="noise relative flex min-h-screen overflow-x-hidden bg-bg">
      <div className="aurora" aria-hidden><i /><i /><i /></div>
      <BrandPanel />
      <main className="relative z-[2] flex min-w-0 flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-[24rem]">
          <Reveal i={0} className="mb-6 flex flex-col items-center text-center lg:items-start lg:text-left">
            <div className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-panel/70 shadow-glow-mem lg:hidden"><LogoMark size={34} /></div>
            <h1 className="mt-4 font-display text-[26px] font-semibold tracking-tight lg:mt-0 lg:text-[30px]">Sign in to <span className="text-gradient-mem">Precedent</span></h1>
            <p className="mt-1 text-[13px] text-muted">Buyer-side procurement-negotiation agent</p>
          </Reveal>
          <Reveal i={1}>
          <form onSubmit={submit} className="glass ring-mem space-y-3.5 rounded-2xl p-5 shadow-pop sm:p-6" noValidate>
            <label className="block text-xs font-medium text-muted">
              Username
              <input ref={first} className={cx(inputCls, glow, 'mt-1')} autoComplete="username" value={username}
                onChange={(e) => setUsername(e.target.value)} disabled={busy} required />
            </label>
            <label className="block text-xs font-medium text-muted">
              Password
              <input type="password" className={cx(inputCls, glow, 'mt-1')} autoComplete="current-password" value={password}
                onChange={(e) => setPassword(e.target.value)} disabled={busy} required />
            </label>
            {error && <p role="alert" className="rounded-xl border border-bad/30 bg-bad/5 px-3 py-2 text-xs text-bad">{error}</p>}
            <Button type="submit" variant="primary" className="!h-10 w-full justify-center !bg-[linear-gradient(100deg,rgb(var(--accent)),rgb(var(--mem))_45%,rgb(var(--mem2)))] !bg-[length:200%_100%] !bg-left transition-[background-position,filter,transform] duration-500 hover:!bg-right" disabled={busy || !username.trim() || !password}>
              <LogIn size={14} />{busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
          </Reveal>
          <Reveal i={2}>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-2xs text-faint lg:justify-start">
            <Lock size={11} aria-hidden className="shrink-0" />Passwords are hashed with scrypt. Sessions expire after 8 hours.
          </p>
          </Reveal>
          <Reveal i={3} className="mt-8 lg:hidden"><ResultFigure compact /></Reveal>
        </div>
      </main>
    </div>
  )
}
