ALTER TABLE investor_cashflows ADD COLUMN IF NOT EXISTS distribution_type text;
UPDATE investor_cashflows SET distribution_type = '本金返还' WHERE flow_type = 'distribution' AND distribution_type IS NULL;
