import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Layout, NAV, type Route } from './components/Layout'
import { AppCtx, useApi } from './lib/hooks'
import { ApiError, api } from './lib/api'
import type { AuthMe, AuthUser, Health, Vendor } from './lib/types'
import { ErrorBanner } from './components/ui'
import Login from './pages/Login'
import Activity from './pages/Activity'
import BriefPage from './pages/Brief'
import Chat from './pages/Chat'
import Curve from './pages/Curve'
import Explorer from './pages/Explorer'
import Home from './pages/Home'
import VendorMemory from './pages/VendorMemory'
import Users from './pages/Users'

const routeFromHash = (): Route => {
  const h = location.hash.slice(1) as Route
  return NAV.some((n) => n.id === h) ? h : 'home'
}

/** Checks the session first; the app (and its data requests) only mounts once signed in, or when sign-in is off. */
export default function App() {
  const [auth, setAuth] = useState<{ checked: boolean; enabled: boolean; user: AuthUser | null }>({ checked: false, enabled: false, user: null })
  const check = useCallback(() => {
    api<AuthMe>('/auth/me')
      .then((m) => setAuth({ checked: true, enabled: m.auth_enabled, user: m.user }))
      .catch((e) => setAuth({ checked: true, enabled: e instanceof ApiError && e.status === 401, user: null }))
  }, [])
  useEffect(() => { check() }, [check])
  useEffect(() => {
    const out = () => setAuth((a) => ({ ...a, user: null }))
    addEventListener('precedent:signed-out', out)
    return () => removeEventListener('precedent:signed-out', out)
  }, [])
  const signOut = useCallback(async () => {
    try { await api('/auth/logout', {}) } finally { setAuth((a) => ({ ...a, user: null })) }
  }, [])
  if (!auth.checked) return null
  if (auth.enabled && !auth.user) return <Login onSignedIn={(u) => setAuth({ checked: true, enabled: true, user: u })} />
  return <Shell user={auth.user} signOut={auth.enabled ? signOut : undefined} />
}

function Shell({ user, signOut }: { user: AuthUser | null; signOut?: () => void }) {
  const [route, setRoute] = useState<Route>(routeFromHash)
  useEffect(() => {
    const on = () => setRoute(routeFromHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const go = useCallback((r: Route) => setRoute(r), [])
  const still = useReducedMotion()
  useEffect(() => { window.scrollTo(0, 0) }, [route])

  const [forbidden, setForbidden] = useState<string | null>(null)
  useEffect(() => {
    const on = (e: Event) => setForbidden((e as CustomEvent<string>).detail)
    addEventListener('precedent:forbidden', on)
    return () => removeEventListener('precedent:forbidden', on)
  }, [])
  useEffect(() => { setForbidden(null) }, [route])

  const vendors = useApi<Vendor[]>('/vendors')
  const health = useApi<Health>('/health')
  // Refresh status (spend, ledger counts) every 5 s and on every screen change; the health endpoint never calls the LLM.
  useEffect(() => {
    const t = setInterval(health.reload, 5000)
    return () => clearInterval(t)
  }, [health.reload])
  useEffect(() => { health.reload() }, [route, health.reload])

  const ctx = useMemo(() => {
    const list = vendors.data ?? []
    const byId = new Map(list.map((v) => [v.id, v.name]))
    return {
      vendors: list, vendorName: (id: string | null | undefined) => (id ? byId.get(id) ?? id : 'All vendors'), health: health.data, refreshHealth: health.reload, refreshVendors: vendors.reload, user, signOut,
      role: user?.role, canAct: !user || user.role !== 'viewer', isAdmin: user?.role === 'admin',
    }
  }, [vendors.data, vendors.reload, health.data, health.reload, user, signOut])

  return (
    <AppCtx.Provider value={ctx}>
      <Layout route={route} go={go}>
        {forbidden && <ErrorBanner error={forbidden} onRetry={() => setForbidden(null)} />}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={route} initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={still ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}>
            {route === 'home' && <Home go={go} />}
            {route === 'brief' && <BriefPage />}
            {route === 'vendor' && <VendorMemory />}
            {route === 'explorer' && <Explorer />}
            {route === 'chat' && <Chat />}
            {route === 'curve' && <Curve />}
            {route === 'activity' && <Activity />}
            {route === 'users' && <Users />}
          </motion.div>
        </AnimatePresence>
      </Layout>
    </AppCtx.Provider>
  )
}
