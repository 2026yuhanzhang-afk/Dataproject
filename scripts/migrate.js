import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const sql = postgres(process.env.DATABASE_URL, { max: 3, onnotice: () => {} });

const ddl = fs.readFileSync(path.join(root, 'db', 'migrate_v2.sql'), 'utf8');
await sql.unsafe(ddl);
console.log('migrate v2 applied');
await sql.end();
