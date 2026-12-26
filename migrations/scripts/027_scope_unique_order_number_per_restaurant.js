module.exports = {
  name: '027_scope_unique_order_number_per_restaurant',
  async up(connection) {
    // 1. Drop legacy global unique index on unique_order_number so each restaurant has its own sequence
    try {
      const [idxRows] = await connection.query(
        "SHOW INDEX FROM orders WHERE Key_name = 'unique_order_number'"
      );
      if (idxRows.length > 0) {
        await connection.query("ALTER TABLE orders DROP INDEX unique_order_number");
        console.log('[Migration 027] Dropped global unique_order_number index on orders.');
      }
    } catch (err) {
      console.warn('[Migration 027] Drop unique_order_number:', err.message);
    }

    // 2. Add per-restaurant composite unique index (restaurant_id, unique_order_number)
    try {
      const [newIdxRows] = await connection.query(
        "SHOW INDEX FROM orders WHERE Key_name = 'uniq_restaurant_order_number'"
      );
      if (newIdxRows.length === 0) {
        await connection.query(
          "ALTER TABLE orders ADD UNIQUE INDEX uniq_restaurant_order_number (restaurant_id, unique_order_number)"
        );
        console.log('[Migration 027] Created per-restaurant unique index uniq_restaurant_order_number on orders.');
      }
    } catch (err) {
      if (!err.message.includes('Duplicate key') && !err.message.includes('already exists')) {
        console.warn('[Migration 027] Create uniq_restaurant_order_number:', err.message);
      }
    }
  }
};

