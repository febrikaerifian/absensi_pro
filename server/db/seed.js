const bcrypt = require('bcryptjs');
const { query } = require('../config/db');
const env = require('../config/env');
const { getSettings } = require('../config/settings');

async function seed() {
  const defaults = await getSettings();
  for (const [key, value] of Object.entries(defaults)) {
    await query(
      'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
      [key, value]
    );
  }

  const accounts = [
    { name: 'Administrator', username: env.adminUsername, password: env.adminPassword, role: 'admin', position: 'HR & Admin', phone: '0812-0000-0001' },
    { name: 'Budi Santoso', username: env.demoUsername, password: env.demoPassword, role: 'user', position: 'Staf Operasional', phone: '0812-0000-0002' }
  ];

  for (const account of accounts) {
    const hash = await bcrypt.hash(account.password, 10);
    await query(
      `INSERT INTO users (name, username, password_hash, role, is_active, position, phone)
       VALUES ($1, $2, $3, $4, 1, $5, $6)
       ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           is_active = 1,
           position = COALESCE(users.position, EXCLUDED.position),
           phone = COALESCE(users.phone, EXCLUDED.phone)`,
      [account.name, account.username, hash, account.role, account.position, account.phone]
    );
  }
}

module.exports = { seed };
