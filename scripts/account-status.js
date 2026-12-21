import { DATABASE_PATH } from '../src/config.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const email = process.argv[2]?.trim().toLowerCase();
const action = process.argv[3]?.trim().toLowerCase();

const repository = createSqliteRepository({ path: DATABASE_PATH });

try {
  if (email === 'list' && !action) {
    const users = await repository.listManagedUsers();

    if (users.length === 0) {
      console.log('No organizer or staff accounts were found.');
    } else {
      console.log('Organizer and staff accounts:');
      for (const user of users) {
        console.log(
          `${user.email} | ${user.role} | ${user.isActive ? 'active' : 'inactive'}`,
        );
      }
    }
  } else if (!email || !['activate', 'deactivate'].includes(action)) {
    console.error('Usage:');
    console.error('  npm run account:status -- list');
    console.error('  npm run account:status -- <email> <activate|deactivate>');
    process.exitCode = 1;
  } else {
    const user = await repository.findUserByEmail(email);

    if (!user) {
      console.error('No account was found with that email address.');
      process.exitCode = 1;
    } else if (!['organizer', 'staff'].includes(user.role)) {
      console.error('This command only manages organizer and staff accounts.');
      process.exitCode = 1;
    } else {
      const updatedUser = await repository.setUserActive(
        user.id,
        action === 'activate',
      );

      if (!updatedUser) {
        console.error('Account status was not changed.');
        process.exitCode = 1;
      } else {
        console.log(`Account: ${updatedUser.email}`);
        console.log(`Role: ${updatedUser.role}`);
        console.log(`Status: ${updatedUser.isActive ? 'active' : 'inactive'}`);
      }
    }
  }
} catch (error) {
  console.error('Account status operation failed:', error?.message ?? 'Unknown error');
  process.exitCode = 1;
} finally {
  repository.close();
}
