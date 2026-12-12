// 测试库：每次运行重建 qy_test 库（schema-clean.sql + 全部迁移），测试之间不共享业务数据假设。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { migrateUp } from '../lib/qy/migrator.js';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
export const dbUrl = (name) => ADMIN_URL.replace(/\/[^/]*$/, `/${name}`);

export async function freshDatabase(name = 'qy_test') {
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  await admin.end();
  const sql = postgres(dbUrl(name), { max: 4, onnotice: () => {} });
  await sql.unsafe(fs.readFileSync(path.join(root, 'db', 'schema-clean.sql'), 'utf8'));
  await migrateUp(sql, path.join(root, 'db', 'migrations'));
  return sql;
}

export async function makeUser(sql, username, role, fullName = username) {
  const [u] = await sql`INSERT INTO oa_users (username, password_hash, full_name, role)
    VALUES (${username}, '$2a$10$abcdefghijklmnopqrstuuJ8J6gk8gk8gk8gk8gk8gk8gk8gk8gk8g', ${fullName}, ${role})
    RETURNING id, username, full_name, role`;
  return u;
}

export async function seedBasics(sql) {
  const [co] = await sql`INSERT INTO companies (full_name, short_name) VALUES ('华东能源集团有限公司', '华东能源') RETURNING id`;
  const [co2] = await sql`INSERT INTO companies (full_name, short_name) VALUES ('西南制造股份有限公司', '西南制造') RETURNING id`;
  const [p] = await sql`INSERT INTO projects (company_id, name, stage, biz_line) VALUES (${co.id}, '华东能源数据治理一期', '进行中', 'dg') RETURNING id`;
  const [c] = await sql`INSERT INTO contracts (contract_no, title, company_id, project_id, amount, signed_date)
    VALUES ('QY-2026-001', '华东能源数据治理一期合同', ${co.id}, ${p.id}, 1000000, '2026-10-01') RETURNING id`;
  return { companyId: co.id, company2Id: co2.id, projectId: p.id, contractId: c.id };
}
