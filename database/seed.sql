-- =============================================================================
-- CS 213 — SA 3: Disaster Relief Goods Allocation & Dispatch System
-- Phase 1: Synthetic Seed Data (PostgreSQL 14+)
--
-- Supports Section 4 Schema & Section 6 Test Plan (TC-01..TC-10, TC-12):
--   * TC-01 / TC-02 : Item code 'FFP-001' is intentionally NOT seeded so TC-01
--                     can create it cleanly and TC-02 can trigger UNIQUE error.
--   * TC-03 / TC-04 : Seeded ADMIN ('admin'), COORDINATOR ('coord1', 'coord2'),
--                     and inactive user ('inactive_user') with real bcrypt ($2b$10$) hashes.
--   * TC-05 / TC-06 : 'FFP-101' has BATCH-FFP-A (qty=5, +20d) & BATCH-FFP-B (qty=5, +45d)
--                     plus expired batches (BR-03 exclusion) for 7-unit FEFO split & rollback.
--   * TC-07         : 'RCE-101' has single active batch BATCH-RCE-CONC (qty_available=5)
--                     for two concurrent 4-unit dispatches using SELECT ... FOR UPDATE.
--   * TC-08         : Posted dispatches spaced at -25d, -10d, -6d, -3d plus DRAFT (-2d)
--                     and CANCELLED (-4d) records for date-range & status filtering.
--   * TC-09         : 'CAN-101' has 2 POSTED dispatches (20 + 10 = 30 units) and
--                     1 DRAFT dispatch (50 units, not deducted & excluded from reports).
--   * TC-10         : 'WTR-101' has threshold=50 with qty_available=35 and batch expiring
--                     in 7 days; 'MUN-002' (30 < 120) & 'MUN-004' (0 < 60) are under quota.
--   * TC-12         : Append-only audit_logs seeded with CREATE_USER, DEACTIVATE_USER,
--                     POST_DISPATCH, and CANCEL_DISPATCH entries.
--
-- Test Account Credentials (Development / Grading Only):
--   admin         / Admin@123  (role: ADMIN,       is_active: TRUE)
--   coord1        / Coord@123  (role: COORDINATOR, is_active: TRUE)
--   coord2        / Coord@123  (role: COORDINATOR, is_active: TRUE)
--   inactive_user / Coord@123  (role: COORDINATOR, is_active: FALSE)
-- =============================================================================

BEGIN;

-- Reset all tables and SERIAL sequences for deterministic, repeatable test runs
TRUNCATE TABLE
    audit_logs,
    dispatch_items,
    dispatches,
    stock_batches,
    relief_goods,
    categories,
    municipalities,
    users
RESTART IDENTITY CASCADE;

-- =============================================================================
-- 1. USERS (bcrypt cost=10, verified $2b$10$ hashes)
-- =============================================================================
INSERT INTO users (username, password_hash, full_name, role, is_active, created_at) VALUES
    (
        'admin',
        '$2b$10$FprdEx6m43LnJKKD2o6.c.TeL.jhA6RQt06ijd5Xi8QkbpQaSJu2G',
        'Maria Santos',
        'ADMIN',
        TRUE,
        CURRENT_TIMESTAMP - INTERVAL '40 days'
    ),
    (
        'coord1',
        '$2b$10$Y7PFjqDIqdxl5A7W/9cVtuqPLZisoLJM3FbXwroxJOIKGL/SOpvYm',
        'Juan Dela Cruz',
        'COORDINATOR',
        TRUE,
        CURRENT_TIMESTAMP - INTERVAL '35 days'
    ),
    (
        'coord2',
        '$2b$10$3SG.KRuSGfx0FUA.o1usjO7qbD8icvx8kh3LEa3.ZlKYEd6tvkcY2',
        'Ana Reyes',
        'COORDINATOR',
        TRUE,
        CURRENT_TIMESTAMP - INTERVAL '30 days'
    ),
    (
        'inactive_user',
        '$2b$10$uEBXAtwi7hGF4DqACWM/A.uvDyItiP9o3u9oWZlSSH299u9XaVfhu',
        'Carlos Mendoza',
        'COORDINATOR',
        FALSE,
        CURRENT_TIMESTAMP - INTERVAL '38 days'
    );

-- =============================================================================
-- 2. MUNICIPALITIES
-- Active under-quota targets for TC-10 / BR-07:
--   * MUN-002 (Guiuan)  : 30 posted units  < 120 quota (50-unit DRAFT excluded)
--   * MUN-004 (Basey)   :  0 posted units  <  60 quota (30-unit CANCELLED excluded)
-- Active quota-met municipalities:
--   * MUN-001 (Tacloban): 120 posted units >= 100 quota
--   * MUN-003 (Ormoc)   : 155 posted units >=  80 quota
-- Inactive municipality (excluded from active quota alerts per BR-07):
--   * MUN-005 (Palo)    :   0 posted units, is_active = FALSE
-- =============================================================================
INSERT INTO municipalities (muni_code, municipality_name, province, min_relief_quota, priority_level, is_active) VALUES
    ('MUN-001', 'Tacloban City', 'Leyte',         100, 'CRITICAL', TRUE),
    ('MUN-002', 'Guiuan',        'Eastern Samar', 120, 'CRITICAL', TRUE),
    ('MUN-003', 'Ormoc City',    'Leyte',          80, 'HIGH',     TRUE),
    ('MUN-004', 'Basey',         'Samar',          60, 'HIGH',     TRUE),
    ('MUN-005', 'Palo',          'Leyte',          50, 'NORMAL',   FALSE);

-- =============================================================================
-- 3. CATEGORIES (Physical Disaster Relief Goods Only)
-- =============================================================================
INSERT INTO categories (category_name, description) VALUES
    ('Food & Nutrition',    'Family food packs, rice sacks, canned goods, and ready-to-eat dry rations.'),
    ('Drinking Water',      'Potable bottled drinking water and sealed bulk drinking water cases.'),
    ('Hygiene & Sanitation','Personal hygiene kits, bath soap, detergent, towels, and sanitary supplies.'),
    ('Emergency Shelter',   'Heavy-duty emergency tarpaulins, woven relief blankets, and sleeping mats.');

-- =============================================================================
-- 4. RELIEF_GOODS
-- Note: 'FFP-001' is reserved for TC-01 (insert/update) & TC-02 (duplicate error).
-- =============================================================================
INSERT INTO relief_goods (item_code, item_name, category_id, unit_of_measure, is_perishable, min_reorder_threshold, status) VALUES
    (
        'FFP-101',
        'Family Food Pack (Standard)',
        (SELECT category_id FROM categories WHERE category_name = 'Food & Nutrition'),
        'pack',
        TRUE,
        5,
        'ACTIVE'
    ),
    (
        'WTR-101',
        'Bottled Drinking Water (6L Case)',
        (SELECT category_id FROM categories WHERE category_name = 'Drinking Water'),
        'case',
        TRUE,
        50,
        'ACTIVE'
    ),
    (
        'CAN-101',
        'Assorted Canned Goods Carton (24-Pack)',
        (SELECT category_id FROM categories WHERE category_name = 'Food & Nutrition'),
        'carton',
        TRUE,
        30,
        'ACTIVE'
    ),
    (
        'RCE-101',
        'Fortified Rice Sack (25kg)',
        (SELECT category_id FROM categories WHERE category_name = 'Food & Nutrition'),
        'sack',
        TRUE,
        2,
        'ACTIVE'
    ),
    (
        'HYG-101',
        'Family Hygiene Kit',
        (SELECT category_id FROM categories WHERE category_name = 'Hygiene & Sanitation'),
        'kit',
        TRUE,
        40,
        'ACTIVE'
    ),
    (
        'SHL-101',
        'Heavy-Duty Emergency Tarpaulin (4m x 6m)',
        (SELECT category_id FROM categories WHERE category_name = 'Emergency Shelter'),
        'piece',
        FALSE,
        30,
        'ACTIVE'
    ),
    (
        'BLK-101',
        'Thermal Relief Blanket (Woven)',
        (SELECT category_id FROM categories WHERE category_name = 'Emergency Shelter'),
        'piece',
        FALSE,
        25,
        'ACTIVE'
    ),
    (
        'MAT-101',
        'Foldable Sleeping Mat (Legacy Stock)',
        (SELECT category_id FROM categories WHERE category_name = 'Emergency Shelter'),
        'piece',
        FALSE,
        20,
        'INACTIVE'
    );

-- =============================================================================
-- 5. STOCK_BATCHES
-- Inventory Integrity Invariant:
--   For every batch, qty_available = qty_received - SUM(POSTED dispatch_items).
--   DRAFT and CANCELLED dispatches NEVER deduct qty_available (BR-06).
-- =============================================================================
INSERT INTO stock_batches (batch_code, good_id, warehouse_hub, qty_received, qty_available, expiry_date, received_at, status) VALUES
    -- FFP-101: Expired batches (must be excluded by FEFO per BR-03) + TC-05/TC-06 FEFO split pair
    (
        'BATCH-FFP-EXP',
        (SELECT good_id FROM relief_goods WHERE item_code = 'FFP-101'),
        'Central Hub - Tacloban Warehouse A',
        15, 15,
        CURRENT_DATE - 10,
        CURRENT_TIMESTAMP - INTERVAL '60 days',
        'EXPIRED'
    ),
    (
        'BATCH-FFP-EXP2',
        (SELECT good_id FROM relief_goods WHERE item_code = 'FFP-101'),
        'Central Hub - Tacloban Warehouse A',
        10, 10,
        CURRENT_DATE - 2,
        CURRENT_TIMESTAMP - INTERVAL '45 days',
        'ACTIVE'
    ),
    (
        'BATCH-FFP-A',
        (SELECT good_id FROM relief_goods WHERE item_code = 'FFP-101'),
        'Central Hub - Tacloban Warehouse A',
        5, 5,
        CURRENT_DATE + 20,
        CURRENT_TIMESTAMP - INTERVAL '15 days',
        'ACTIVE'
    ),
    (
        'BATCH-FFP-B',
        (SELECT good_id FROM relief_goods WHERE item_code = 'FFP-101'),
        'Central Hub - Tacloban Warehouse A',
        5, 5,
        CURRENT_DATE + 45,
        CURRENT_TIMESTAMP - INTERVAL '10 days',
        'ACTIVE'
    ),

    -- WTR-101: TC-10 Low Stock (35 <= 50 threshold) & Expiring in 7 days (<= 14 days)
    -- 100 received - 65 posted (WB-2026-0002) = 35 available
    (
        'BATCH-WTR-001',
        (SELECT good_id FROM relief_goods WHERE item_code = 'WTR-101'),
        'Central Hub - Tacloban Warehouse B',
        100, 35,
        CURRENT_DATE + 7,
        CURRENT_TIMESTAMP - INTERVAL '20 days',
        'ACTIVE'
    ),

    -- CAN-101: TC-09 Summary Report target
    -- 120 received - 20 posted (WB-2026-0003) - 10 posted (WB-2026-0004) = 90 available
    -- (50 units in DRAFT WB-2026-0005 are NOT deducted)
    (
        'BATCH-CAN-001',
        (SELECT good_id FROM relief_goods WHERE item_code = 'CAN-101'),
        'Regional Depot - Palo Annex',
        120, 90,
        CURRENT_DATE + 180,
        CURRENT_TIMESTAMP - INTERVAL '18 days',
        'ACTIVE'
    ),

    -- RCE-101: Historical depleted batch + TC-07 concurrency target (single active batch, qty=5)
    -- BATCH-RCE-DEP: 60 received - 60 posted (WB-2026-0001) = 0 available (DEPLETED)
    (
        'BATCH-RCE-DEP',
        (SELECT good_id FROM relief_goods WHERE item_code = 'RCE-101'),
        'Central Hub - Tacloban Warehouse A',
        60, 0,
        CURRENT_DATE + 60,
        CURRENT_TIMESTAMP - INTERVAL '30 days',
        'DEPLETED'
    ),
    (
        'BATCH-RCE-CONC',
        (SELECT good_id FROM relief_goods WHERE item_code = 'RCE-101'),
        'Central Hub - Tacloban Warehouse A',
        5, 5,
        CURRENT_DATE + 90,
        CURRENT_TIMESTAMP - INTERVAL '5 days',
        'ACTIVE'
    ),

    -- HYG-101: Expiring in 10 days (RPT-03 alert) + fresh backup batch (total active=140 > 40)
    -- BATCH-HYG-001: 100 received - 40 posted (WB-2026-0002) = 60 available
    (
        'BATCH-HYG-001',
        (SELECT good_id FROM relief_goods WHERE item_code = 'HYG-101'),
        'Regional Depot - Palo Annex',
        100, 60,
        CURRENT_DATE + 10,
        CURRENT_TIMESTAMP - INTERVAL '22 days',
        'ACTIVE'
    ),
    (
        'BATCH-HYG-002',
        (SELECT good_id FROM relief_goods WHERE item_code = 'HYG-101'),
        'Regional Depot - Palo Annex',
        80, 80,
        CURRENT_DATE + 240,
        CURRENT_TIMESTAMP - INTERVAL '8 days',
        'ACTIVE'
    ),

    -- SHL-101: Non-perishable (expiry_date IS NULL)
    -- 150 received - 60 posted (WB-2026-0001) = 90 available
    -- (30 units in CANCELLED WB-2026-0006 are NOT deducted)
    (
        'BATCH-SHL-001',
        (SELECT good_id FROM relief_goods WHERE item_code = 'SHL-101'),
        'Shelter Staging Yard - Ormoc',
        150, 90,
        NULL,
        CURRENT_TIMESTAMP - INTERVAL '32 days',
        'ACTIVE'
    ),

    -- BLK-101: Non-perishable (expiry_date IS NULL) at exact reorder threshold (25 <= 25)
    -- 75 received - 50 posted (WB-2026-0002) = 25 available
    (
        'BATCH-BLK-001',
        (SELECT good_id FROM relief_goods WHERE item_code = 'BLK-101'),
        'Shelter Staging Yard - Ormoc',
        75, 25,
        NULL,
        CURRENT_TIMESTAMP - INTERVAL '28 days',
        'ACTIVE'
    );

-- =============================================================================
-- 6. DISPATCHES (Waybill Headers)
-- =============================================================================
INSERT INTO dispatches (waybill_code, municipality_id, dispatched_by, dispatch_date, status, remarks) VALUES
    (
        'WB-2026-0001',
        (SELECT municipality_id FROM municipalities WHERE muni_code = 'MUN-001'),
        (SELECT user_id FROM users WHERE username = 'coord1'),
        CURRENT_TIMESTAMP - INTERVAL '25 days',
        'POSTED',
        'Initial emergency deployment — Typhoon relief wave 1 (out-of-range for 14-day TC-08 window)'
    ),
    (
        'WB-2026-0002',
        (SELECT municipality_id FROM municipalities WHERE muni_code = 'MUN-003'),
        (SELECT user_id FROM users WHERE username = 'coord1'),
        CURRENT_TIMESTAMP - INTERVAL '10 days',
        'POSTED',
        'Water, hygiene, and blanket replenishment for Ormoc evacuation centers'
    ),
    (
        'WB-2026-0003',
        (SELECT municipality_id FROM municipalities WHERE muni_code = 'MUN-002'),
        (SELECT user_id FROM users WHERE username = 'coord2'),
        CURRENT_TIMESTAMP - INTERVAL '6 days',
        'POSTED',
        'Canned goods relief allocation — Wave 1 (TC-09 posted dispatch #1: 20 cartons)'
    ),
    (
        'WB-2026-0004',
        (SELECT municipality_id FROM municipalities WHERE muni_code = 'MUN-002'),
        (SELECT user_id FROM users WHERE username = 'coord1'),
        CURRENT_TIMESTAMP - INTERVAL '3 days',
        'POSTED',
        'Canned goods relief allocation — Wave 2 (TC-09 posted dispatch #2: 10 cartons)'
    ),
    (
        'WB-2026-0005',
        (SELECT municipality_id FROM municipalities WHERE muni_code = 'MUN-002'),
        (SELECT user_id FROM users WHERE username = 'coord2'),
        CURRENT_TIMESTAMP - INTERVAL '2 days',
        'DRAFT',
        'Pending draft allocation (TC-08/TC-09: 50 cartons must NOT deduct stock or enter reports)'
    ),
    (
        'WB-2026-0006',
        (SELECT municipality_id FROM municipalities WHERE muni_code = 'MUN-004'),
        (SELECT user_id FROM users WHERE username = 'coord1'),
        CURRENT_TIMESTAMP - INTERVAL '4 days',
        'CANCELLED',
        'Cancelled due to impassable bridge; excluded from stock deductions and reports (BR-06/TC-08)'
    );

-- =============================================================================
-- 7. DISPATCH_ITEMS (Waybill Line Items)
-- =============================================================================
INSERT INTO dispatch_items (dispatch_id, batch_id, qty_dispatched) VALUES
    -- WB-2026-0001 (POSTED -> MUN-001 Tacloban: 120 units total)
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0001'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-RCE-DEP'),
        60
    ),
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0001'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-SHL-001'),
        60
    ),

    -- WB-2026-0002 (POSTED -> MUN-003 Ormoc: 155 units total)
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0002'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-WTR-001'),
        65
    ),
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0002'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-HYG-001'),
        40
    ),
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0002'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-BLK-001'),
        50
    ),

    -- WB-2026-0003 (POSTED -> MUN-002 Guiuan: 20 cartons CAN-101)
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0003'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-CAN-001'),
        20
    ),

    -- WB-2026-0004 (POSTED -> MUN-002 Guiuan: 10 cartons CAN-101)
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0004'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-CAN-001'),
        10
    ),

    -- WB-2026-0005 (DRAFT -> MUN-002 Guiuan: 50 cartons CAN-101, NOT deducted)
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0005'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-CAN-001'),
        50
    ),

    -- WB-2026-0006 (CANCELLED -> MUN-004 Basey: 30 tarpaulins SHL-101, NOT deducted)
    (
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0006'),
        (SELECT batch_id FROM stock_batches WHERE batch_code = 'BATCH-SHL-001'),
        30
    );

-- =============================================================================
-- 8. AUDIT_LOGS (Append-Only Historical Trail for SEC-03 / TC-12)
-- =============================================================================
INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details, created_at) VALUES
    (
        (SELECT user_id FROM users WHERE username = 'admin'),
        'CREATE_USER',
        'users',
        (SELECT user_id FROM users WHERE username = 'coord1'),
        'Created Logistics Coordinator account: coord1 (Juan Dela Cruz)',
        CURRENT_TIMESTAMP - INTERVAL '35 days'
    ),
    (
        (SELECT user_id FROM users WHERE username = 'admin'),
        'CREATE_USER',
        'users',
        (SELECT user_id FROM users WHERE username = 'coord2'),
        'Created Logistics Coordinator account: coord2 (Ana Reyes)',
        CURRENT_TIMESTAMP - INTERVAL '30 days'
    ),
    (
        (SELECT user_id FROM users WHERE username = 'admin'),
        'DEACTIVATE_USER',
        'users',
        (SELECT user_id FROM users WHERE username = 'inactive_user'),
        'Deactivated coordinator account: inactive_user (Carlos Mendoza)',
        CURRENT_TIMESTAMP - INTERVAL '28 days'
    ),
    (
        (SELECT user_id FROM users WHERE username = 'coord1'),
        'POST_DISPATCH',
        'dispatches',
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0001'),
        'Posted waybill WB-2026-0001 to Tacloban City (120 units across 2 batches)',
        CURRENT_TIMESTAMP - INTERVAL '25 days'
    ),
    (
        (SELECT user_id FROM users WHERE username = 'coord1'),
        'POST_DISPATCH',
        'dispatches',
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0002'),
        'Posted waybill WB-2026-0002 to Ormoc City (155 units across 3 batches)',
        CURRENT_TIMESTAMP - INTERVAL '10 days'
    ),
    (
        (SELECT user_id FROM users WHERE username = 'coord2'),
        'POST_DISPATCH',
        'dispatches',
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0003'),
        'Posted waybill WB-2026-0003 to Guiuan (20 cartons CAN-101)',
        CURRENT_TIMESTAMP - INTERVAL '6 days'
    ),
    (
        (SELECT user_id FROM users WHERE username = 'coord1'),
        'CANCEL_DISPATCH',
        'dispatches',
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0006'),
        'Cancelled waybill WB-2026-0006 for Basey due to impassable bridge; no stock deducted',
        CURRENT_TIMESTAMP - INTERVAL '4 days'
    ),
    (
        (SELECT user_id FROM users WHERE username = 'coord1'),
        'POST_DISPATCH',
        'dispatches',
        (SELECT dispatch_id FROM dispatches WHERE waybill_code = 'WB-2026-0004'),
        'Posted waybill WB-2026-0004 to Guiuan (10 cartons CAN-101)',
        CURRENT_TIMESTAMP - INTERVAL '3 days'
    );

COMMIT;
