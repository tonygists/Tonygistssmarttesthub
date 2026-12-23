-- Migration 0005: Classroom Recordings, MP4 Processing Jobs, Collaborative Annotations,
-- Q&A Replies/Answers, Persistent Notifications, Asset Registry & R2 Deletion Queue.
-- Preserves all existing tables and data.

CREATE TABLE IF NOT EXISTS classroom_recordings (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL,
  classroom_title TEXT,
  classroom_code TEXT,
  title TEXT NOT NULL,
  host_user_id TEXT,
  host_email TEXT NOT NULL,
  host_name TEXT,
  school_id TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  duration_seconds INTEGER DEFAULT 0,
  file_size_bytes INTEGER DEFAULT 0,
  source_format TEXT DEFAULT 'webm',
  output_format TEXT DEFAULT 'mp4',
  video_codec TEXT,
  audio_codec TEXT,
  r2_bucket TEXT,
  r2_object_key TEXT,
  raw_r2_object_key TEXT,
  upload_status TEXT DEFAULT 'recording', -- recording | uploading | uploaded | failed
  processing_status TEXT DEFAULT 'pending', -- pending | processing | pending_transcode | ready | failed
  processing_error TEXT,
  download_ready INTEGER DEFAULT 0,
  is_deleted INTEGER DEFAULT 0,
  deleted_at TEXT,
  deleted_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_recordings_classroom ON classroom_recordings(classroom_id);
CREATE INDEX IF NOT EXISTS idx_recordings_host ON classroom_recordings(host_email);
CREATE INDEX IF NOT EXISTS idx_recordings_status ON classroom_recordings(processing_status, is_deleted);
CREATE INDEX IF NOT EXISTS idx_recordings_created ON classroom_recordings(created_at DESC);

CREATE TABLE IF NOT EXISTS classroom_recording_jobs (
  id TEXT PRIMARY KEY,
  recording_id TEXT NOT NULL,
  classroom_id TEXT NOT NULL,
  job_type TEXT DEFAULT 'transcode_mp4',
  status TEXT DEFAULT 'pending', -- pending | processing | completed | failed | pending_worker
  attempts INTEGER DEFAULT 0,
  max_attempts INTEGER DEFAULT 3,
  last_error TEXT,
  source_key TEXT,
  output_key TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (recording_id) REFERENCES classroom_recordings(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_rec_jobs_status ON classroom_recording_jobs(status);

CREATE TABLE IF NOT EXISTS classroom_annotations (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL,
  stroke_id TEXT NOT NULL,
  stroke_json TEXT NOT NULL,
  author_id TEXT,
  author_name TEXT,
  is_deleted INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_annotations_classroom ON classroom_annotations(classroom_id, created_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_annotations_unique ON classroom_annotations(classroom_id, stroke_id);

CREATE TABLE IF NOT EXISTS classroom_question_replies (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_email TEXT,
  author_role TEXT DEFAULT 'student',
  reply_text TEXT NOT NULL,
  is_instructor_answer INTEGER DEFAULT 0,
  upvotes INTEGER DEFAULT 0,
  upvoted_by_json TEXT DEFAULT '[]',
  is_deleted INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_q_replies_question ON classroom_question_replies(question_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_q_replies_classroom ON classroom_question_replies(classroom_id);

CREATE TABLE IF NOT EXISTS classroom_notifications (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL,
  type TEXT NOT NULL, -- new_question | new_reply | instructor_answer | participant_joined | participant_left | recording_started | recording_stopped | recording_ready | class_ended
  title TEXT NOT NULL,
  actor_name TEXT,
  actor_id TEXT,
  message TEXT NOT NULL,
  target_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cls_notif_classroom ON classroom_notifications(classroom_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stored_assets (
  id TEXT PRIMARY KEY,
  owner_id TEXT,
  owner_email TEXT,
  asset_type TEXT NOT NULL, -- recording | recording_raw | classroom_material | whiteboard_snapshot | profile_picture | document | other
  classroom_id TEXT,
  user_id TEXT,
  r2_bucket TEXT,
  r2_object_key TEXT NOT NULL,
  file_format TEXT,
  content_type TEXT,
  file_size_bytes INTEGER DEFAULT 0,
  reference_count INTEGER DEFAULT 1,
  deletion_status TEXT DEFAULT 'active', -- active | pending_deletion | deleted | failed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stored_assets_key ON stored_assets(r2_object_key);
CREATE INDEX IF NOT EXISTS idx_stored_assets_classroom ON stored_assets(classroom_id);
CREATE INDEX IF NOT EXISTS idx_stored_assets_user ON stored_assets(user_id);
CREATE INDEX IF NOT EXISTS idx_stored_assets_owner ON stored_assets(owner_email);

CREATE TABLE IF NOT EXISTS r2_deletion_jobs (
  id TEXT PRIMARY KEY,
  asset_id TEXT,
  r2_bucket TEXT,
  r2_object_key TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  classroom_id TEXT,
  requested_by TEXT,
  status TEXT DEFAULT 'pending', -- pending | processing | completed | skipped_shared | failed
  attempts INTEGER DEFAULT 0,
  max_attempts INTEGER DEFAULT 5,
  last_error TEXT,
  next_retry_at TEXT,
  verified_deleted INTEGER DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_r2_del_jobs_status ON r2_deletion_jobs(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_r2_del_jobs_key ON r2_deletion_jobs(r2_object_key);
