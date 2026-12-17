CREATE SCHEMA IF NOT EXISTS mobile_finance;

CREATE TABLE IF NOT EXISTS mobile_finance.budget (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    data jsonb NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mobile_finance.sessions (
    token_hash text PRIMARY KEY,
    expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS mobile_finance.login_limit (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    attempts integer NOT NULL,
    window_end timestamptz NOT NULL
);
