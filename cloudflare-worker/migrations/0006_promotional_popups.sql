-- Migration 0006: Dynamic Promotional Popup Management System
-- Stores admin-configured website promotional popups synchronized in real time to the public website

CREATE TABLE IF NOT EXISTS promotional_popups (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  business_name TEXT NOT NULL DEFAULT '',
  headline TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  banner_image TEXT NOT NULL DEFAULT '',
  logo TEXT NOT NULL DEFAULT '',
  button_text TEXT NOT NULL DEFAULT 'Learn More',
  button_action_type TEXT NOT NULL DEFAULT 'WEBSITE',
  button_destination TEXT NOT NULL DEFAULT '',
  popup_status TEXT NOT NULL DEFAULT 'draft',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  display_delay INTEGER NOT NULL DEFAULT 1500,
  display_frequency TEXT NOT NULL DEFAULT 'once_per_session',
  start_date TEXT DEFAULT '',
  end_date TEXT DEFAULT '',
  background_color TEXT NOT NULL DEFAULT '#FFFFFF',
  button_color TEXT NOT NULL DEFAULT '#DC2626',
  button_text_color TEXT NOT NULL DEFAULT '#FFFFFF',
  text_color TEXT NOT NULL DEFAULT '#0F172A',
  font_family TEXT NOT NULL DEFAULT 'Plus Jakarta Sans',
  max_width INTEGER NOT NULL DEFAULT 560,
  min_height INTEGER NOT NULL DEFAULT 0,
  border_radius INTEGER NOT NULL DEFAULT 18,
  open_in_new_tab INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT DEFAULT '',
  updated_by TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_promotional_popups_status
  ON promotional_popups(popup_status, is_enabled, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_promotional_popups_updated
  ON promotional_popups(priority DESC, updated_at DESC);
