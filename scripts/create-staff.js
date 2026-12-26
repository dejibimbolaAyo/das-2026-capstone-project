import { closeDatabase, getDatabase } from '../src/db/connection.js';
import { newId } from '../src/domain/ids.js';
import { hashPassword } from '../src/lib/password.js';

async function createStaffAccount() {
  const email = process.env.STAFF_EMAIL?.trim().toLowerCase();
  const password = process.env.STAFF_PASSWORD;

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('STAFF_EMAIL must be a valid email address.');
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('STAFF_PASSWORD must be at least 8 characters.');
  }

  const passwordHash = await hashPassword(password);
  try {
    const database = getDatabase();
    database.prepare(`
      INSERT INTO users (id, email, password_hash, role)
      VALUES (?, ?, ?, 'staff')
    `).run(newId(), email, passwordHash);
    console.log(`Created staff account for ${email}.`);
  } finally {
    closeDatabase();
  }
}

createStaffAccount().catch((error) => {
  console.error(`Staff account creation failed: ${error.message}`);
  process.exitCode = 1;
});
