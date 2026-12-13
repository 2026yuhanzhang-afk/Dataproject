-- v111：按架构表重定义 Agent 层（ADR-23）：交付域 6 个 + 售前顾问、经营助理、知识管家 + 系统管理员，共用 runAgentTurn()。
-- 投资类 Agent 停用（不删除，保留历史引用）。项目群里的旧 Agent 在打开项目时由 lib/collab.js 自动换成新组合。
UPDATE ai_agents SET status = 'inactive', note = COALESCE(note, '') || '（乔天 v111 停用：投资类 Agent）'
 WHERE status = 'active' AND (name IN ('投研助手', '投研分析 Agent', '财务尽调 Agent', '法务合规 Agent', '前沿追踪Agent', '科学家画像Agent') OR name LIKE '%投研%' OR name LIKE '%尽调%');

INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '诊断专家', '数据现状诊断', '跟随协同引擎', '客户数据资产盘点、系统与数据流现状、数据质量问题归因、DCMM 等成熟度评估、诊断报告结构', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '交付域 · DG 现状诊断：梳理客户数据现状、问题清单与成熟度评估，形成诊断结论', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '诊断专家');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '蓝图架构师', '治理蓝图与架构设计', '跟随协同引擎', '治理组织与制度、数据标准与主数据模型、指标体系、数据架构与平台选型、实施路线图与分期', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '交付域 · DG 蓝图设计：设计数据治理蓝图：组织制度、标准体系、主数据与指标、平台架构', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '蓝图架构师');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '实施顾问', '实施计划与交付推进', '跟随协同引擎', '实施计划与 WBS、里程碑与人天消耗、需求变更、上线切换、客户确认与验收材料', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '交付域 · DG 实施落地：拆解实施计划、跟踪里程碑与人天，推进上线与客户确认', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '实施顾问');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '质量稽核', '交付质量与数据质量稽核', '跟随协同引擎', '交付物完整性与规范性、数据质量规则与抽检、验收口径核对、问题分级与证据留存', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '交付域 · DG 质量稽核：按标准与验收口径稽核交付物和数据质量，给出问题与证据', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '质量稽核');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '整改督办', '问题整改与闭环跟踪', '跟随协同引擎', '整改清单、责任人与期限、逾期催办、整改验证与关闭、经验沉淀为铁律', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '交付域 · DG 整改闭环：把稽核与客户反馈的问题转成整改项，跟踪责任人、期限与关闭', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '整改督办');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '通用助手', '项目通用问答', '跟随协同引擎', '会议纪要、周报、待办整理、项目基本信息问答、把问题转给合适的专业 Agent', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '交付域 · 全阶段：回答项目里的一般问题，整理纪要、周报与待办', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '通用助手');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '售前顾问', '线索、商机、方案与报价', '跟随协同引擎', '客户需求与痛点、商机判断、方案框架、人天与报价估算（参考历史同类项目）、投标材料清单', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '售前域 · 线索 → 投标：判断商机、起草方案框架、估算人天与报价、准备投标材料', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '售前顾问');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '经营助理', '合同、开票、回款、成本与工时', '跟随协同引擎', '合同额、已回款与可回款、毛利与费用、人天与人效、项目阶段；登记类操作走对话登记生成确认卡片', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '经营域 · 合同 → 回款：查询经营数据，登记合同、回款与项目变更（生成确认卡片）', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '经营助理');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '知识管家', '文档检索、知识卡与方法论', '跟随协同引擎', '项目与知识库文档检索、要点提炼、知识卡与专家方法论（Skill）、项目级铁律与口径记忆', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '知识域 · 文档 → 知识卡 → 方法论：从知识库推荐资料、提炼知识卡、沉淀项目铁律与口径', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '知识管家');
INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT '系统管理员', '系统问题与改进提案', '跟随协同引擎', '系统问题收集、改进提案、发布审批', 'qy:workbench, qy:projects, qy:contracts, qy:metrics（只读）；写操作走确认卡片', true, 'active', true, '平台 · L3 提案链路：收集系统问题、提出改进提案并走发布流程（L3）', ''
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '系统管理员');
UPDATE ai_agents SET status = 'active', is_system = true WHERE name IN ('诊断专家', '蓝图架构师', '实施顾问', '质量稽核', '整改督办', '通用助手', '售前顾问', '经营助理', '知识管家', '系统管理员');

-- 历史消息与资源里的旧名字改成“知识管家”（只改显示名，内容不动语义）
UPDATE project_collab_messages SET sender_name = '知识管家', sender_role = '文档检索、知识卡与方法论',
       content = replace(replace(content, '知识库管理 Agent', '知识管家'), '公共知识库', '知识库')
 WHERE agent_key = 'kb' AND sender_name = '知识库管理 Agent';
UPDATE project_resources SET uploaded_by_name = '知识管家' WHERE uploaded_by_name = '知识库管理 Agent';
