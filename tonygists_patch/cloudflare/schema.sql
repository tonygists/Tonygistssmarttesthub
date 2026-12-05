-- =========================================================================
-- CLOUDFLARE D1 DATABASE SCHEMA FOR TONY GISTS SMART TEST HUB (STH)
-- Primary Relational & Structured Database replacing Firebase / Firestore
-- =========================================================================

-- 1. USERS & AUTHENTICATION TABLE
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'student', -- 'admin', 'staff', 'student'
    approval_status TEXT NOT NULL DEFAULT 'pending', -- 'approved', 'pending', 'declined'
    department TEXT,
    school_id TEXT,
    school_name TEXT,
    reg_number TEXT,
    phone TEXT,
    avatar_url TEXT,
    password_hash TEXT,
    auth_provider TEXT DEFAULT 'google', -- 'google', 'pin', 'email_password'
    session_token TEXT,
    last_login_at TEXT,
    joined_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    metadata_json TEXT -- Preserves all arbitrary/nested document fields without loss
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_school_id ON users(school_id);
CREATE INDEX IF NOT EXISTS idx_users_approval_status ON users(approval_status);
CREATE INDEX IF NOT EXISTS idx_users_reg_number ON users(reg_number);

-- 2. ACCESS PINS TABLE (High-Integrity Concurrency & Usage Limits)
CREATE TABLE IF NOT EXISTS access_pins (
    id TEXT PRIMARY KEY, -- PIN record identifier (e.g. 'PIN-8333MB')
    pin_code TEXT UNIQUE NOT NULL,
    assigned_to_type TEXT NOT NULL DEFAULT 'candidate', -- 'candidate', 'school', 'admin', 'general'
    assigned_to_id TEXT DEFAULT '',
    assigned_to_email TEXT DEFAULT '',
    school_id TEXT DEFAULT '',
    usage_limit INTEGER NOT NULL DEFAULT 1,
    used_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active', -- 'active', 'expired', 'revoked', 'disabled'
    expires_at TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    used_by_json TEXT DEFAULT '[]', -- Array of { email: string, usedAt: string }
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_pins_code ON access_pins(pin_code);
CREATE INDEX IF NOT EXISTS idx_pins_email ON access_pins(assigned_to_email);
CREATE INDEX IF NOT EXISTS idx_pins_school ON access_pins(school_id);
CREATE INDEX IF NOT EXISTS idx_pins_status ON access_pins(status);
CREATE INDEX IF NOT EXISTS idx_pins_type ON access_pins(assigned_to_type);

-- 3. PIN REDEMPTIONS AUDIT TRAIL (Transaction Record for concurrent redemptions)
CREATE TABLE IF NOT EXISTS pin_redemptions (
    id TEXT PRIMARY KEY,
    pin_code TEXT NOT NULL,
    user_email TEXT NOT NULL,
    redeemed_at TEXT NOT NULL,
    ip_address TEXT DEFAULT '',
    user_agent TEXT DEFAULT '',
    session_id TEXT DEFAULT '',
    metadata_json TEXT,
    FOREIGN KEY (pin_code) REFERENCES access_pins(pin_code) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pin_redemptions_code ON pin_redemptions(pin_code);
CREATE INDEX IF NOT EXISTS idx_pin_redemptions_email ON pin_redemptions(user_email);

-- 4. CERTIFICATES TABLE (Official Digital Academic Credentials)
CREATE TABLE IF NOT EXISTS certificates (
    id TEXT PRIMARY KEY, -- Certificate ID (e.g. 'cert_1782820116369')
    certificate_number TEXT UNIQUE NOT NULL, -- Official serial (e.g. 'TGH-2026-VSQPB9')
    student_id TEXT DEFAULT '',
    student_name TEXT NOT NULL,
    student_email TEXT NOT NULL,
    course_title TEXT NOT NULL,
    score_percent REAL DEFAULT 0,
    grade TEXT DEFAULT 'Pass',
    issue_date TEXT NOT NULL,
    issued_by TEXT NOT NULL DEFAULT 'tonygists@gmail.com',
    school_id TEXT DEFAULT '',
    school_name TEXT DEFAULT '',
    school_address TEXT DEFAULT '',
    remarks TEXT DEFAULT '',
    student_signature_url TEXT DEFAULT '',
    student_passport_photo_url TEXT DEFAULT '',
    certificate_pdf_url TEXT DEFAULT '',
    r2_object_key TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active', -- 'active', 'revoked'
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_cert_number ON certificates(certificate_number);
CREATE INDEX IF NOT EXISTS idx_cert_student_email ON certificates(student_email);
CREATE INDEX IF NOT EXISTS idx_cert_student_id ON certificates(student_id);
CREATE INDEX IF NOT EXISTS idx_cert_course ON certificates(course_title);
CREATE INDEX IF NOT EXISTS idx_cert_school ON certificates(school_id);

-- 5. CERTIFICATE REQUESTS TABLE (Student/Staff submissions awaiting approval)
CREATE TABLE IF NOT EXISTS certificate_requests (
    id TEXT PRIMARY KEY,
    candidate_name TEXT NOT NULL,
    candidate_email TEXT NOT NULL,
    phone TEXT DEFAULT '',
    course_title TEXT NOT NULL,
    score_percent REAL,
    grade TEXT,
    remarks TEXT,
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
    assigned_cert_number TEXT DEFAULT '',
    submitted_at TEXT NOT NULL,
    reviewed_at TEXT,
    reviewed_by TEXT,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_cert_req_email ON certificate_requests(candidate_email);
CREATE INDEX IF NOT EXISTS idx_cert_req_status ON certificate_requests(status);

-- 6. VIRTUAL & LIVE CLASSROOMS TABLE
CREATE TABLE IF NOT EXISTS classrooms (
    id TEXT PRIMARY KEY, -- e.g. 'cls_k0xlk2a'
    code TEXT UNIQUE NOT NULL, -- e.g. 'CLS-9844'
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    subject TEXT DEFAULT '',
    class_level TEXT DEFAULT '',
    host_email TEXT DEFAULT '',
    host_name TEXT DEFAULT '',
    is_locked INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'scheduled', -- 'scheduled', 'live', 'ended', 'deleted'
    is_deleted INTEGER NOT NULL DEFAULT 0,
    scheduled_at TEXT DEFAULT '',
    started_at TEXT DEFAULT '',
    ended_at TEXT DEFAULT '',
    deleted_at TEXT DEFAULT '',
    deleted_by TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_classrooms_code ON classrooms(code);
CREATE INDEX IF NOT EXISTS idx_classrooms_host ON classrooms(host_email);
CREATE INDEX IF NOT EXISTS idx_classrooms_status ON classrooms(status);
CREATE INDEX IF NOT EXISTS idx_classrooms_is_deleted ON classrooms(is_deleted);

-- 7. CLASSROOM TOMBSTONES (Permanent tombstone preservation for links & codes)
CREATE TABLE IF NOT EXISTS classroom_tombstones (
    classroom_id TEXT PRIMARY KEY,
    classroom_code TEXT DEFAULT '',
    title TEXT DEFAULT '',
    deleted_at TEXT NOT NULL,
    deleted_by TEXT DEFAULT '',
    is_deleted INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_tombstones_code ON classroom_tombstones(classroom_code);

-- 8. CLASSROOM MATERIALS & NOTES TABLE
CREATE TABLE IF NOT EXISTS classroom_materials (
    id TEXT PRIMARY KEY,
    classroom_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    file_url TEXT DEFAULT '',
    file_type TEXT DEFAULT 'note', -- 'note', 'pdf', 'image', 'document'
    content TEXT DEFAULT '',
    linked_exam_id TEXT DEFAULT '',
    uploaded_by TEXT DEFAULT 'host',
    uploaded_by_name TEXT DEFAULT 'Host',
    uploaded_at TEXT NOT NULL,
    metadata_json TEXT,
    FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_materials_classroom ON classroom_materials(classroom_id);

-- 9. LIVE CLASSROOM PARTICIPANTS & PRESENCE
CREATE TABLE IF NOT EXISTS classroom_participants (
    id TEXT PRIMARY KEY,
    classroom_id TEXT NOT NULL,
    user_id TEXT DEFAULT '',
    user_email TEXT NOT NULL,
    user_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'student', -- 'host', 'student', 'observer'
    status TEXT NOT NULL DEFAULT 'active', -- 'active', 'left', 'kicked'
    joined_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    metadata_json TEXT,
    FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_participants_classroom ON classroom_participants(classroom_id);
CREATE INDEX IF NOT EXISTS idx_participants_email ON classroom_participants(user_email);

-- 10. SCHOOLS TABLE
CREATE TABLE IF NOT EXISTS schools (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT DEFAULT '',
    address TEXT DEFAULT '',
    logo_url TEXT DEFAULT '',
    contact_email TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT DEFAULT '',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_schools_name ON schools(name);

-- 11. CLASSES TABLE (Grade levels: JSS1, JSS2, SS1, etc.)
CREATE TABLE IF NOT EXISTS classes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    school_id TEXT DEFAULT '',
    created_at TEXT DEFAULT '',
    metadata_json TEXT
);

-- 12. STUDENTS TABLE (Candidate Profiles)
CREATE TABLE IF NOT EXISTS students (
    id TEXT PRIMARY KEY,
    student_id TEXT DEFAULT '', -- e.g. TG/STU/2026/529636
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    department TEXT DEFAULT '',
    class_level TEXT DEFAULT '',
    school_id TEXT DEFAULT '',
    school_name TEXT DEFAULT '',
    passport_photo TEXT DEFAULT '',
    signature TEXT DEFAULT '',
    barcode_value TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT DEFAULT '',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_students_email ON students(email);
CREATE INDEX IF NOT EXISTS idx_students_id ON students(student_id);
CREATE INDEX IF NOT EXISTS idx_students_school ON students(school_id);

-- 13. STAFF TABLE (Faculty, Teachers & Staff)
CREATE TABLE IF NOT EXISTS staff (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    role TEXT DEFAULT 'staff',
    department TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    workplace_address TEXT DEFAULT '',
    passport_photo TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT DEFAULT '',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_staff_email ON staff(email);

-- 14. EXAMS TABLE (CBT Examinations & Assessments)
CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subject TEXT DEFAULT '',
    class_level TEXT DEFAULT '',
    duration_minutes INTEGER DEFAULT 60,
    passing_score INTEGER DEFAULT 50,
    status TEXT DEFAULT 'published', -- 'draft', 'published', 'archived'
    created_by TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT DEFAULT '',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_exams_subject ON exams(subject);
CREATE INDEX IF NOT EXISTS idx_exams_class ON exams(class_level);

-- 15. QUESTIONS TABLE (Examination questions pool)
CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    text TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'mcq', -- 'mcq', 'theory'
    options_json TEXT DEFAULT '[]', -- JSON array of { key: 'A', text: '...' }
    correct_option TEXT DEFAULT '',
    correct_answer_text TEXT DEFAULT '',
    points REAL DEFAULT 1,
    explanation TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_questions_exam_id ON questions(exam_id);

-- 16. EXAM RESULTS & SUBMISSIONS TABLE
CREATE TABLE IF NOT EXISTS exam_results (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    student_id TEXT DEFAULT '',
    student_email TEXT NOT NULL,
    student_name TEXT DEFAULT '',
    score REAL DEFAULT 0,
    max_score REAL DEFAULT 100,
    score_percent REAL DEFAULT 0,
    passed INTEGER DEFAULT 0,
    grade TEXT DEFAULT '',
    feedback TEXT DEFAULT '',
    completed_at TEXT NOT NULL,
    responses_json TEXT DEFAULT '{}',
    transcript_pdf_url TEXT DEFAULT '',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_results_exam ON exam_results(exam_id);
CREATE INDEX IF NOT EXISTS idx_results_email ON exam_results(student_email);
CREATE INDEX IF NOT EXISTS idx_results_student ON exam_results(student_id);

-- 17. ATTENDANCE TABLE (Geofenced Biometric & Mobile Attendance)
CREATE TABLE IF NOT EXISTS attendance (
    id TEXT PRIMARY KEY,
    user_id TEXT DEFAULT '',
    user_email TEXT NOT NULL,
    user_name TEXT DEFAULT '',
    action TEXT NOT NULL, -- 'clock_in', 'clock_out'
    timestamp TEXT NOT NULL,
    latitude REAL,
    longitude REAL,
    distance_meters REAL,
    location_status TEXT DEFAULT 'verified',
    device_info TEXT DEFAULT '',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_attendance_email ON attendance(user_email);
CREATE INDEX IF NOT EXISTS idx_attendance_time ON attendance(timestamp);

-- 18. NOTIFICATIONS TABLE
CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT DEFAULT 'info',
    category TEXT DEFAULT 'general',
    sender TEXT DEFAULT 'system',
    target TEXT DEFAULT 'all', -- 'all', or specific user email/uid
    created_at TEXT NOT NULL,
    read_by_json TEXT DEFAULT '[]',
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_target ON notifications(target);

-- 19. AUDIT LOGS TABLE
CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    target_resource TEXT DEFAULT '',
    details TEXT DEFAULT '',
    ip_address TEXT DEFAULT '',
    timestamp TEXT NOT NULL,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_email);
CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(timestamp);

-- 20. CHATS & DISCUSSIONS TABLE
CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL, -- or classroomId
    sender_email TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_chats_room ON chats(room_id);

-- 21. CBT REGISTRATIONS TABLE
CREATE TABLE IF NOT EXISTS cbt_registrations (
    id TEXT PRIMARY KEY,
    candidate_name TEXT NOT NULL,
    candidate_email TEXT NOT NULL,
    phone TEXT DEFAULT '',
    exam_id TEXT DEFAULT '',
    subject_combination TEXT DEFAULT '',
    status TEXT DEFAULT 'registered',
    registered_at TEXT NOT NULL,
    metadata_json TEXT
);

-- 22. GENERIC DOCUMENTS COLLECTION FALLBACK (Preserves 100% of unmapped collections)
CREATE TABLE IF NOT EXISTS generic_documents (
    path TEXT PRIMARY KEY, -- Full document path e.g. 'trainings/training_123'
    collection_name TEXT NOT NULL,
    doc_id TEXT NOT NULL,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_generic_collection ON generic_documents(collection_name);
