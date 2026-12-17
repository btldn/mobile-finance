CREATE TABLE IF NOT EXISTS mobile_finance.receipts (
    id text PRIMARY KEY,
    date date NOT NULL,
    operation_id text NOT NULL UNIQUE,
    receipt jsonb NOT NULL,
    types jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS receipts_date_idx ON mobile_finance.receipts (date);

CREATE TABLE IF NOT EXISTS mobile_finance.receipt_classification (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    data jsonb NOT NULL
);
