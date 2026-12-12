-- 基模接口保存可解密的 API Key，页面只展示掩码。
ALTER TABLE ai_models ADD COLUMN IF NOT EXISTS api_key_enc text;
