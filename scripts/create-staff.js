
import { DATABASE_PATH } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { hashPassword } from '../src/lib/password.js';
import { newId } from '../src/domain/ids.js';

const name = process.env.STAFF_NAME?.trim();
const email = process.env.STAFF_EMAIL?.trim().toLowerCase();
const password = process.env.STAFF_PASSWORD;

if (!name || !email || !password) {
  console.error(
    'Set STAFF_NAME, STAFF_EMAIL and STAFF_PASSWORD before running.',
  );
  process.exit(1);
}

if (password.length < 12) {
  console.error('The staff password must be at least 12 characters.');
  process.exit(1);
}

const db = openDatabase(DATABASE_PATH);
const repository = createSqliteRepository({ db });

try {
  const existing = await repository.findUserByEmail(email);

  if (existing) {
    console.error('An account with that email already exists. No changes made.');
    process.exitCode = 1;
  } else {
    const passwordHash = await hashPassword(password);

    const user = await repository.insertUser({
      id: newId(),
      name,
      email,
      role: 'staff',
      passwordHash,
    });

    console.log(`Staff account created: ${user.email}`);
    console.log(`Assigned role: ${user.role}`);
  }
} finally {
  repository.close();
}
