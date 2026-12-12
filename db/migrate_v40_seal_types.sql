-- 用印类型基础数据
INSERT INTO seal_types (name, category, status)
SELECT '公章', 'company', 'active' WHERE NOT EXISTS (SELECT 1 FROM seal_types WHERE name = '公章');
INSERT INTO seal_types (name, category, status)
SELECT '合同专用章', 'contract', 'active' WHERE NOT EXISTS (SELECT 1 FROM seal_types WHERE name = '合同专用章');
INSERT INTO seal_types (name, category, status)
SELECT '法人章', 'legal', 'active' WHERE NOT EXISTS (SELECT 1 FROM seal_types WHERE name = '法人章');
INSERT INTO seal_types (name, category, status)
SELECT '财务专用章', 'finance', 'active' WHERE NOT EXISTS (SELECT 1 FROM seal_types WHERE name = '财务专用章');
INSERT INTO seal_types (name, category, status)
SELECT '人事专用章', 'hr', 'active' WHERE NOT EXISTS (SELECT 1 FROM seal_types WHERE name = '人事专用章');
