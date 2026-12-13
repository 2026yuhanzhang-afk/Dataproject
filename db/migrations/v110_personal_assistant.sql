-- v110：补齐“个人助理”Agent（基线库没有这条种子，个人助理页报“未配置”）。
-- 不绑定具体基模：运行时跟随系统协同引擎（Harness 优先，回落基模）。
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '个人助理', '个人工作助理 · 查询与登记', '跟随协同引擎', '经营查询 / 日程 / 待办', 'qy.workbench, qy.projects, qy.contracts', true, 'active', true,
       '乔天数据治理平台默认个人助理，未单独指定基模时跟随“系统 → 协同引擎”', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '个人助理');
