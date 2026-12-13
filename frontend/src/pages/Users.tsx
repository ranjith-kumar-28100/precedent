import { motion, useReducedMotion } from 'framer-motion'
import { LogIn, ShieldCheck, UserCog, UserPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Avatar, Badge, Button, Card, CardHeader, Empty, ErrorBanner, Field, Reveal, SkeletonLines, cx, inputCls } from '../components/ui'
import { api } from '../lib/api'
import { fmtDate, fmtTime } from '../lib/format'
import { useAction, useApi, useAppData } from '../lib/hooks'

type AdminUser = { id: number; username: string; display_name: string; role: string; is_active: boolean; created_at: string }
type LoginAttempt = { username: string; ip: string; success: boolean; at: string }

const ROLES = ['viewer', 'negotiator', 'admin']
// Admin = memory violet (full control), negotiator = action indigo, viewer = neutral.
const ROLE_TONE: Record<string, 'mem' | 'accent' | 'neutral'> = { admin: 'mem', negotiator: 'accent', viewer: 'neutral' }
const emptyForm = { username: '', display_name: '', password: '', role: 'viewer' }

export default function Users() {
  const { isAdmin } = useAppData()
  if (!isAdmin) return <Empty title="Admins only" sub="Ask an admin for access." />
  return <UsersAdmin />
}

/** Split out so the hooks below (and their network calls) only ever run for an admin. */
function UsersAdmin() {
  const users = useApi<AdminUser[]>('/admin/users')
  const logins = useApi<LoginAttempt[]>('/admin/logins')
  const create = useAction<typeof emptyForm, { created: boolean }>('/admin/users')
  const [form, setForm] = useState(emptyForm)
  const [patchError, setPatchError] = useState<string | null>(null)

  const patch = async (id: number, body: { role?: string; is_active?: boolean }) => {
    setPatchError(null)
    try { await api(`/admin/users/${id}`, body, 'PATCH') } catch (e) { setPatchError(String((e as Error).message)); return }
    users.reload()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const r = await create.run(form)
    if (r) { setForm(emptyForm); users.reload() }
  }

  const still = useReducedMotion()
  const rowIn = (i: number) => ({
    initial: still ? false as const : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.35, delay: still ? 0 : Math.min(i, 12) * 0.04, ease: [0.2, 0.7, 0.2, 1] as const },
  })
  const roleCount = (r: string) => users.data?.filter((u) => u.role === r).length ?? 0

  return (
    <div className="space-y-5">
      <Reveal i={0}>
      <Card className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-mem/10 blur-3xl" />
        <CardHeader icon={<span className="grid h-7 w-7 place-items-center rounded-lg bg-mem-soft text-mem"><UserCog size={15} /></span>} title="Users" sub="Accounts and roles"
          right={users.data?.length ? (
            <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
              {ROLES.map((r) => <Badge key={r} tone={ROLE_TONE[r]}><span className="num font-semibold">{roleCount(r)}</span> {r}</Badge>)}
            </div>
          ) : undefined} />
        {patchError && <div className="mb-3"><ErrorBanner error={patchError} onRetry={() => setPatchError(null)} /></div>}
        {users.error && <ErrorBanner error={users.error} onRetry={users.reload} />}
        {users.loading ? <SkeletonLines n={5} /> : users.data?.length ? (
          <div className="-mx-4 overflow-x-auto px-4 scroll-thin sm:-mx-5 sm:px-5">
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-xs font-medium text-faint">
                  <th className="py-2 pr-3 font-medium">Username</th>
                  <th className="py-2 pr-3 font-medium">Display name</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody>
                {users.data.map((u, i) => (
                  <motion.tr key={u.id} {...rowIn(i)} className={cx('border-b border-line/60 transition-colors last:border-b-0 hover:bg-subtle/40', !u.is_active && 'opacity-60')}>
                    <td className="py-2.5 pr-3">
                      <span className="flex items-center gap-2.5">
                        <Avatar name={u.display_name || u.username} size={30} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{u.username}</span>
                          <Badge tone={ROLE_TONE[u.role] ?? 'neutral'} className="mt-0.5 !px-1.5 !py-0 !text-[10px]">{u.role === 'admin' && <ShieldCheck size={10} aria-hidden />}{u.role}</Badge>
                        </span>
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-muted">{u.display_name}</td>
                    <td className="py-2.5 pr-3">
                      <select aria-label={`Role for ${u.username}`} className={cx(inputCls, '!h-8 !w-36 text-xs',
                        u.role === 'admin' ? '!border-mem/40 text-mem' : u.role === 'negotiator' ? '!border-accent/40 text-accent' : '')}
                        value={u.role} onChange={(e) => patch(u.id, { role: e.target.value })}>
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Button size="sm" variant={u.is_active ? 'secondary' : 'primary'} onClick={() => patch(u.id, { is_active: !u.is_active })}>
                        <span aria-hidden className={cx('h-1.5 w-1.5 rounded-full', u.is_active ? 'bg-ok shadow-[0_0_8px_rgb(var(--ok)/.8)]' : 'bg-current opacity-70')} />
                        {u.is_active ? 'Active' : 'Inactive'}
                      </Button>
                    </td>
                    <td className="num py-2.5 pr-3 text-muted">{fmtDate(u.created_at)}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No users yet" />}
      </Card>
      </Reveal>

      <Reveal i={1}>
      <Card>
        <CardHeader icon={<span className="grid h-7 w-7 place-items-center rounded-lg bg-accent-soft text-accent"><UserPlus size={15} /></span>} title="Create user" sub="Add a new account" />
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={submit}>
          <Field label="Username">
            <input className={inputCls} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required minLength={3} maxLength={40} />
          </Field>
          <Field label="Display name">
            <input className={inputCls} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} maxLength={60} />
          </Field>
          <Field label="Password">
            <input type="password" className={inputCls} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={10} maxLength={200} />
          </Field>
          <Field label="Role">
            <select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
            {(form.username || form.display_name) && (
              <span className="flex min-w-0 items-center gap-2 text-xs text-muted" aria-hidden>
                <Avatar name={form.display_name || form.username} size={26} />
                <span className="truncate">{form.display_name || form.username}</span>
                <Badge tone={ROLE_TONE[form.role] ?? 'neutral'}>{form.role}</Badge>
              </span>
            )}
            <Button variant="primary" type="submit" disabled={create.loading}><UserPlus size={13} />{create.loading ? 'Creating…' : 'Create user'}</Button>
            {create.error && <span className="text-xs text-bad">{create.error}</span>}
          </div>
        </form>
      </Card>
      </Reveal>

      <Reveal i={2}>
      <Card>
        <CardHeader icon={<span className="grid h-7 w-7 place-items-center rounded-lg bg-subtle text-muted"><LogIn size={15} /></span>} title="Recent sign-ins" sub="Last attempts, success or failure" />
        {logins.error && <ErrorBanner error={logins.error} onRetry={logins.reload} />}
        {logins.loading ? <SkeletonLines n={5} /> : logins.data?.length ? (
          <ul className="max-h-[340px] space-y-1 overflow-y-auto pr-1 scroll-thin">
            {logins.data.map((l, i) => (
              <motion.li key={i} {...rowIn(i)} className={cx('flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-[13px]', l.success ? 'hover:bg-subtle/40' : 'bg-bad/5 shadow-[inset_2px_0_0_rgb(var(--bad))]')}>
                <span className="num font-mono text-xs text-faint">{fmtTime(l.at)}</span>
                <Avatar name={l.username} size={22} />
                <span className="min-w-0 flex-1 truncate font-medium">{l.username}</span>
                <span className="hidden font-mono text-xs text-muted sm:inline">{l.ip}</span>
                <Badge tone={l.success ? 'ok' : 'bad'} dot>{l.success ? 'success' : 'fail'}</Badge>
              </motion.li>
            ))}
          </ul>
        ) : <Empty title="No sign-ins recorded" />}
      </Card>
      </Reveal>
    </div>
  )
}
