
const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(path.join(__dirname, "store.db"));

db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    price INTEGER NOT NULL CHECK(price >= 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
    image TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'inactive')),
    is_published INTEGER NOT NULL DEFAULT 0
        CHECK(is_published IN (0, 1)),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    first_name TEXT,
    last_name TEXT,
    phone TEXT NOT NULL,
    wilaya TEXT,
    municipality TEXT,
    address TEXT NOT NULL,
    total INTEGER NOT NULL DEFAULT 0 CHECK(total >= 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN (
            'pending', 'confirmed', 'shipped',
            'delivered', 'cancelled'
        )),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
    subtotal INTEGER NOT NULL CHECK(subtotal >= 0),
    FOREIGN KEY(order_id)
        REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY(product_id)
        REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_products_published
ON products(is_published, status);

CREATE INDEX IF NOT EXISTS idx_orders_created
ON orders(created_at);

CREATE INDEX IF NOT EXISTS idx_order_items_order
ON order_items(order_id);
`);

// إضافة الخانات الجديدة للقاعدة القديمة دون حذف الطلبات السابقة
const orderColumns = db.prepare(
    "PRAGMA table_info(orders)"
).all().map(column => column.name);

const migrations = [
    ["first_name", "TEXT"],
    ["last_name", "TEXT"],
    ["wilaya", "TEXT"],
    ["municipality", "TEXT"]
];

for (const [column, type] of migrations) {
    if (!orderColumns.includes(column)) {
        db.exec(`ALTER TABLE orders ADD COLUMN ${column} ${type}`);
    }
}

console.log("Mouloudia database is ready.");

module.exports = db;
