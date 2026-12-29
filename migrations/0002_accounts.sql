-- Accounts for customers, staff and owners; the team panel; prices, codes, returns, refunds, messages and own products.

CREATE TABLE account (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  name               TEXT NOT NULL,
  role               TEXT NOT NULL CHECK (role IN ('customer','staff','owner')),
  language           TEXT NOT NULL CHECK (language IN ('en','fr')),
  salt               TEXT NOT NULL,
  password_hash      TEXT,
  email_confirmed_at INTEGER,
  active             INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  totp_secret        TEXT,
  totp_on            INTEGER NOT NULL DEFAULT 0 CHECK (totp_on IN (0, 1)),
  totp_step          INTEGER NOT NULL DEFAULT 0,
  phone TEXT, street TEXT, unit TEXT, city TEXT, postal TEXT,
  created_at         INTEGER NOT NULL,
  seen_at            INTEGER NOT NULL
) STRICT;
CREATE INDEX account_role ON account (role, seen_at);

-- Only fingerprints of cookies and links are stored. Whoever reads the database cannot use them.
CREATE TABLE session (
  id_hash    TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  device     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seen_at    INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX session_account ON session (account_id);
CREATE TABLE ticket (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('reset','invite','confirm','email')),
  email      TEXT,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX ticket_account ON ticket (account_id, kind);
CREATE TABLE recovery_code (
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  PRIMARY KEY (account_id, code_hash)
) STRICT;
-- Counted for every address that is typed, known or not, so a lock tells nobody whether an account exists.
CREATE TABLE sign_in_try (key_hash TEXT PRIMARY KEY, fails INTEGER NOT NULL, last_at INTEGER NOT NULL) STRICT;
CREATE TABLE saved_product (
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  PRIMARY KEY (account_id, product_id)
) STRICT;

-- There is always at least one owner who can sign in.
CREATE TRIGGER account_last_owner BEFORE UPDATE OF role, active ON account
WHEN OLD.role = 'owner' AND OLD.active = 1 AND (NEW.role <> 'owner' OR NEW.active = 0)
 AND (SELECT COUNT(*) FROM account WHERE role = 'owner' AND active = 1 AND id <> OLD.id AND password_hash IS NOT NULL) = 0
BEGIN SELECT RAISE(ABORT, 'last owner'); END;
CREATE TRIGGER account_last_owner_gone BEFORE DELETE ON account
WHEN OLD.role = 'owner' AND OLD.active = 1
 AND (SELECT COUNT(*) FROM account WHERE role = 'owner' AND active = 1 AND id <> OLD.id AND password_hash IS NOT NULL) = 0
BEGIN SELECT RAISE(ABORT, 'last owner'); END;

-- Discount codes. "uses" follows the orders by trigger, like the stock.
CREATE TABLE code (
  code       TEXT PRIMARY KEY CHECK (code = upper(code)),
  kind       TEXT NOT NULL CHECK (kind IN ('percent','amount')),
  value      INTEGER NOT NULL CHECK (value > 0),
  min        INTEGER NOT NULL DEFAULT 0 CHECK (min >= 0),
  starts_at  INTEGER NOT NULL,
  ends_at    INTEGER,
  max_uses   INTEGER CHECK (max_uses > 0),
  uses       INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at INTEGER NOT NULL
) STRICT;

ALTER TABLE orders ADD COLUMN account_id TEXT REFERENCES account (id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN name TEXT;
ALTER TABLE orders ADD COLUMN email TEXT;
ALTER TABLE orders ADD COLUMN phone TEXT;
ALTER TABLE orders ADD COLUMN street TEXT;
ALTER TABLE orders ADD COLUMN unit TEXT;
ALTER TABLE orders ADD COLUMN city TEXT;
ALTER TABLE orders ADD COLUMN postal TEXT;
ALTER TABLE orders ADD COLUMN code TEXT;
ALTER TABLE orders ADD COLUMN code_discount INTEGER NOT NULL DEFAULT 0 CHECK (code_discount >= 0);
ALTER TABLE orders ADD COLUMN prepared_at INTEGER;
ALTER TABLE orders ADD COLUMN sent_at INTEGER;
ALTER TABLE orders ADD COLUMN carrier TEXT;
ALTER TABLE orders ADD COLUMN tracking TEXT;
ALTER TABLE orders ADD COLUMN closed_at INTEGER;
CREATE INDEX orders_account ON orders (account_id, created_at DESC);

-- A packed order can still be cancelled, as long as it was not sent.
DROP TRIGGER orders_change;
CREATE TRIGGER orders_change BEFORE UPDATE OF state ON orders
WHEN NEW.state <> OLD.state AND NOT (
     (OLD.state = 'new'         AND NEW.state = 'waiting')
  OR (OLD.state = 'waiting'     AND NEW.state IN ('paid','expired','needs_owner'))
  OR (OLD.state = 'expired'     AND NEW.state IN ('paid','needs_owner'))
  OR (OLD.state = 'paid'        AND NEW.state IN ('prepared','cancelled'))
  OR (OLD.state = 'prepared'    AND NEW.state = 'closed')
  OR (OLD.state = 'prepared'    AND NEW.state = 'cancelled' AND OLD.sent_at IS NULL)
  OR (OLD.state = 'needs_owner' AND NEW.state IN ('closed','cancelled'))
)
BEGIN SELECT RAISE(ABORT, 'order change not allowed'); END;

CREATE TRIGGER orders_use_code AFTER UPDATE OF state ON orders
WHEN NEW.code IS NOT NULL AND ((OLD.state = 'new' AND NEW.state = 'waiting') OR (OLD.state = 'expired' AND NEW.state = 'paid'))
BEGIN
  -- Someone who already paid keeps the price, even when the code was used up in the meantime.
  SELECT RAISE(ABORT, 'code used up') WHERE OLD.state = 'new'
     AND NOT EXISTS (SELECT 1 FROM code WHERE code = NEW.code AND active = 1 AND (max_uses IS NULL OR uses < max_uses));
  UPDATE code SET uses = uses + 1 WHERE code = NEW.code;
END;
CREATE TRIGGER orders_free_code AFTER UPDATE OF state ON orders
WHEN NEW.code IS NOT NULL AND OLD.holds_stock = 1 AND NEW.state IN ('expired', 'cancelled')
BEGIN UPDATE code SET uses = MAX(0, uses - 1) WHERE code = NEW.code; END;

-- Money that goes back. Written down first, then asked at Stripe, so a lost answer can be repeated without paying twice.
CREATE TABLE refund (
  id         TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  amount     INTEGER NOT NULL CHECK (amount > 0),
  reason     TEXT NOT NULL,
  who        TEXT NOT NULL,
  state      TEXT NOT NULL CHECK (state IN ('asked','done','failed')),
  stripe_id  TEXT,
  created_at INTEGER NOT NULL,
  done_at    INTEGER
) STRICT;
CREATE INDEX refund_order ON refund (order_id);
CREATE INDEX refund_open ON refund (state) WHERE state = 'asked';
CREATE TRIGGER refund_limit BEFORE INSERT ON refund
BEGIN
  SELECT RAISE(ABORT, 'refund too large') WHERE NEW.amount
    + (SELECT COALESCE(SUM(amount), 0) FROM refund WHERE order_id = NEW.order_id AND state <> 'failed')
    > COALESCE((SELECT total FROM orders WHERE id = NEW.order_id AND payment_id IS NOT NULL AND state NOT IN ('new','waiting','expired')), 0);
END;

CREATE TABLE return_request (
  id         TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  state      TEXT NOT NULL CHECK (state IN ('asked','approved','refused','received')),
  reason     TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  lines      TEXT NOT NULL CHECK (json_valid(lines)),
  answer     TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX return_open ON return_request (order_id) WHERE state IN ('asked', 'approved');
CREATE INDEX return_state ON return_request (state, created_at);

CREATE TABLE order_note (
  id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  who TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX order_note_order ON order_note (order_id);

-- Every change of stock by a person leaves a line here, and only that line moves the number.
CREATE TABLE stock_change (
  id INTEGER PRIMARY KEY, sku_id TEXT NOT NULL REFERENCES stock (sku_id), delta INTEGER NOT NULL CHECK (delta <> 0),
  reason TEXT NOT NULL, who TEXT NOT NULL, created_at INTEGER NOT NULL,
  request TEXT UNIQUE -- number from the browser, so the same click never counts twice
) STRICT;
CREATE INDEX stock_change_sku ON stock_change (sku_id, id DESC);
CREATE TRIGGER stock_changed AFTER INSERT ON stock_change
BEGIN UPDATE stock SET available = available + NEW.delta WHERE sku_id = NEW.sku_id; END;
CREATE TABLE stock_alert (
  sku_id TEXT NOT NULL, email TEXT NOT NULL, language TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (sku_id, email)
) STRICT;

-- Who changed what. Kept without customer names or addresses.
CREATE TABLE activity (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, action TEXT NOT NULL, subject TEXT NOT NULL, detail TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX activity_subject ON activity (subject, id);

CREATE TABLE thread (
  id           TEXT PRIMARY KEY,
  account_id   TEXT REFERENCES account (id) ON DELETE SET NULL,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL,
  language     TEXT NOT NULL,
  topic        TEXT NOT NULL,
  order_number TEXT,
  state        TEXT NOT NULL CHECK (state IN ('open','answered','closed')),
  created_at   INTEGER NOT NULL,
  changed_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX thread_state ON thread (state, changed_at DESC);
CREATE INDEX thread_account ON thread (account_id);
CREATE TABLE message (
  id INTEGER PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES thread (id) ON DELETE CASCADE,
  from_team INTEGER NOT NULL CHECK (from_team IN (0, 1)), who TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX message_thread ON message (thread_id, id);

CREATE TABLE review (
  id TEXT PRIMARY KEY, order_id TEXT REFERENCES orders (id) ON DELETE SET NULL, product_id TEXT NOT NULL,
  name TEXT NOT NULL, stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5), text TEXT NOT NULL, language TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('waiting','shown','hidden')), answer TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
  person_key TEXT, -- keyed fingerprint of the address, to find the review when its writer asks for its deletion
  UNIQUE (order_id, product_id)
) STRICT;
CREATE INDEX review_product ON review (product_id, state, created_at DESC);

-- The owner's settings: every saved version stays, so a mistake can be looked up.
CREATE TABLE shop_rules (version INTEGER PRIMARY KEY, value TEXT NOT NULL CHECK (json_valid(value)), who TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
CREATE TABLE own_product (id TEXT PRIMARY KEY CHECK (id LIKE 'x-%'), value TEXT NOT NULL CHECK (json_valid(value)), created_at INTEGER NOT NULL, changed_at INTEGER NOT NULL) STRICT;
-- In parts: a copy of the database writes each row as one command, and D1 refuses commands over 100 KB.
CREATE TABLE photo (id TEXT NOT NULL, width INTEGER NOT NULL, part INTEGER NOT NULL, type TEXT NOT NULL, bytes BLOB NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (id, width, part)) STRICT;

-- One queue for every email. The address and the content leave the row once it is sent or given up.
CREATE TABLE mail (
  id INTEGER PRIMARY KEY, dedupe TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, address TEXT, language TEXT NOT NULL,
  order_id TEXT REFERENCES orders (id) ON DELETE CASCADE, account_id TEXT REFERENCES account (id) ON DELETE CASCADE,
  data TEXT, state TEXT NOT NULL CHECK (state IN ('waiting','sent','failed')), tries INTEGER NOT NULL DEFAULT 0,
  next_try_at INTEGER NOT NULL, sent_at INTEGER, created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX mail_state ON mail (state, next_try_at);
CREATE INDEX mail_order ON mail (order_id);
-- Orders from before: the address moves to the order, and a confirmation that still waits stays waiting.
UPDATE orders SET email = (SELECT address FROM email_job WHERE order_id = orders.id);
INSERT INTO mail (dedupe, kind, address, language, order_id, state, tries, next_try_at, sent_at, created_at)
  SELECT 'paid:' || order_id, 'paid', address, language, order_id, state, tries, next_try_at, sent_at, unixepoch() * 1000 FROM email_job WHERE state = 'sent' OR (state = 'waiting' AND address IS NOT NULL);
UPDATE mail SET address = NULL WHERE state = 'sent';
DROP TABLE email_job;
