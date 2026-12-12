-- v82 Harness API Key 凭证
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS api_key_enc text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS api_key_mask text;

UPDATE ai_harness_connections
SET auth_type = 'api-key'
WHERE api_key_enc IS NOT NULL AND (auth_type IS NULL OR auth_type = 'none');
