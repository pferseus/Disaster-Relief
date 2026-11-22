-- =============================================================================
-- CS 213 — SA 3: Disaster Relief Goods Allocation & Dispatch System
-- Phase 1: Physical Relational Schema (PostgreSQL 14+)
--
-- Scope & Restrictions (per Project Plan Sections 1 & 4):
--   * Domain: Physical disaster relief goods ONLY (no medical/cold-chain).
--   * No ORMs; all application queries use raw, parameterized SQL.
--   * DBMS-level integrity: PK, FK, UNIQUE, NOT NULL, and CHECK constraints.
--   * No Data Marts, star-schema summary tables, or ETL pipelines.
--   * 8-table 3NF schema matching Physical ERD and Section 4 specification.
-- =============================================================================

BEGIN;

-- Drop existing tables in reverse dependency order for clean re-initialization
DROP TABLE IF EXISTS audit_logs CASCADE;
DROP TABLE IF EXISTS dispatch_items CASCADE;
DROP TABLE IF EXISTS dispatches CASCADE;
DROP TABLE IF EXISTS stock_batches CASCADE;
DROP TABLE IF EXISTS relief_goods CASCADE;
DROP TABLE IF EXISTS categories CASCADE;
DROP TABLE IF EXISTS municipalities CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- =============================================================================
-- 1. USERS
-- Stores Administrator and Logistics Coordinator accounts (SEC-01, SEC-02, BR-01, BR-02).
-- =============================================================================
CREATE TABLE users (
    user_id       SERIAL       PRIMARY KEY,
    username      VARCHAR(50)  NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name     VARCHAR(100) NOT NULL,
    role          VARCHAR(20)  NOT NULL,
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_users_username UNIQUE (username),
    CONSTRAINT chk_users_role    CHECK (role IN ('ADMIN', 'COORDINATOR'))
);

-- =============================================================================
-- 2. MUNICIPALITIES
-- Recipient municipalities and minimum relief quotas (BR-01, BR-07, RPT-03).
-- =============================================================================
CREATE TABLE municipalities (
    municipality_id   SERIAL       PRIMARY KEY,
    muni_code         VARCHAR(20)  NOT NULL,
    municipality_name VARCHAR(100) NOT NULL,
    province          VARCHAR(100) NOT NULL,
    min_relief_quota  INTEGER      NOT NULL,
    priority_level    VARCHAR(20)  NOT NULL DEFAULT 'NORMAL',
    is_active         BOOLEAN      NOT NULL DEFAULT TRUE,

    CONSTRAINT uq_municipalities_muni_code      UNIQUE (muni_code),
    CONSTRAINT chk_municipalities_min_quota     CHECK (min_relief_quota >= 0),
    CONSTRAINT chk_municipalities_priority      CHECK (priority_level IN ('LOW', 'NORMAL', 'HIGH', 'CRITICAL'))
);

-- =============================================================================
-- 3. CATEGORIES
-- High-level classification for physical disaster relief goods.
-- =============================================================================
CREATE TABLE categories (
    category_id   SERIAL      PRIMARY KEY,
    category_name VARCHAR(50) NOT NULL,
    description   TEXT,

    CONSTRAINT uq_categories_name UNIQUE (category_name)
);

-- =============================================================================
-- 4. RELIEF_GOODS
-- Master catalog of physical relief items (FR-01, BR-02, BR-07, TC-01, TC-02).
-- =============================================================================
CREATE TABLE relief_goods (
    good_id               SERIAL       PRIMARY KEY,
    item_code             VARCHAR(30)  NOT NULL,
    item_name             VARCHAR(100) NOT NULL,
    category_id           INTEGER      NOT NULL,
    unit_of_measure       VARCHAR(20)  NOT NULL,
    is_perishable         BOOLEAN      NOT NULL DEFAULT TRUE,
    min_reorder_threshold INTEGER      NOT NULL DEFAULT 10,
    status                VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT uq_relief_goods_item_code  UNIQUE (item_code),
    CONSTRAINT fk_relief_goods_category   FOREIGN KEY (category_id)
        REFERENCES categories(category_id) ON DELETE RESTRICT,
    CONSTRAINT chk_relief_goods_threshold CHECK (min_reorder_threshold >= 0),
    CONSTRAINT chk_relief_goods_status    CHECK (status IN ('ACTIVE', 'INACTIVE'))
);

-- =============================================================================
-- 5. STOCK_BATCHES
-- Lot/batch-level inventory with expiration dates for FEFO allocation
-- (FR-01, BR-03, BR-04, TRX-01, TRX-02, TC-05, TC-07, TC-10).
-- =============================================================================
CREATE TABLE stock_batches (
    batch_id      SERIAL       PRIMARY KEY,
    batch_code    VARCHAR(50)  NOT NULL,
    good_id       INTEGER      NOT NULL,
    warehouse_hub VARCHAR(100) NOT NULL,
    qty_received  INTEGER      NOT NULL,
    qty_available INTEGER      NOT NULL,
    expiry_date   DATE         NULL,
    received_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status        VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT uq_stock_batches_batch_code UNIQUE (batch_code),
    CONSTRAINT fk_stock_batches_good       FOREIGN KEY (good_id)
        REFERENCES relief_goods(good_id) ON DELETE RESTRICT,
    CONSTRAINT chk_stock_batches_received  CHECK (qty_received > 0),
    CONSTRAINT chk_stock_batches_available CHECK (qty_available >= 0 AND qty_available <= qty_received),
    CONSTRAINT chk_stock_batches_status    CHECK (status IN ('ACTIVE', 'EXPIRED', 'DEPLETED'))
);

-- =============================================================================
-- 6. DISPATCHES
-- Relief dispatch waybill headers supporting DRAFT, POSTED, and CANCELLED
-- states (FR-02, BR-05, BR-06, RPT-01, RPT-02, TC-05, TC-06, TC-08, TC-09).
-- =============================================================================
CREATE TABLE dispatches (
    dispatch_id     SERIAL      PRIMARY KEY,
    waybill_code    VARCHAR(50) NOT NULL,
    municipality_id INTEGER     NOT NULL,
    dispatched_by   INTEGER     NOT NULL,
    dispatch_date   TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status          VARCHAR(20) NOT NULL,
    remarks         TEXT,

    CONSTRAINT uq_dispatches_waybill_code UNIQUE (waybill_code),
    CONSTRAINT fk_dispatches_municipality FOREIGN KEY (municipality_id)
        REFERENCES municipalities(municipality_id) ON DELETE RESTRICT,
    CONSTRAINT fk_dispatches_user         FOREIGN KEY (dispatched_by)
        REFERENCES users(user_id) ON DELETE RESTRICT,
    CONSTRAINT chk_dispatches_status      CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED'))
);

-- =============================================================================
-- 7. DISPATCH_ITEMS
-- Associative line-item table resolving M:N between DISPATCHES and STOCK_BATCHES
-- (FR-02, BR-03, BR-05, TRX-01, TC-05, TC-09).
-- =============================================================================
CREATE TABLE dispatch_items (
    dispatch_item_id SERIAL  PRIMARY KEY,
    dispatch_id      INTEGER NOT NULL,
    batch_id         INTEGER NOT NULL,
    qty_dispatched   INTEGER NOT NULL,

    CONSTRAINT fk_dispatch_items_dispatch FOREIGN KEY (dispatch_id)
        REFERENCES dispatches(dispatch_id) ON DELETE CASCADE,
    CONSTRAINT fk_dispatch_items_batch    FOREIGN KEY (batch_id)
        REFERENCES stock_batches(batch_id) ON DELETE RESTRICT,
    CONSTRAINT uq_dispatch_items_pair     UNIQUE (dispatch_id, batch_id),
    CONSTRAINT chk_dispatch_items_qty     CHECK (qty_dispatched > 0)
);

-- =============================================================================
-- 8. AUDIT_LOGS
-- Append-only trail of state-changing operations (SEC-03, BR-01, BR-05, TC-12).
-- =============================================================================
CREATE TABLE audit_logs (
    log_id       SERIAL      PRIMARY KEY,
    user_id      INTEGER     NOT NULL,
    action_type  VARCHAR(50) NOT NULL,
    target_table VARCHAR(50) NOT NULL,
    target_id    INTEGER     NOT NULL,
    details      TEXT,
    created_at   TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_audit_logs_user      FOREIGN KEY (user_id)
        REFERENCES users(user_id) ON DELETE RESTRICT,
    CONSTRAINT chk_audit_logs_target   CHECK (target_id > 0)
);

-- =============================================================================
-- INDEXES FOR FEFO LOCKING AND OPERATIONAL REPORTING OPTIMIZATION
-- =============================================================================

-- Section 4 Required Partial Composite Index: accelerates FEFO SELECT ... FOR UPDATE
CREATE INDEX idx_stock_batches_fefo
    ON stock_batches(good_id, expiry_date ASC NULLS LAST)
    WHERE status = 'ACTIVE';

-- Section 4 Required Composite Index: accelerates Detailed & Summary report filtering
CREATE INDEX idx_dispatches_reporting
    ON dispatches(dispatch_date, status, municipality_id);

-- Supporting Foreign Key & Lookup Indexes for joins and audit review
CREATE INDEX idx_relief_goods_category
    ON relief_goods(category_id);

CREATE INDEX idx_dispatch_items_dispatch
    ON dispatch_items(dispatch_id);

CREATE INDEX idx_dispatch_items_batch
    ON dispatch_items(batch_id);

CREATE INDEX idx_audit_logs_user_created
    ON audit_logs(user_id, created_at DESC);

COMMIT;

-- =============================================================================
-- LEAST-PRIVILEGE APPLICATION ROLE TEMPLATE (Run separately as DB administrator)
-- Enforces Section 1 (least-privilege DB user) & SEC-03 (append-only audit_logs):
--
--   CREATE ROLE relief_app_user LOGIN PASSWORD 'change_me_in_env';
--   GRANT CONNECT ON DATABASE disaster_relief TO relief_app_user;
--   GRANT USAGE ON SCHEMA public TO relief_app_user;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON
--       users, municipalities, categories, relief_goods,
--       stock_batches, dispatches, dispatch_items
--   TO relief_app_user;
--   GRANT SELECT, INSERT ON audit_logs TO relief_app_user;
--   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO relief_app_user;
-- =============================================================================
