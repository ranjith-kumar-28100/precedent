# Graph Report - app  (2026-12-05)

## Corpus Check
- Corpus is ~11,369 words - fits in a single context window. You may not need a graph.

## Summary
- 283 nodes · 668 edges · 14 communities (13 shown, 1 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 30 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Auth & Sessions
- Hindsight Memory Layer
- LLM Client & Budget
- Cross-Vendor Chat Agent
- API App & Eval Runner
- Suggestions & Market Data
- Negotiation Agent Loop
- Auth & User Routes
- Read-Only GET Endpoints
- Config, DB & Lifespan
- Brief, Chat & Refresh Routes
- Vendor Verification Routes
- Vendor Registry
- Vendor Simulator

## God Nodes (most connected - your core abstractions)
1. `pool()` - 20 edges
2. `client()` - 20 edges
3. `Ctx` - 12 edges
4. `Run` - 11 edges
5. `vtag()` - 11 edges
6. `env()` - 10 edges
7. `chat_message()` - 10 edges
8. `auth_logout()` - 10 edges
9. `outcome()` - 10 edges
10. `_eval_loop()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `one()` --calls--> `tactic_scoreboard()`  [EXTRACTED]
  chat.py → memory.py
- `_eval_loop()` --calls--> `savings_pct()`  [EXTRACTED]
  main.py → sim.py
- `t_recall()` --calls--> `recall_vendor()`  [EXTRACTED]
  agent.py → memory.py
- `t_playbook()` --calls--> `playbook()`  [EXTRACTED]
  agent.py → memory.py
- `t_reflect()` --calls--> `reflect_vendor()`  [EXTRACTED]
  agent.py → memory.py

## Import Cycles
- None detected.

## Communities (14 total, 1 thin omitted)

### Community 0 - "Auth & Sessions"
Cohesion: 0.07
Nodes (39): authenticate(), bearer(), _claims(), _clear_fails(), cookie_secure(), create_user(), enabled(), _h() (+31 more)

### Community 1 - "Hindsight Memory Layer"
Cohesion: 0.09
Nodes (23): _eval_loop(), playbook_history(), client(), _detail(), directives(), ensure_bank(), ensure_directives(), ensure_playbook() (+15 more)

### Community 2 - "LLM Client & Budget"
Cohesion: 0.17
Nodes (11): make_brief(), chat(), BudgetExceeded, chat(), chat_json(), chat_message(), _endpoint(), _meter() (+3 more)

### Community 3 - "Cross-Vendor Chat Agent"
Cohesion: 0.18
Nodes (11): c_list(), c_playbook(), c_scoreboard(), c_search(), c_stats(), one(), c_sweep(), one() (+3 more)

### Community 4 - "API App & Eval Runner"
Cohesion: 0.15
Nodes (12): eval_run(), EvalReq, _load(), _load_custom(), _load_list(), _load_vendors(), outcome(), OutcomeReq (+4 more)

### Community 5 - "Suggestions & Market Data"
Cohesion: 0.17
Nodes (14): benchmarks(), t_market(), c_market(), _forget_suggestions(), _load_sugg_file(), _save_sugg_file(), _suggest(), _contact_person() (+6 more)

### Community 6 - "Negotiation Agent Loop"
Cohesion: 0.17
Nodes (8): _iso_day(), Run, t_playbook(), t_recall(), t_reflect(), t_scoreboard(), t_submit(), verification_net()

### Community 7 - "Auth & User Routes"
Cohesion: 0.17
Nodes (10): auth_login(), auth_logout(), ChatMsg, create_user_route(), CreateUserReq, LoginReq, LogoutReq, update_user_route() (+2 more)

### Community 8 - "Read-Only GET Endpoints"
Cohesion: 0.14
Nodes (12): eval_cached(), eval_status(), get_directives(), health(), index(), ledger(), legacy(), list_users_route() (+4 more)

### Community 9 - "Config, DB & Lifespan"
Cohesion: 0.15
Nodes (3): reset_pool(), run_migrations(), lifespan()

### Community 10 - "Brief, Chat & Refresh Routes"
Cohesion: 0.20
Nodes (8): auth_refresh(), brief(), BriefReq, chat_endpoint(), ChatReq, memory_recall(), RecallReq, RefreshReq

### Community 11 - "Vendor Verification Routes"
Cohesion: 0.20
Nodes (7): chat_suggestions(), memory_view(), vendor_or_404(), verify_confirm(), verify_draft(), VerifyConfirmReq, VerifyDraftReq

### Community 12 - "Vendor Registry"
Cohesion: 0.29
Nodes (6): add_vendor(), _add_vendor(), _next_id(), public(), VendorReq, vendors()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `auth_token()` connect `Auth & Sessions` to `Brief, Chat & Refresh Routes`, `API App & Eval Runner`, `Auth & User Routes`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `Auth & Sessions` be split into smaller, more focused modules?**
  _Cohesion score 0.06502816180235535 - nodes in this community are weakly interconnected._
- **Why does `client()` connect `Hindsight Memory Layer` to `Read-Only GET Endpoints`, `Cross-Vendor Chat Agent`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `Hindsight Memory Layer` be split into smaller, more focused modules?**
  _Cohesion score 0.0931174089068826 - nodes in this community are weakly interconnected._
- **Why does `guard()` connect `Auth & Sessions` to `API App & Eval Runner`, `Auth & User Routes`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Should `API App & Eval Runner` be split into smaller, more focused modules?**
  _Cohesion score 0.14761904761904762 - nodes in this community are weakly interconnected._
- **Should `Read-Only GET Endpoints` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._