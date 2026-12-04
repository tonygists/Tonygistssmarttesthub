-- Migration: 0003_restoration_auth_sync_and_fees.sql
-- Safe, backward-compatible additive migration ONLY.
-- NEVER drops tables, NEVER truncates or overwrites existing records.

-- 1. Explicit Admin Account Deletion Audit Tombstones
-- Used to distinguish real admin account deletion from auth/UID sync misses.
CREATE TABLE IF NOT EXISTS account_deletions (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL DEFAULT '',
    role TEXT DEFAULT '',
    deleted_by TEXT DEFAULT '',
    deleted_at TEXT NOT NULL,
    reason TEXT DEFAULT 'admin_deleted',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_account_deletions_email ON account_deletions(LOWER(email));

-- 2. School Fee Structures Table (if not already created)
CREATE TABLE IF NOT EXISTS fee_structures (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT '',
    school_name TEXT DEFAULT '',
    class_level TEXT DEFAULT '',
    academic_session TEXT DEFAULT '',
    term TEXT DEFAULT '',
    total_amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'NGN',
    items_json TEXT DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_fee_structures_school ON fee_structures(school_id);

-- 3. School Fee Transactions & Official Receipts Table (if not already created)
CREATE TABLE IF NOT EXISTS fee_transactions (
    id TEXT PRIMARY KEY,
    reference TEXT UNIQUE NOT NULL,
    receipt_number TEXT DEFAULT '',
    student_id TEXT DEFAULT '',
    student_email TEXT NOT NULL DEFAULT '',
    student_name TEXT DEFAULT '',
    school_id TEXT DEFAULT '',
    school_name TEXT DEFAULT '',
    academic_session TEXT DEFAULT '',
    term TEXT DEFAULT '',
    amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'NGN',
    status TEXT NOT NULL DEFAULT 'PAID',
    payment_method TEXT DEFAULT '',
    paid_at TEXT NOT NULL,
    r2_object_key TEXT DEFAULT '',
    items_json TEXT DEFAULT '[]',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_fee_tx_ref ON fee_transactions(reference);
CREATE INDEX IF NOT EXISTS idx_fee_tx_email ON fee_transactions(LOWER(student_email));
CREATE INDEX IF NOT EXISTS idx_fee_tx_student ON fee_transactions(student_id);
CREATE INDEX IF NOT EXISTS idx_fee_tx_school ON fee_transactions(school_id);

-- 4. Performance & Case-Insensitive Lookup Indexes on Existing Tables
CREATE INDEX IF NOT EXISTS idx_generic_collection_doc ON generic_documents(collection_name, doc_id);
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_students_email_lower ON students(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_staff_email_lower ON staff(LOWER(email));
