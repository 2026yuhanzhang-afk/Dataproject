-- operation_logs 增加 runtime 字段
-- 背景：DSH 的验收条件是「操作日志里能看到 runtime=dsh」，但该表原本 12 列、无此字段，
--       导致验收条件物理上做不到（见《未完成项盘点与推进计划》§2.2）。
-- 取值约定：
--   dsh   = 该轮由 DeepSeek Harness 执行（Agent 绑定了 harness_id）
--   model = 该轮由基模 chatCompletion 执行
--   NULL  = HTTP 中间件写的那条（普通业务请求，没有执行器概念）
-- 存量 373 行留空即可，不刷历史。
ALTER TABLE operation_logs ADD COLUMN IF NOT EXISTS runtime text;

COMMENT ON COLUMN operation_logs.runtime IS 'AI 执行器：dsh / model；普通业务请求为 NULL';
