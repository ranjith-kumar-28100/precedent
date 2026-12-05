import { LogIn, UserCog, UserPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Badge, Button, Card, CardHeader, Empty, ErrorBanner, Field, SkeletonLines, cx, inputCls } from '../components/ui'
import { api } from '../lib/api'
import { fmtDate, fmtTime } from '../lib/format'
import { useAction, useApi, useAppData } from '../lib/hooks'

type AdminUser = { id: number; username: string; display_name: string; role: string; is_active: boolean; created_at: string }
type LoginAttempt = { username: string; ip: string; success: boolean; at: string }

const ROLES = ['viewer', 'negotiator', 'admin']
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

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader icon={<UserCog size={15} className="text-faint" />} title="Users" sub="Accounts and roles" />
        {patchError && <div className="mb-3"><ErrorBanner error={patchError} onRetry={() => setPatchError(null)} /></div>}
        {users.error && <ErrorBanner error={users.error} onRetry={users.reload} />}
        {users.loading ? <SkeletonLines n={5} /> : users.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-xs font-medium text-faint">
                  <th className="py-2 pr-3">Username</th>
                  <th className="py-2 pr-3">Display name</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Created</th>
                </tr>
              </thead>
              <tbody>
                {users.data.map((u) => (
                  <tr key={u.id} className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium">{u.username}</td>
                    <td className="py-2 pr-3 text-muted">{u.display_name}</td>
                    <td className="py-2 pr-3">
                      <select aria-label={`Role for ${u.username}`} className={cx(inputCls, '!h-8 !w-36 text-xs')}
                        value={u.role} onChange={(e) => patch(u.id, { role: e.target.value })}>
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                    <td className="py-2 pr-3">
                      <Button size="sm" variant={u.is_active ? 'secondary' : 'primary'} onClick={() => patch(u.id, { is_active: !u.is_active })}>
                        {u.is_active ? 'Active' : 'Inactive'}
                      </Button>
                    </td>
                    <td className="py-2 pr-3 text-muted">{fmtDate(u.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No users yet" />}
      </Card>

      <Card>
        <CardHeader icon={<UserPlus size={15} className="text-faint" />} title="Create user" sub="Add a new account" />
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
          <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-4">
            <Button variant="primary" type="submit" disabled={create.loading}>{create.loading ? 'Creating…' : 'Create user'}</Button>
            {create.error && <span className="text-xs text-bad">{create.error}</span>}
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader icon={<LogIn size={15} className="text-faint" />} title="Recent sign-ins" sub="Last attempts, success or failure" />
        {logins.error && <ErrorBanner error={logins.error} onRetry={logins.reload} />}
        {logins.loading ? <SkeletonLines n={5} /> : logins.data?.length ? (
          <ul className="max-h-[340px] space-y-1.5 overflow-y-auto pr-1 scroll-thin">
            {logins.data.map((l, i) => (
              <li key={i} className="flex items-center gap-2.5 border-b border-line/60 py-1 text-[13px] last:border-b-0">
                <span className="num font-mono text-xs text-faint">{fmtTime(l.at)}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{l.username}</span>
                <span className="hidden text-xs text-muted sm:inline">{l.ip}</span>
                <Badge tone={l.success ? 'ok' : 'bad'}>{l.success ? 'success' : 'fail'}</Badge>
              </li>
            ))}
          </ul>
        ) : <Empty title="No sign-ins recorded" />}
      </Card>
    </div>
  )
}
