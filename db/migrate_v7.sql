-- 邮箱模块：账户、邮件、附件、发票、出差行程、待办任务
CREATE TABLE IF NOT EXISTS mail_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  protocol text DEFAULT 'imap',
  in_host text,
  in_port int DEFAULT 993,
  in_ssl boolean DEFAULT true,
  in_user text,
  in_pass text,
  out_host text,
  out_port int DEFAULT 465,
  out_ssl boolean DEFAULT true,
  out_user text,
  out_pass text,
  from_name text,
  auto_sync boolean DEFAULT true,
  sync_interval_min int DEFAULT 15,
  is_demo boolean DEFAULT false,
  status text DEFAULT 'active',
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mail_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  user_id uuid NOT NULL,
  folder text DEFAULT 'INBOX',
  ext_uid text,
  message_id text,
  thread_key text,
  direction text DEFAULT 'in',
  subject text,
  from_name text,
  from_addr text,
  to_addrs text,
  cc_addrs text,
  sent_at timestamptz,
  snippet text,
  body_text text,
  body_html text,
  has_attach boolean DEFAULT false,
  unread boolean DEFAULT true,
  flagged boolean DEFAULT false,
  labels jsonb DEFAULT '[]'::jsonb,
  project_id uuid,
  created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mail_msg_uid_idx ON mail_messages (account_id, folder, ext_uid);
CREATE INDEX IF NOT EXISTS mail_msg_user_idx ON mail_messages (user_id, sent_at DESC);

CREATE TABLE IF NOT EXISTS mail_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL,
  account_id uuid,
  filename text NOT NULL,
  mime text,
  size bigint,
  path text,
  kind text DEFAULT 'other',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mail_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  title text,
  start_date date,
  end_date date,
  cities jsonb DEFAULT '[]'::jsonb,
  purpose text,
  project_id uuid,
  business_trip_id uuid,
  status text DEFAULT 'collecting',
  claim_id uuid,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mail_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  message_id uuid,
  attachment_id uuid,
  trip_id uuid,
  filename text,
  invoice_no text,
  amount numeric(12,2),
  category text,
  merchant text,
  city text,
  invoice_date date,
  source text,
  status text DEFAULT 'pending',
  note text,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mail_inv_trip_idx ON mail_invoices (trip_id);

CREATE TABLE IF NOT EXISTS mail_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL,
  title text NOT NULL,
  detail jsonb DEFAULT '{}'::jsonb,
  status text DEFAULT 'open',
  related_id uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mail_task_uniq ON mail_tasks (type, related_id);
