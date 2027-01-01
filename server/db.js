import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { computeBillPaise, fromPaise, toPaise } from './money.js';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = process.env.DB_PATH || path.join(dataDir, 'tableflow.sqlite');
const backupDir = process.env.BACKUP_DIR || path.join(path.dirname(dbPath), 'backups');
const uploadsDir = process.env.UPLOADS_DIR || path.join(path.dirname(dbPath), 'uploads');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
fs.mkdirSync(backupDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });
export { dbPath, dataDir, backupDir, uploadsDir };
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      tagline TEXT DEFAULT '',
      cuisine TEXT DEFAULT 'Modern Dining',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      business_email TEXT DEFAULT '',
      currency TEXT DEFAULT 'INR',
      currency_symbol TEXT DEFAULT '₹',
      tax_rate REAL DEFAULT 5,
      tax_label TEXT DEFAULT 'GST',
      split_tax INTEGER DEFAULT 1,
      service_charge_rate REAL DEFAULT 0,
      delivery_fee REAL DEFAULT 49,
      free_delivery_min REAL DEFAULT 499,
      upi_id TEXT DEFAULT '',
      upi_name TEXT DEFAULT '',
      accent_color TEXT DEFAULT '#c2410c',
      monthly_target REAL DEFAULT 450000,
      plan TEXT DEFAULT 'growth',
      licence_id TEXT DEFAULT '',
      logo_emoji TEXT DEFAULT '',
      accept_dine_in INTEGER DEFAULT 1,
      accept_delivery INTEGER DEFAULT 1,
      accept_pickup INTEGER DEFAULT 1,
      open_hours TEXT DEFAULT '11:00 AM – 11:00 PM',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      pin TEXT DEFAULT '1234',
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      session_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      restaurant_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recovery_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      code_hash TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cctv_cameras (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      location TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      live_url TEXT DEFAULT '',
      playback_url TEXT DEFAULT '',
      active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dining_tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      zone TEXT DEFAULT 'Main Hall',
      capacity INTEGER DEFAULT 4,
      status TEXT DEFAULT 'available',
      active_bill_id INTEGER,
      current_guests INTEGER DEFAULT 0,
      seated_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(restaurant_id, code),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS table_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      table_id INTEGER NOT NULL,
      session_token TEXT NOT NULL UNIQUE,
      staff_approved INTEGER DEFAULT 0,
      first_order_id INTEGER,
      started_at TEXT DEFAULT (datetime('now')),
      closed_at TEXT,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      FOREIGN KEY (table_id) REFERENCES dining_tables(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS menu_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      icon TEXT DEFAULT 'Utensils',
      sort_order INTEGER DEFAULT 0,
      active INTEGER DEFAULT 1,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      price REAL NOT NULL,
      cost_price REAL DEFAULT 0,
      image_url TEXT DEFAULT '',
      dietary TEXT DEFAULT 'veg',
      is_spicy INTEGER DEFAULT 0,
      is_bestseller INTEGER DEFAULT 0,
      is_available INTEGER DEFAULT 1,
      prep_minutes INTEGER DEFAULT 12,
      stock_count INTEGER,
      modifiers_json TEXT DEFAULT '[]',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES menu_categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      invoice_no TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'dine_in',
      table_id INTEGER,
      customer_name TEXT DEFAULT 'Walk-in Guest',
      customer_phone TEXT DEFAULT '',
      customer_address TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      subtotal REAL DEFAULT 0,
      discount_type TEXT DEFAULT 'flat',
      discount_value REAL DEFAULT 0,
      discount_amount REAL DEFAULT 0,
      discount_label TEXT DEFAULT '',
      tax_amount REAL DEFAULT 0,
      apply_service_charge INTEGER DEFAULT 0,
      service_charge REAL DEFAULT 0,
      delivery_fee REAL DEFAULT 0,
      tip_amount REAL DEFAULT 0,
      total_amount REAL DEFAULT 0,
      paid_amount REAL DEFAULT 0,
      payment_method TEXT DEFAULT 'unpaid',
      payment_ref TEXT DEFAULT '',
      payment_token TEXT DEFAULT '',
      guest_count INTEGER DEFAULT 1,
      notes TEXT DEFAULT '',
      opened_at TEXT DEFAULT (datetime('now')),
      closed_at TEXT,
      bill_requested_at TEXT,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      FOREIGN KEY (table_id) REFERENCES dining_tables(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS bill_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL,
      restaurant_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      reference TEXT DEFAULT '',
      note TEXT DEFAULT '',
      paid_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      order_no TEXT NOT NULL,
      bill_id INTEGER NOT NULL,
      channel TEXT NOT NULL DEFAULT 'dine_in',
      source TEXT NOT NULL DEFAULT 'pos',
      table_id INTEGER,
      customer_name TEXT DEFAULT 'Walk-in Guest',
      customer_phone TEXT DEFAULT '',
      customer_address TEXT DEFAULT '',
      delivery_instructions TEXT DEFAULT '',
      delivery_status TEXT,
      kitchen_status TEXT NOT NULL DEFAULT 'new',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      ready_at TEXT,
      served_at TEXT,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
      FOREIGN KEY (table_id) REFERENCES dining_tables(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      bill_id INTEGER NOT NULL,
      restaurant_id INTEGER NOT NULL,
      menu_item_id INTEGER,
      name TEXT NOT NULL,
      unit_price REAL NOT NULL,
      cost_price REAL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      modifiers_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      item_status TEXT NOT NULL DEFAULT 'pending',
      void_reason TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_number_sequences (
      restaurant_id INTEGER PRIMARY KEY,
      next_no INTEGER NOT NULL DEFAULT 101,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS invoice_number_sequences (
      restaurant_id INTEGER PRIMARY KEY,
      financial_year TEXT NOT NULL,
      next_no INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS promos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'percent',
      value REAL NOT NULL,
      min_order REAL DEFAULT 0,
      max_discount REAL,
      channel TEXT DEFAULT 'all',
      usage_count INTEGER DEFAULT 0,
      active INTEGER DEFAULT 1,
      expires_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(restaurant_id, code),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      table_id INTEGER,
      bill_id INTEGER,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      resolved INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      order_count INTEGER DEFAULT 0,
      total_spent REAL DEFAULT 0,
      last_order_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(restaurant_id, phone),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_restaurant_status ON orders(restaurant_id, kitchen_status, created_at);
    CREATE INDEX IF NOT EXISTS idx_bills_restaurant_date ON bills(restaurant_id, status, opened_at);
    CREATE INDEX IF NOT EXISTS idx_order_items_bill ON order_items(bill_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_restaurant_month ON expenses(restaurant_id, month);
    CREATE INDEX IF NOT EXISTS idx_alerts_restaurant_resolved ON alerts(restaurant_id, resolved, created_at);

    CREATE TABLE IF NOT EXISTS qr_sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      payload_json TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now')),
      synced_at TEXT,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      actor_id INTEGER,
      actor_name TEXT DEFAULT 'System',
      actor_role TEXT DEFAULT '',
      approver_name TEXT DEFAULT '',
      action TEXT NOT NULL,
      entity TEXT DEFAULT '',
      entity_id TEXT DEFAULT '',
      details_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS day_closes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      business_date TEXT NOT NULL,
      opening_cash REAL DEFAULT 0,
      cash_sales REAL DEFAULT 0,
      cash_refunds REAL DEFAULT 0,
      cash_paid_out REAL DEFAULT 0,
      expected_cash REAL DEFAULT 0,
      counted_cash REAL DEFAULT 0,
      variance REAL DEFAULT 0,
      total_sales REAL DEFAULT 0,
      tax_collected REAL DEFAULT 0,
      bill_count INTEGER DEFAULT 0,
      open_bill_count INTEGER DEFAULT 0,
      payment_breakdown_json TEXT DEFAULT '{}',
      notes TEXT DEFAULT '',
      closed_by TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS refund_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      bill_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      reference TEXT DEFAULT '',
      reason TEXT NOT NULL,
      actor_name TEXT DEFAULT '',
      approver_name TEXT DEFAULT '',
      refunded_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_restaurant ON audit_logs(restaurant_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_day_closes_restaurant ON day_closes(restaurant_id, business_date);

    CREATE TABLE IF NOT EXISTS printers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      role TEXT DEFAULT 'receipt', -- receipt | kitchen
      host TEXT NOT NULL,
      port INTEGER DEFAULT 9100,
      paper_width INTEGER DEFAULT 80, -- 58 | 80
      station TEXT DEFAULT 'all',
      is_default INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS print_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      printer_id INTEGER,
      job_type TEXT NOT NULL, -- receipt | kot | test
      ref_id TEXT DEFAULT '',
      status TEXT DEFAULT 'queued', -- queued | printed | failed
      error_message TEXT DEFAULT '',
      attempts INTEGER DEFAULT 0,
      payload_base64 TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );
  `);

  try {
    db.prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)').run(1);
  } catch {}

  // Safe additive migrations for existing offline databases
  const alterStmts = [
    "ALTER TABLE restaurants ADD COLUMN business_email TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN public_qr_url TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN cloud_sync_endpoint TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN gstin TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN gst_type TEXT DEFAULT 'regular';",
    "ALTER TABLE restaurants ADD COLUMN timezone TEXT DEFAULT 'Asia/Kolkata';",
    "ALTER TABLE restaurants ADD COLUMN round_off_enabled INTEGER DEFAULT 1;",
    "ALTER TABLE restaurants ADD COLUMN licence_expires_at TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN licence_started_at TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN billing_cycle TEXT DEFAULT 'trial';",
    "ALTER TABLE restaurants ADD COLUMN open_time TEXT DEFAULT '11:30';",
    "ALTER TABLE restaurants ADD COLUMN close_time TEXT DEFAULT '23:00';",
    "ALTER TABLE restaurants ADD COLUMN enforce_hours INTEGER DEFAULT 1;",
    "ALTER TABLE restaurants ADD COLUMN backup_dir TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN cogs_mode TEXT DEFAULT 'expenses_only';",
    "ALTER TABLE restaurants ADD COLUMN last_lan_url TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN cloud_sync_secret TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN cloud_backup_endpoint TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN cloud_backup_secret TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN public_tenant_id TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN licence_id TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN public_menu_synced_at TEXT DEFAULT '';",
    "ALTER TABLE restaurants ADD COLUMN public_menu_sync_error TEXT DEFAULT '';",
    "ALTER TABLE users ADD COLUMN totp_secret TEXT DEFAULT '';",
    "ALTER TABLE users ADD COLUMN totp_enabled INTEGER DEFAULT 0;",
    "ALTER TABLE promos ADD COLUMN starts_at TEXT DEFAULT '';",
    "ALTER TABLE promos ADD COLUMN ends_at TEXT DEFAULT '';",
    "ALTER TABLE promos ADD COLUMN usage_limit INTEGER DEFAULT NULL;",
    "ALTER TABLE dining_tables ADD COLUMN qr_token TEXT DEFAULT '';",
    "ALTER TABLE alerts ADD COLUMN order_id INTEGER;",
    "ALTER TABLE dining_tables ADD COLUMN reserved_for TEXT DEFAULT '';",
    "ALTER TABLE dining_tables ADD COLUMN reserved_phone TEXT DEFAULT '';",
    "ALTER TABLE dining_tables ADD COLUMN reserved_at TEXT DEFAULT '';",
    "ALTER TABLE dining_tables ADD COLUMN pos_x INTEGER DEFAULT 0;",
    "ALTER TABLE dining_tables ADD COLUMN pos_y INTEGER DEFAULT 0;",
    "ALTER TABLE menu_items ADD COLUMN short_code TEXT DEFAULT '';",
    "ALTER TABLE menu_items ADD COLUMN name_ml TEXT DEFAULT '';",
    "ALTER TABLE menu_items ADD COLUMN station TEXT DEFAULT 'main';",
    "ALTER TABLE menu_items ADD COLUMN allergens TEXT DEFAULT '';",
    "ALTER TABLE bills ADD COLUMN financial_year TEXT DEFAULT '';",
    "ALTER TABLE bills ADD COLUMN round_off REAL DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN void_reason TEXT DEFAULT '';",
    "ALTER TABLE bills ADD COLUMN closed_by TEXT DEFAULT '';",
    "ALTER TABLE bills ADD COLUMN payment_token TEXT DEFAULT '';",
    "ALTER TABLE bill_payments ADD COLUMN collected_by TEXT DEFAULT '';",
    "ALTER TABLE bill_payments ADD COLUMN utr_ref TEXT DEFAULT '';",
    "ALTER TABLE orders ADD COLUMN client_request_id TEXT DEFAULT '';",
    "ALTER TABLE orders ADD COLUMN cancel_reason TEXT DEFAULT '';",
    "ALTER TABLE orders ADD COLUMN rider_name TEXT DEFAULT '';",
    "ALTER TABLE order_items ADD COLUMN void_reason TEXT DEFAULT '';",
    "ALTER TABLE order_items ADD COLUMN course TEXT DEFAULT 'main';",
    "ALTER TABLE customers ADD COLUMN marketing_consent INTEGER DEFAULT 0;",
    // Integer-paise shadow columns (1 INR = 100 paise) for exact financial math
    "ALTER TABLE bills ADD COLUMN subtotal_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN discount_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN tax_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN service_charge_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN delivery_fee_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN tip_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN round_off_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN total_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bills ADD COLUMN paid_paise INTEGER DEFAULT 0;",
    "ALTER TABLE bill_payments ADD COLUMN amount_paise INTEGER DEFAULT 0;",
    "ALTER TABLE menu_items ADD COLUMN price_paise INTEGER DEFAULT 0;",
    "ALTER TABLE menu_items ADD COLUMN cost_paise INTEGER DEFAULT 0;",
  ];
  for (const sql of alterStmts) {
    try { db.exec(sql); } catch {}
  }

  const missingLicenceIds = db.prepare("SELECT id FROM restaurants WHERE licence_id IS NULL OR licence_id = ''").all();
  const setLicenceId = db.prepare("UPDATE restaurants SET licence_id = ? WHERE id = ?");
  for (const restaurant of missingLicenceIds) setLicenceId.run(crypto.randomUUID(), restaurant.id);

  // Backfill integer-paise columns for existing records where paise is 0 but REAL > 0
  try {
    db.exec(`
      UPDATE bills SET
        subtotal_paise = CAST(ROUND(subtotal * 100) AS INTEGER),
        discount_paise = CAST(ROUND(discount_amount * 100) AS INTEGER),
        tax_paise = CAST(ROUND(tax_amount * 100) AS INTEGER),
        service_charge_paise = CAST(ROUND(service_charge * 100) AS INTEGER),
        delivery_fee_paise = CAST(ROUND(delivery_fee * 100) AS INTEGER),
        tip_paise = CAST(ROUND(tip_amount * 100) AS INTEGER),
        round_off_paise = CAST(ROUND(COALESCE(round_off, 0) * 100) AS INTEGER),
        total_paise = CAST(ROUND(total_amount * 100) AS INTEGER),
        paid_paise = CAST(ROUND(paid_amount * 100) AS INTEGER)
      WHERE total_paise = 0 AND total_amount > 0;
      UPDATE bill_payments SET amount_paise = CAST(ROUND(amount * 100) AS INTEGER) WHERE amount_paise = 0 AND amount > 0;
      UPDATE menu_items SET
        price_paise = CAST(ROUND(price * 100) AS INTEGER),
        cost_paise = CAST(ROUND(cost_price * 100) AS INTEGER)
      WHERE price_paise = 0 AND price > 0;
    `);
  } catch {}

  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_table_sessions_active ON table_sessions(table_id, closed_at);
      CREATE INDEX IF NOT EXISTS idx_table_sessions_token ON table_sessions(session_token);
    `);
  } catch {}

  // Service charge is opt-in. Older test/upgrade copies may contain a wrong
  // table default or open bills with it accidentally enabled.
  try {
    db.exec(`
      UPDATE bills SET apply_service_charge = 0
      WHERE status IN ('open', 'pending_payment') AND apply_service_charge = 1;
      UPDATE restaurants SET service_charge_rate = 0
      WHERE service_charge_rate = 5 AND slug = 'harbour-road-kitchen';
      CREATE TRIGGER IF NOT EXISTS bills_default_no_service_charge
      AFTER INSERT ON bills
      BEGIN
        UPDATE bills SET apply_service_charge = 0
        WHERE id = NEW.id AND status IN ('open', 'pending_payment');
      END;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_restaurant_client_request
      ON orders(restaurant_id, client_request_id)
      WHERE client_request_id IS NOT NULL AND client_request_id != '';
    `);
  } catch (err) {
    console.error('Service-charge/request-id migration failed:', err.message);
  }

  // Existing duplicate order numbers must remain untouched. A partial unique
  // index protects every other number while allowing old duplicates to coexist.
  try {
    const duplicateNos = db
      .prepare(`
        SELECT order_no FROM orders
        GROUP BY restaurant_id, order_no HAVING COUNT(*) > 1
      `)
      .all()
      .map((r) => String(r.order_no));
    const excluded = duplicateNos.length
      ? ` WHERE order_no NOT IN (${duplicateNos.map((n) => `'${n.replaceAll("'", "''")}'`).join(',')})`
      : '';
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_restaurant_order_no ON orders(restaurant_id, order_no)${excluded};`);
  } catch (err) {
    console.error('Order-number unique index migration failed:', err.message);
  }

  try {
    const duplicateInvoices = db
      .prepare('SELECT invoice_no FROM bills GROUP BY invoice_no HAVING COUNT(*) > 1')
      .all()
      .map((r) => String(r.invoice_no));
    const excludedInvoices = duplicateInvoices.length
      ? ` WHERE invoice_no NOT IN (${duplicateInvoices.map((n) => `'${n.replaceAll("'", "''")}'`).join(',')})`
      : '';
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_bills_restaurant_invoice_no ON bills(restaurant_id, invoice_no)${excludedInvoices};`);
  } catch (err) {
    console.error('Invoice-number unique index migration failed:', err.message);
  }

  // Performance indexes for billing/orders/customers pagination
  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_bills_rest_status_closed ON bills(restaurant_id, status, closed_at);
      CREATE INDEX IF NOT EXISTS idx_bills_rest_opened ON bills(restaurant_id, opened_at);
      CREATE INDEX IF NOT EXISTS idx_orders_rest_status ON orders(restaurant_id, kitchen_status, delivery_status);
      CREATE INDEX IF NOT EXISTS idx_customers_rest_phone ON customers(restaurant_id, phone);
    `);
  } catch {}

  // Give legacy restaurants without an expiry the same one-time trial as new workspaces.
  try {
    const missingSub = db
      .prepare("SELECT id FROM restaurants WHERE licence_expires_at IS NULL OR licence_expires_at = ''")
      .all();
    const updSub = db.prepare("UPDATE restaurants SET billing_cycle = 'trial', licence_started_at = ?, licence_expires_at = ? WHERE id = ?");
    const now = new Date();
    const startDate = now.toISOString();
    const endDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    for (const row of missingSub) {
      updSub.run(startDate, endDate, row.id);
    }
  } catch (error) {
    console.error('Failed to migrate legacy restaurant subscription dates:', error);
  }

  // Ensure every existing dining table has an unguessable QR token
  try {
    const missing = db.prepare("SELECT id FROM dining_tables WHERE qr_token IS NULL OR qr_token = ''").all();
    const upd = db.prepare('UPDATE dining_tables SET qr_token = ? WHERE id = ?');
    for (const row of missing) {
      upd.run(generateQrToken(), row.id);
    }
  } catch {}

  // Backfill unguessable hosted-payment tokens for every bill.
  try {
    const missing = db.prepare("SELECT id FROM bills WHERE payment_token IS NULL OR payment_token = ''").all();
    const upd = db.prepare('UPDATE bills SET payment_token = ? WHERE id = ?');
    for (const row of missing) {
      upd.run(generatePaymentToken(), row.id);
    }
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_bills_payment_token
      ON bills(payment_token)
      WHERE payment_token IS NOT NULL AND payment_token != '';
    `);
  } catch (err) {
    console.error('Payment-token migration failed:', err.message);
  }
}

export function generateQrToken() {
  return crypto.randomBytes(8).toString('hex');
}

export function generatePaymentToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function logAudit(restaurantId, { actorId = null, actorName = 'System', actorRole = '', approverName = '', action, entity = '', entityId = '', details = {} }) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (restaurant_id, actor_id, actor_name, actor_role, approver_name, action, entity, entity_id, details_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(restaurantId, actorId, actorName, actorRole, approverName, action, entity, String(entityId || ''), JSON.stringify(details || {}));
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

export function currentFinancialYear(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1; // 1..12
  const startYear = m >= 4 ? y : y - 1;
  return `${String(startYear).slice(-2)}${String(startYear + 1).slice(-2)}`;
}

export function getEffectiveBackupDir(customDir = '') {
  const trimmed = String(customDir || '').trim();
  if (trimmed && path.isAbsolute(trimmed)) {
    try {
      fs.mkdirSync(trimmed, { recursive: true });
      fs.accessSync(trimmed, fs.constants.W_OK);
      return trimmed;
    } catch {}
  }
  return backupDir;
}

export function createLocalBackup(label = 'auto', customDir = '') {
  try {
    if (!fs.existsSync(dbPath)) return null;
    const targetDir = getEffectiveBackupDir(customDir);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `tableflow-${label}-${stamp}.sqlite`;
    const dest = path.join(targetDir, filename);
    // Use SQLite VACUUM INTO for a consistent snapshot even in WAL mode
    const escaped = dest.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}';`);

    // Retain most recent 14 non-safety backups
    const files = fs
      .readdirSync(targetDir)
      .filter((f) => f.endsWith('.sqlite') && !f.startsWith('pre-'))
      .map((f) => ({ name: f, mtime: fs.statSync(path.join(targetDir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of files.slice(14)) {
      try { fs.unlinkSync(path.join(targetDir, old.name)); } catch {}
    }
    return { filename, path: dest, dir: targetDir, sizeBytes: fs.statSync(dest).size, createdAt: new Date().toISOString() };
  } catch (err) {
    console.error('Local backup failed:', err.message);
    return null;
  }
}

export function round2(num) {
  return Math.round((Number(num || 0) + Number.EPSILON) * 100) / 100;
}

export function generateInvoiceNo(restaurantId) {
  const fy = currentFinancialYear();
  const prefix = `INV-${fy}-`;
  const ownsTransaction = !db.isTransaction;
  const savepoint = 'invoice_no_reservation';
  if (ownsTransaction) db.exec('BEGIN IMMEDIATE');
  else db.exec(`SAVEPOINT ${savepoint}`);
  try {
    const seq = db.prepare('SELECT next_no FROM invoice_number_sequences WHERE restaurant_id = ? AND financial_year = ?').get(restaurantId, fy);
    const row = db
      .prepare(
        `SELECT MAX(CAST(substr(invoice_no, ${prefix.length + 1}) AS INTEGER)) as max_seq
         FROM bills WHERE restaurant_id = ? AND invoice_no LIKE ?`
      )
      .get(restaurantId, `${prefix}%`);
    const nextSeq = Math.max(Number(seq?.next_no) || 0, Number(row?.max_seq) || 0) + 1;
    db.prepare(`
      INSERT INTO invoice_number_sequences (restaurant_id, financial_year, next_no)
      VALUES (?, ?, ?)
      ON CONFLICT(restaurant_id) DO UPDATE SET financial_year = excluded.financial_year, next_no = excluded.next_no
    `).run(restaurantId, fy, nextSeq);
    if (ownsTransaction) db.exec('COMMIT');
    else db.exec(`RELEASE ${savepoint}`);
    return `${prefix}${String(nextSeq).padStart(4, '0')}`;
  } catch (err) {
    try {
      if (ownsTransaction) db.exec('ROLLBACK');
      else {
        db.exec(`ROLLBACK TO ${savepoint}`);
        db.exec(`RELEASE ${savepoint}`);
      }
    } catch {}
    throw err;
  }
}

export function generateOrderNo(restaurantId) {
  const ownsTransaction = !db.isTransaction;
  const savepoint = 'order_no_reservation';
  if (ownsTransaction) db.exec('BEGIN IMMEDIATE');
  else db.exec(`SAVEPOINT ${savepoint}`);
  try {
    const seq = db.prepare('SELECT next_no FROM order_number_sequences WHERE restaurant_id = ?').get(restaurantId);
    const maxRow = db
      .prepare("SELECT MAX(CAST(substr(order_no, 5) AS INTEGER)) as max_seq FROM orders WHERE restaurant_id = ? AND order_no LIKE 'KOT-%'")
      .get(restaurantId);
    const current = Math.max(
      100,
      Number(seq?.next_no) || 100,
      Number(maxRow?.max_seq) || 100
    );
    const nextSeq = current + 1;
    db.prepare(`
      INSERT INTO order_number_sequences (restaurant_id, next_no)
      VALUES (?, ?)
      ON CONFLICT(restaurant_id) DO UPDATE SET next_no = excluded.next_no
    `).run(restaurantId, nextSeq);
    if (ownsTransaction) db.exec('COMMIT');
    else db.exec(`RELEASE ${savepoint}`);
    return `KOT-${nextSeq}`;
  } catch (err) {
    try {
      if (ownsTransaction) db.exec('ROLLBACK');
      else {
        db.exec(`ROLLBACK TO ${savepoint}`);
        db.exec(`RELEASE ${savepoint}`);
      }
    } catch {}
    throw err;
  }
}

export function recalculateBill(billId) {
  const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
  if (!bill) return null;

  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(bill.restaurant_id);
  const items = db
    .prepare("SELECT * FROM order_items WHERE bill_id = ? AND item_status != 'voided'")
    .all(billId)
    .map((item) => ({
      ...item,
      modifiers: (() => {
        try { return JSON.parse(item.modifiers_json || '[]'); } catch { return []; }
      })(),
    }));

  const paidRows = db.prepare('SELECT amount, amount_paise FROM bill_payments WHERE bill_id = ?').all(billId);
  const paidPaise = paidRows.reduce((s, r) => s + (r.amount_paise > 0 ? r.amount_paise : toPaise(r.amount)), 0);

  const calc = computeBillPaise({
    items,
    discountType: bill.discount_type,
    discountValue: bill.discount_value,
    taxRate: Number(restaurant?.tax_rate ?? 0),
    applyServiceCharge: Boolean(bill.apply_service_charge),
    serviceChargeRate: Number(restaurant?.service_charge_rate || 0),
    channel: bill.channel,
    deliveryFeePaise: toPaise(bill.delivery_fee || 0),
    tipPaise: toPaise(bill.tip_amount || 0),
    roundOffEnabled: Number(restaurant?.round_off_enabled ?? 1) === 1,
    paidPaise,
  });

  db.prepare(`
    UPDATE bills
    SET subtotal = ?, discount_amount = ?, tax_amount = ?, service_charge = ?,
        delivery_fee = ?, round_off = ?, total_amount = ?, paid_amount = ?,
        subtotal_paise = ?, discount_paise = ?, tax_paise = ?, service_charge_paise = ?,
        delivery_fee_paise = ?, tip_paise = ?, round_off_paise = ?, total_paise = ?, paid_paise = ?,
        financial_year = COALESCE(NULLIF(financial_year, ''), ?)
    WHERE id = ?
  `).run(
    fromPaise(calc.subtotalPaise),
    fromPaise(calc.discountPaise),
    fromPaise(calc.taxPaise),
    fromPaise(calc.serviceChargePaise),
    fromPaise(calc.deliveryFeePaise),
    fromPaise(calc.roundOffPaise),
    fromPaise(calc.totalPaise),
    fromPaise(calc.paidPaise),
    calc.subtotalPaise,
    calc.discountPaise,
    calc.taxPaise,
    calc.serviceChargePaise,
    calc.deliveryFeePaise,
    calc.tipPaise,
    calc.roundOffPaise,
    calc.totalPaise,
    calc.paidPaise,
    currentFinancialYear(),
    billId
  );

  return db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
}

export function buildUpiUri(restaurant, bill, overrideAmount = null) {
  const upiId = restaurant?.upi_id?.trim();
  if (!upiId) return null;
  const amount = round2(overrideAmount ?? Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount)));
  const params = new URLSearchParams({
    pa: upiId,
    pn: restaurant.upi_name || restaurant.name,
    tn: `Bill ${bill.invoice_no}`,
    cu: restaurant.currency === 'INR' ? 'INR' : 'INR',
  });
  if (amount > 0) {
    params.set('am', amount.toFixed(2));
  }
  return `upi://pay?${params.toString()}`;
}

export function upsertCustomer(restaurantId, { name, phone, email = '', address = '', spent = 0 }) {
  if (!phone || !String(phone).trim()) return;
  const cleanPhone = String(phone).trim();
  const existing = db
    .prepare('SELECT * FROM customers WHERE restaurant_id = ? AND phone = ?')
    .get(restaurantId, cleanPhone);
  if (existing) {
    db.prepare(`
      UPDATE customers
      SET name = COALESCE(NULLIF(?, ''), name),
          email = COALESCE(NULLIF(?, ''), email),
          address = COALESCE(NULLIF(?, ''), address),
          order_count = order_count + 1,
          total_spent = total_spent + ?,
          last_order_at = datetime('now')
      WHERE id = ?
    `).run(name || '', email || '', address || '', round2(spent), existing.id);
  } else {
    db.prepare(`
      INSERT INTO customers (restaurant_id, name, phone, email, address, order_count, total_spent, last_order_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, datetime('now'))
    `).run(restaurantId, name || 'Guest', cleanPhone, email || '', address || '', round2(spent));
  }
}

export function getFullBill(billId, restaurantId = null) {
  const bill = restaurantId
    ? db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(billId, restaurantId)
    : db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
  if (!bill) return null;

  const table = bill.table_id
    ? db.prepare('SELECT id, code, name, zone, capacity, status FROM dining_tables WHERE id = ?').get(bill.table_id)
    : null;

  const items = db
    .prepare(`
      SELECT oi.*, o.order_no, o.source, o.kitchen_status, o.created_at as ordered_at
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE oi.bill_id = ?
      ORDER BY oi.id ASC
    `)
    .all(billId)
    .map((item) => ({
      ...item,
      modifiers: (() => {
        try {
          return JSON.parse(item.modifiers_json || '[]');
        } catch {
          return [];
        }
      })(),
    }));

  const orders = db
    .prepare('SELECT * FROM orders WHERE bill_id = ? ORDER BY id DESC')
    .all(billId);

  const payments = db
    .prepare('SELECT * FROM bill_payments WHERE bill_id = ? ORDER BY paid_at DESC')
    .all(billId);

  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(bill.restaurant_id);
  const balanceDue = round2(Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount)));
  const upiUri = buildUpiUri(restaurant, bill, balanceDue > 0 ? balanceDue : Number(bill.total_amount));

  return {
    ...bill,
    table,
    items,
    orders,
    payments,
    balance_due: balanceDue,
    upi_uri: upiUri,
  };
}
