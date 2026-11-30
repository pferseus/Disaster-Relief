# Disaster Relief Goods Allocation & Dispatch System

**CS 213 — SA 3: Database Application Project**  
*Domain: Physical Disaster Relief Goods Allocation & Dispatch (Relief Goods Only)*

A 3-tier client/server web database application built with **PostgreSQL**, **Node.js + Express (`pg` raw parameterized SQL)**, and a responsive **HTML5 / CSS3 / Vanilla ES Modules** frontend. The system tracks perishable and non-perishable relief supplies, enforces **First-Expired-First-Out (FEFO)** allocation inside explicit database transactions, prevents concurrent double-allocation using **pessimistic row-level locking (`SELECT ... FOR UPDATE`)**, enforces **server-side Role-Based Access Control (RBAC)**, logs state-changing actions to an **append-only audit trail**, and produces operational reports.

---

## Strict Compliance & Scope Boundaries

- **Relief Goods Only:** Strictly physical disaster relief supplies (family food packs, drinking water, canned goods, rice sacks, hygiene kits, tarpaulins, blankets). Cold-chain pharmaceuticals, medical workflows, and temperature telemetry are explicitly excluded.
- **No ORMs:** Zero Object-Relational Mapping libraries (no Prisma, Sequelize, TypeORM, or SQLAlchemy). Every query uses raw, parameterized SQL (`$1, $2, ...`) through the native `pg` PostgreSQL driver.
- **DBMS-Level Integrity:** All Primary Keys, Foreign Keys, `UNIQUE`, `NOT NULL`, and `CHECK` constraints are declared directly in `database/schema.sql`.
- **Course Scope Adjustments:** Data Marts, star-schema summary tables, ETL pipelines, Requirement `ADV-01`, and Test Case `TC-11` are formally omitted.
- **3-Tier Security Separation:** The browser communicates only with the Express REST API; database credentials reside strictly in `server/.env` (excluded from Git via `.gitignore`).

---

## Project Structure

```text
Disaster Relief/
├── database/
│   ├── schema.sql               # 8-table PostgreSQL DDL, constraints, indexes, least-privilege role template
│   └── seed.sql                 # Deterministic synthetic seed data aligned with TC-01..TC-10 & TC-12
├── server/
│   ├── .env.example             # Environment variable template (committed)
│   ├── .env                     # Local DB credentials & JWT secret (git-ignored)
│   ├── package.json             # Express + pg + bcryptjs + jsonwebtoken dependencies
│   └── src/
│       ├── index.js             # HTTP server bootstrap & graceful shutdown
│       ├── app.js               # Express app, static /client serving, route mounting
│       ├── db.js                # pg.Pool connection pool & PostgreSQL constraint error mapper
│       ├── middleware/auth.js   # Server-managed JWT session registry (SEC-01) & RBAC guard (SEC-02)
│       └── routes/
│           ├── auth.js          # POST /api/auth/login, /logout, GET /me
│           ├── goods.js         # Relief goods catalog & categories CRUD (FR-01)
│           ├── batches.js       # Stock batch intake & balances (FR-01)
│           ├── dispatches.js    # Draft/Cancel + atomic FEFO POST /api/dispatches/post (TRX-01, TRX-02)
│           ├── municipalities.js# Recipient municipalities & relief quotas (BR-01)
│           ├── users.js         # Admin user account management + audit logs (BR-01, SEC-03)
│           ├── reports.js       # Admin Detailed, Summary, Exception reports (RPT-01..03)
│           └── auditLogs.js     # Admin immutable audit log viewer (SEC-03)
├── client/
│   ├── index.html               # Single-page shell (login, role-aware sidebar, modals)
│   ├── styles.css               # Responsive design system + @media print report layout
│   └── js/
│       ├── app.js               # Auth flow, role navigation, RBAC 403 demo probe
│       ├── api.js               # Parameterized REST API client + 401/403/rollback error parsing
│       ├── ui.js                # Alert banners, modals, formatting helpers
│       └── views/
│           ├── coordinator.js   # Goods catalog, Batch intake, Multi-item FEFO Dispatch creator
│           └── admin.js         # Detailed/Summary/Exception reports, Municipalities, Users, Audit logs
├── scripts/
│   ├── test_concurrency.js      # Standalone TC-07 live concurrency demo (SELECT ... FOR UPDATE)
│   └── run_qa_tests.js          # Automated QA runner executing TC-01..TC-10 & TC-12 -> TEST_REPORT.md
├── TEST_REPORT.md               # Generated test execution report with live PostgreSQL evidence
├── .gitignore
└── README.md
```

---

## Prerequisites

- **Node.js** v18+ (tested on Node.js v26.x)
- **PostgreSQL** 14+ with `psql` CLI

---

## Installation & Setup Guide

### 1. Create the PostgreSQL Database

```bash
createdb -U postgres disaster_relief
```
*(Or inside `psql`: `CREATE DATABASE disaster_relief;`)*

### 2. Load Schema DDL and Synthetic Seed Data

Run from the repository root:

```bash
psql -U postgres -d disaster_relief -f database/schema.sql
psql -U postgres -d disaster_relief -f database/seed.sql
```

*(Optional Production Security Hardening: Create the least-privilege `relief_app_user` role documented at the bottom of `database/schema.sql`, which grants append-only `SELECT, INSERT` on `audit_logs`, and point `server/.env` to that role.)*

### 3. Configure Environment Variables

Copy the template and update credentials as needed:

```bash
cp server/.env.example server/.env
```

| Variable | Example Value | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | Port for the unified Express API & static frontend |
| `NODE_ENV` | `development` | Environment mode (`development` or `production`) |
| `CORS_ORIGIN` | `http://localhost:4000` | Allowed CORS origin |
| `DB_HOST` | `localhost` | PostgreSQL host |
| `DB_PORT` | `5432` | PostgreSQL port |
| `DB_NAME` | `disaster_relief` | Target database name |
| `DB_USER` | `postgres` | PostgreSQL username (least-privilege app role recommended) |
| `DB_PASSWORD` | `postgres` | PostgreSQL password |
| `JWT_SECRET` | *(32+ random chars)* | Signing secret for server-managed session tokens |
| `JWT_EXPIRES_IN` | `8h` | Session expiration duration |

### 4. Install Dependencies & Start the Application

```bash
cd server
npm install
npm start
```

Open **[http://localhost:4000](http://localhost:4000)** in your browser. Both the frontend UI (`/client`) and backend API (`/api/*`) are served from the same port.

---

## Test Account Credentials

Seeded via `database/seed.sql` using verified `$2b$10$` bcrypt hashes:

| Username | Password | Role | Active | Intended Use |
| :--- | :--- | :--- | :---: | :--- |
| `admin` | `Admin@123` | `ADMIN` | Yes | Operational Reports, Municipalities/Quotas, Users, Audit Logs |
| `coord1` | `Coord@123` | `COORDINATOR` | Yes | Goods Catalog, Stock Batch Intake, Draft & FEFO Dispatches |
| `coord2` | `Coord@123` | `COORDINATOR` | Yes | Secondary Coordinator (multi-user & concurrency testing) |
| `inactive_user` | `Coord@123` | `COORDINATOR` | **No** | Negative auth testing (`SEC-01` / `TC-03` HTTP 401 rejection) |

---

## Role-Permission Matrix (Server-Side Enforced)

| Module / Action | Administrator (`ADMIN`) | Logistics Coordinator (`COORDINATOR`) |
| :--- | :---: | :---: |
| View Relief Catalog & Batch Balances (`GET /api/goods`, `GET /api/batches`) | Allowed | Allowed |
| Manage Catalog & Record Batch Intake (`POST/PUT/PATCH /api/goods`, `/api/batches`) | **Denied (403)** | Allowed |
| Create Draft & Post FEFO Dispatches (`GET/POST/PATCH /api/dispatches/*`) | **Denied (403)** | Allowed |
| Manage Municipalities & Relief Quotas (`POST/PUT /api/municipalities`) | Allowed | **Denied (403)** |
| Generate Detailed, Summary & Exception Reports (`GET /api/reports/*`) | Allowed | **Denied (403)** |
| User Account Management (`GET/POST/PUT/PATCH /api/users`) | Allowed | **Denied (403)** |
| View Immutable Audit Logs (`GET /api/audit-logs`) | Allowed | **Denied (403)** |

---

## Automated Verification & Live Demo Commands

### Run Full Automated QA Matrix (`TC-01`..`TC-10` & `TC-12`)

```bash
node scripts/run_qa_tests.js
```
Resets the seed baseline, executes all 11 test cases against live PostgreSQL, writes **`TEST_REPORT.md`**, and restores the clean seed state when finished.

### Run Live Concurrency Row-Locking Demo (`TC-07`)

```bash
node scripts/test_concurrency.js
```
Fires two simultaneous `POST /api/dispatches/post` requests of 4 units each against `BATCH-RCE-CONC` (`qty_available = 5`). Exactly one request commits (`HTTP 201`, remaining balance = `1`) while the concurrent conflicting request is rejected (`HTTP 400`). To repeat the demo cleanly without re-seeding the entire database:

```bash
node scripts/test_concurrency.js --reset
```

### Live Demonstration Checklist
1. **Batch Intake & Catalog CRUD:** Sign in as `coord1`, register `FFP-001` (demonstrate duplicate `409 Conflict`), and log a batch.
2. **Server-Side RBAC (403):** While signed in as `coord1`, click **Test Server RBAC (403)** in the sidebar (calls `POST /api/users` and displays the server's `HTTP 403 Forbidden` alert).
3. **Multi-Item FEFO Split (TC-05):** Dispatch `7` units of `FFP-101` — inspect the FEFO receipt showing `BATCH-FFP-A` (`5 → 0 DEPLETED`), `BATCH-FFP-B` (`5 → 3 ACTIVE`), and expired batches skipped.
4. **Controlled Transaction Rollback (TC-06):** Check **Simulate Transaction Failure Before COMMIT (`?simulate_error=true`)** and post — verify the rollback alert and unchanged batch balances.
5. **Concurrent Row Locking (TC-07):** Run `node scripts/test_concurrency.js --reset` in the terminal.
6. **Operational Reports & Audit Trail:** Sign in as `admin`, inspect **Exception Alerts** (`WTR-101` low stock & 7-day expiry, `MUN-002`/`MUN-004` under quota), **Summary Distribution** (`CAN-101 = 30` excluding 50-unit draft), **Detailed Dispatch Report** (14-day filter + Print), and **Audit Logs** (`POST_DISPATCH` trail).

---

## Database Design — Three Crow's Foot ERDs

### 1. Conceptual ERD
High-level business entities (`Category`, `Relief Good`, `Stock Batch`, `User`, `Dispatch`, `Municipality`, `Audit Log`) and relationship cardinalities without database-specific data types, keys, or indexes.

![Conceptual ERD — Crow's Foot Notation](docs/diagrams/01-conceptual-erd.jpg)

### 2. Logical ERD (3NF)
Fully 3NF-normalized relations showing `PK`, `FK`, `UK`, mandatory/optional attribute markers, and the associative entity `Dispatch_Item` resolving the M:N relationship between `Dispatch` and `Stock_Batch`.

![Logical ERD — Crow's Foot Notation (3NF)](docs/diagrams/02-logical-erd.jpg)

### 3. Physical ERD (PostgreSQL 14+)
Exact PostgreSQL implementation matching `database/schema.sql` with UML `«table»` stereotypes, SQL types, defaults, `CHECK`/`UNIQUE` constraints, and physical indexes.

![Physical ERD — PostgreSQL 14+](docs/diagrams/03-physical-erd.jpg)

---

## Data Dictionary (Matching `database/schema.sql`)

### 1. `users`
Stores Administrator and Logistics Coordinator profiles for authentication and RBAC.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `user_id` | `SERIAL` | NO | auto-increment | **PK** (`users_pkey`) |
| `username` | `VARCHAR(50)` | NO | — | **UNIQUE** (`uq_users_username`); login identifier |
| `password_hash` | `VARCHAR(255)` | NO | — | Salted bcrypt (`$2b$10$`) password hash |
| `full_name` | `VARCHAR(100)` | NO | — | Display name of the account holder |
| `role` | `VARCHAR(20)` | NO | — | **CHECK** (`role IN ('ADMIN', 'COORDINATOR')`) |
| `is_active` | `BOOLEAN` | NO | `TRUE` | Deactivated accounts cannot authenticate |
| `created_at` | `TIMESTAMP` | NO | `CURRENT_TIMESTAMP` | Account creation timestamp |

### 2. `municipalities`
Registry of recipient municipalities and minimum relief quotas.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `municipality_id` | `SERIAL` | NO | auto-increment | **PK** (`municipalities_pkey`) |
| `muni_code` | `VARCHAR(20)` | NO | — | **UNIQUE** (`uq_municipalities_muni_code`); e.g., `MUN-001` |
| `municipality_name` | `VARCHAR(100)` | NO | — | Official municipality or city name |
| `province` | `VARCHAR(100)` | NO | — | Province name |
| `min_relief_quota` | `INTEGER` | NO | — | **CHECK** (`min_relief_quota >= 0`); threshold for Exception Report |
| `priority_level` | `VARCHAR(20)` | NO | `'NORMAL'` | **CHECK** (`priority_level IN ('LOW', 'NORMAL', 'HIGH', 'CRITICAL')`) |
| `is_active` | `BOOLEAN` | NO | `TRUE` | Active recipient flag (only active municipalities appear in quota alerts) |

### 3. `categories`
High-level physical relief goods classifications.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `category_id` | `SERIAL` | NO | auto-increment | **PK** (`categories_pkey`) |
| `category_name` | `VARCHAR(50)` | NO | — | **UNIQUE** (`uq_categories_name`); e.g., `Food & Nutrition` |
| `description` | `TEXT` | YES | `NULL` | Optional descriptive summary of the category |

### 4. `relief_goods`
Master catalog of physical disaster relief goods.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `good_id` | `SERIAL` | NO | auto-increment | **PK** (`relief_goods_pkey`) |
| `item_code` | `VARCHAR(30)` | NO | — | **UNIQUE** (`uq_relief_goods_item_code`); e.g., `FFP-101` |
| `item_name` | `VARCHAR(100)` | NO | — | Item title / description |
| `category_id` | `INTEGER` | NO | — | **FK** → `categories(category_id)` (`ON DELETE RESTRICT`) |
| `unit_of_measure` | `VARCHAR(20)` | NO | — | Unit label (e.g., `pack`, `case`, `sack`, `kit`, `piece`) |
| `is_perishable` | `BOOLEAN` | NO | `TRUE` | Determines whether incoming batches require `expiry_date` |
| `min_reorder_threshold` | `INTEGER` | NO | `10` | **CHECK** (`min_reorder_threshold >= 0`); low-stock alert threshold |
| `status` | `VARCHAR(20)` | NO | `'ACTIVE'` | **CHECK** (`status IN ('ACTIVE', 'INACTIVE')`) |

### 5. `stock_batches`
Lot-level inventory balances and expiration dates driving FEFO allocation.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `batch_id` | `SERIAL` | NO | auto-increment | **PK** (`stock_batches_pkey`) |
| `batch_code` | `VARCHAR(50)` | NO | — | **UNIQUE** (`uq_stock_batches_batch_code`); e.g., `BATCH-FFP-A` |
| `good_id` | `INTEGER` | NO | — | **FK** → `relief_goods(good_id)` (`ON DELETE RESTRICT`) |
| `warehouse_hub` | `VARCHAR(100)` | NO | — | Physical storage warehouse or staging yard |
| `qty_received` | `INTEGER` | NO | — | **CHECK** (`qty_received > 0`); initial received lot quantity |
| `qty_available` | `INTEGER` | NO | — | **CHECK** (`qty_available >= 0 AND qty_available <= qty_received`) |
| `expiry_date` | `DATE` | YES | `NULL` | Expiration date (`NULL` for non-perishable relief goods) |
| `received_at` | `TIMESTAMP` | NO | `CURRENT_TIMESTAMP` | Batch intake timestamp |
| `status` | `VARCHAR(20)` | NO | `'ACTIVE'` | **CHECK** (`status IN ('ACTIVE', 'EXPIRED', 'DEPLETED')`) |

### 6. `dispatches`
Waybill headers representing drafted, posted, or cancelled relief dispatches.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `dispatch_id` | `SERIAL` | NO | auto-increment | **PK** (`dispatches_pkey`) |
| `waybill_code` | `VARCHAR(50)` | NO | — | **UNIQUE** (`uq_dispatches_waybill_code`); e.g., `WB-2026-0001` |
| `municipality_id` | `INTEGER` | NO | — | **FK** → `municipalities(municipality_id)` (`ON DELETE RESTRICT`) |
| `dispatched_by` | `INTEGER` | NO | — | **FK** → `users(user_id)` (`ON DELETE RESTRICT`) |
| `dispatch_date` | `TIMESTAMP` | NO | `CURRENT_TIMESTAMP` | Date/time waybill was created or posted |
| `status` | `VARCHAR(20)` | NO | — | **CHECK** (`status IN ('DRAFT', 'POSTED', 'CANCELLED')`) |
| `remarks` | `TEXT` | YES | `NULL` | Operational notes or cancellation reason |

### 7. `dispatch_items`
Associative entity resolving the M:N relationship between `dispatches` and `stock_batches`.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `dispatch_item_id` | `SERIAL` | NO | auto-increment | **PK** (`dispatch_items_pkey`) |
| `dispatch_id` | `INTEGER` | NO | — | **FK** → `dispatches(dispatch_id)` (`ON DELETE CASCADE`) |
| `batch_id` | `INTEGER` | NO | — | **FK** → `stock_batches(batch_id)` (`ON DELETE RESTRICT`) |
| `qty_dispatched` | `INTEGER` | NO | — | **CHECK** (`qty_dispatched > 0`); units allocated from batch |
| *(table constraint)* | `UNIQUE` | — | — | `uq_dispatch_items_pair`: `UNIQUE (dispatch_id, batch_id)` |

### 8. `audit_logs`
Append-only operational audit trail of state-changing actions.

| Column | Type | Null | Default | Constraints / Description |
| :--- | :--- | :---: | :--- | :--- |
| `log_id` | `SERIAL` | NO | auto-increment | **PK** (`audit_logs_pkey`) |
| `user_id` | `INTEGER` | NO | — | **FK** → `users(user_id)` (`ON DELETE RESTRICT`); acting user |
| `action_type` | `VARCHAR(50)` | NO | — | Event code (e.g., `POST_DISPATCH`, `CREATE_USER`, `DEACTIVATE_USER`) |
| `target_table` | `VARCHAR(50)` | NO | — | Affected database table (e.g., `dispatches`, `users`) |
| `target_id` | `INTEGER` | NO | — | **CHECK** (`target_id > 0`); primary key ID of target record |
| `details` | `TEXT` | YES | `NULL` | Human-readable event summary |
| `created_at` | `TIMESTAMP` | NO | `CURRENT_TIMESTAMP` | Exact timestamp of the logged operation |

### Database Indexes

| Index Name | Table | Definition | Purpose |
| :--- | :--- | :--- | :--- |
| `idx_stock_batches_fefo` | `stock_batches` | `(good_id, expiry_date ASC NULLS LAST) WHERE status = 'ACTIVE'` | Accelerates FEFO `SELECT ... FOR UPDATE` locking queries |
| `idx_dispatches_reporting` | `dispatches` | `(dispatch_date, status, municipality_id)` | Optimizes Detailed & Summary report filtering and grouping |
| `idx_relief_goods_category` | `relief_goods` | `(category_id)` | Accelerates catalog/category joins |
| `idx_dispatch_items_dispatch` | `dispatch_items` | `(dispatch_id)` | Accelerates waybill line-item lookups |
| `idx_dispatch_items_batch` | `dispatch_items` | `(batch_id)` | Accelerates batch-to-dispatch reporting joins |
| `idx_audit_logs_user_created` | `audit_logs` | `(user_id, created_at DESC)` | Accelerates chronological audit trail queries |
