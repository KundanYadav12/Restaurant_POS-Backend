module.exports = {
  name: '025_create_mobile_versions_table',
  async up(connection) {
    // Create mobile_versions table for tracking app releases
    await connection.query(`
      CREATE TABLE IF NOT EXISTS mobile_versions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        version_name VARCHAR(50) NOT NULL,
        version_code INT NOT NULL UNIQUE,
        is_latest TINYINT(1) DEFAULT 0,
        is_required TINYINT(1) DEFAULT 0,
        release_notes TEXT DEFAULT NULL,
        min_version VARCHAR(50) DEFAULT NULL,
        min_version_code INT DEFAULT NULL,
        is_active TINYINT(1) DEFAULT 1,
        created_by INT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    console.log('[Migration 025] Created mobile_versions table successfully.');
  }
};
