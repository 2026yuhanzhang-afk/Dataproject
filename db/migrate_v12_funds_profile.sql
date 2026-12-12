-- 基金档案升级：补齐私募基金（有限合伙）档案字段与样例数据

ALTER TABLE funds
  ADD COLUMN IF NOT EXISTS fund_type text NOT NULL DEFAULT '创业投资基金',
  ADD COLUMN IF NOT EXISTS legal_form text NOT NULL DEFAULT '有限合伙',
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'CNY',
  ADD COLUMN IF NOT EXISTS manager_name text,
  ADD COLUMN IF NOT EXISTS manager_reg_no text,
  ADD COLUMN IF NOT EXISTS gp_name text,
  ADD COLUMN IF NOT EXISTS establishment_date date,
  ADD COLUMN IF NOT EXISTS filing_date date,
  ADD COLUMN IF NOT EXISTS filing_code text,
  ADD COLUMN IF NOT EXISTS lifecycle_stage text NOT NULL DEFAULT '募集中',
  ADD COLUMN IF NOT EXISTS registered_address text,
  ADD COLUMN IF NOT EXISTS office_address text,
  ADD COLUMN IF NOT EXISTS committed_size numeric(18, 2),
  ADD COLUMN IF NOT EXISTS paid_in_size numeric(18, 2),
  ADD COLUMN IF NOT EXISTS investment_period_years numeric(4, 1),
  ADD COLUMN IF NOT EXISTS exit_period_years numeric(4, 1),
  ADD COLUMN IF NOT EXISTS management_fee text,
  ADD COLUMN IF NOT EXISTS carried_interest text,
  ADD COLUMN IF NOT EXISTS investment_stage text,
  ADD COLUMN IF NOT EXISTS focus_tracks text,
  ADD COLUMN IF NOT EXISTS investment_region text,
  ADD COLUMN IF NOT EXISTS strategy text,
  ADD COLUMN IF NOT EXISTS portfolio_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS invested_amount numeric(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dpi numeric(8, 4),
  ADD COLUMN IF NOT EXISTS tvpi numeric(8, 4),
  ADD COLUMN IF NOT EXISTS irr numeric(8, 4),
  ADD COLUMN IF NOT EXISTS custodian_name text,
  ADD COLUMN IF NOT EXISTS fundraising_supervisor text,
  ADD COLUMN IF NOT EXISTS fund_lead text,
  ADD COLUMN IF NOT EXISTS contact_person text,
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS investors jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE funds ALTER COLUMN status SET DEFAULT 'active';

-- 两只已有基金：升级为完整有限合伙档案，保留原 id 以兼容周报关联
UPDATE funds SET
  name = '上海投行启航创业投资合伙企业（有限合伙）',
  short_name = '启航一期',
  fund_type = '创业投资基金',
  legal_form = '有限合伙',
  currency = 'CNY',
  manager_name = '上海投行私募基金管理有限公司',
  manager_reg_no = 'P1068001',
  gp_name = '上海投行企业管理合伙企业（有限合伙）',
  establishment_date = '2021-06-18',
  filing_date = '2021-08-02',
  filing_code = 'SQC20210001',
  lifecycle_stage = '投资期',
  registered_address = '上海市浦东新区张江路 88 号 5 幢 301 室',
  office_address = '上海市浦东新区世纪大道 100 号环球金融中心 28F',
  committed_size = 500000000,
  paid_in_size = 420000000,
  investment_period_years = 5,
  exit_period_years = 5,
  management_fee = '2%/年',
  carried_interest = '20%',
  investment_stage = '早期、成长期',
  focus_tracks = '硬科技（半导体、AI、先进制造）',
  investment_region = '长三角、粤港澳',
  strategy = '聚焦硬科技早期及成长期项目，以技术验证、产业资源和后续融资能力为核心判断依据，单项目首投 3000 万至 8000 万元，预留跟投额度。',
  portfolio_count = 8,
  invested_amount = 360000000,
  dpi = 0.18,
  tvpi = 1.35,
  irr = 18.20,
  custodian_name = '招商银行股份有限公司上海分行',
  fundraising_supervisor = '上海浦东发展银行股份有限公司',
  fund_lead = '施展华',
  contact_person = '朱赫婷',
  contact_phone = '021-6888 6601',
  investors = $json$[
    {"name":"上海投行企业管理合伙企业（有限合伙）","type":"GP","committed_amount":10000000,"share":2.0,"paid_in_amount":10000000},
    {"name":"上海投行投资控股有限公司","type":"LP","committed_amount":150000000,"share":30.0,"paid_in_amount":126000000},
    {"name":"上海浦东科技创新投资基金合伙企业（有限合伙）","type":"LP","committed_amount":200000000,"share":40.0,"paid_in_amount":168000000},
    {"name":"长三角硬科技产业投资基金","type":"LP","committed_amount":140000000,"share":28.0,"paid_in_amount":116000000}
  ]$json$::jsonb,
  notes = '已完成首期关闭，进入投资期；重点推进半导体设备与 AI 基础设施项目。',
  updated_at = now()
WHERE name IN ('投行启航一期基金', '上海投行启航创业投资合伙企业（有限合伙）');

UPDATE funds SET
  name = '上海投行硬科技二期创业投资合伙企业（有限合伙）',
  short_name = '硬科技二期',
  fund_type = '创业投资基金',
  legal_form = '有限合伙',
  currency = 'CNY',
  manager_name = '上海投行私募基金管理有限公司',
  manager_reg_no = 'P1068001',
  gp_name = '上海投行企业管理合伙企业（有限合伙）',
  establishment_date = '2023-03-09',
  filing_date = '2023-05-18',
  filing_code = 'SQC20230002',
  lifecycle_stage = '投资期',
  registered_address = '上海市浦东新区临港新片区环湖西二路 888 号',
  office_address = '上海市浦东新区世纪大道 100 号环球金融中心 28F',
  committed_size = 800000000,
  paid_in_size = 640000000,
  investment_period_years = 5,
  exit_period_years = 5,
  management_fee = '2%/年',
  carried_interest = '20%',
  investment_stage = '早期、成长期',
  focus_tracks = '半导体设备、新材料、量子科技',
  investment_region = '长三角、京津冀',
  strategy = '围绕硬科技产业链关键环节进行组合配置，优先选择具备国产替代空间和工程化能力的团队，单项目投资 5000 万至 1.2 亿元。',
  portfolio_count = 6,
  invested_amount = 210000000,
  dpi = 0.05,
  tvpi = 1.12,
  irr = 9.80,
  custodian_name = '中国建设银行股份有限公司上海分行',
  fundraising_supervisor = '上海银行股份有限公司',
  fund_lead = '王晓伟',
  contact_person = '朱赫婷',
  contact_phone = '021-6888 6602',
  investors = $json$[
    {"name":"上海投行企业管理合伙企业（有限合伙）","type":"GP","committed_amount":16000000,"share":2.0,"paid_in_amount":16000000},
    {"name":"上海投行投资控股有限公司","type":"LP","committed_amount":384000000,"share":48.0,"paid_in_amount":307200000},
    {"name":"临港新片区产业发展基金","type":"LP","committed_amount":240000000,"share":30.0,"paid_in_amount":192000000},
    {"name":"硬科技产业协同基金","type":"LP","committed_amount":160000000,"share":20.0,"paid_in_amount":128000000}
  ]$json$::jsonb,
  notes = '二期基金已完成第二次关闭，尚有部分 LP 份额待落地。',
  updated_at = now()
WHERE name IN ('投行硬科技二期基金', '上海投行硬科技二期创业投资合伙企业（有限合伙）');

INSERT INTO funds (
  name, short_name, fund_type, legal_form, currency, manager_name, manager_reg_no, gp_name,
  establishment_date, filing_date, filing_code, lifecycle_stage, registered_address, office_address,
  committed_size, paid_in_size, investment_period_years, exit_period_years, management_fee, carried_interest,
  investment_stage, focus_tracks, investment_region, strategy, portfolio_count, invested_amount, dpi, tvpi, irr,
  custodian_name, fundraising_supervisor, fund_lead, contact_person, contact_phone, investors, notes, status
) VALUES
(
  '深圳投行智能科技股权投资合伙企业（有限合伙）', '智能科技基金', '股权投资基金', '有限合伙', 'CNY',
  '深圳投行私募股权基金管理有限公司', 'P1068002', '深圳投行投资管理合伙企业（有限合伙）',
  '2020-11-12', '2021-01-15', 'SQC20210003', '退出期',
  '深圳市南山区粤海街道科技园科苑路 15 号', '深圳市南山区深圳湾创业投资大厦 32F',
  1200000000, 900000000, 4, 4, '2%/年', '20%',
  '成长期、并购整合', '智能科技、机器人、人工智能', '粤港澳、长三角',
  '重点投资智能科技与机器人产业链成长期项目，关注平台型团队和规模化交付能力；基金已进入退出期，优先推进 IPO 与并购退出。',
  10, 780000000, 0.65, 1.72, 14.50,
  '中国工商银行股份有限公司深圳分行', '招商银行股份有限公司深圳分行', '钟潜凯', '朱赫婷', '0755-8666 8801',
  $json$[
    {"name":"深圳投行投资管理合伙企业（有限合伙）","type":"GP","committed_amount":24000000,"share":2.0,"paid_in_amount":24000000},
    {"name":"深圳投行控股有限公司","type":"LP","committed_amount":576000000,"share":48.0,"paid_in_amount":432000000},
    {"name":"深圳市智能科技产业引导基金","type":"LP","committed_amount":360000000,"share":30.0,"paid_in_amount":270000000},
    {"name":"粤港澳大湾区科创母基金","type":"LP","committed_amount":240000000,"share":20.0,"paid_in_amount":180000000}
  ]$json$::jsonb,
  '已进入退出期，组合中 2 个项目已递交上市申请，1 个项目正在推进并购交易。', 'active'
),
(
  '杭州投行新材料创业投资合伙企业（有限合伙）', '新材料基金', '创业投资基金', '有限合伙', 'CNY',
  '杭州投行创业投资管理有限公司', 'P1068003', '杭州投行企业管理合伙企业（有限合伙）',
  '2024-09-20', '2024-11-08', 'SQC20240004', '募集中',
  '杭州市余杭区仓前街道文一西路 1500 号', '杭州市余杭区未来科技城海创园 18 幢',
  300000000, 210000000, 5, 5, '2%/年', '20%',
  '早期', '新材料、新能源、先进制造', '长三角',
  '聚焦新材料与新能源早期项目，优先布局具备实验室成果转化能力和产业客户验证的团队；当前仍处于募集期，控制首投节奏。',
  2, 80000000, 0.02, 1.06, 6.00,
  '杭州银行股份有限公司科技支行', '浙江网商银行股份有限公司', '朱权炼', '朱赫婷', '0571-8888 6604',
  $json$[
    {"name":"杭州投行企业管理合伙企业（有限合伙）","type":"GP","committed_amount":6000000,"share":2.0,"paid_in_amount":6000000},
    {"name":"杭州投行投资有限公司","type":"LP","committed_amount":174000000,"share":58.0,"paid_in_amount":121800000},
    {"name":"杭州城西科创产业基金","type":"LP","committed_amount":120000000,"share":40.0,"paid_in_amount":82200000}
  ]$json$::jsonb,
  '基金仍在募集中，已完成首关；当前以储备项目和技术尽调为主，暂不进行大额出资。', 'active'
),
(
  '北京投行医疗健康股权投资合伙企业（有限合伙）', '医疗健康基金', '股权投资基金', '有限合伙', 'CNY',
  '北京投行私募基金管理有限公司', 'P1068004', '北京投行企业管理合伙企业（有限合伙）',
  '2022-05-26', '2022-07-12', 'SQC20220005', '投资期',
  '北京市海淀区中关村东路 1 号', '北京市海淀区中关村资本大厦 15F',
  600000000, 480000000, 5, 5, '2%/年', '20%',
  '成长期', '医疗健康、合成生物、医疗器械', '京津冀、长三角',
  '围绕医疗健康与合成生物成长期项目，关注临床进度、注册证获取和商业化能力，单项目投资 3000 万至 8000 万元。',
  5, 300000000, 0.22, 1.28, 12.30,
  '中国银行股份有限公司北京分行', '北京银行股份有限公司', '朱理', '朱赫婷', '010-6666 8805',
  $json$[
    {"name":"北京投行企业管理合伙企业（有限合伙）","type":"GP","committed_amount":12000000,"share":2.0,"paid_in_amount":12000000},
    {"name":"北京投行控股有限公司","type":"LP","committed_amount":288000000,"share":48.0,"paid_in_amount":230400000},
    {"name":"中关村医疗健康产业基金","type":"LP","committed_amount":180000000,"share":30.0,"paid_in_amount":144000000},
    {"name":"京津冀生物医药协同基金","type":"LP","committed_amount":120000000,"share":20.0,"paid_in_amount":96000000}
  ]$json$::jsonb,
  '处于投资期，已投项目覆盖创新药、器械与合成生物三个方向。', 'active'
)
ON CONFLICT (name) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_funds_lifecycle ON funds(lifecycle_stage);
