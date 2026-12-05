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

/** Read and clear a one-shot query parameter set by openVendor/openDeal. */
export function takeParam(key: string): string | null {
  const q = new URLSearchParams(location.search)
  const v = q.get(key)
  return v
}
