ALTER TABLE users ADD COLUMN role text NOT NULL DEFAULT 'participant'
    CHECK (role IN ('participant', 'organizer'));

UPDATE users u SET role = 'organizer'
WHERE EXISTS (SELECT 1 FROM events e WHERE e.organizer_id = u.id);

ALTER TABLE events ADD COLUMN status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published'));

-- Every event in R1 was already public.
UPDATE events SET status = 'published';

CREATE INDEX events_by_organizer ON events (organizer_id, starts_at, id);

-- Keep the R1 unique constraint on (event_id, seat_code) as the concurrency guard.
ALTER TABLE tickets ADD CONSTRAINT canonical_seat_code
    CHECK (length(seat_code) BETWEEN 1 AND 32 AND seat_code COLLATE "C" ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$');
