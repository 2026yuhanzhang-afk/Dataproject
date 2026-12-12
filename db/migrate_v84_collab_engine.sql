-- v84: 协同 Agent 引擎设置（「系统 → 协同引擎」）
-- 三类协同空间（项目 / 基金 / 运营）的 12 个内置 Agent 共用一份引擎设置：
--   auto    默认。Harness 启用且已配 Key 时走 Harness，否则回落「应用」中的基模
--   harness 仅用指定 Harness；不可用直接报错，不再悄悄换引擎
--   model   仅用指定基模（无 CLI 工具能力，查不了 OA 台账）

CREATE TABLE IF NOT EXISTS collab_engine_settings (
    id smallint DEFAULT 1 NOT NULL,
    mode text DEFAULT 'auto'::text NOT NULL,
    harness_id uuid,
    model_id uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text
);

ALTER TABLE collab_engine_settings ADD COLUMN IF NOT EXISTS harness_id uuid;
ALTER TABLE collab_engine_settings ADD COLUMN IF NOT EXISTS model_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'collab_engine_settings_pkey') THEN
    ALTER TABLE collab_engine_settings ADD CONSTRAINT collab_engine_settings_pkey PRIMARY KEY (id);
  END IF;
END $$;

INSERT INTO collab_engine_settings (id, mode) VALUES (1, 'auto')
ON CONFLICT (id) DO NOTHING;
