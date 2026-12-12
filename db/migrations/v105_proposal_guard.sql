-- v105 数据库层兜底：L2/L3 提案处于“已执行/已撤销”状态时必须有确认时间。
-- 应用层已保证，这里再加约束，使“L2+ 未确认即执行 = 0”在数据库层面不可违反。
ALTER TABLE action_proposals DROP CONSTRAINT IF EXISTS action_proposals_l2_confirmed_chk;
ALTER TABLE action_proposals ADD CONSTRAINT action_proposals_l2_confirmed_chk
  CHECK (risk_level NOT IN ('L2','L3') OR status NOT IN ('executed','undone') OR confirmed_at IS NOT NULL);
