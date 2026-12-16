require("dotenv").config();

const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const db = require("./database");
const products = require("./productQueries");
const orderQueries = require("./orderQueries");
const app = express();

if (!process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET غير موجود");
}

const isProduction = process.env.NODE_ENV === "production";

if (isProduction) {
    app.set("trust proxy", 1);
}

app.use(helmet({
    contentSecurityPolicy: false
}));

app.use(express.json({ limit: "20kb" }));

app.use(session({
    name: "store.sid",
    secret: process.env.SESSION_SECRET,
    store: new SQLiteStore({
        db: "sessions.sqlite",
        dir: __dirname
    }),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
        httpOnly: true,
        secure: isProduction,
        sameSite: "strict",
        maxAge: 1000 * 60 * 60 * 2
    }
}));

// منع الطلبات الخارجية من تعديل بيانات المتجر
// في الإنتاج يجب ضبط APP_ORIGIN على عنوان موقعك.
function checkOrigin(req, res, next) {
    const methods = ["POST", "PUT", "PATCH", "DELETE"];

    if (!methods.includes(req.method)) {
        return next();
    }

    const origin = req.get("Origin");
    const expected = process.env.APP_ORIGIN;

    if (!expected || !origin || origin !== expected) {
        return res.status(403).json({
            message: "طلب غير مسموح"
        });
    }

    next();
}

app.use(checkOrigin);

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

// تحديد عدد محاولات تسجيل الدخول
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "محاولات كثيرة، حاول لاحقاً"
    }
});

// حماية استقبال طلبات الزبائن من الإغراق (Spam)
const orderLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "أرسلت عدداً كبيراً من الطلبات، يرجى الانتظار قليلاً والمحاولة مجدداً"
    }
});

// حماية مسارات الإدارة
function requireAdmin(req, res, next) {
    if (!req.session.admin) {
        return res.status(401).json({
            message: "يجب تسجيل الدخول كمسؤول"
        });
    }

    if (req.session.admin.role !== "admin") {
        return res.status(403).json({
            message: "ليس لديك صلاحية"
        });
    }

    next();
}

// تسجيل الدخول
app.post("/api/admin/login", loginLimiter, async (req, res, next) => {
    try {
        const email = String(req.body.email || "")
            .trim().toLowerCase();

        const password = req.body.password;

        if (
            email.length > 150 ||
            typeof password !== "string" ||
            password.length > 200
        ) {
            return res.status(400).json({
                message: "بيانات الدخول غير صحيحة"
            });
        }

        const admin = db.prepare(`
            SELECT * FROM admins WHERE email = ?
        `).get(email);

        if (!admin || !(await bcrypt.compare(
            password,
            admin.password_hash
        ))) {
            return res.status(401).json({
                message: "البريد الإلكتروني أو كلمة المرور غير صحيحة"
            });
        }

        // تجديد معرف الجلسة لمنع Session Fixation
        req.session.regenerate(err => {
            if (err) return next(err);

            req.session.admin = {
                id: admin.id,
                email: admin.email,
                role: admin.role
            };

            req.session.save(err => {
                if (err) return next(err);

                res.json({
                    message: "تم تسجيل الدخول",
                    admin: {
                        email: admin.email,
                        role: admin.role
                    }
                });
            });
        });

    } catch (error) {
        next(error);
    }
});

// التحقق من الجلسة
app.get("/api/admin/me", requireAdmin, (req, res) => {
    res.json({
        authenticated: true,
        admin: req.session.admin
    });
});

// تسجيل الخروج
app.post("/api/admin/logout", requireAdmin, (req, res, next) => {
    req.session.destroy(err => {
        if (err) return next(err);

        res.clearCookie("store.sid", {
            httpOnly: true,
            secure: isProduction,
            sameSite: "strict"
        });

        res.json({ message: "تم تسجيل الخروج" });
    });
});

// ===================================
// المنتجات: جميع العمليات محمية
// ===================================

// عرض المنتجات للإدارة
app.get("/api/admin/products", requireAdmin, (req, res) => {
    res.json(products.getAllProducts());
});

// إضافة منتج
app.post("/api/admin/products", requireAdmin, (req, res) => {
    const result = products.addProduct(req.body);

    res.status(201).json({
        message: "تمت إضافة المنتج",
        id: result.lastInsertRowid
    });
});

// إنشاء طلب من لوحة الإدارة
app.post("/api/admin/orders", requireAdmin, (req, res) => {
    const result = orderQueries.createOrder(req.body);

    res.status(201).json({
        message: "تم إنشاء الطلب بنجاح",
        orderId: result.orderId,
        total: result.total
    });
});

// تعديل منتج
app.put("/api/admin/products/:id", requireAdmin, (req, res) => {
    const result = products.updateProduct(
        req.params.id,
        req.body
    );

    if (!result.changes) {
        return res.status(404).json({
            message: "المنتج غير موجود"
        });
    }

    res.json({ message: "تم تعديل المنتج" });
});

// حذف منتج
app.delete("/api/admin/products/:id", requireAdmin, (req, res) => {
    const result = products.deleteProduct(req.params.id);

    if (!result.changes) {
        return res.status(404).json({
            message: "المنتج غير موجود"
        });
    }

    res.json({ message: "تم حذف المنتج" });
});

// ===================================
// الطلبات: جميع عمليات الإدارة محمية
// ===================================

// عرض الطلبات
app.get("/api/admin/orders", requireAdmin, (req, res) => {
    res.json(orderQueries.getOrders());
});

// تفاصيل الطلب
app.get("/api/admin/orders/:id", requireAdmin, (req, res) => {
    const details = orderQueries.getOrderDetails(req.params.id);

    if (!details) {
        return res.status(404).json({
            message: "الطلب غير موجود"
        });
    }

    res.json(details);
});

// تعديل حالة الطلب
app.patch("/api/admin/orders/:id/status", requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const status = req.body.status;

    const allowed = [
        "pending",
        "confirmed",
        "shipped",
        "delivered",
        "cancelled"
    ];

    if (!Number.isSafeInteger(id) || id < 1 ||
        !allowed.includes(status)) {
        return res.status(400).json({
            message: "بيانات الطلب غير صحيحة"
        });
    }

    const result = db.prepare(`
        UPDATE orders SET status = ? WHERE id = ?
    `).run(status, id);

    if (!result.changes) {
        return res.status(404).json({
            message: "الطلب غير موجود"
        });
    }

    res.json({ message: "تم تحديث حالة الطلب" });
});

// حذف الطلب مع تفاصيله
app.delete("/api/admin/orders/:id", requireAdmin, (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({
            message: "رقم الطلب غير صحيح"
        });
    }

    const result = db.prepare(`
        DELETE FROM orders WHERE id = ?
    `).run(id);

    if (!result.changes) {
        return res.status(404).json({
            message: "الطلب غير موجود"
        });
    }

    res.json({ message: "تم حذف الطلب" });
});

// ===================================
// مسارات الزوار والزبائن العامة
// ===================================

// عرض المنتجات المنشورة للزوار
app.get("/api/products", (req, res) => {
    res.json(products.getProducts());
});

// استقبال طلب جديد من الزبون
app.post("/api/orders", orderLimiter, (req, res, next) => {
  try {
    const customerName = String(req.body.customer_name || req.body.name || "").trim();
    const phone = String(req.body.phone || "").trim();
    const address = String(req.body.address || req.body.wilaya || "").trim();
    const total = Number(req.body.total || 0);
    const items = req.body.items || req.body.cart || [];

    if (!customerName || !phone) {
      return res.status(400).json({ error: "اسم الزبون ورقم الهاتف مطلوبان" });
    }

    const dbConn = typeof dbAdmin !== "undefined" ? dbAdmin : db;

    dbConn.exec(`
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        address TEXT NOT NULL,
        items_json TEXT,
        total INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
try {
  dbConn.exec(`ALTER TABLE orders ADD COLUMN items_json TEXT`);
} catch (_) {}
      
    const stmt = dbConn.prepare(`
      INSERT INTO orders (customer_name, phone, address, items_json, total, status)
      VALUES (@customer_name, @phone, @address, @items_json, @total, 'pending')
    `);

  const computedServerTotal =
    Number(total) ||
    (Array.isArray(items) ? items : []).reduce(
      (sum, item) =>
        sum +
        (Number(item.price) || 0) *
          (Number(item.quantity ?? item.qty) || 1),
      0
    );

  const finalTotal =
    Number.isFinite(computedServerTotal) && computedServerTotal >= 0
      ? computedServerTotal
      : 0;

  const info = stmt.run({
    customer_name: customerName,
    phone,
    address,
    items_json: JSON.stringify(items),
    total: finalTotal
  });


    return res.status(201).json({
      success: true,
      message: "تم إرسال الطلب بنجاح! سنتصل بك قريباً لتأكيد الطلب",
      orderId: info.lastInsertRowid,
      total
    });
  } catch (err) {
    next(err);
  }
});


// تقديم واجهة المتجر
app.use(express.static(path.join(__dirname, "public")));

// معالجة الأخطاء
app.use((err, req, res, next) => {
    console.error(err.message);

    if (err.message.includes("FOREIGN KEY constraint failed")) {
        return res.status(409).json({
            message: "لا يمكن حذف المنتج لأنه مرتبط بطلب سابق"
        });
    }

    if (err.message.includes("UNIQUE constraint failed")) {
        return res.status(409).json({
            message: "هذه البيانات موجودة مسبقاً"
        });
    }

    // إرجاع رسائل التحقق الواضحة القادمة من createOrder
    const validationErrors = [
        "قائمة المنتجات غير صحيحة",
        "الاسم أو اللقب غير صحيح",
        "رقم الهاتف غير صحيح",
        "الولاية أو البلدية غير صحيحة",
        "العنوان غير صحيح",
        "بيانات المنتج أو الكمية غير صحيحة",
        "الكمية المطلوبة كبيرة جداً",
        "أحد المنتجات غير متوفر",
        "المخزون غير كاف",
        "إجمالي الطلب كبير جداً",
        "رقم الطلب غير صحيح"
    ];

    if (validationErrors.some(msg => err.message.startsWith(msg))) {
        return res.status(400).json({
            message: err.message
        });
    }

    res.status(400).json({
        message: "تعذر تنفيذ العملية"
    });
});
const bcryptAdmin = require("bcryptjs");
const dbAdmin = require("./database");

async function ensureAdminOnStart() {
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword || adminPassword.length < 12) return;

  try {
    dbAdmin.exec(`
      CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const existing = dbAdmin
      .prepare("SELECT id FROM admins WHERE email = ?")
      .get(adminEmail);

    if (!existing) {
      const hash = bcryptAdmin.hashSync(adminPassword, 12);
      dbAdmin
        .prepare("INSERT INTO admins (email, password_hash, role) VALUES (?, ?, 'admin')")
        .run(adminEmail, hash);
      console.log("تم إنشاء حساب المسؤول تلقائياً.");
    }
  } catch (err) {
    console.error("خطأ في إنشاء حساب المسؤول:", err);
  }
}

ensureAdminOnStart();
const UNLIMITED_STOCK = 999999;

function ensureProductsOnStart() {
  const defaultProducts = [
    {
      name: "تريكو مولودية 1917",
      description: "قميص رياضي فاخر بالأحمر والأبيض مع شعار النادي وتفاصيل 1917.",
      price: 2500,
      stock: UNLIMITED_STOCK,
      image: "maillot.jpg",
      status: "active",
      is_published: 1
    },
    {
      name: "Cadre",
      description: "Cadre décoratif Mouloudia 1917.",
      price: 1200,
      stock: UNLIMITED_STOCK,
      image: "cadre.jpg",
      status: "active",
      is_published: 1
    },
    {
      name: "Porte clés",
      description: "Porte clés Mouloudia 1917.",
      price: 350,
      stock: UNLIMITED_STOCK,
      image: "porte-cles.jpg",
      status: "active",
      is_published: 1
    },
    {
      name: "Casquette",
      description: "Casquette Mouloudia 1917.",
      price: 2000,
      stock: UNLIMITED_STOCK,
      image: "casquette.jpg",
      status: "active",
      is_published: 1
    },
    {
      name: "Stickers",
      description: "Pack stickers Mouloudia 1917.",
      price: 350,
      stock: UNLIMITED_STOCK,
      image: "stickers.jpg",
      status: "active",
      is_published: 1
    },
    {
      name: "Mug",
      description: "Mug Mouloudia 1917.",
      price: 700,
      stock: UNLIMITED_STOCK,
      image: "mug.jpg",
      status: "active",
      is_published: 1
    }
  ];

  try {
    const checkStmt = dbAdmin.prepare("SELECT id, image FROM products WHERE name = ?");
    const insertStmt = dbAdmin.prepare(`
      INSERT INTO products (name, description, price, stock, image, status, is_published)
      VALUES (@name, @description, @price, @stock, @image, @status, @is_published)
    `);
    const updateImageStmt = dbAdmin.prepare(`
      UPDATE products SET image = @image WHERE id = @id
    `);

    for (const product of defaultProducts) {
      const exists = checkStmt.get(product.name);
      if (!exists) {
        insertStmt.run(product);
        console.log("Auto-added default product:", product.name);
      } else if (product.image && exists.image !== product.image) {
        updateImageStmt.run({ id: exists.id, image: product.image });
        console.log("Updated product image:", product.name);
      }
    }
  } catch (err) {
    console.error("Default products init error:", err);
  }
}

ensureProductsOnStart();

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
}); 
