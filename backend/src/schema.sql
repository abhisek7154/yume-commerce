CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL,
  password_hash text NOT NULL, role text NOT NULL CHECK (role IN ('user','sales','admin')),
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS sessions (
  digest text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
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
CREATE TABLE IF NOT EXISTS order_items (
  order_id uuid REFERENCES orders(id), product_id uuid REFERENCES products(id), owner_id uuid REFERENCES users(id),
  name text NOT NULL, image text NOT NULL, price integer NOT NULL, quantity integer NOT NULL,
  PRIMARY KEY (order_id, product_id)
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_mode text CHECK (payment_mode IN ('demo','stripe-test','test','live','razorpay'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS demo_method text CHECK (demo_method IN ('upi','card','netbanking'));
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
