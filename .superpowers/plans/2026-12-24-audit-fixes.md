# Audit Fix Plan (2026-12-24)

Source: repo audit (20 findings). Order = priority. Check off as completed.

## Phase 0 — Git
- [x] Commit previous session's work (eval-score fixes 4eb6373, features 1837569, llm_cache ea2293f) on main
- Note: docs/RESUME_PROJECT_DESCRIPTION.md + PromptBar.tsx left uncommitted (user's own edits); docker-compose.yml + docs/interview-knowledge-base.md left untracked (user's)

## Must fix
- [x] 1. Fix broken tests: test_api.py now passes (dependency override + ingest path)
- [x] 2. Auth bypass: /search,/search/async,/query/async deleted (no callers); /ingest/upload + IngestView token
- [x] 3. Auth on destructive endpoints: DELETE/PUT/PATCH /documents, /cache/clear, DELETE /errors
- [x] 4. /ingest path restricted to INGEST_BASE_DIR after resolve()
- [x] 5. JWT secret: fail fast when JWT_SECRET empty and DEBUG=false
- [x] 6. Event-loop blocking: run_in_threadpool on /query, /ingest, /ingest/upload
- [x] 7. delete_conversation now deletes Message nodes too
- [x] 8. Upload cap 20 MB via read(cap+1)
- [x] 16. (folded into 2) duplicate query endpoints deleted

## Should fix
- [x] 9. Feedback RAM-only → persist to Neo4j; stats read from Neo4j (routes.py:1555+)
- [x] 10. main.py __main__ block broken (loop="uvloop" crash, workers ignored) — delete block (main.py:174-189)
- [x] 11. Conversation ownership: single Cypher match instead of full list fetch (routes.py:220-247)
- [x] 12. create_user race: unique constraint on User.username + map violation to 400 (auth.py:124-136)
- [x] 13. /graph/query-result N+1 + full-graph stats per call (routes.py:813-836) — batch query + cache stats
- [x] 14. Alerting: non-blocking send + prune _alert_history (alerting.py:14-31, error_collector.py:176-193)
- [x] 15. Frontend chat persistence: wire useChatHistory to conversation API (api.ts:224-249 unused)
- [x] 16. Delete duplicate endpoints /search, /search/async, /query/async (routes.py:376-492) — after grep for callers
- [x] 17. Tests: auth flow (register/login/me, 401s), chat ownership + delete (new test file)

## Nice to have
- [x] 18. Remove unused npm deps: express, @google/genai, dotenv, @types/express
- [x] 19. Dead code: get_optional_user, in-function import uuid, hasattr guards (auth.py:103, routes.py:17,1564, main.py:146-147)
- [x] 20. docker-compose: bind 127.0.0.1, password from env

## Verification (each phase)
- py_compile all touched backend files (.venv-py314)
- selfchecks: auth, alerting, streaming + new tests
- pytest targeted tests
- frontend: npx tsc --noEmit

## Final
- [ ] Commit fixes in logical commits
- [ ] finishing-a-development-branch skill
