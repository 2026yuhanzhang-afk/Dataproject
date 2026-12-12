/* 投资决策委员会（投委）名单规范化与资格校验 */

export const COMMITTEE_MIN_SIZE = 3;
export const COMMITTEE_ROLE_LABELS = {
  partner: '合伙人',
  risk_manager: '风控经理',
};
export const COMMITTEE_ELIGIBLE_ROLES = Object.keys(COMMITTEE_ROLE_LABELS);

const committeeError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

export function normalizeFundCommittee(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : [])
    .map((x) => ({
      user_id: String((x && x.user_id) || '').trim(),
      full_name: String((x && (x.full_name || x.name)) || '').trim(),
      role: String((x && x.role) || '').trim() || null,
    }))
    .filter((x) => x.user_id && !seen.has(x.user_id) && seen.add(x.user_id));
}

/**
 * 校验并回填投委名单：
 * - 至少 3 人，且必须为奇数；
 * - 只能来自启用的「合伙人 / 风控经理」账号；
 * - 姓名与角色以账号库为准，不信任前端传值。
 */
export async function validateFundCommittee(sql, value) {
  const cleaned = normalizeFundCommittee(value);
  if (!cleaned.length) throw committeeError('请配置投资决策委员会，至少选择 3 名投委');
  if (cleaned.length < COMMITTEE_MIN_SIZE) {
    throw committeeError(`投资决策委员会至少需要 ${COMMITTEE_MIN_SIZE} 名投委，当前仅 ${cleaned.length} 名`);
  }
  if (cleaned.length % 2 === 0) {
    throw committeeError(`投资决策委员会人数必须为奇数，当前为 ${cleaned.length} 名，请增加或减少 1 名`);
  }

  const ids = cleaned.map((x) => x.user_id);
  const users = await sql`
    SELECT id, full_name, role FROM oa_users
    WHERE id IN ${sql(ids)} AND status = 'active'`;
  const byId = new Map(users.map((u) => [u.id, u]));

  const missing = cleaned.filter((x) => !byId.has(x.user_id));
  if (missing.length) {
    throw committeeError(`以下投委账号不存在或已停用：${missing.map((x) => x.full_name || x.user_id).join('、')}`);
  }
  const ineligible = cleaned
    .map((x) => byId.get(x.user_id))
    .filter((u) => !COMMITTEE_ELIGIBLE_ROLES.includes(u.role));
  if (ineligible.length) {
    throw committeeError(`投委只能是合伙人或风控经理：${ineligible.map((u) => `${u.full_name}（${u.role}）`).join('、')}`);
  }

  return cleaned.map((x) => {
    const u = byId.get(x.user_id);
    return {
      user_id: u.id,
      full_name: u.full_name,
      role: COMMITTEE_ROLE_LABELS[u.role],
      account_role: u.role,
    };
  });
}

export function committeeIssue(committee) {
  const list = Array.isArray(committee) ? committee : [];
  if (list.length < COMMITTEE_MIN_SIZE) return `投委不足 ${COMMITTEE_MIN_SIZE} 人`;
  if (list.length % 2 === 0) return '投委人数需为奇数';
  return null;
}
