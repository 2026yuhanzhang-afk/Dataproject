-- v104 知识卡（K2）：Agent/人起草 → 专家评审采纳 → 进入检索范围

CREATE TABLE IF NOT EXISTS knowledge_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigserial UNIQUE,
  title text NOT NULL,
  question text DEFAULT '' NOT NULL,
  practice text NOT NULL,
  applicable text DEFAULT '' NOT NULL,
  counter_example text DEFAULT '' NOT NULL,
  industry text DEFAULT '' NOT NULL,
  tags jsonb DEFAULT '[]'::jsonb NOT NULL,
  sources jsonb DEFAULT '[]'::jsonb NOT NULL,
  status text DEFAULT 'draft' NOT NULL CHECK (status IN ('draft','review','adopted','rejected','archived')),
  origin text DEFAULT 'manual' NOT NULL,
  drafted_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  drafted_by_agent text DEFAULT '' NOT NULL,
  expert_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  reviewed_at timestamp with time zone,
  review_note text DEFAULT '' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS knowledge_cards_status_idx ON knowledge_cards(status, updated_at DESC);
COMMENT ON COLUMN knowledge_cards.sources IS '出处：[{"type":"kb_document","id":"…","title":"…","page":"12"}]，采纳时至少一条';
COMMENT ON COLUMN knowledge_cards.origin IS 'manual / doc_extract / chat_capture / interview';
