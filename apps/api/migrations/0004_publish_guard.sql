-- Atomic publish guard: at most one active (requested or in_progress)
-- publish run can exist at any time. The partial unique index makes the
-- database itself reject a second concurrent active run, so the API no
-- longer relies on a check-then-insert sequence.
CREATE UNIQUE INDEX idx_publish_runs_single_active
  ON publish_runs ((1))
  WHERE status IN ('requested', 'in_progress');
