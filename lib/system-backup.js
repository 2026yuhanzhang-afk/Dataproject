import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { promisify } from 'node:util';
import { spawn, execFile } from 'node:child_process';

const execFileAsync = promisify(execFile);
const PACKAGE_VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).version || '1.0.0'; }
  catch { return '1.0.0'; }
})();

function dirSize(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function readManifest(dir) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    if (!manifest || !manifest.id) return null;
    manifest.size_bytes = Number(manifest.size_bytes || dirSize(dir));
    return manifest;
  } catch { return null; }
}

function safeBackupId(id) {
  const value = String(id || '').trim();
  return /^backup_[0-9A-Za-z_-]+$/.test(value) ? value : '';
}

export default function registerSystemBackup(app, { sql, auth, wrap, appRoot, dataDir, uploadDir, dbUrl, manageScheduler = true }) {
  const backupRoot = path.join(appRoot, 'backups');
  fs.mkdirSync(backupRoot, { recursive: true });
  fs.mkdirSync(path.join(appRoot, 'logs'), { recursive: true });
  const isWin = process.platform === 'win32';
  const restoreScript = path.join(appRoot, 'scripts', isWin ? 'restore-backup.ps1' : 'restore-backup.sh');
  // pg_dump / pg_restore 解析顺序：PGBIN 环境变量 → 便携版 .toolchain → 系统常见路径 → PATH
  const resolvePgBin = (name) => {
    const file = isWin ? `${name}.exe` : name;
    const candidates = [];
    if (process.env.PGBIN) candidates.push(path.join(process.env.PGBIN, file));
    candidates.push(path.join(appRoot, '.toolchain', 'pg', 'pgsql', 'bin', file));
    candidates.push(`/usr/lib/postgresql/16/bin/${name}`, `/usr/bin/${name}`, `/usr/local/bin/${name}`);
    return candidates.find((p) => fs.existsSync(p)) || file;
  };
  const pgDump = resolvePgBin('pg_dump');
  const pgRestore = resolvePgBin('pg_restore');
  const tarExe = isWin
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
  let creating = false;

  const superOnly = wrap(async (req, res, next) => {
    if (!req.user || req.user.role !== 'super_admin') return res.status(403).json({ error: '仅超级管理员可执行此操作' });
    next();
  });

  const verifyAdmin = async (username, password) => {
    if (!username || !password) return '请输入管理员账号和密码';
    const rows = await sql`SELECT username, password_hash, role, status FROM oa_users WHERE username = ${String(username)} LIMIT 1`;
    if (!rows.length || rows[0].role !== 'super_admin') return '管理员账号或密码错误';
    if (rows[0].status !== 'active') return '管理员账号已停用';
    if (!(await bcrypt.compare(String(password), rows[0].password_hash))) return '管理员账号或密码错误';
    return '';
  };

  const listBackups = () => {
    const dirs = fs.existsSync(backupRoot)
      ? fs.readdirSync(backupRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(backupRoot, d.name))
      : [];
    return dirs.map(readManifest).filter(Boolean).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  };

  const getConfig = async () => {
    const rows = await sql`SELECT cycle_days, max_packages, updated_at FROM system_backup_settings WHERE id = 1`;
    return rows[0] || { cycle_days: 7, max_packages: 3, updated_at: null };
  };

  const prune = async () => {
    const config = await getConfig();
    const keep = Math.max(1, Math.min(365, Number(config.max_packages) || 3));
    const backups = listBackups();
    for (const item of backups.slice(keep)) {
      const dir = path.join(backupRoot, item.id);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { console.error('backup prune', e.message); }
    }
  };

  const createBackup = async (trigger = 'manual') => {
    if (creating) throw new Error('已有备份任务正在执行，请稍后再试');
    creating = true;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').replace(/\..*$/, '');
    const id = `backup_${stamp}_${crypto.randomBytes(3).toString('hex')}`;
    const dir = path.join(backupRoot, id);
    fs.mkdirSync(dir, { recursive: true });
    try {
      const dumpPath = path.join(dir, 'db.dump');
      const filesPath = path.join(dir, 'files.tar.gz');
      const env = { ...process.env, PGPASSWORD: process.env.PGPASSWORD || 'postgres' };
      await execFileAsync(pgDump, [
        '--format=custom', '--no-owner', '--no-privileges',
        `--dbname=${dbUrl}`, `--file=${dumpPath}`,
      ], { env, timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });

      await execFileAsync(tarExe, [
        '-czf', filesPath, '-C', appRoot,
        path.basename(uploadDir), path.basename(dataDir), 'logs',
      ], { timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });

      let tableCount = 0;
      try {
        const rows = await sql`SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema = 'public'`;
        tableCount = Number(rows[0]?.c || 0);
      } catch { tableCount = 0; }
      const manifest = {
        id,
        created_at: new Date().toISOString(),
        trigger: trigger === 'auto' ? 'auto' : 'manual',
        system_version: PACKAGE_VERSION,
        size_bytes: dirSize(dir),
        table_count: tableCount,
        contents: ['数据库全部表', '上传附件与文档', '知识库文件', 'Skill / Agent / MCP / API / 工具箱配置', '操作日志', '系统日志'],
      };
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
      await prune();
      return manifest;
    } catch (e) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      throw e;
    } finally {
      creating = false;
    }
  };

  app.get('/api/system/backups', auth, superOnly, wrap(async (req, res) => {
    const config = await getConfig();
    res.json({ data: listBackups(), config });
  }));

  app.patch('/api/system/backups/config', auth, superOnly, wrap(async (req, res) => {
    const cycle = Math.max(1, Math.min(365, Number(req.body?.cycle_days) || 7));
    const maxPackages = Math.max(1, Math.min(365, Number(req.body?.max_packages) || 3));
    const rows = await sql`UPDATE system_backup_settings
      SET cycle_days = ${cycle}, max_packages = ${maxPackages}, updated_at = now()
      WHERE id = 1 RETURNING cycle_days, max_packages, updated_at`;
    await prune();
    res.json({ data: rows[0] });
  }));

  app.post('/api/system/backups', auth, superOnly, wrap(async (req, res) => {
    const manifest = await createBackup('manual');
    res.status(201).json({ data: manifest });
  }));

  app.delete('/api/system/backups/:id', auth, superOnly, wrap(async (req, res) => {
    const id = safeBackupId(req.params.id);
    if (!id) return res.status(400).json({ error: '备份包标识无效' });
    const authError = await verifyAdmin(req.body?.username, req.body?.password);
    if (authError) return res.status(401).json({ error: authError });
    const dir = path.join(backupRoot, id);
    if (!fs.existsSync(dir)) return res.status(404).json({ error: '备份包不存在' });
    fs.rmSync(dir, { recursive: true, force: true });
    res.json({ ok: true });
  }));

  app.post('/api/system/backups/:id/rollback', auth, superOnly, wrap(async (req, res) => {
    const id = safeBackupId(req.params.id);
    if (!id) return res.status(400).json({ error: '备份包标识无效' });
    const authError = await verifyAdmin(req.body?.username, req.body?.password);
    if (authError) return res.status(401).json({ error: authError });
    const dir = path.join(backupRoot, id);
    if (!fs.existsSync(path.join(dir, 'db.dump'))) return res.status(404).json({ error: '备份包不完整，无法回滚' });
    if (!fs.existsSync(restoreScript)) return res.status(500).json({ error: '回滚脚本不存在' });

    const logDir = path.join(appRoot, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, `restore-${id}.log`);
    const ps = isWin
      ? spawn('powershell.exe', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', restoreScript,
        '-BackupPath', dir, '-AppRoot', appRoot, '-ServerPid', String(process.pid),
        '-PgRestore', pgRestore, '-DbUrl', dbUrl, '-LogFile', logFile,
      ], { detached: true, stdio: 'ignore', windowsHide: true })
      : spawn('sh', [
        restoreScript,
        '--backup-path', dir, '--app-root', appRoot, '--server-pid', String(process.pid),
        '--pg-restore', pgRestore, '--db-url', dbUrl, '--log-file', logFile,
      ], { detached: true, stdio: 'ignore' });
    ps.unref();
    res.json({ ok: true, restarting: true, backup_id: id, log_file: logFile });
  }));

  const autoTick = async () => {
    if (creating) return;
    try {
      const config = await getConfig();
      const backups = listBackups();
      const auto = backups.find((b) => b.trigger === 'auto');
      const cycleMs = Math.max(1, Number(config.cycle_days) || 7) * 24 * 60 * 60 * 1000;
      if (!auto || Date.now() - new Date(auto.created_at).getTime() >= cycleMs) {
        await createBackup('auto');
        console.log('自动备份完成');
      }
    } catch (e) { console.error('自动备份失败', e.message); }
  };

  // 首次启动 10 分钟后检查；之后每小时检查一次
  if (manageScheduler) {
    setTimeout(autoTick, 10 * 60 * 1000).unref?.();
    setInterval(autoTick, 60 * 60 * 1000).unref?.();
  }

  return { createBackup, listBackups, getConfig };
}
