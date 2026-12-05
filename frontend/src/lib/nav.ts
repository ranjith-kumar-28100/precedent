import type { Route } from '../components/Layout'

/** Sets one query parameter without reloading or touching the hash route. */
function setParam(key: string, value: string) {
  const q = new URLSearchParams(location.search)
  q.set(key, value)
  history.replaceState(null, '', `?${q.toString()}${location.hash}`)
}

/** Open Vendor memory on one vendor. VendorMemory reads `?vendor=` on mount and listens for `precedent:vendor`. */
export function openVendor(id: string, go: (r: Route) => void) {
  setParam('vendor', id)
  location.hash = 'vendor'
  go('vendor')
  dispatchEvent(new CustomEvent('precedent:vendor', { detail: id }))
}

/** Open the Brief page with one vendor's upcoming deal selected. Brief reads `?deal=` on mount and listens for `precedent:deal`. */
export function openDeal(vendorId: string, go: (r: Route) => void) {
  setParam('deal', vendorId)
  location.hash = 'brief'
  go('brief')
  dispatchEvent(new CustomEvent('precedent:deal', { detail: vendorId }))
}

// Remembers a just-taken value briefly: React (StrictMode, dev) runs state initializers twice, and the
// second call must see the same value even though the first one already removed it from the URL.
const taken = new Map<string, { v: string; at: number }>()

/** Read and clear a one-shot query parameter set by openVendor/openDeal, so it doesn't re-apply on the next visit. */
export function takeParam(key: string): string | null {
  const q = new URLSearchParams(location.search)
  const v = q.get(key)
  if (v === null) {
    const t = taken.get(key)
    return t && Date.now() - t.at < 1000 ? t.v : null
  }
  taken.set(key, { v, at: Date.now() })
  q.delete(key)
  const rest = q.toString()
  history.replaceState(null, '', `${rest ? `?${rest}` : location.pathname}${location.hash}`)
  return v
}
