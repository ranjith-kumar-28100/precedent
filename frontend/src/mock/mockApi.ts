// Mock backend for ?mock=1. Builds answers from the same public data files the server uses,
// plus a snapshot of real Hindsight reads, so mock screens show real vendor history.
import { EVAL, HISTORY, UPCOMING, VENDORS } from './data'
import { MEMORY } from './memory'
import { ApiError } from '../lib/api'
import { tacticLabel } from '../lib/format'
import type { BriefResp, Citation, Episode, Ledger, LedgerOp, NewVendor, Overview, RecallHit, RecallResp, Suggestions, Upcoming, Vendor } from '../lib/types'

const sleep = (t: number) => new Promise((r) => setTimeout(r, t))
const H = HISTORY as Episode[]
const vendorName = (id: string) => VENDORS.find((v) => v.id === id)?.name ?? id
const episodesOf = (vid: string) => H.filter((e) => e.vendor_id === vid).sort((a, b) => a.date.localeCompare(b.date))

// Vendors added in this session via POST /vendors: what we already knew about them (their first memory).
const PROFILE: Record<string, { notes: string; date: string }> = {}
const CREATED = new Set<string>()
const today = () => new Date().toISOString().slice(0, 10)

function fail(status: number, detail: string): never {
  throw new ApiError(`${status} on /vendors: ${detail}`, status, detail)
}

function addVendor(body: Partial<NewVendor> | undefined): Vendor {
  const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '')
  const name = str(body?.name), category = str(body?.category), contact = str(body?.contact) || 'unknown', notes = str(body?.notes)
  const price = body?.list_price_usd_annual
  if (name.length < 2 || name.length > 80) fail(422, 'name: must be 2 to 80 characters')
  if (category.length < 2 || category.length > 60) fail(422, 'category: must be 2 to 60 characters')
  if (typeof price !== 'number' || !Number.isInteger(price) || price <= 0) fail(422, 'list_price_usd_annual: must be a whole number above 0')
  if (notes.length > 1000) fail(422, 'notes: at most 1000 characters')
  if (VENDORS.some((v) => v.name.trim().toLowerCase() === name.toLowerCase())) fail(409, 'vendor already exists')
  const n = Math.max(0, ...VENDORS.map((v) => (/^v\d+$/.test(v.id) ? +v.id.slice(1) : 0))) + 1
  const v: Vendor = { id: `v${String(n).padStart(2, '0')}`, name, category, contact, list_price_usd_annual: price, episodes: 0 }
  VENDORS.push(v)
  CREATED.add(v.id)
  if (notes) PROFILE[v.id] = { notes, date: today() }
  log('retain', v.id, 2600, notes ? `Vendor profile · ${name}` : `Vendor created · ${name} (no notes)`, true)
  return v
}

/** Memory ON for a vendor with no negotiations: only the profile notes (if any) to go on. */
function briefColdStart(vid: string): BriefResp {
  const off = briefOff(vid)
  const p = PROFILE[vid]
  const citations: Citation[] = p ? [{ id: 'm1', kind: 'fact', date: p.date, text: p.notes }] : []
  return {
    ...off, use_memory: true, latency_ms: 7400, citations,
    brief: {
      ...off.brief,
      summary: p
        ? `Hindsight has one memory of ${vendorName(vid)} and no negotiations yet [m1]. Treat every tactic as an experiment, then log the outcome so the next brief has evidence.`
        : `Hindsight has no memories of ${vendorName(vid)} yet: this is a cold start. Treat every tactic as an experiment, then log the outcome so the next brief has evidence.`,
      vendor_profile: p ? `What we knew before the first negotiation [m1].` : 'Unknown: no recorded negotiations.',
    },
    trace: [
      { step: 1, tool: 'tactic_scoreboard', args: {}, result: '0 episodes' },
      { step: 2, tool: 'recall_memory', args: { query: 'who approves discounts and how far they go' }, result: p ? '1 memory: m1' : '0 memories' },
      { step: 3, tool: 'get_playbook', args: {}, result: 'playbook empty' },
      { step: 4, tool: 'submit_brief', args: {}, result: 'brief submitted' },
    ],
  }
}

function profileHits(id: string): RecallHit[] {
  const p = PROFILE[id]
  return p ? [{
    id: `${id}-profile`, text: p.notes, type: 'world', date: p.date, vendor_id: id, tactic: null, outcome: null, entities: [], score: 0.5,
    channels: { semantic: 1, bm25: 1, graph: null, temporal: null }, rerank_rank: 1, rrf_rank: 1,
  }] : []
}

function stats(vid: string) {
  const by: Record<string, { tries: number; won: number; lost: number; best: number }> = {}
  for (const e of episodesOf(vid)) {
    const r = (by[e.tactic_used] ??= { tries: 0, won: 0, lost: 0, best: 0 })
    r.tries++
    if (e.outcome === 'won') r.won++
    if (e.outcome === 'lost') r.lost++
    r.best = Math.max(r.best, e.final_discount)
  }
  return by
}

const OPS: LedgerOp[] = []
function log(op: string, vendor_id: string | null, ms: number, detail: string, ok = true, error: string | null = null) {
  OPS.unshift({ t: new Date().toISOString(), op, vendor_id, ms, ok, detail, error })
}
;(function seedLedger() {
  const now = Date.now()
  const seed: [string, string | null, number, string, boolean, string | null][] = [
    ['retain', 'v01', 4120, 'Episode 2026-09-09 · competing_quote · won', true, null],
    ['get_mental_model', 'v01', 38, 'playbook-v01', true, null],
    ['recall', 'v05', 312, 'tags=vendor:v05 · 12 results · budget mid', true, null],
    ['recall', 'v05', 1840, 'tactic scoreboard · 5 episodes · budget high', true, null],
    ['reflect', 'v05', 6120, 'Who really approves discounts above 4%?', true, null],
    ['mental_model_history', 'v04', 44, 'playbook-v04 · 3 versions', true, null],
    ['recall', null, 401, 'bank-wide · "which tactic backfired" · 10 results', true, null],
    ['retain', 'v08', 9020, 'Episode 2026-10-02 · payment_terms', false, 'HTTP 429 from LLM provider, retried 6x'],
    ['recall', 'v03', 288, 'tags=vendor:v03 · 12 results · budget mid', true, null],
  ]
  seed.forEach(([op, v, ms, d, ok, err], i) =>
    OPS.push({ t: new Date(now - (i + 1) * 97_000).toISOString(), op, vendor_id: v, ms, ok, detail: d, error: err }))
})()

function counts(): Ledger['counts'] {
  const c = { recall: 0, retain: 0, reflect: 0, mental_model: 0, other: 0 }
  for (const o of OPS) {
    if (o.op === 'recall' || o.op === 'retain' || o.op === 'reflect') c[o.op]++
    else if (o.op.includes('mental_model')) c.mental_model++
    else c.other++
  }
  return c
}

function citationsFor(vid: string): Citation[] {
  const snap = MEMORY[vid]
  const out: Citation[] = []
  if (snap) {
    for (const r of (snap.recall.results as RecallHit[]).slice(0, 6))
      out.push({ id: '', kind: r.type === 'observation' ? 'observation' : 'fact', date: r.date, text: r.text.split(' | When:')[0] })
  } else {
    for (const e of episodesOf(vid).slice(-5))
      out.push({ id: '', kind: 'fact', date: e.date, text: e.notes })
  }
  out.push({ id: '', kind: 'mental_model', date: null, text: `${vendorName(vid)} negotiation playbook (Hindsight mental model)` })
  return out.map((c, i) => ({ ...c, id: `m${i + 1}` }))
}

// ---- verify before you trust (mirrors app/agent.py verification_net) ----
const VERIFIED = new Set<string>()
const STALE_DAYS = 90
function withChecks(r: BriefResp, useMemory: boolean): BriefResp {
  const vid = r.vendor_id, name = vendorName(vid)
  const ask = `Who at ${name} approves a discount of this size today?`
  const dm = r.brief.decision_maker.replace(/\s*\[m\d+\]/g, '').trim()
  const newest = episodesOf(vid).filter((e) => e.decision_maker_seen).map((e) => e.date).pop() ?? null
  const age = newest ? (Date.now() - new Date(newest).getTime()) / 864e5 : Infinity
  let reason: string | null = null
  if (!useMemory || !newest) reason = 'No cited memory supports who decides.'
  else if (age > STALE_DAYS && !VERIFIED.has(vid)) reason = `Newest evidence is from ${newest}, more than ${STALE_DAYS} days ago; people and policies change.`
  const needs_verification = reason ? [{ claim: `Decision maker: ${dm}`, reason, last_evidence_date: useMemory ? newest : null, ask }] : []
  return { ...r, brief: { ...r.brief, needs_verification } }
}

function briefOn(vid: string): BriefResp {
  const st = stats(vid)
  const ranked = Object.entries(st).sort((a, b) => b[1].won - a[1].won || b[1].best - a[1].best)
  const best = ranked[0]
  const worst = Object.entries(st).sort((a, b) => b[1].lost - a[1].lost)[0]
  const eps = episodesOf(vid)
  const approvers = [...new Set(eps.map((e) => e.decision_maker_seen).filter(Boolean))]
  const bestPct = best ? best[1].best * 100 : 10
  const cites = citationsFor(vid)
  return {
    vendor_id: vid, use_memory: true, latency_ms: 14200, citations: cites,
    brief: {
      summary: `${vendorName(vid)} has moved for ${tacticLabel(best?.[0]).toLowerCase()} (${best?.[1].won} of ${best?.[1].tries} won, best ${bestPct.toFixed(0)}% off) [m1][m2]. ${worst && worst[1].lost ? `${tacticLabel(worst[0])} has backfired ${worst[1].lost}× [m3].` : ''} Lead with the proven tactic and ask above the best result we have achieved.`,
      vendor_profile: `Day-to-day contact concedes small amounts; larger discounts go to ${approvers[approvers.length - 1] ?? 'a senior approver'} [m4]. The playbook is consolidated from ${eps.length} recorded negotiations [m${cites.length}].`,
      decision_maker: approvers.length > 1 ? `${approvers[0]} day to day; ${approvers[approvers.length - 1]} signs larger discounts` : approvers[0] ?? 'Unknown',
      recommended_opening_ask_pct: Math.round(Math.min(30, bestPct * 1.1 + 1)),
      tactics: ranked.slice(0, 3).map(([t, r], i) => ({
        tactic: t, confidence: Math.max(0.2, Math.min(0.95, 0.3 + 0.65 * (r.won / r.tries) - 0.1 * r.lost)),
        why: r.won ? `Won ${r.won} of ${r.tries} tries, best ${(r.best * 100).toFixed(0)}% off [m${i + 1}].` : `Tried ${r.tries}×, never won (best ${(r.best * 100).toFixed(0)}% off); secondary lever only [m${i + 2}].`,
      })),
      watch_outs: [
        worst && worst[1].lost ? `Do not lead with ${tacticLabel(worst[0]).toLowerCase()}: lost ${worst[1].lost} of ${worst[1].tries} [m3].` : 'Evidence on failures is thin.',
        'Never ask below the best discount already achieved with this vendor.',
      ],
    },
    trace: [
      { step: 1, tool: 'tactic_scoreboard', args: {}, result: `${eps.length} episodes across ${Object.keys(st).length} tactics` },
      { step: 2, tool: 'recall_memory', args: { query: 'who approves discounts and how far they go' }, result: '6 memories: m1..m6' },
      { step: 3, tool: 'get_playbook', args: {}, result: 'playbook loaded (mental model)' },
      { step: 4, tool: 'market_benchmarks', args: {}, result: 'Estonian register benchmarks for category' },
      { step: 5, tool: 'submit_brief', args: {}, result: 'brief submitted' },
    ],
  }
}

function briefOff(vid: string): BriefResp {
  return {
    vendor_id: vid, use_memory: false, latency_ms: 6100, citations: [],
    brief: {
      summary: 'No history with this vendor is available, so every tactic below is an experiment. Open at 18% off list and adjust from the first counter.',
      vendor_profile: 'Unknown: no recorded negotiations.', decision_maker: 'Unknown (assume the account contact)',
      recommended_opening_ask_pct: 18,
      tactics: [
        { tactic: 'competing_quote', why: 'A common lever in most categories; untested with this vendor.', confidence: 0.5 },
        { tactic: 'multi_year', why: 'Term length often trades for price; untested here.', confidence: 0.45 },
        { tactic: 'volume_commit', why: 'Volume tiers sometimes unlock discounts; untested here.', confidence: 0.4 },
      ],
      watch_outs: ['No evidence: confirm who approves discounts early.', 'Benchmark the price against the market data before the call.'],
    },
    trace: [
      { step: 1, tool: 'market_benchmarks', args: {}, result: 'Estonian register benchmarks for category' },
      { step: 2, tool: 'submit_brief', args: {}, result: 'brief submitted' },
    ],
  }
}

function recall(body: { query: string; vendor_id: string | null; as_of: string | null; limit?: number }): RecallResp {
  const ids = body.vendor_id ? [body.vendor_id] : [...Object.keys(MEMORY), ...Object.keys(PROFILE)]
  let results: RecallHit[] = []
  for (const id of ids) {
    const snap = MEMORY[id]
    results.push(...profileHits(id))
    if (snap) results.push(...(snap.recall.results as RecallHit[]))
    else
      results.push(...episodesOf(id).map((e, i) => ({
        id: `${id}-${i}`, text: e.notes, type: 'world', date: e.date, vendor_id: id, tactic: e.tactic_used, outcome: e.outcome,
        entities: [], score: 0.6 - i * 0.03, channels: { semantic: i + 1, bm25: i % 2 ? i + 2 : null, graph: null, temporal: null },
        rerank_rank: i + 1, rrf_rank: i + 1,
      })))
  }
  if (body.as_of) results = results.filter((r) => !r.date || r.date <= body.as_of!)
  results = results.sort((a, b) => b.score - a.score).slice(0, body.limit ?? 20)
  const ents: Record<string, number> = {}
  results.forEach((r) => r.entities.forEach((e) => (ents[e] = (ents[e] ?? 0) + 1)))
  return {
    results, entities: Object.entries(ents).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
    summary: { visited: results.length * 3 + 2, entry_points: Math.min(10, results.length), ms: 286, returned: results.length, temporal_constraint: body.as_of },
  }
}

function chat(body: { messages: { role: string; content: string }[]; vendor_id: string | null; use_memory: boolean }) {
  const q = body.messages[body.messages.length - 1].content.toLowerCase()
  if (!body.use_memory)
    return {
      latency_ms: 2100, use_memory: false, citations: [], trace: [{ step: 1, tool: 'list_vendors', args: {}, result: `${VENDORS.length} vendors` }],
      answer: 'Memory is off, so I can’t see any of our past negotiations and won’t guess about specific vendors.\n\nIn general, the tactics that backfire most often are **escalating over the contact’s head** (it damages the working relationship) and **quarter-end pressure** when the vendor’s quarter is already booked. Turn memory on for an answer based on our own history.',
    }
  const lost: Record<string, Set<string>> = {}
  H.filter((e) => e.outcome === 'lost').forEach((e) => (lost[e.tactic_used] ??= new Set()).add(e.vendor_id!))
  const [t, vs] = Object.entries(lost).sort((a, b) => b[1].size - a[1].size)[0]
  const names = [...vs].map(vendorName)
  const cites: Citation[] = [...vs].slice(0, 4).map((vid, i) => {
    const e = episodesOf(vid).find((x) => x.outcome === 'lost' && x.tactic_used === t)!
    return { id: `m${i + 1}`, kind: 'fact', date: e.date, vendor: vid, text: e.notes }
  })
  const answer = q.includes('backfire') || q.includes('fail')
    ? `**${tacticLabel(t)}** has backfired most often: ${vs.size} losses across ${names.length} vendors.\n\n${names.map((n, i) => `- ${n}${i < cites.length ? ` [m${i + 1}]` : ''}`).join('\n')}\n\nThis count comes from the structured outcome metadata on every retained negotiation, not from a model estimate.`
    : `Across our history, **competing quotes** are the most reliable lever when the vendor has real alternatives [m1]. Where a tactic failed, the notes usually show the approver was not in the room [m2].`
  return {
    latency_ms: 5400, use_memory: true, citations: cites,
    trace: [
      { step: 1, tool: 'cross_vendor_stats', args: { metric: 'lost_by_tactic' }, result: `${t}: ${vs.size} losses` },
      { step: 2, tool: 'search_each_vendor', args: { query: q.slice(0, 60) }, result: `${cites.length} memories` },
    ],
    answer,
  }
}

// Mirrors app/suggestions.py: questions built from the vendor's history; vendors added this session get
// "mini model" questions from their profile (no real call in mock mode).
const CROSS_VENDOR = [
  'Which tactic has backfired most often, and with whom?',
  'Which vendors changed owner or contact recently?',
  'What works best with Kestrel Alloys?',
  'Summarise every vendor where a competing quote beat 15%',
]
const TACTIC_WORDS: Record<string, string> = {
  competing_quote: 'a competing quote', escalate_to_exec: 'escalating to their execs', quarter_end_timing: 'quarter-end timing',
  multi_year: 'a multi-year commit', volume_commit: 'a volume commit', payment_terms: 'payment terms', bundle: 'bundling',
}
const genericQs = (v: Vendor) => [
  `What do we know about ${v.name} so far?`, `Who should we expect to negotiate with at ${v.name}?`,
  `Which tactics work best with other ${v.category} vendors?`, `What opening ask makes sense for ${v.name}?`,
]

function suggestions(vid: string | null): Suggestions {
  if (!vid) return { vendor_id: null, questions: CROSS_VENDOR, source: 'default' }
  const v = VENDORS.find((x) => x.id === vid)
  if (!v) throw new ApiError('404 on /chat/suggestions: unknown vendor', 404, 'unknown vendor')
  const eps = episodesOf(vid), name = v.name
  if (!eps.length) return { vendor_id: vid, source: 'llm', questions: [
    `What discount does ${name} typically give on a first ${v.category} deal?`,
    `Who at ${name} can approve a discount beyond the list price?`,
    `How do other ${v.category} vendors respond to a competing quote, and would ${name}?`,
    `What should we find out from ${v.contact !== 'unknown' ? v.contact.split(',')[0] : name} before opening?`,
  ] }
  const qs: string[] = []
  if (eps.some((e) => (e.outcome === 'won' || e.outcome === 'partial') && e.final_discount > 0)) qs.push(`Which tactic has worked best with ${name}, and at what discount?`)
  const losses: Record<string, [number, number]> = {}
  eps.forEach((e, i) => { if (e.outcome === 'lost') losses[e.tactic_used] = [(losses[e.tactic_used]?.[0] ?? 0) + 1, i] })
  const worst = Object.keys(losses).sort((a, b) => losses[b][0] - losses[a][0] || losses[b][1] - losses[a][1])[0]
  if (worst) qs.push(`Why did ${TACTIC_WORDS[worst] ?? worst.replace(/_/g, ' ')} backfire with ${name}?`)
  if (eps.some((e) => e.decision_maker_seen || /sign-?off|signs|approv|director|decision/i.test(e.notes))) qs.push(`Who actually approves discounts at ${name} today?`)
  const up = (UPCOMING as Upcoming[]).find((u) => u.vendor_id === vid)
  if (up) qs.push(`How should we approach '${up.objective.replace(/\.$/, '')}' with ${name}?`)
  if (eps.length >= 2) qs.push(`What has changed at ${name} since ${eps[0].date.slice(0, 4)}?`)
  for (const q of genericQs(v)) if (qs.length < 4 && !qs.includes(q)) qs.push(q)
  return { vendor_id: vid, questions: qs.slice(0, 4), source: 'history' }
}

// Mirrors GET /api/overview in app/main.py: Home page summary computed from the episode log.
function overview(): Overview {
  const count = (xs: Episode[], o: string) => xs.filter((e) => e.outcome === o).length
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4
  const disc = H.map((e) => e.final_discount).sort((a, b) => a - b)
  const mid = disc.length ? (disc.length % 2 ? disc[(disc.length - 1) / 2] : (disc[disc.length / 2 - 1] + disc[disc.length / 2]) / 2) : 0
  const wins = count(H, 'won')
  const picks = (eps: Episode[]) => {
    const by: Record<string, { wins: number; lost: number; bestWin: number }> = {}
    for (const e of eps) {
      const r = (by[e.tactic_used] ??= { wins: 0, lost: 0, bestWin: 0 })
      if (e.outcome === 'won') { r.wins++; r.bestWin = Math.max(r.bestWin, e.final_discount) } else if (e.outcome === 'lost') r.lost++
    }
    const ts = Object.keys(by)
    const best = ts.filter((t) => by[t].wins).sort((a, b) => by[b].wins - by[a].wins || by[b].bestWin - by[a].bestWin || a.localeCompare(b))[0] ?? null
    const avoid = ts.filter((t) => by[t].lost && !by[t].wins).sort((a, b) => by[b].lost - by[a].lost || a.localeCompare(b))[0] ?? null
    return { best, avoid }
  }
  const vendors = VENDORS.map((v) => {
    const mine = episodesOf(v.id), w = count(mine, 'won'), { best, avoid } = picks(mine)
    return { id: v.id, name: v.name, category: v.category, episodes: mine.length, wins: w, win_rate: mine.length ? r4(w / mine.length) : 0,
      best_discount: Math.max(0, ...mine.map((e) => e.final_discount)), last_date: mine[mine.length - 1]?.date ?? null,
      best_tactic: best, avoid_tactic: avoid, list_price_usd_annual: v.list_price_usd_annual }
  })
  const cells = new Map<string, Overview['grid'][number]>()
  for (const e of H) {
    const k = `${e.vendor_id}|${e.tactic_used}`
    const c = cells.get(k) ?? { vendor_id: e.vendor_id!, tactic: e.tactic_used, tries: 0, wins: 0, lost: 0, best: 0 }
    c.tries++; if (e.outcome === 'won') c.wins++; if (e.outcome === 'lost') c.lost++
    c.best = Math.max(c.best, e.final_discount)
    cells.set(k, c)
  }
  const byMonth: Record<string, Episode[]> = {}
  for (const e of H) (byMonth[e.date.slice(0, 7)] ??= []).push(e)
  const months = Object.keys(byMonth).sort().map((m) => {
    const xs = byMonth[m]
    return { month: m, won: count(xs, 'won'), partial: count(xs, 'partial'), lost: count(xs, 'lost'), avg_discount: r4(xs.reduce((a, e) => a + e.final_discount, 0) / xs.length) }
  })
  const have = new Set((UPCOMING as Upcoming[]).map((u) => u.vendor_id))
  const firsts = [...CREATED].filter((id) => !have.has(id)).map((id) => ({ vendor_id: id, objective: `First negotiation with ${vendorName(id)}: open at 18% off list`,
    deadline: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) }))
  const due = [...(UPCOMING as Upcoming[]), ...firsts].map((u) => ({ vendor_id: u.vendor_id, name: vendorName(u.vendor_id), objective: u.objective, deadline: u.deadline }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
  return {
    totals: { episodes: H.length, vendors: VENDORS.length, wins, partial: count(H, 'partial'), lost: count(H, 'lost'),
      win_rate: H.length ? r4(wins / H.length) : 0, median_discount: r4(mid), best_discount: disc[disc.length - 1] ?? 0 },
    vendors, tactics: [...new Set(H.map((e) => e.tactic_used))].sort(), grid: [...cells.values()], months, due,
  }
}

export async function mockApi(path: string, body?: any): Promise<unknown> {
  await sleep(200 + Math.random() * 250)
  const vid = path.split('/')[2]
  switch (true) {
    case path === '/auth/me': return { auth_enabled: false, user: null }
    case path === '/health':
      return { hindsight: true, llm: 'gpt-4o-mini (mock)', llm_calls: 0, agent_spend_usd: 0, agent_budget_usd: 3, bank_id: 'precedent-procurement', ledger_counts: counts(),
        bank_stats: { documents: 61 + counts().retain, memories: 344, observations: 157, reflect: 45 + counts().reflect } }
    case path === '/vendors': return body === undefined ? VENDORS.map((v) => ({ ...v })) : addVendor(body)
    case path === '/upcoming': return UPCOMING
    case path === '/overview': return overview()
    case path === '/eval/cached': return { ...EVAL, status: 'done' }
    case path.startsWith('/eval/estimate'): return evalEstimate(path)
    case path === '/eval/run': return evalStart(body)
    case /^\/eval\/[^/]+\/cancel$/.test(path): { const j = MOCK_JOBS.get(path.split('/')[2]); if (j) j.cancel = true; return { ok: true } }
    case /^\/eval\/[^/]+$/.test(path): return evalJob(path.split('/')[2])
    case path.startsWith('/ledger'): return { counts: counts(), ops: OPS.slice(0, 100) }
    case path === '/brief':
      await sleep(body.use_memory ? 1400 : 800)
      log('recall', body.vendor_id, 1840, `tactic scoreboard · tags=vendor:${body.vendor_id}`, true)
      if (!body.use_memory) return withChecks(briefOff(body.vendor_id), false)
      return withChecks(MEMORY[body.vendor_id] || episodesOf(body.vendor_id).length ? briefOn(body.vendor_id) : briefColdStart(body.vendor_id), true)
    case path === '/verify/draft': {
      await sleep(900)
      const v = VENDORS.find((x) => x.id === body.vendor_id)
      const first = (v?.contact ?? '').split(/[ ,]/)[0] || 'there'
      const lines = (body.items as { claim: string; ask: string }[]).map((i) => `- ${i.ask || i.claim}`).join('\n')
      return { to: v?.contact ?? 'unknown', subject: `Quick confirmation before our next discussion`,
        body: `Hi ${first},\n\nAhead of our upcoming negotiation, could you confirm the following so our records are current?\n${lines}\n\nThank you,\n[Your name]` }
    }
    case path === '/verify/confirm':
      await sleep(700)
      VERIFIED.add(body.vendor_id)
      log('retain', body.vendor_id, 2100, `verified fact · tags=vendor:${body.vendor_id},category:verified`, true)
      return { retained: true }
    case path.startsWith('/chat/suggestions'):
      return suggestions(new URLSearchParams(path.split('?')[1] ?? '').get('vendor_id'))
    case path === '/chat':
      await sleep(1200)
      if (body.use_memory) log('recall', body.vendor_id, 401, 'bank-wide chat search', true)
      return chat(body)
    case path === '/outcome':
      log('retain', body.vendor_id, 3900, `Episode · ${body.tactic_used} · ${body.outcome}`, true)
      // Vendors added this session accumulate history, so the cold start -> evidence loop can be shown in mock mode.
      if (CREATED.has(body.vendor_id)) {
        H.push({ vendor_id: body.vendor_id, date: today(), tactic_used: body.tactic_used, ask_discount: body.ask_discount,
          final_discount: body.final_discount, outcome: body.outcome, notes: body.notes })
        const v = VENDORS.find((x) => x.id === body.vendor_id)
        if (v) v.episodes++
      }
      return { retained: true }
    case path === '/memory/recall':
      log('recall', body.vendor_id, 286, `"${String(body.query).slice(0, 40)}"${body.as_of ? ` · as of ${body.as_of}` : ''}`, true)
      return recall(body)
    case path.endsWith('/playbook/history'): {
      const snap = MEMORY[vid]
      log('mental_model_history', vid, 44, `playbook-${vid}`, true)
      return snap?.history ?? { vendor_id: vid, current: { content: null, refreshed_at: null }, versions: [] }
    }
    case path.startsWith('/memory/'): {
      const snap = MEMORY[vid]
      const eps = episodesOf(vid)
      if (CREATED.has(vid) || (!snap && !eps.length))
        return { facts: (PROFILE[vid] ? 1 : 0) + eps.length * 3, episodes: eps, observations: [], mental_model: null }
      return snap ? { ...snap.memory, episodes: eps } : {
        facts: eps.length * 3, episodes: eps, observations: [],
        mental_model: `## ${vendorName(vid)}\n\nPlaybook snapshot not included in mock mode for this vendor. Episodes below are the recorded history.`,
      }
    }
  }
  throw new Error('mock: unknown endpoint ' + path)
}


// ---- fresh learning-curve run (mock): same estimate maths as the server, and a job that replays the cached curve ----
type MockJob = { started: number; total: number; episodes: number; vendors: number; cancel?: boolean; cancelledAt?: number }
const MOCK_JOBS = new Map<string, MockJob>()
function evalEstimate(path: string) {
  const q = new URLSearchParams(path.split('?')[1] ?? '')
  const episodes = Math.max(1, Math.min(20, +(q.get('episodes') ?? 10))), vendors = Math.max(1, Math.min(3, +(q.get('vendors') ?? 3)))
  const steps = episodes * vendors
  const agentIn = steps * 26500, agentOut = steps * 2200
  const agent = (agentIn * 0.15 + agentOut * 0.6) / 1e6, hs = steps * (17000 * 0.4 + 2500 * 1.6) / 1e6, total = agent + hs
  const running = [...MOCK_JOBS.entries()].find(([, j]) => evalJob('', j).status === 'running')?.[0] ?? null
  return { enabled: true, episodes, vendors, steps, briefs: steps * 2, agent_calls: steps * 9, retains: steps,
    agent: { model: 'gpt-4o-mini (mock)', usd: +agent.toFixed(4), price_in: 0.15, price_out: 0.6, tokens_in: agentIn, tokens_out: agentOut, basis: 'typical' },
    hindsight: { model: 'gpt-4.1-mini', usd: +hs.toFixed(4), price_in: 0.4, price_out: 1.6 },
    total_usd: +total.toFixed(2), low_usd: +(total * 0.6).toFixed(2), high_usd: +(total * 1.8).toFixed(2),
    minutes: Math.round(steps * 27 / 60), budget_left_usd: 3, fits_budget: true, replaces: '2026-11-06T16:31:00', running }
}
function evalStart(body: any) {
  const id = Math.random().toString(16).slice(2, 10)
  const episodes = body?.episodes ?? 10, vendors = body?.vendors ?? 3
  MOCK_JOBS.set(id, { started: Date.now(), total: episodes * vendors, episodes, vendors })
  return { job_id: id }
}
function evalJob(id: string, j = MOCK_JOBS.get(id)) {
  if (!j) throw new Error('unknown job')
  const perStep = 600 // a whole mock run takes total × 0.6 s
  if (j.cancel && !j.cancelledAt) j.cancelledAt = Date.now()
  const end = j.cancelledAt ?? Date.now()
  const done = Math.min(j.total, Math.floor((end - j.started) / perStep))
  const rounds = Math.floor(done / j.vendors)
  const status = j.cancelledAt ? 'cancelled' : done >= j.total ? 'done' : 'running'
  const series = { memory: EVAL.series.memory.slice(0, Math.min(rounds, j.episodes)), baseline: EVAL.series.baseline.slice(0, Math.min(rounds, j.episodes)) }
  return { status, progress: done / j.total, done, total: j.total, spend_usd: +(done * 0.0058).toFixed(4), started_at: j.started / 1000, series, cancelling: false }
}
