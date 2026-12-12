import postgres from 'postgres';

const sql = postgres('postgres://postgres@127.0.0.1:5432/postgres', { max: 2, onnotice: () => {} });
const rows = await sql`SELECT 1 FROM pg_database WHERE datname = 'oa'`;
if (!rows.length) {
  await sql`CREATE DATABASE oa`;
  console.log('created oa');
} else {
  console.log('oa exists');
}
await sql.end();
