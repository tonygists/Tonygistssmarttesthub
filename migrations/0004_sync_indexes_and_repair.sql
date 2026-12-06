-- Migration: 0004_sync_indexes_and_repair.sql
-- Purely additive, non-destructive index optimization for Cloudflare D1 (`DB`).
-- NEVER drops, resets, truncates, or overwrites existing tables or production records.

-- Access PINs indexes for fast single-query lookup and atomic redemption
CREATE INDEX IF NOT EXISTS idx_access_pins_pin_code ON access_pins(pin_code);
CREATE INDEX IF NOT EXISTS idx_access_pins_status ON access_pins(status);
CREATE INDEX IF NOT EXISTS idx_access_pins_assigned_email ON access_pins(LOWER(assigned_to_email));
CREATE INDEX IF NOT EXISTS idx_pin_redemptions_pin ON pin_redemptions(pin_code);

-- Student, Staff & User indexes for fast authentication & restoration reconciliation
CREATE INDEX IF NOT EXISTS idx_users_uid ON users(id);
CREATE INDEX IF NOT EXISTS idx_students_student_id ON students(UPPER(TRIM(student_id)));
CREATE INDEX IF NOT EXISTS idx_students_school_id ON students(school_id);

-- Certificates & Transcripts lookup indexes
CREATE INDEX IF NOT EXISTS idx_certificates_cert_num ON certificates(UPPER(TRIM(certificate_number)));
CREATE INDEX IF NOT EXISTS idx_certificates_student_email ON certificates(LOWER(student_email));
CREATE INDEX IF NOT EXISTS idx_certificates_student_id ON certificates(student_id);
CREATE INDEX IF NOT EXISTS idx_certificates_school_id ON certificates(school_id);

-- Exams, Questions & Exam Results lookup indexes
CREATE INDEX IF NOT EXISTS idx_questions_exam_id ON questions(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_exam_id ON exam_results(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_student_email ON exam_results(LOWER(student_email));
CREATE INDEX IF NOT EXISTS idx_exam_results_student_id ON exam_results(student_id);

-- Attendance, Chats & Classrooms lookup indexes
CREATE INDEX IF NOT EXISTS idx_attendance_user_email ON attendance(LOWER(user_email));
CREATE INDEX IF NOT EXISTS idx_chats_room_id ON chats(room_id);
CREATE INDEX IF NOT EXISTS idx_classrooms_code ON classrooms(code);
