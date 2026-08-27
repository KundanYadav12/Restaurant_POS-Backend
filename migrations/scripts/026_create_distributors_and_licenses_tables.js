module.exports = {
  name: '026_create_distributors_and_licenses_tables',
  async up(connection) {
    // 1. Create distributors table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS distributors (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        contact_person VARCHAR(100) DEFAULT NULL,
        email VARCHAR(100) DEFAULT NULL,
        phone VARCHAR(20) DEFAULT NULL,
        address TEXT DEFAULT NULL,
        is_active TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 2. Create licenses table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS licenses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        license_id VARCHAR(12) NOT NULL UNIQUE,
        distributor_id INT NOT NULL,
        status ENUM('available', 'activated', 'expired') NOT NULL DEFAULT 'available',
        restaurant_id INT DEFAULT NULL,
        user_id INT DEFAULT NULL,
        subscription_plan_id INT DEFAULT 1,
        current_year_pricing DECIMAL(10, 2) DEFAULT 1500.00,
        next_year_pricing DECIMAL(10, 2) DEFAULT 2000.00,
        generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        activated_at DATETIME DEFAULT NULL,
        created_by INT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 3. Add columns to restaurants table
    const restaurantColumns = [
      { name: 'license_id', spec: 'VARCHAR(12) DEFAULT NULL' },
      { name: 'distributor_id', spec: 'INT DEFAULT NULL' },
      { name: 'current_year_pricing', spec: 'DECIMAL(10, 2) DEFAULT 0.00' },
      { name: 'next_year_pricing', spec: 'DECIMAL(10, 2) DEFAULT 0.00' }
    ];

    for (const col of restaurantColumns) {
      try {
        await connection.query(`ALTER TABLE restaurants ADD COLUMN ${col.name} ${col.spec}`);
      } catch (err) {
        // Ignored if column already exists
      }
    }

    // 4. Create subscription_history table for recording renewals without overwriting historical pricing
    await connection.query(`
      CREATE TABLE IF NOT EXISTS subscription_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        restaurant_id INT NOT NULL,
        license_id VARCHAR(12) DEFAULT NULL,
        year INT NOT NULL,
        amount_charged DECIMAL(10, 2) NOT NULL,
        start_date DATETIME NOT NULL,
        expiry_date DATETIME NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // 5. Seed default distributor if none exists
    const [rows] = await connection.query('SELECT COUNT(*) as cnt FROM distributors');
    if (rows[0].cnt === 0) {
      await connection.query(`
        INSERT INTO distributors (name, contact_person, email, phone, address)
        VALUES ('Direct POS / Head Office', 'Super Admin', 'admin@arisopos.com', '9999999999', 'Headquarters')
      `);
    }

    console.log('[Migration 026] Created distributors, licenses, and subscription_history tables successfully.');
  }
};
