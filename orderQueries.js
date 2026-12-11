
const db = require("./database");

function createOrder(data) {
    if (!data || !Array.isArray(data.items) ||
        data.items.length === 0 || data.items.length > 50) {
        throw new Error("قائمة المنتجات غير صحيحة");
    }

    const firstName = String(data.first_name || "").trim();
    const lastName = String(data.last_name || "").trim();
    const customer = `${firstName} ${lastName}`.trim();
    const phone = String(data.phone || "").trim();
    const wilaya = String(data.wilaya || "").trim();
    const municipality = String(data.municipality || "").trim();
    const address = String(data.address || "").trim();

    if (!firstName || firstName.length > 60 ||
        !lastName || lastName.length > 60) {
        throw new Error("الاسم أو اللقب غير صحيح");
    }

    if (!/^[0-9+\\s()-]{8,20}$/.test(phone)) {
        throw new Error("رقم الهاتف غير صحيح");
    }

    if (!wilaya || wilaya.length > 80 ||
        !municipality || municipality.length > 100) {
        throw new Error("الولاية أو البلدية غير صحيحة");
    }

    if (!address || address.length > 500) {
        throw new Error("العنوان غير صحيح");
    }

    const quantities = new Map();

    for (const item of data.items) {
        const productId = Number(item.product_id);
        const quantity = Number(item.quantity);

        if (!Number.isSafeInteger(productId) || productId < 1 ||
            !Number.isSafeInteger(quantity) || quantity < 1 ||
            quantity > 1000) {
            throw new Error("بيانات المنتج أو الكمية غير صحيحة");
        }

        const totalQuantity =
            (quantities.get(productId) || 0) + quantity;

        if (totalQuantity > 1000) {
            throw new Error("الكمية المطلوبة كبيرة جداً");
        }

        quantities.set(productId, totalQuantity);
    }

    const transaction = db.transaction(() => {
        let total = 0;
        const selectedProducts = [];

        for (const [productId, quantity] of quantities) {
            const product = db.prepare(`
                SELECT * FROM products
                WHERE id = ?
                AND status = 'active'
                AND is_published = 1
            `).get(productId);

            if (!product) {
                throw new Error("أحد المنتجات غير متوفر");
            }

            if (product.stock < quantity) {
                throw new Error(
                    `المخزون غير كاف للمنتج: ${product.name}`
                );
            }

            const subtotal = product.price * quantity;
            total += subtotal;

            if (!Number.isSafeInteger(total)) {
                throw new Error("إجمالي الطلب كبير جداً");
            }

            selectedProducts.push({
                product,
                quantity,
                subtotal
            });
        }

        const order = db.prepare(`
            INSERT INTO orders
            (customer_name, first_name, last_name,
             phone, wilaya, municipality, address, total)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            customer, firstName, lastName,
            phone, wilaya, municipality, address, total
        );

        const orderId = order.lastInsertRowid;

        const insertItem = db.prepare(`
            INSERT INTO order_items
            (order_id, product_id, product_name,
             quantity, unit_price, subtotal)
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        const updateStock = db.prepare(`
            UPDATE products
            SET stock = stock - ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND stock >= ?
        `);

        for (const item of selectedProducts) {
            insertItem.run(
                orderId,
                item.product.id,
                item.product.name,
                item.quantity,
                item.product.price,
                item.subtotal
            );

            const result = updateStock.run(
                item.quantity,
                item.product.id,
                item.quantity
            );

            if (result.changes !== 1) {
                throw new Error("تعذر تحديث المخزون");
            }
        }

        return { orderId, total };
    });

    return transaction();
}

function getOrders() {
    return db.prepare(`
        SELECT * FROM orders
        ORDER BY id DESC
    `).all();
}

function getOrderDetails(orderId) {
    const id = Number(orderId);

    if (!Number.isSafeInteger(id) || id < 1) {
        throw new Error("رقم الطلب غير صحيح");
    }

    const order = db.prepare(`
        SELECT * FROM orders WHERE id = ?
    `).get(id);

    if (!order) return null;

    const items = db.prepare(`
        SELECT * FROM order_items
        WHERE order_id = ?
    `).all(id);

    return { order, items };
}

module.exports = {
    createOrder,
    getOrders,
    getOrderDetails
};
