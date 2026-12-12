/**
 * 任务脚本公共助手（供 data/task-scripts/*.mjs 以子进程方式 import）。
 *
 * 设计缘由：任务脚本运行在独立 node 子进程里，拿不到应用内的 sql / actions 上下文。
 * 需要「真正干活」的动作（备份、考勤汇总、假期额度）统一走内部回环接口
 * POST /api/internal/task-action，由调度器注入的 TASK_ACTION_URL + TASK_ACTION_SECRET 鉴权。
 * 这样脚本里既不用连数据库、也不用写任何凭证。
 */
export async function runAction(action, payload = {}) {
  const url = process.env.TASK_ACTION_URL;
  const secret = process.env.TASK_ACTION_SECRET;
  if (!url || !secret) {
    throw new Error('缺少 TASK_ACTION_URL / TASK_ACTION_SECRET —— 该脚本只能由「任务设置」的调度器拉起');
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-task-secret': secret },
    body: JSON.stringify({ action, ...payload }),
  });
  const text = await res.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`动作 ${action} 返回非 JSON（HTTP ${res.status}）：${text.slice(0, 300)}`);
  }
  if (!res.ok || body.error) {
    throw new Error(`动作 ${action} 失败（HTTP ${res.status}）：${body.error || text.slice(0, 300)}`);
  }
  return body.data ?? null;
}

/** 统一日志：调度器会把 stdout/stderr 一起记进「任务运行日志」 */
export function log(...args) {
  console.log(...args);
}

/** 标记失败但不直接抛栈：退出码置 1，调度器按「脚本退出码 1」记录并展示 */
export function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

export default { runAction, log, fail };
