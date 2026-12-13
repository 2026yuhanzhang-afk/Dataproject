// 白名单执行器：只有这里登记的执行器能写业务表。
// 每个执行器在调用方事务 tx 内运行：
//   check(tx, values)            → 业务校验（引用记录存在等），抛错即拒绝
//   snapshot(tx, values)         → 执行前快照（用于撤销）
//   apply(tx, values, ctx)       → 执行写入，返回 result
//   undo(tx, snapshot, result)   → 撤销（仅 L1 使用；未实现则不可撤销）

function fail(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

async function mustExist(tx, table, id, label) {
  const rows = await tx.unsafe(`SELECT id FROM ${table} WHERE id = $1`, [id]);
  if (!rows.length) throw fail(`${label}不存在`);
}

export const EXECUTORS = {
  'receipt.create': {
    async check(tx, v) {
      const [c] = await tx`SELECT id, amount, status, paid_imported FROM contracts WHERE id = ${v.contract_id}`;
      if (!c) throw fail('合同不存在');
      if (c.status === '已作废') throw fail('合同已作废，不能登记回款');
      const [{ paid }] = await tx`SELECT (COALESCE(SUM(amount),0) + ${c.paid_imported || 0})::numeric AS paid FROM receipts WHERE contract_id = ${v.contract_id}`;
      if (Number(paid) + Number(v.amount) > Number(c.amount) + 0.001) {
        throw fail(`累计回款将超过合同金额（合同 ${Number(c.amount).toFixed(2)}，已回 ${Number(paid).toFixed(2)}）`);
      }
    },
    async snapshot() { return null; },
    async apply(tx, v, ctx) {
      const [r] = await tx`INSERT INTO receipts (contract_id, installment, amount, received_date, payer, note, proposal_id)
        VALUES (${v.contract_id}, ${v.installment}, ${v.amount}, ${v.received_date}, ${v.payer || ''}, ${v.note || ''}, ${ctx.proposalId})
        RETURNING id`;
      return { table: 'receipts', id: r.id };
    },
    async undo(tx, snap, result) {
      await tx`DELETE FROM receipts WHERE id = ${result.id}`;
    },
  },

  'contract.create': {
    async check(tx, v) {
      await mustExist(tx, 'companies', v.company_id, '客户');
      if (v.project_id) await mustExist(tx, 'projects', v.project_id, '项目');
      const [dup] = await tx`SELECT id FROM contracts WHERE contract_no = ${v.contract_no}`;
      if (dup) throw fail('合同编号已存在', 409);
      if (v.payment_plan != null && !Array.isArray(v.payment_plan)) throw fail('付款期次须为数组');
    },
    async snapshot() { return null; },
    async apply(tx, v, ctx) {
      const [r] = await tx`INSERT INTO contracts (contract_no, title, company_id, project_id, amount, signed_date, payment_plan, note, owner_id, proposal_id)
        VALUES (${v.contract_no}, ${v.title}, ${v.company_id}, ${v.project_id}, ${v.amount}, ${v.signed_date},
                ${tx.json(v.payment_plan || [])}, ${v.note || ''}, ${ctx.actorId}, ${ctx.proposalId})
        RETURNING id`;
      return { table: 'contracts', id: r.id };
    },
  },

  'project.stage': {
    async check(tx, v) {
      await mustExist(tx, 'projects', v.project_id, '项目');
    },
    async snapshot(tx, v) {
      const [p] = await tx`SELECT stage, progress, stage_timeline FROM projects WHERE id = ${v.project_id}`;
      return { project_id: v.project_id, stage: p.stage, progress: p.progress, stage_timeline: p.stage_timeline };
    },
    async apply(tx, v, ctx) {
      const today = new Date().toISOString().slice(0, 10);
      const [p] = await tx`UPDATE projects SET
          stage = ${v.stage},
          progress = COALESCE(${v.progress}, progress),
          stage_timeline = COALESCE(stage_timeline, '{}'::jsonb) || jsonb_build_object(${v.stage}::text, ${today}::text),
          updated_at = now(), last_active_at = now()
        WHERE id = ${v.project_id} RETURNING id, stage`;
      return { table: 'projects', id: p.id, stage: p.stage, by: ctx.actorName };
    },
    async undo(tx, snap) {
      await tx`UPDATE projects SET stage = ${snap.stage}, progress = ${snap.progress},
          stage_timeline = ${tx.json(snap.stage_timeline || {})}, updated_at = now()
        WHERE id = ${snap.project_id}`;
    },
  },

  // 项目登记：客户按全称/简称匹配，没有则新建；填了合同信息的一并登记合同（项目随之进入进行中）
  'project.create': {
    async check(tx, v) {
      const [dup] = await tx`SELECT id FROM projects WHERE biz_line = 'dg' AND name = ${v.name}`;
      if (dup) throw fail('已有同名项目，请换一个名称或到项目里修改', 409);
      const hasContract = v.contract_no || v.contract_amount != null || v.signed_date;
      if (hasContract) {
        if (!v.contract_no || v.contract_amount == null || !v.signed_date) throw fail('登记合同需要同时填写合同编号、合同金额和签订日期');
        const [c] = await tx`SELECT id FROM contracts WHERE contract_no = ${v.contract_no}`;
        if (c) throw fail('合同编号已存在', 409);
      }
      if (v.planned_start && v.planned_end && v.planned_end < v.planned_start) throw fail('计划结束不能早于计划开始');
    },
    async snapshot() { return null; },
    async apply(tx, v, ctx) {
      const cname = String(v.company_name).trim();
      let [co] = await tx`SELECT id FROM companies WHERE full_name = ${cname} OR short_name = ${cname} ORDER BY (full_name = ${cname}) DESC LIMIT 1`;
      let newCompany = false;
      if (!co) { [co] = await tx`INSERT INTO companies (full_name) VALUES (${cname}) RETURNING id`; newCompany = true; }
      const today = new Date().toISOString().slice(0, 10);
      const [p] = await tx`INSERT INTO projects
          (company_id, name, stage, biz_line, pm_name, members, region, planned_start, planned_end, plan_man_days, note,
           pipeline, stage_timeline, entry_at, last_active_at)
        VALUES (${co.id}, ${v.name}, ${v.stage}, 'dg', ${v.pm_name}, ${v.members || ''}, ${v.region || ''},
                ${v.planned_start}, ${v.planned_end}, ${v.plan_man_days}, ${v.note || ''},
                'pre', jsonb_build_object(${v.stage}::text, ${today}::text), ${today}, now())
        RETURNING id`;
      let contractId = null;
      if (v.contract_no) {
        const [c] = await tx`INSERT INTO contracts (contract_no, title, company_id, project_id, amount, signed_date, ledger_years, owner_id, proposal_id)
          VALUES (${v.contract_no}, ${v.name + '合同'}, ${co.id}, ${p.id}, ${v.contract_amount}, ${v.signed_date},
                  ARRAY[EXTRACT(year FROM ${v.signed_date}::date)::int], ${ctx.actorId}, ${ctx.proposalId})
          RETURNING id`;
        contractId = c.id;
      }
      return { table: 'projects', id: p.id, contract_id: contractId, company_id: co.id, new_company: newCompany };
    },
  },
};

export function getExecutor(name) {
  const ex = EXECUTORS[name];
  if (!ex) throw fail(`执行器未登记：${name}`, 500);
  return ex;
}
