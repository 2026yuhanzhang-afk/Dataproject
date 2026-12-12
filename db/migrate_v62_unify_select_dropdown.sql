-- v62: 表单控件统一为“下拉框”（单选），移除历史“单选下拉框 / 多选下拉框”两类
-- 旧 multiselect 字段全部收敛为 select，数组默认值取第一个元素

UPDATE approval_flows
SET form_fields = (
  SELECT jsonb_agg(
    CASE
      WHEN elem->>'type' = 'multiselect' THEN
        elem || jsonb_build_object(
          'type', 'select',
          'default_value',
          CASE
            WHEN jsonb_typeof(elem->'default_value') = 'array'
              THEN COALESCE(elem->'default_value'->>0, '')
            ELSE COALESCE(elem->>'default_value', '')
          END
        )
      ELSE elem
    END
    ORDER BY ord
  )
  FROM jsonb_array_elements(form_fields) WITH ORDINALITY AS t(elem, ord)
)
WHERE jsonb_typeof(form_fields) = 'array'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(form_fields) AS e
    WHERE e->>'type' = 'multiselect'
  );

UPDATE seal_requests
SET form_fields = (
  SELECT jsonb_agg(
    CASE
      WHEN elem->>'type' = 'multiselect' THEN
        elem || jsonb_build_object(
          'type', 'select',
          'default_value',
          CASE
            WHEN jsonb_typeof(elem->'default_value') = 'array'
              THEN COALESCE(elem->'default_value'->>0, '')
            ELSE COALESCE(elem->>'default_value', '')
          END
        )
      ELSE elem
    END
    ORDER BY ord
  )
  FROM jsonb_array_elements(form_fields) WITH ORDINALITY AS t(elem, ord)
)
WHERE jsonb_typeof(form_fields) = 'array'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(form_fields) AS e
    WHERE e->>'type' = 'multiselect'
  );
