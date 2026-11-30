# **CS 213 — SA 3: Database Application Project Final Plan**

*Domain: Disaster Relief Goods Allocation & Dispatch System (Relief Goods Only)*

# **1\. Project Overview, Exclusions & Technical Restrictions**

## **Executive Summary**

This project specifies the design, implementation, testing, and documentation of a 3-tier client/server web-based database application for the management and dispatch of physical disaster relief inventory. The system tracks perishable and non-perishable relief goods (e.g., Family Food Packs, bottled drinking water, canned goods, rice sacks, hygiene kits, emergency tarpaulins/blankets), enforces First-Expired-First-Out (FEFO) batch allocation within explicit database transactions, prevents concurrent over-allocation using pessimistic row-level locking, enforces server-side Role-Based Access Control (RBAC), maintains an append-only audit log, and generates real-time operational reports.

## **Domain Restriction (Relief Goods Only)**

The application domain is strictly restricted to physical disaster relief goods (food packs, bottled water, hygiene kits, temporary shelter supplies). Cold-chain pharmaceuticals, medical supply chain workflows, and temperature telemetry sensors are explicitly excluded from the functional scope.

## **Course Scope Adjustments (Per Class Announcement)**

* **Excluded — Advanced Database Design:** Requirements for Data Marts, star-schema summary tables, ETL pipelines, and multi-node distributed database setups are removed. Requirement ADV-01 and Test Case TC-11 are omitted from documentation, codebase, test execution plans, and live demonstrations.  
* **Diagramming Standard — Crow's Foot ERDs:** Submissions must include three distinct Entity-Relationship Diagrams using Crow's Foot notation (Conceptual, Logical, and Physical). The Physical ERD must utilize UML stereotypes (`<<table >>`) or a notation legend matching the SQL DDL script (`schema.sql`) exactly.

## **Strict Development & Implementation Restrictions**

* **No ORMs Allowed:** Object-Relational Mapping (ORM) frameworks (e.g., Prisma, Sequelize, TypeORM, SQLAlchemy) are forbidden. All database interactions must use raw, parameterized SQL queries via native drivers (e.g., `pg` for PostgreSQL or `mysql2` for MySQL/InnoDB).  
* **DBMS-Level Integrity:** Primary Keys, Foreign Keys, Unique constraints, Not Null constraints, and Check constraints must be declared directly in `schema.sql`. Data integrity relies on database-level enforcement rather than frontend or application-layer logic.  
* **Strict 3-Tier Security Separation:** Web clients must not connect directly to the database or store database access credentials. Database connection strings must be read from environment variables (`.env`) excluded from source control, using a least-privilege database user profile.  
* **Explicit Transactions & Locking:** Multi-step allocation and dispatch workflows must execute inside explicit transaction blocks (`BEGIN`, `COMMIT`, `ROLLBACK`) utilizing `SELECT ... FOR UPDATE` row-level locks on targeted inventory batches.

---

# **2\. Problem Definition, Scope & Business Rules**

## **Problem Statement**

Disaster response agencies and local relief hubs often rely on manual ledgers or unlinked spreadsheets during emergency relief operations. This leads to operational bottlenecks, double-allocation of stock to multiple municipalities, spoilage of perishable supplies due to improper stock rotation, and an absence of verifiable transaction histories when inventory discrepancies arise.

## **Scope Boundaries**

* **In-Scope:** Relief goods catalog management, batch intake with expiration tracking, municipality recipient registry with relief quotas, multi-item FEFO dispatch transactions, draft vs. posted dispatch states, server-side RBAC, transaction audit logging, and operational reporting (Detailed, Summary, Exception).  
* **Out-of-Scope:** Cold-chain/medical logistics, real-time vehicle GPS tracking, payment processing gateways, external Single Sign-On (SSO) integrations, and distributed multi-region database replication.

## **End-to-End Operational Workflow**

1. **Goods & Batch Intake:** A Logistics Coordinator registers relief item categories and logs incoming inventory batches, setting initial quantities, warehouse locations, and expiration dates (NULL for non-perishable goods).  
2. **Dispatch Creation:** A Logistics Coordinator selects a target municipality and specifies requested quantities of relief goods, creating a dispatch record in `DRAFT` status.  
3. **Atomic FEFO Dispatch Posting:** Upon execution, a single database transaction locks candidate active batches ordered by earliest expiration date (`FEFO`), verifies available balances, creates the waybill header (`dispatches`), inserts batch-specific line items (`dispatch_items`), deducts batch balances (`stock_batches`), and writes an entry to `audit_logs`.  
4. **Operational Reporting & Audit Review:** Administrators access Detailed dispatch logs, Summary distribution totals grouped by category/municipality, Exception alerts (low stock, imminent batch expiration, under-served quotas), and the immutable Audit Log.

## **Core Business Rules**

* **BR-01 (Admin Control):** Only an Administrator may create, update, or deactivate user accounts, manage municipality relief quotas, generate operational reports, and view system audit records.  
* **BR-02 (Coordinator Operations):** Only a Logistics Coordinator may manage relief goods, log incoming inventory batches, create draft dispatches, and post relief dispatches.  
* **BR-03 (FEFO Allocation Rule):** When posting a dispatch for perishable goods, allocation must auto-select non-expired batches ordered by `expiry_date` ascending (First-Expired-First-Out). Expired batches (`expiry_date < CURRENT_DATE`) are ineligible for dispatch.  
* **BR-04 (Stock Sufficiency & Non-Negative Balance):** A dispatch transaction cannot proceed if total available batch stock is less than the requested quantity. Batch balances (`qty_available`) must never drop below zero.  
* **BR-05 (Atomic Commit & Rollback):** Posting a dispatch must execute header creation, line-item batch allocation, stock deduction, and audit log generation inside a single atomic transaction. Any execution failure triggers a complete transaction rollback.  
* **BR-06 (Draft & Cancelled Isolation):** Dispatches in `DRAFT` or `CANCELLED` status must not deduct batch balances and must be excluded from Detailed and Summary operational reports.  
* **BR-07 (Exception Triggers):** The Exception Report must flag: (a) relief goods where total active stock is at or below `min_reorder_threshold`, (b) active stock batches expiring within 14 days, and (c) active municipalities whose total posted units received fall below `min_relief_quota`.

---

# **3\. Testable Requirements Specification**

| Requirement ID | Category | Description | Priority |
| :---- | :---- | :---- | :---- |
| **FR-01** | Functional | Allow Logistics Coordinators to register, update, search, and deactivate relief goods and record incoming inventory batches with unique batch codes and expiration dates. | Core |
| **FR-02** | Functional | Allow Logistics Coordinators to create, save as Draft, view, and Post multi-item relief dispatches (waybills) to registered municipalities. | Core |
| **SEC-01** | Security | Authenticate users via salted password hashing (bcrypt/Argon2) and server-managed session tokens; enforce authorization checks on all protected API endpoints. | Core |
| **SEC-02** | Security | Enforce the Role-Permission Matrix strictly at the application/API layer (Administrator vs. Logistics Coordinator), regardless of client-side UI visibility. | Core |
| **SEC-03** | Security | Record state-changing operations (dispatch posting, user account creation/deactivation) in an append-only `audit_logs` table storing user ID, action, target entity, and timestamp. | Enhancement |
| **TRX-01** | Transaction | Execute dispatch waybill header creation, FEFO line-item allocation, stock deductions, and audit logging inside a single atomic transaction that rolls back fully on failure. | Core |
| **TRX-02** | Transaction | Prevent concurrent over-allocation on shared inventory batches using pessimistic row locks (`SELECT ... FOR UPDATE`), permitting one transaction to commit while rejecting conflicting attempts. | Enhancement |
| **RPT-01** | Reporting | Generate a Detailed Dispatch Report filtered by date range and municipality, presenting posted waybills while excluding draft or cancelled records. | Core |
| **RPT-02** | Reporting | Generate a Summary Report displaying aggregated totals (`SUM`, `COUNT`, `GROUP BY`) of posted relief units distributed by item category and municipality. | Core |
| **RPT-03** | Reporting | Generate an Exception Report identifying low-stock goods (at/below threshold), batches expiring within 14 days, and municipalities below minimum relief quotas. | Core |

*Note: Requirement ADV-01 (Data Mart / ETL / Analytical Schemas) has been formally omitted per course scope adjustments.*

---

# **4\. System Architecture & Database Design Plan**

## **Client-Server Architecture Diagram**

```
+-----------------------------------------------------------------+
|                       Browser Client (UI)                       |
|          HTML5 / CSS3 / JavaScript (SPA or Rendered Views)      |
+-----------------------------------------------------------------+
                                |
                                | HTTPS / JSON REST API
                                v
+-----------------------------------------------------------------+
|                    Application Server Tier                      |
|                  (Node.js / Express or Python / FastAPI)        |
|  +-----------------------+  +--------------------------------+  |
|  | Auth & Session Filter |  | Server-Side RBAC Enforcement   |  |
|  +-----------------------+  +--------------------------------+  |
|  +-----------------------+  +--------------------------------+  |
|  | Business & FEFO Logic |  | Parameterized SQL Generator    |  |
|  +-----------------------+  +--------------------------------+  |
+-----------------------------------------------------------------+
                                |
                                | Raw SQL Queries via Native Driver
                                v
+-----------------------------------------------------------------+
|                     Database Engine Tier                        |
|                  (PostgreSQL or MySQL / InnoDB)                 |
|  +-----------------------------------------------------------+  |
|  | Relational Schema (8 Tables: Foreign Keys, Constraints)   |  |
|  +-----------------------------------------------------------+  |
|  | Explicit Transactions (BEGIN / COMMIT / ROLLBACK)          |  |
|  +-----------------------------------------------------------+  |
|  | Row Locks (SELECT ... FOR UPDATE) & Composite Indexes     |  |
|  +-----------------------------------------------------------+  |
+-----------------------------------------------------------------+
```

## **Execution Walkthrough: Post Relief Dispatch**

1. **Request Submission:** A Coordinator submits a payload containing target `municipality_id` and an array of requested items with quantities via `POST /api/dispatches/post`.  
2. **Authentication & RBAC:** The server validates the session token and verifies that the user role equals `COORDINATOR`.  
3. **Transaction Initialization:** The backend opens a database transaction (`BEGIN`).  
4. **Batch Locking & FEFO Evaluation:** For each requested item, the backend queries candidate inventory:

```
SELECT batch_id, qty_available, expiry_date 
FROM stock_batches 
WHERE good_id = $1 
  AND status = 'ACTIVE' 
  AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
  AND qty_available > 0
ORDER BY expiry_date ASC NULLS LAST 
FOR UPDATE;
```

5. **Sufficiency Check:** The backend calculates total `qty_available` across locked rows. If total balance is insufficient, the transaction executes `ROLLBACK` and returns an HTTP 400 error.  
6. **Header & Line-Item Insertion:** The backend inserts the waybill header into `dispatches` and iterates through locked batches to insert records into `dispatch_items`, splitting quantities across batches to satisfy the FEFO allocation requirement.  
7. **Stock Deduction:** The backend updates batch quantities:

```
UPDATE stock_batches 
SET qty_available = qty_available - $1 
WHERE batch_id = $2;
```

8. **Audit Logging:** An entry is written to `audit_logs` capturing `user_id`, action `'POST_DISPATCH'`, target table `'dispatches'`, and `dispatch_id`.  
9. **Commit & Response:** The backend executes `COMMIT` and returns confirmation (or triggers `ROLLBACK` upon any SQL error).

## **Three Separate Crow's Foot ERDs Plan**

1. **Conceptual ERD:** High-level domain visualization containing core entities (`User`, `Municipality`, `Category`, `Relief_Good`, `Stock_Batch`, `Dispatch`, `Audit_Log`) and their relationships with cardinalities, omitting data types and foreign key fields.

![1. Conceptual ERD — Crow's Foot Notation](docs/diagrams/01-conceptual-erd.jpg)

2. **Logical ERD:** Fully 3NF-normalized schema model. Resolves the many-to-many relationship between `Dispatch` and `Stock_Batch` using the associative entity `Dispatch_Item`. Displays primary keys, foreign keys, mandatory/optional attributes, and normalization boundaries.

![2. Logical ERD — Crow's Foot Notation (3NF)](docs/diagrams/02-logical-erd.jpg)

3. **Physical ERD:** Production database model detailing explicit SQL identifiers, engine-specific data types, `NOT NULL` constraints, `DEFAULT` values, `CHECK` constraints, composite indexes, and UML `<<table >>` stereotypes corresponding directly to `schema.sql`.

![3. Physical ERD — PostgreSQL 14+ (schema.sql)](docs/diagrams/03-physical-erd.jpg)

## **Complete Physical Relational Schema (schema.sql)**

```
-- 1. USERS
CREATE TABLE users (
    user_id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'COORDINATOR')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. MUNICIPALITIES
CREATE TABLE municipalities (
    municipality_id SERIAL PRIMARY KEY,
    muni_code VARCHAR(20) UNIQUE NOT NULL,
    municipality_name VARCHAR(100) NOT NULL,
    province VARCHAR(100) NOT NULL,
    min_relief_quota INTEGER NOT NULL CHECK (min_relief_quota >= 0),
    priority_level VARCHAR(20) NOT NULL DEFAULT 'NORMAL',
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 3. CATEGORIES
CREATE TABLE categories (
    category_id SERIAL PRIMARY KEY,
    category_name VARCHAR(50) UNIQUE NOT NULL,
    description TEXT
);

-- 4. RELIEF_GOODS
CREATE TABLE relief_goods (
    good_id SERIAL PRIMARY KEY,
    item_code VARCHAR(30) UNIQUE NOT NULL,
    item_name VARCHAR(100) NOT NULL,
    category_id INTEGER NOT NULL REFERENCES categories(category_id),
    unit_of_measure VARCHAR(20) NOT NULL,
    is_perishable BOOLEAN NOT NULL DEFAULT TRUE,
    min_reorder_threshold INTEGER NOT NULL DEFAULT 10 CHECK (min_reorder_threshold >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE'))
);

-- 5. STOCK_BATCHES
CREATE TABLE stock_batches (
    batch_id SERIAL PRIMARY KEY,
    batch_code VARCHAR(50) UNIQUE NOT NULL,
    good_id INTEGER NOT NULL REFERENCES relief_goods(good_id),
    warehouse_hub VARCHAR(100) NOT NULL,
    qty_received INTEGER NOT NULL CHECK (qty_received > 0),
    qty_available INTEGER NOT NULL CHECK (qty_available >= 0 AND qty_available <= qty_received),
    expiry_date DATE NULL,
    received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'DEPLETED'))
);

-- 6. DISPATCHES
CREATE TABLE dispatches (
    dispatch_id SERIAL PRIMARY KEY,
    waybill_code VARCHAR(50) UNIQUE NOT NULL,
    municipality_id INTEGER NOT NULL REFERENCES municipalities(municipality_id),
    dispatched_by INTEGER NOT NULL REFERENCES users(user_id),
    dispatch_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) NOT NULL CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
    remarks TEXT
);

-- 7. DISPATCH_ITEMS
CREATE TABLE dispatch_items (
    dispatch_item_id SERIAL PRIMARY KEY,
    dispatch_id INTEGER NOT NULL REFERENCES dispatches(dispatch_id) ON DELETE CASCADE,
    batch_id INTEGER NOT NULL REFERENCES stock_batches(batch_id),
    qty_dispatched INTEGER NOT NULL CHECK (qty_dispatched > 0)
);

-- 8. AUDIT_LOGS
CREATE TABLE audit_logs (
    log_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    action_type VARCHAR(50) NOT NULL,
    target_table VARCHAR(50) NOT NULL,
    target_id INTEGER NOT NULL,
    details TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- INDEXES FOR FEFO AND REPORTING OPTIMIZATION
CREATE INDEX idx_stock_batches_fefo ON stock_batches(good_id, expiry_date ASC NULLS LAST) WHERE status = 'ACTIVE';
CREATE INDEX idx_dispatches_reporting ON dispatches(dispatch_date, status, municipality_id);
```

## **Key Indexing & Constraint Justification**

* **Data Integrity (`UNIQUE` & `CHECK`):** `UNIQUE` constraints on `item_code`, `batch_code`, and `waybill_code` prevent duplicate operational records. Engine-level `CHECK (qty_available >= 0)` constraints prevent negative inventory states even during unhandled application-level race conditions.  
* **Performance (`idx_stock_batches_fefo`):** A composite index on `(good_id, expiry_date ASC)` allows FEFO locking queries (`SELECT ... FOR UPDATE`) to locate active candidate batches without performing full table scans.  
* **Reporting Optimization (`idx_dispatches_reporting`):** Indexing `(dispatch_date, status, municipality_id)` optimizes multi-table aggregation queries used in Detailed and Summary reports.

---

# **5\. Role-Permission Matrix**

| Functional Module / Endpoint Action | Administrator | Logistics Coordinator | Server Enforcement Mechanism |
| :---- | :---- | :---- | :---- |
| **View Relief Catalog & Batch Balances** | Allowed | Allowed | Session authenticated; read-only query. |
| **Manage Catalog & Record Batch Intake** | Denied | Allowed | RBAC middleware checks user.role \=== 'COORDINATOR'; returns 403 if Admin. |
| **Create Draft & Post Relief Dispatches** | Denied | Allowed | RBAC middleware checks user.role \=== 'COORDINATOR'; returns 403 if Admin. |
| **Manage Municipalities & Relief Quotas** | Allowed | Denied | RBAC middleware checks user.role \=== 'ADMIN'; returns 403 if Coordinator. |
| **Generate Operational Reports** | Allowed | Denied | RBAC middleware checks user.role \=== 'ADMIN'; returns 403 if Coordinator. |
| **User Account Management** | Allowed | Denied | RBAC middleware checks user.role \=== 'ADMIN'; returns 403 if Coordinator. |
| **View Audit Logs** | Allowed | Denied | RBAC middleware checks user.role \=== 'ADMIN'; returns 403 if Coordinator. |

---

# **6\. Test Plan & Verification Matrix**

*Note: Synthetic test scripts append Requirement ID, Execution Results, Pass/Fail Status, and Evidence References (including database rollback and row-locking state logs).*

| Test ID | Req ID | Scenario / Test Description | Expected Result | Priority |
| :---- | :---- | :---- | :---- | :---- |
| **TC-01** | FR-01 | Create item (`FFP-001`), update description, and query. | Item is stored, updated, and correctly retrieved. | Core |
| **TC-02** | FR-01 | Insert duplicate `item_code` (`FFP-001`). | DBMS rejects insertion (`UNIQUE` violation); original record remains unchanged. | Core |
| **TC-03** | SEC-01 | Login with invalid credentials; access protected route after logout. | Invalid login returns HTTP 401; unauthenticated access to protected route redirects/returns 401\. | Core |
| **TC-04** | SEC-02 | Coordinator attempts to invoke User Management endpoint (`POST /api/users`). | Server rejects request with HTTP 403 Forbidden; no database modifications occur. | Core |
| **TC-05** | TRX-01 | Post dispatch requesting 7 units across Batch A (qty=5, earlier expiry) and Batch B (qty=5, later expiry). | Transaction commits: Batch A balance becomes 0, Batch B balance becomes 3, waybill and audit entries created. | Core |
| **TC-06** | TRX-01 | Trigger synthetic exception (`?simulate_error=true`) after inserting waybill header but prior to `COMMIT`. | Database executes `ROLLBACK`: header, items, and log records are purged; batch balances remain unchanged. | Core |
| **TC-07** | TRX-02 | Execute two concurrent dispatch postings of 4 units against a batch with `qty_available = 5`. | `SELECT ... FOR UPDATE` locks row for Session 1 (commits, qty becomes 1); Session 2 is rejected due to insufficient stock. | Enhancement |
| **TC-08** | RPT-01 | Generate Detailed Report for date range T1 to T2. | Returns posted dispatches within interval; excludes draft, cancelled, and out-of-range records. | Core |
| **TC-09** | RPT-02 | Query Summary Report for item with 2 posted dispatches (20 & 10 units) and 1 draft dispatch (50 units). | Report displays aggregate sum of 30 units; draft dispatch quantity is excluded. | Core |
| **TC-10** | RPT-03 | Query Exception Report with stock threshold=50, batch expiring in 7 days, and under-quota municipality. | Low-stock item, expiring batch, and under-quota municipality are displayed in respective alert sections. | Core |
| **TC-12** | SEC-03 | Post dispatch as Coordinator; inspect `audit_logs` as Administrator. | Audit record displays `user_id`, action `'POST_DISPATCH'`, target `dispatch_id`, and exact timestamp. | Enhancement |

---

# **7\. Team Division of Work, 15-Day Timeline & Antigravity Workflow**

## **4-Member Role Breakdown**

* **Role 1 — Database Architect:** Lead ERD construction (Conceptual, Logical, Physical), write `schema.sql` (constraints, indexes), and assemble synthetic seed script (`seed.sql`).  
* **Role 2 — Backend & Transaction Lead:** Implement application server using raw SQL drivers, configure bcrypt authentication, write RBAC middleware, construct the atomic FEFO dispatch posting workflow with row locks, and implement error handling/rollback hooks.  
* **Role 3 — Frontend & Reporting Lead:** Develop user interfaces for authentication, inventory intake, dispatch waybill creation, municipality management, and SQL-driven reporting dashboards.  
* **Role 4 — QA & Documentation Lead:** Draft test scripts, execute test cases TC-01 through TC-10 & TC-12, author concurrency test runner (`test_concurrency.js`), compile database execution logs, and prepare technical documentation.

## **4-Phase 15-Day Schedule**

```
+-----------------------------------------------------------------------------------+
| Day  1  2  3  4  5  6  7  8  9  10  11  12  13  14  15 | Phase Summary            |
+-----------------------------------------------------------------------------------+
| [=== Phase 1 ===]                                      | Requirements & Schema DDL |
|                [====== Phase 2 ======]                 | Backend & FEFO Engine    |
|                                  [====== Phase 3 =====]| Frontend & Reports UI    |
|                                              [== Ph 4 =]| Integration, QA & Demo   |
+-----------------------------------------------------------------------------------+
```

* **Phase 1 (Days 1–3):** Finalize requirement specifications, generate ERDs, execute and validate `schema.sql` and `seed.sql`.  
* **Phase 2 (Days 4–8):** Develop application API routes, session management, RBAC enforcement, raw SQL queries, and explicit transaction/locking routines.  
* **Phase 3 (Days 9–12):** Build frontend views, integrate API routes, format report views, and add filter UI controls.  
* **Phase 4 (Days 13–15):** Execute test matrix, build concurrency test script, document database state evidence, compile `README.md`, and conduct live demo walk-throughs.

## **Antigravity Build Rules Checklist**

- [x] Save final project plan as `PROJECT_PLAN.md` in repository root.  
- [x] Maintain `AGENT_RULES.md` prohibiting ORMs, requiring parameterized SQL, and enforcing schema-level constraints.  
- [x] Enforce sequential development order: Schema DDL \$\\rightarrow\$ Backend Engine \$\\rightarrow\$ User Interface.  
- [x] Conduct code reviews on raw SQL transaction logic and server-side RBAC middleware prior to oral defense.

---

# **8\. Submission Deliverables & Live Demo Checklist**

## **Deliverables Package**

* **Project Documentation:** Finalized document containing domain scope, business rules, functional specifications, RBAC matrix, architecture diagrams, ERDs (Conceptual, Logical, Physical), data dictionary, and report SQL specifications.  
* **Application & Database Package:** Complete source code (excluding credentials), `schema.sql`, `seed.sql`, `.env.example`, and `README.md` containing setup instructions and test account credentials.  
* **Test Execution Report:** Executed test matrix covering TC-01 through TC-10 and TC-12, database state screenshots verifying transaction rollback and concurrency locking, and defect remediation logs.

## **Live Demonstration Checklist**

- [ ] Demonstrate batch intake and catalog updates via Logistics Coordinator profile.  
- [ ] Attempt unauthorized Administrative action while logged in as a Coordinator to demonstrate server-side 403 Forbidden enforcement.  
- [ ] Execute multi-item FEFO dispatch posting transaction, verifying batch balance deductions and output waybill creation.  
- [ ] Trigger controlled transaction failure (`?simulate_error=true`) to demonstrate database state rollback.  
- [ ] Run concurrent dispatch script (`test_concurrency.js`) to demonstrate row-level locking behavior (`SELECT ... FOR UPDATE`).  
- [ ] Display Detailed, Summary, and Exception reports, validating calculated output against database seed state.

