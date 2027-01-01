-- Initialize a new database: turso db shell <db-name> < database/schema.sql
-- Center memberships and editor permissions are stored as JSON arrays on users.

-- Zone > country > region (optional) > center. Zones, countries and regions are seeded with SQL; no screen edits them.
CREATE TABLE IF NOT EXISTS zones (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS countries (
  id INTEGER PRIMARY KEY,
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  name TEXT NOT NULL COLLATE NOCASE,
  UNIQUE (zone_id, name)
);
CREATE TABLE IF NOT EXISTS regions (
  id INTEGER PRIMARY KEY,
  country_id INTEGER NOT NULL REFERENCES countries(id),
  name TEXT NOT NULL COLLATE NOCASE,
  -- What the region takes in, such as its states. Shown to people; may be empty.
  covers TEXT NOT NULL DEFAULT '',
  UNIQUE (country_id, name)
);

CREATE TABLE IF NOT EXISTS centers (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  badge_text_color TEXT NOT NULL DEFAULT '#000000' CHECK (badge_text_color GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'),
  created_by TEXT,
  updated_by TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  -- The country gives the zone. The region is optional. NULL until assigned.
  region_id INTEGER REFERENCES regions(id),
  country_id INTEGER REFERENCES countries(id)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  gender TEXT CHECK (gender IS NULL OR gender IN ('Male', 'Female', 'Boy', 'Girl', 'Other')),
  is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  registered_via TEXT NOT NULL,
  associated_centers TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(associated_centers)),
  editor_for TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(editor_for)),
  created_by TEXT,
  updated_by TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_login_at TEXT,
  session_version INTEGER NOT NULL DEFAULT 0,
  -- Self-registered users start as 'pending' and cannot sign in until an admin or center editor approves them.
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved', 'pending', 'rejected')),
  approved_by TEXT,
  approved_at TEXT,
  deleted_at TEXT,
  region_editor_for TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(region_editor_for)),
  country_editor_for TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(country_editor_for)),
  zone_editor_for TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(zone_editor_for))
);

-- At most one active OTP per email; a new request replaces the previous one.
-- `profile` holds the pending registration details until the code is verified.
CREATE TABLE IF NOT EXISTS otp_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register', 'login')),
  profile TEXT CHECK (profile IS NULL OR json_valid(profile)),
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS otp_codes_expiry ON otp_codes(expires_at);

-- Kept separately from otp_codes so replacing an OTP does not reset throttling.
CREATE TABLE IF NOT EXISTS otp_request_log (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  client TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS otp_request_log_email ON otp_request_log(email, created_at);
CREATE INDEX IF NOT EXISTS otp_request_log_ip ON otp_request_log(ip_hash, created_at);

CREATE INDEX IF NOT EXISTS users_unapproved ON users(approval_status) WHERE approval_status != 'approved';

-- User integrity
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_name_key ON users(name_key);
CREATE UNIQUE INDEX IF NOT EXISTS users_normalized_email ON users(lower(trim(email))) WHERE email IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS users_integrity_insert BEFORE INSERT ON users BEGIN
  SELECT CASE WHEN NEW.name_key IS NULL OR NEW.name_key = '' THEN RAISE(ABORT, 'SAI_NAME_KEY_REQUIRED') END;
  SELECT CASE WHEN NEW.email IS NOT NULL AND NEW.email != lower(trim(NEW.email)) THEN RAISE(ABORT, 'SAI_INVALID_EMAIL') END;
  SELECT CASE WHEN NEW.is_admin = 0 AND json_array_length(COALESCE(NEW.associated_centers, '[]')) = 0 THEN RAISE(ABORT, 'SAI_CENTER_REQUIRED') END;
  SELECT CASE WHEN (NEW.is_admin = 1 OR json_array_length(COALESCE(NEW.editor_for, '[]')) > 0) AND NEW.email IS NULL THEN RAISE(ABORT, 'SAI_EMAIL_REQUIRED') END;
  SELECT CASE WHEN instr(NEW.name, '&') > 0 AND (NEW.email IS NOT NULL OR NEW.is_admin = 1
    OR json_array_length(COALESCE(NEW.editor_for, '[]')) > 0 OR instr(substr(NEW.name, instr(NEW.name, '&') + 1), '&') > 0
    OR trim(substr(NEW.name, 1, instr(NEW.name, '&') - 1)) = '' OR trim(substr(NEW.name, instr(NEW.name, '&') + 1)) = '')
    THEN RAISE(ABORT, 'SAI_INVALID_PAIR') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) c
    WHERE NOT EXISTS (SELECT 1 FROM centers WHERE CAST(id AS INTEGER) = c.value))
    THEN RAISE(ABORT, 'SAI_UNKNOWN_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(COALESCE(NEW.editor_for, '[]')) e
    WHERE NOT EXISTS (SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) c WHERE c.value = e.value))
    THEN RAISE(ABORT, 'SAI_EDITOR_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM users u WHERE u.name_key = NEW.name_key
    AND (NEW.email IS NULL OR u.email IS NULL) AND EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a,
        json_each(COALESCE(u.associated_centers, '[]')) b WHERE a.value = b.value))
    THEN RAISE(ABORT, 'SAI_NAME_CONFLICT') END;
END;

CREATE TRIGGER IF NOT EXISTS users_integrity_update BEFORE UPDATE OF name, name_key, email, is_admin, associated_centers, editor_for ON users BEGIN
  SELECT CASE WHEN NEW.name_key IS NULL OR NEW.name_key = '' THEN RAISE(ABORT, 'SAI_NAME_KEY_REQUIRED') END;
  SELECT CASE WHEN NEW.email IS NOT NULL AND NEW.email != lower(trim(NEW.email)) THEN RAISE(ABORT, 'SAI_INVALID_EMAIL') END;
  SELECT CASE WHEN NEW.is_admin = 0 AND json_array_length(COALESCE(NEW.associated_centers, '[]')) = 0 THEN RAISE(ABORT, 'SAI_CENTER_REQUIRED') END;
  SELECT CASE WHEN (NEW.is_admin = 1 OR json_array_length(COALESCE(NEW.editor_for, '[]')) > 0) AND NEW.email IS NULL THEN RAISE(ABORT, 'SAI_EMAIL_REQUIRED') END;
  SELECT CASE WHEN instr(NEW.name, '&') > 0 AND (NEW.email IS NOT NULL OR NEW.is_admin = 1
    OR json_array_length(COALESCE(NEW.editor_for, '[]')) > 0 OR instr(substr(NEW.name, instr(NEW.name, '&') + 1), '&') > 0
    OR trim(substr(NEW.name, 1, instr(NEW.name, '&') - 1)) = '' OR trim(substr(NEW.name, instr(NEW.name, '&') + 1)) = '')
    THEN RAISE(ABORT, 'SAI_INVALID_PAIR') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) c
    WHERE NOT EXISTS (SELECT 1 FROM centers WHERE CAST(id AS INTEGER) = c.value))
    THEN RAISE(ABORT, 'SAI_UNKNOWN_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(COALESCE(NEW.editor_for, '[]')) e
    WHERE NOT EXISTS (SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) c WHERE c.value = e.value))
    THEN RAISE(ABORT, 'SAI_EDITOR_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM users u WHERE u.id != NEW.id AND u.name_key = NEW.name_key
    AND (NEW.email IS NULL OR u.email IS NULL) AND EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a,
        json_each(COALESCE(u.associated_centers, '[]')) b WHERE a.value = b.value))
    THEN RAISE(ABORT, 'SAI_NAME_CONFLICT') END;
END;

CREATE TRIGGER IF NOT EXISTS centers_in_use BEFORE DELETE ON centers
WHEN EXISTS (SELECT 1 FROM users u, json_each(COALESCE(u.associated_centers, '[]')) c WHERE c.value = CAST(OLD.id AS INTEGER))
BEGIN SELECT RAISE(ABORT, 'SAI_CENTER_IN_USE'); END;

CREATE TRIGGER IF NOT EXISTS centers_place_insert BEFORE INSERT ON centers BEGIN
  SELECT CASE WHEN NEW.country_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM countries WHERE id = NEW.country_id)
    THEN RAISE(ABORT, 'SAI_UNKNOWN_COUNTRY') END;
  SELECT CASE WHEN NEW.region_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM regions WHERE id = NEW.region_id AND country_id IS NEW.country_id)
    THEN RAISE(ABORT, 'SAI_REGION_COUNTRY') END;
END;

CREATE TRIGGER IF NOT EXISTS centers_place_update BEFORE UPDATE OF region_id, country_id ON centers BEGIN
  SELECT CASE WHEN NEW.country_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM countries WHERE id = NEW.country_id)
    THEN RAISE(ABORT, 'SAI_UNKNOWN_COUNTRY') END;
  SELECT CASE WHEN NEW.region_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM regions WHERE id = NEW.region_id AND country_id IS NEW.country_id)
    THEN RAISE(ABORT, 'SAI_REGION_COUNTRY') END;
END;

CREATE TRIGGER IF NOT EXISTS users_scope_editor_insert BEFORE INSERT ON users BEGIN
  SELECT CASE WHEN NEW.email IS NULL AND (json_array_length(NEW.region_editor_for) > 0
    OR json_array_length(NEW.country_editor_for) > 0 OR json_array_length(NEW.zone_editor_for) > 0)
    THEN RAISE(ABORT, 'SAI_EMAIL_REQUIRED') END;
  -- An editor of a region, country or zone belongs to a center inside it.
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(NEW.region_editor_for) e WHERE NOT EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a
        JOIN centers c ON CAST(c.id AS INTEGER) = a.value
      WHERE c.region_id = e.value))
    THEN RAISE(ABORT, 'SAI_REGION_EDITOR_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(NEW.country_editor_for) e WHERE NOT EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a
        JOIN centers c ON CAST(c.id AS INTEGER) = a.value
      WHERE c.country_id = e.value))
    THEN RAISE(ABORT, 'SAI_COUNTRY_EDITOR_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(NEW.zone_editor_for) e WHERE NOT EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a
        JOIN centers c ON CAST(c.id AS INTEGER) = a.value
        JOIN countries n ON n.id = c.country_id
      WHERE n.zone_id = e.value))
    THEN RAISE(ABORT, 'SAI_ZONE_EDITOR_CENTER') END;
END;

CREATE TRIGGER IF NOT EXISTS users_scope_editor_update BEFORE UPDATE OF email, associated_centers, region_editor_for, country_editor_for, zone_editor_for ON users BEGIN
  SELECT CASE WHEN NEW.email IS NULL AND (json_array_length(NEW.region_editor_for) > 0
    OR json_array_length(NEW.country_editor_for) > 0 OR json_array_length(NEW.zone_editor_for) > 0)
    THEN RAISE(ABORT, 'SAI_EMAIL_REQUIRED') END;
  -- An editor of a region, country or zone belongs to a center inside it.
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(NEW.region_editor_for) e WHERE NOT EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a
        JOIN centers c ON CAST(c.id AS INTEGER) = a.value
      WHERE c.region_id = e.value))
    THEN RAISE(ABORT, 'SAI_REGION_EDITOR_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(NEW.country_editor_for) e WHERE NOT EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a
        JOIN centers c ON CAST(c.id AS INTEGER) = a.value
      WHERE c.country_id = e.value))
    THEN RAISE(ABORT, 'SAI_COUNTRY_EDITOR_CENTER') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(NEW.zone_editor_for) e WHERE NOT EXISTS (
      SELECT 1 FROM json_each(COALESCE(NEW.associated_centers, '[]')) a
        JOIN centers c ON CAST(c.id AS INTEGER) = a.value
        JOIN countries n ON n.id = c.country_id
      WHERE n.zone_id = e.value))
    THEN RAISE(ABORT, 'SAI_ZONE_EDITOR_CENTER') END;
END;

-- ============================================================================
-- FEEDBACK TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS feedback (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('bug', 'feature', 'improvement', 'question', 'other')),
    feedback TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    ip_address TEXT,
    user_agent TEXT,
    url TEXT,
    status TEXT DEFAULT 'new' CHECK (status IN ('new', 'in-progress', 'resolved', 'closed')),
    admin_notes TEXT,
    updated_by TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status);
CREATE INDEX IF NOT EXISTS idx_feedback_category ON feedback(category);
CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback(created_at DESC);

CREATE TRIGGER IF NOT EXISTS feedback_updated_at_trigger
    BEFORE UPDATE ON feedback
    FOR EACH ROW
BEGIN
    UPDATE feedback SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
END;

