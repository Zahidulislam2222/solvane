-- Stock follows the order. Nothing else may change stock during a sale:
-- the change of an order's state moves the stock in the same transaction, by trigger.
-- An impossible change raises an error, so the whole statement is undone.

CREATE TABLE stock (
  sku_id    TEXT PRIMARY KEY,
  available INTEGER NOT NULL CHECK (typeof(available) = 'integer' AND available >= 0)
) STRICT;

CREATE TABLE orders (
  id                 TEXT PRIMARY KEY,
  number             TEXT NOT NULL UNIQUE,
  attempt_id         TEXT NOT NULL UNIQUE,
  request_hash       TEXT NOT NULL,
  view_token_hash    TEXT NOT NULL UNIQUE,
  state              TEXT NOT NULL CHECK (state IN ('new','waiting','paid','expired','needs_owner','prepared','closed','cancelled')),
  currency           TEXT NOT NULL,
  subtotal           INTEGER NOT NULL CHECK (subtotal >= 0),
  discount           INTEGER NOT NULL CHECK (discount >= 0),
  delivery           INTEGER NOT NULL CHECK (delivery >= 0),
  tax                INTEGER NOT NULL CHECK (tax >= 0),
  taxes              TEXT NOT NULL CHECK (json_valid(taxes)),
  total              INTEGER NOT NULL CHECK (total >= 0 AND total = subtotal - discount + delivery + tax),
  session_expires_at INTEGER NOT NULL,
  mode               TEXT NOT NULL CHECK (mode IN ('pickup','delivery')),
  postal_area        TEXT,
  language           TEXT NOT NULL CHECK (language IN ('en','fr')),
  stripe_session_id  TEXT UNIQUE,
  payment_id         TEXT,
  owner_note         TEXT,
  created_at         INTEGER NOT NULL,
  paid_at            INTEGER,
  hold_until         INTEGER NOT NULL,
  checked_at         INTEGER,
  holds_stock        INTEGER NOT NULL DEFAULT 0 CHECK (holds_stock IN (0, 1)),
  delete_after       INTEGER NOT NULL
) STRICT;
CREATE INDEX orders_state ON orders (state, hold_until);
CREATE INDEX orders_created ON orders (created_at DESC);
CREATE INDEX orders_delete ON orders (delete_after);

CREATE TABLE order_line (
  order_id   TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  line_no    INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  choice     TEXT NOT NULL,
  qty        INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 10),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (order_id, line_no),
  UNIQUE (order_id, product_id, choice)
) STRICT;

-- One row for a ready colour, three for a built goggle.
CREATE TABLE order_line_part (
  order_id TEXT NOT NULL,
  line_no  INTEGER NOT NULL,
  sku_id   TEXT NOT NULL REFERENCES stock (sku_id),
  PRIMARY KEY (order_id, line_no, sku_id),
  FOREIGN KEY (order_id, line_no) REFERENCES order_line (order_id, line_no) ON DELETE CASCADE
) STRICT;
CREATE INDEX order_line_part_sku ON order_line_part (sku_id);

CREATE TABLE stripe_event (
  event_id    TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  handled_at  INTEGER,
  result      TEXT
) STRICT;

CREATE TABLE email_job (
  order_id     TEXT PRIMARY KEY REFERENCES orders (id) ON DELETE CASCADE,
  address      TEXT,
  language     TEXT NOT NULL,
  state        TEXT NOT NULL CHECK (state IN ('held','waiting','sent','failed')),
  tries        INTEGER NOT NULL DEFAULT 0,
  next_try_at  INTEGER NOT NULL,
  sent_at      INTEGER,
  delete_after INTEGER NOT NULL
) STRICT;
CREATE INDEX email_job_state ON email_job (state, next_try_at);

-- What the AI guide cost, in millionths of a US dollar. One row for each month (2026-12) and each day (2026-12-29).
CREATE TABLE guide_spend (
  period   TEXT PRIMARY KEY,
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  spent    INTEGER NOT NULL DEFAULT 0 CHECK (spent >= 0),
  answers  INTEGER NOT NULL DEFAULT 0
) STRICT;

-- Things the owner has to look at, and counts without any visitor data.
CREATE TABLE notice (
  id         INTEGER PRIMARY KEY,
  kind       TEXT NOT NULL,
  detail     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, detail)
) STRICT;
CREATE TABLE counter (
  day   TEXT NOT NULL,
  name  TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name)
) STRICT;

-- Orders start as 'new'. No other start is possible.
CREATE TRIGGER orders_start BEFORE INSERT ON orders WHEN NEW.state <> 'new'
BEGIN SELECT RAISE(ABORT, 'order must start as new'); END;

-- Only these changes exist.
CREATE TRIGGER orders_change BEFORE UPDATE OF state ON orders
WHEN NEW.state <> OLD.state AND NOT (
     (OLD.state = 'new'         AND NEW.state = 'waiting')
  OR (OLD.state = 'waiting'     AND NEW.state IN ('paid','expired','needs_owner'))
  OR (OLD.state = 'expired'     AND NEW.state IN ('paid','needs_owner'))
  OR (OLD.state = 'paid'        AND NEW.state IN ('prepared','cancelled'))
  OR (OLD.state = 'prepared'    AND NEW.state = 'closed')
  OR (OLD.state = 'needs_owner' AND NEW.state IN ('closed','cancelled'))
)
BEGIN SELECT RAISE(ABORT, 'order change not allowed'); END;

-- Taking stock: every line needs parts, every part needs a stock row with enough left.
CREATE TRIGGER orders_take_stock BEFORE UPDATE OF state ON orders
WHEN (OLD.state = 'new' AND NEW.state = 'waiting') OR (OLD.state = 'expired' AND NEW.state = 'paid')
BEGIN
  SELECT RAISE(ABORT, 'order without lines')
   WHERE NOT EXISTS (SELECT 1 FROM order_line WHERE order_id = NEW.id);
  SELECT RAISE(ABORT, 'line without parts')
   WHERE EXISTS (SELECT 1 FROM order_line l WHERE l.order_id = NEW.id
                  AND NOT EXISTS (SELECT 1 FROM order_line_part p WHERE p.order_id = l.order_id AND p.line_no = l.line_no));
  SELECT RAISE(ABORT, 'out of stock')
   WHERE EXISTS (SELECT 1 FROM order_line_part p JOIN order_line l USING (order_id, line_no) LEFT JOIN stock s ON s.sku_id = p.sku_id
                  WHERE p.order_id = NEW.id GROUP BY p.sku_id HAVING s.available IS NULL OR SUM(l.qty) > s.available);
  UPDATE stock SET available = available - (
    SELECT SUM(l.qty) FROM order_line_part p JOIN order_line l USING (order_id, line_no)
     WHERE p.order_id = NEW.id AND p.sku_id = stock.sku_id)
   WHERE sku_id IN (SELECT sku_id FROM order_line_part WHERE order_id = NEW.id);
END;

CREATE TRIGGER orders_took_stock AFTER UPDATE OF state ON orders
WHEN (OLD.state = 'new' AND NEW.state = 'waiting') OR (OLD.state = 'expired' AND NEW.state = 'paid')
BEGIN UPDATE orders SET holds_stock = 1 WHERE id = NEW.id; END;

-- Giving stock back, once: only an order that holds stock can return it, and then it holds none.
CREATE TRIGGER orders_return_stock AFTER UPDATE OF state ON orders
WHEN OLD.holds_stock = 1 AND NEW.state IN ('expired', 'cancelled')
BEGIN
  UPDATE orders SET holds_stock = 0 WHERE id = NEW.id;
  UPDATE stock SET available = available + (
    SELECT SUM(l.qty) FROM order_line_part p JOIN order_line l USING (order_id, line_no)
     WHERE p.order_id = NEW.id AND p.sku_id = stock.sku_id)
   WHERE sku_id IN (SELECT sku_id FROM order_line_part WHERE order_id = NEW.id);
END;

-- What was ordered never changes after the stock was taken.
CREATE TRIGGER order_line_fixed BEFORE UPDATE ON order_line
BEGIN SELECT RAISE(ABORT, 'lines are fixed'); END;
CREATE TRIGGER order_line_late BEFORE INSERT ON order_line
WHEN (SELECT state FROM orders WHERE id = NEW.order_id) <> 'new'
BEGIN SELECT RAISE(ABORT, 'lines are fixed'); END;
CREATE TRIGGER order_part_fixed BEFORE UPDATE ON order_line_part
BEGIN SELECT RAISE(ABORT, 'parts are fixed'); END;
CREATE TRIGGER order_part_late BEFORE INSERT ON order_line_part
WHEN (SELECT state FROM orders WHERE id = NEW.order_id) <> 'new'
BEGIN SELECT RAISE(ABORT, 'parts are fixed'); END;
