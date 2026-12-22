-- Projects (a circuit + its code) and their saved versions.
-- Every document is cleaned by lib/schema.js before it is stored (lib/store.js).

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  -- Board profile id (lib/boards.js), e.g. "arduino-uno".
  board text NOT NULL CHECK (char_length(board) <= 40),
  -- Circuit document version (lib/constants.js CIRCUIT_SCHEMA_VERSION).
  schema_version integer NOT NULL DEFAULT 1,
  circuit jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- [{ name, content }] — sketch and headers.
  files jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Bumped on every save; a save carrying an older revision is refused (two tabs can't overwrite).
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Soft delete: hidden at once, restorable for 30 days, then removed.
  deleted_at timestamptz
);

CREATE INDEX projects_recent_idx ON projects (updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX projects_deleted_idx ON projects (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE project_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 80),
  reason text NOT NULL DEFAULT 'auto' CHECK (reason IN ('auto', 'named', 'before-restore')),
  board text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  circuit jsonb NOT NULL,
  files jsonb NOT NULL,
  -- clock_timestamp, not now(): versions made in one transaction still sort in order.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX project_versions_project_idx ON project_versions (project_id, created_at DESC);
