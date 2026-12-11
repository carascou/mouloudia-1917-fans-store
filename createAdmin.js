
require("dotenv").config();

const db = require("./database");
const bcrypt = require("bcryptjs");

const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;

if (!email || !password || password.length < 12) {
    throw new Error("يجب إعداد بريد المسؤول وكلمة مرور من 12 حرفاً على الأقل داخل .env");
}

db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

async function createAdmin() {
    const existing = db.prepare(
        "SELECT id FROM admins WHERE email = ?"
    ).get(email);

    if (existing) {
        console.log("حساب المسؤول موجود بالفعل.");
        return;
    }

    const hash = await bcrypt.hash(password, 12);

    db.prepare(`
        INSERT INTO admins (email, password_hash, role)
        VALUES (?, ?, 'admin')
    `).run(email, hash);

    console.log("تم إنشاء حساب المسؤول بنجاح.");
}

createAdmin().catch(error => {
    console.error("Admin creation error:", error.message);
    process.exitCode = 1;
});
