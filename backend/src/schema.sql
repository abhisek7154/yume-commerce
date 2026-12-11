CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL,
  password_hash text NOT NULL, role text NOT NULL CHECK (role IN ('user','sales','admin')),
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS sessions (
  digest text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS addresses (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL,
  name text NOT NULL,
  phone text NOT NULL,
  street text NOT NULL,
  city text NOT NULL,
  region text NOT NULL,
  postal_code text NOT NULL,
  country text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS addresses_user_default
  ON addresses(user_id,is_default,updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS addresses_one_default_per_user
  ON addresses(user_id) WHERE is_default;
CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id),
  name text NOT NULL, category text NOT NULL, description text NOT NULL, material text NOT NULL,
  price integer NOT NULL CHECK (price > 0), image text NOT NULL, active boolean DEFAULT true NOT NULL,
  position integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cart (
  user_id uuid REFERENCES users(id), product_id uuid REFERENCES products(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99), PRIMARY KEY(user_id, product_id)
);
CREATE TABLE IF NOT EXISTS wishlist (
  user_id uuid REFERENCES users(id), product_id uuid REFERENCES products(id), PRIMARY KEY(user_id, product_id)
);
CREATE TABLE IF NOT EXISTS checkout_attempts (
  id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, provider_order text UNIQUE,
  amount integer NOT NULL, items jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), attempt_id uuid UNIQUE NOT NULL REFERENCES checkout_attempts(id),
  payment_id text UNIQUE NOT NULL, amount integer NOT NULL, status text NOT NULL DEFAULT 'Processing'
    CHECK (status IN ('Processing','Shipped','Delivered')), created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('Order Placed','Payment Pending','Order Confirmed','Processing','Packed','Shipped','Out for Delivery','Delivered','Cancelled'));
CREATE TABLE IF NOT EXISTS order_items (
  order_id uuid REFERENCES orders(id), product_id uuid REFERENCES products(id), owner_id uuid REFERENCES users(id),
  name text NOT NULL, image text NOT NULL, price integer NOT NULL, quantity integer NOT NULL,
  PRIMARY KEY (order_id, product_id)
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_mode text CHECK (payment_mode IN ('demo','stripe-test','stripe-live','test','live','razorpay','upi'));
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_mode_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_mode_check
  CHECK (payment_mode IN ('demo','stripe-test','stripe-live','test','live','razorpay','upi'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS demo_method text;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_demo_method_check;
ALTER TABLE orders ADD CONSTRAINT orders_demo_method_check
  CHECK (demo_method IN ('upi','card','netbanking','wallet','cod'));
CREATE INDEX IF NOT EXISTS order_items_owner ON order_items(owner_id);
CREATE INDEX IF NOT EXISTS orders_buyer ON orders(user_id);
CREATE TABLE IF NOT EXISTS installation (key text PRIMARY KEY);
ALTER TABLE products ADD COLUMN IF NOT EXISTS dimensions text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS catalog_images (
  id uuid PRIMARY KEY, bytes bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS guest_cart_imports (
  user_id uuid REFERENCES users(id), import_id uuid NOT NULL,
  PRIMARY KEY (user_id, import_id)
);
ALTER TABLE checkout_attempts ADD COLUMN IF NOT EXISTS delivery jsonb;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS carrier text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE checkout_attempts ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'INR';
ALTER TABLE checkout_attempts ADD COLUMN IF NOT EXISTS charge_amount integer;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS charge_price integer;
ALTER TABLE products ADD COLUMN IF NOT EXISTS gallery jsonb NOT NULL DEFAULT '[]';
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY,
  checkout_attempt_id uuid NOT NULL UNIQUE REFERENCES checkout_attempts(id),
  order_id uuid UNIQUE REFERENCES orders(id),
  user_id uuid NOT NULL REFERENCES users(id),
  provider text NOT NULL CHECK (provider IN ('demo','stripe','razorpay','upi')),
  mode text NOT NULL CHECK (mode IN ('demo','test','live')),
  method text NOT NULL CHECK (method ~ '^[a-z][a-z0-9_]{0,39}$'),
  currency text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  status text NOT NULL CHECK (status IN ('pending','succeeded','failed','cancelled','timed_out','partially_refunded','refunded')),
  idempotency_key text NOT NULL UNIQUE,
  transaction_id text UNIQUE,
  failure_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz
);
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check
  CHECK (status IN ('pending','pending_verification','succeeded','failed','cancelled','timed_out','rejected','partially_refunded','refunded'));
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check
  CHECK (method ~ '^[a-z][a-z0-9_]{0,39}$');
CREATE TABLE IF NOT EXISTS payment_attempts (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payments(id),
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  method text NOT NULL CHECK (method ~ '^[a-z][a-z0-9_]{0,39}$'),
  status text NOT NULL CHECK (status IN ('pending','succeeded','failed','cancelled','timed_out')),
  idempotency_key text NOT NULL UNIQUE,
  provider_reference text NOT NULL UNIQUE,
  error_details text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (payment_id, attempt_number)
);
ALTER TABLE payment_attempts DROP CONSTRAINT IF EXISTS payment_attempts_method_check;
ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_method_check
  CHECK (method ~ '^[a-z][a-z0-9_]{0,39}$');
CREATE TABLE IF NOT EXISTS payment_events (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payments(id),
  provider text NOT NULL,
  provider_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS refunds (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payments(id),
  amount integer NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','completed','failed')),
  idempotency_key text NOT NULL UNIQUE,
  provider_refund_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS payments_user_created ON payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_attempts_payment ON payment_attempts(payment_id, attempt_number DESC);
CREATE INDEX IF NOT EXISTS refunds_payment ON refunds(payment_id, created_at DESC);
ALTER TABLE checkout_attempts ADD COLUMN IF NOT EXISTS preferred_method text NOT NULL DEFAULT '';

ALTER TABLE payments ADD COLUMN IF NOT EXISTS upi_reference text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS upi_payee text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS upi_proof_mime text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS upi_proof_name text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS upi_proof_bytes bytea;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS verification_notes text NOT NULL DEFAULT '';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS customer_message text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS payments_unique_upi_reference
  ON payments(upi_reference) WHERE upi_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_status_history (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id),
  previous_status text NOT NULL,
  next_status text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_provider_check;
ALTER TABLE payments ADD CONSTRAINT payments_provider_check CHECK (provider IN ('demo','stripe','razorpay','upi'));
