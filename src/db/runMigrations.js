import pool, { waitForDatabase } from './pool.js';
import { runMigrations } from './migrate.js';

try {
  await waitForDatabase();
  await runMigrations();
  console.log('Migrations complete');
} catch (error) {
  console.error('Migration failed', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
