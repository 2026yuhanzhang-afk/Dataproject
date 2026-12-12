import 'dotenv/config';
import postgres from 'postgres';
import { createFrontierScanner } from '../lib/frontier.js';

const sql = postgres(process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa', {
  max: 3,
  onnotice: () => {},
});

try {
  const scanner = createFrontierScanner(sql);
  const result = await scanner.runScan(process.argv[2] || 'manual');
  console.log(JSON.stringify(result, null, 2));
  const counts = await sql`
    SELECT category, count(*)::int AS total
    FROM frontier_items
    GROUP BY category
    ORDER BY category
  `;
  console.log(JSON.stringify(counts, null, 2));
} finally {
  await sql.end();
}
