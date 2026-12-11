CREATE TABLE users (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 254),
    display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 100),
    password_hash text NOT NULL
);

CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token text NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE events (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organizer_id integer NOT NULL REFERENCES users(id),
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    city text NOT NULL,
    starts_at timestamptz NOT NULL,
    description text NOT NULL,
    initial_sale_sold_out boolean NOT NULL DEFAULT false
);

CREATE TABLE tickets (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id integer NOT NULL REFERENCES events(id),
    owner_id integer NOT NULL REFERENCES users(id),
    seat_code text NOT NULL,
    UNIQUE (event_id, seat_code)
);
CREATE INDEX tickets_by_owner ON tickets (owner_id);

CREATE TABLE listings (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_id integer NOT NULL REFERENCES tickets(id),
    seller_id integer NOT NULL REFERENCES users(id),
    price_rupiah integer NOT NULL CHECK (price_rupiah BETWEEN 0 AND 100000000),
    created_at timestamptz NOT NULL DEFAULT now(),
    transferred_at timestamptz,
    UNIQUE (id, ticket_id, seller_id)
);
CREATE UNIQUE INDEX one_open_listing_per_ticket ON listings (ticket_id)
    WHERE transferred_at IS NULL;

CREATE TABLE transfer_requests (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    listing_id integer NOT NULL REFERENCES listings(id),
    buyer_id integer NOT NULL REFERENCES users(id),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    CHECK ((status = 'pending') = (resolved_at IS NULL)),
    UNIQUE (id, listing_id, buyer_id)
);
CREATE UNIQUE INDEX one_pending_request_per_listing ON transfer_requests (listing_id)
    WHERE status = 'pending';
CREATE INDEX transfer_requests_by_buyer ON transfer_requests (buyer_id);

CREATE TABLE ticket_transfers (
    request_id integer PRIMARY KEY,
    listing_id integer NOT NULL UNIQUE,
    ticket_id integer NOT NULL,
    seller_id integer NOT NULL,
    buyer_id integer NOT NULL,
    transferred_at timestamptz NOT NULL DEFAULT now(),
    CHECK (seller_id <> buyer_id),
    FOREIGN KEY (request_id, listing_id, buyer_id) REFERENCES transfer_requests (id, listing_id, buyer_id),
    FOREIGN KEY (listing_id, ticket_id, seller_id) REFERENCES listings (id, ticket_id, seller_id)
);
CREATE INDEX ticket_transfers_by_seller ON ticket_transfers (seller_id);
CREATE INDEX ticket_transfers_by_buyer ON ticket_transfers (buyer_id);
