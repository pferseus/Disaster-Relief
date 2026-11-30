# CS 213 — SA 3: Automated Test Execution Report

**System:** Disaster Relief Goods Allocation & Dispatch System (Relief Goods Only)  
**Executed At:** 2026-11-28T10:02:41.963Z  
**Database Engine:** PostgreSQL (`disaster_relief` — raw parameterized SQL via `pg`, no ORMs)  
**Summary:** **11 / 11 PASSED** (0 FAILED)  

> *Scope Note: Test Case TC-11 and Requirement ADV-01 (Data Mart / ETL) are formally excluded per Course Scope Adjustments.*

---

## Verification Matrix Results (TC-01 through TC-10 & TC-12)

| Test ID | Req ID | Priority | Scenario | Actual Result | DB State Verification | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **TC-01** | FR-01 | Core | Create relief item (`FFP-001`), update its item name/description, and retrieve it. | POST returned 201 (good_id=9); PUT returned 200; GET confirmed updated name. | relief_goods row: good_id=9, item_code='FFP-001', item_name='Emergency Family Food Pack (Updated Description)', status='ACTIVE' | **PASS** |
| **TC-02** | FR-01 | Core | Attempt to insert a duplicate `item_code` (`FFP-001`). | Rejected with HTTP 409 Conflict (PG code 23505, constraint 'uq_relief_goods_item_code'). | COUNT(*) for item_code='FFP-001' = 1; original item_name preserved. | **PASS** |
| **TC-03** | SEC-01 | Core | Login with invalid credentials, login with inactive account, and access protected route after logout. | Bad password -> 401; inactive account -> 401; unauthenticated -> 401; post-logout token replay -> 401. | Server-managed session registry revoked JTI on /api/auth/logout; users.password_hash verified via bcrypt. | **PASS** |
| **TC-04** | SEC-02 | Core | Logistics Coordinator attempts to invoke Admin-only `POST /api/users` (and Admin attempts Coordinator-only `POST /api/dispatches/post`). | Coordinator POST /api/users, GET /api/reports/detailed, GET /api/audit-logs -> 403; Admin POST /api/dispatches/post -> 403. | users row count unchanged (4 -> 4); zero unauthorized mutations. | **PASS** |
| **TC-05** | TRX-01 | Core | Post dispatch requesting 7 units of `FFP-101` across `BATCH-FFP-A` (qty=5, +20d) and `BATCH-FFP-B` (qty=5, +45d), ignoring expired batches. | HTTP 201 — split 5 units from BATCH-FFP-A and 2 units from BATCH-FFP-B; Audit Log #10 created. | Waybill WB-TC05-FEFO (dispatch_id=8); BATCH-FFP-A: 5->0 (DEPLETED), BATCH-FFP-B: 5->3 (ACTIVE); expired batches untouched (15, 10). | **PASS** |
| **TC-06** | TRX-01 | Core | Post 7-unit `FFP-101` dispatch with `?simulate_error=true` to trigger synthetic failure right before `COMMIT`. | HTTP 500 with rolled_back=true — atomic ROLLBACK confirmed. | dispatches: 6->6, dispatch_items: 9->9, audit_logs: 8->8, BATCH-FFP-A=5, BATCH-FFP-B=5 | **PASS** |
| **TC-07** | TRX-02 | Enhancement | Execute two simultaneous `POST /api/dispatches/post` calls of 4 units each against `BATCH-RCE-CONC` (`qty_available = 5`). | Session 1 (coord1) committed (HTTP 201, 12ms); Session 2 (coord2) rejected (HTTP 400, 13ms). | BATCH-RCE-CONC qty_available: 5 -> 1 (zero negative balance / zero double allocation). | **PASS** |
| **TC-08** | RPT-01 | Core | Generate Detailed Dispatch Report for the 14-day interval (T1 to T2). | HTTP 200 — returned 3 POSTED waybills (WB-2026-0002, WB-2026-0003, WB-2026-0004), 185 total units. | Excluded WB-2026-0001 (-25d out of range), WB-2026-0005 (DRAFT), and WB-2026-0006 (CANCELLED). | **PASS** |
| **TC-09** | RPT-02 | Core | Query Summary Report for `CAN-101` (2 POSTED dispatches of 20 & 10 units + 1 DRAFT dispatch of 50 units). | HTTP 200 — CAN-101 total_units = 30 across dispatch_count = 2 (grand_total = 305). | Draft WB-2026-0005 holds 50 units (status=DRAFT) and was excluded from SQL SUM. | **PASS** |
| **TC-10** | RPT-03 | Core | Query Exception Report with stock threshold=50 (`WTR-101`), batch expiring in 7 days (`BATCH-WTR-001`), and under-quota municipalities. | HTTP 200 — flagged 3 low-stock goods (WTR-101: 35<=50, BLK-101: 25<=25), 2 expiring batches (BATCH-WTR-001: 7d, BATCH-HYG-001: 10d), and 2 under-quota active municipalities (MUN-002, MUN-004). | Inactive municipality MUN-005 (is_active=FALSE) and inactive good MAT-101 properly excluded per BR-07. | **PASS** |
| **TC-12** | SEC-03 | Enhancement | After Coordinator posts dispatch (TC-05), inspect `audit_logs` via `GET /api/audit-logs` as Administrator. | HTTP 200 — found log_id=#10, user_id=2 (coord1), action='POST_DISPATCH', target=dispatches#8. | audit_logs.created_at=2026-11-28T10:02:44.519Z; details="Posted waybill WB-TC05-FEFO to Guiuan (7 units across 2 batch allocation(s))" | **PASS** |

---

## Transaction, Rollback & Row-Locking Execution Evidence

### TC-06 Rollback State Log
```text
Request : POST /api/dispatches/post?simulate_error=true (FFP-101 x 7)
Response: HTTP 500 { rolled_back: true, error: "Simulated transaction failure prior to COMMIT (TC-06)." }
DB Proof: dispatches: 6->6, dispatch_items: 9->9, audit_logs: 8->8, BATCH-FFP-A=5, BATCH-FFP-B=5
```

### TC-05 FEFO Split Allocation Log
```text
Request : POST /api/dispatches/post (FFP-101 x 7 -> MUN-002)
Response: HTTP 201 COMMITTED (WB-TC05-FEFO)
Line 1  : BATCH-FFP-A  deducted=5  remaining=0  status=DEPLETED
Line 2  : BATCH-FFP-B  deducted=2  remaining=3  status=ACTIVE
Expired : BATCH-FFP-EXP=15 (untouched), BATCH-FFP-EXP2=10 (untouched)
```

### TC-07 Concurrent Row-Locking Log (`SELECT ... FOR UPDATE`)
```text
Initial : BATCH-RCE-CONC (RCE-101) qty_available = 5
Winner  : Session 1 (coord1) -> HTTP 201 COMMITTED (12ms, waybill=WB-TC07-S1)
Blocked : Session 2 (coord2) -> HTTP 400 REJECTED (13ms, "Insufficient available stock for RCE-101 (Fortified Rice Sack (25kg)): requested 4, available 1.")
Final DB: BATCH-RCE-CONC qty_available = 1, status = ACTIVE
```

---

## Post-Run Database Hygiene

After capturing all verification results above, `scripts/run_qa_tests.js` automatically re-executed `database/seed.sql` so the PostgreSQL `disaster_relief` database remains in a clean baseline state for live demonstration.
