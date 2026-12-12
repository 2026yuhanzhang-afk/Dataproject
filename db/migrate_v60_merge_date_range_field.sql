-- v60: 合并“日期范围选择器”和“日期范围选择器（半天）”
-- 保留半天能力的 date_range_halfday 作为唯一可选类型，旧 date_range 字段统一迁移。
BEGIN;

CREATE TABLE IF NOT EXISTS approval_flows_backup_v60 AS TABLE approval_flows;

UPDATE approval_flows f
SET form_fields = sub.form_fields
FROM (
  SELECT
    a.id,
    jsonb_agg(
      CASE
        WHEN elem->>'type' = 'date_range'
          THEN jsonb_set(elem, '{type}', '"date_range_halfday"'::jsonb, true)
        ELSE elem
      END
      ORDER BY ord
    ) AS form_fields
  FROM approval_flows a,
       jsonb_array_elements(a.form_fields) WITH ORDINALITY AS t(elem, ord)
  GROUP BY a.id
) sub
WHERE f.id = sub.id
  AND f.form_fields @> '[{"type":"date_range"}]'::jsonb;

COMMIT;
