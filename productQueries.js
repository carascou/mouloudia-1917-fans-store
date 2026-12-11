const db = require("./database");

function validateProduct(data) {
    if (!data || typeof data !== "object") {
        throw new Error("بيانات المنتج غير صحيحة");
    }

    const name = String(data.name || "").trim();
    const description = String(data.description || "").trim();
    const image = String(data.image || "").trim();
    const price = Number(data.price);
    const stock = Number(data.stock);
    const status = data.status || "active";

    if (!name || name.length > 150) {
        throw new Error("اسم المنتج مطلوب (150 حرف كحد أقصى)");
    }

    if (description.length > 3000) {
        throw new Error("الوصف طويل جداً");
    }

    if (!Number.isSafeInteger(price) || price < 0) {
        throw new Error("السعر غير صحيح");
    }

    if (!Number.isSafeInteger(stock) || stock < 0) {
        throw new Error("المخزون غير صحيح");
    }

    if (image.length > 500) {
        throw new Error("مسار الصورة طويل جداً");
    }

    if (!["active", "inactive"].includes(status)) {
        throw new Error("حالة المنتج غير صحيحة");
    }

    const rawPub = data.is_published;
    let isPublishedNum;

    if (rawPub === undefined || rawPub === null || rawPub === "") {
        isPublishedNum = 1;
    } else if (typeof rawPub === "boolean") {
        isPublishedNum = rawPub ? 1 : 0;
    } else if (rawPub === 1 || rawPub === 0 || rawPub === "1" || rawPub === "0") {
        isPublishedNum = Number(rawPub);
    } else {
        throw new Error("حالة النشر غير صحيحة");
    }

    return {
        name,
        description,
        price,
        stock,
        image,
        status,
        is_published: isPublishedNum
    };
}

function addProduct(data) {
    const p = validateProduct(data);

    const stmt = db.prepare(`
        INSERT INTO products
        (name, description, price, stock, image, status, is_published)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    return stmt.run(
        p.name,
        p.description,
        p.price,
        p.stock,
        p.image,
        p.status,
        p.is_published
    );
}

function getProducts() {
    return db.prepare(`
        SELECT * FROM products
        WHERE status = ? AND is_published = ?
        ORDER BY id DESC
    `).all("active", 1);
}

function getAllProducts() {
    return db.prepare(`
        SELECT * FROM products
        ORDER BY id DESC
    `).all();
}

function getProduct(id) {
    const numId = Number(id);
    if (!Number.isSafeInteger(numId) || numId < 1) {
        throw new Error("رقم المنتج غير صحيح");
    }

    return db.prepare(`
        SELECT * FROM products WHERE id = ?
    `).get(numId);
}

function updateProduct(id, data) {
    const numId = Number(id);
    if (!Number.isSafeInteger(numId) || numId < 1) {
        throw new Error("رقم المنتج غير صحيح");
    }

    const p = validateProduct(data);

    return db.prepare(`
        UPDATE products SET
            name = ?,
            description = ?,
            price = ?,
            stock = ?,
            image = ?,
            status = ?,
            is_published = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(
        p.name,
        p.description,
        p.price,
        p.stock,
        p.image,
        p.status,
        p.is_published,
        numId
    );
}

function deleteProduct(id) {
    const numId = Number(id);
    if (!Number.isSafeInteger(numId) || numId < 1) {
        throw new Error("رقم المنتج غير صحيح");
    }

    return db.prepare(`
        DELETE FROM products WHERE id = ?
    `).run(numId);
}

module.exports = {
    addProduct,
    getProducts,
    getAllProducts,
    getProduct,
    updateProduct,
    deleteProduct
};