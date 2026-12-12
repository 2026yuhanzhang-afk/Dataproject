-- 将项目名称中已明确写出的轮次回填到 projects.round，便于编辑与展示统一
UPDATE projects
SET round = CASE
  WHEN name ~ '天使轮$' THEN '天使轮'
  WHEN name ~ '种子轮$' THEN '种子轮'
  WHEN name ~ '战略轮$' THEN '战略轮'
  WHEN name ~ 'Pre-A\s*轮$' THEN 'Pre-A轮'
  WHEN name ~ 'Pre-B\s*轮$' THEN 'Pre-B轮'
  WHEN name ~ '([A-D]\+)\s*轮$' THEN substring(name from '([A-D]\+)\s*轮$') || '轮'
  WHEN name ~ '([A-D])\s*轮$' THEN substring(name from '([A-D])\s*轮$') || '轮'
  ELSE round
END
WHERE (round IS NULL OR round = '')
  AND name ~ '(天使轮|种子轮|战略轮|Pre-[AB]\s*轮|[A-D]\+?\s*轮)$';
