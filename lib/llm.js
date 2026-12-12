import { decryptToolSecret } from './external-tools.js';

const DEFAULT_TIMEOUT_MS = 90000;

function chatUrl(baseUrl) {
  const root = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!root) throw new Error('基模未配置 Base URL');
  if (/\/chat\/completions$/i.test(root)) return root;
  return `${root}/chat/completions`;
}

function cleanMessage(value, fallback) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 300) : fallback;
}

export function modelApiKey(row) {
  return decryptToolSecret(row && row.api_key_enc);
}

/* MiniMax M 系列（及部分同类模型）把思维链直接拼在 message.content 开头：
     <think>…推理过程…</think>\n\n正式回答
   原样透出会让对话框里出现一整段英文推理。这里统一剥掉——
   只处理 content 里确实带 think 标签的情况，不带就原样返回，不影响其它厂商。 */
export function stripThinking(text) {
  const raw = String(text == null ? '' : text);
  if (!/<think/i.test(raw)) return raw.trim();
  let out = raw.replace(/<think(?:ing)?>[\s\S]*?<\/(?:think|thinking)>/gi, '');
  /* 没有闭合标签说明是被 max_tokens 截断在思考阶段，把开标签之后的都算作思考 */
  out = out.replace(/<think(?:ing)?>[\s\S]*$/i, '');
  return out.trim();
}

export async function chatCompletion({
  baseUrl,
  apiKey,
  model,
  messages,
  temperature = 0.3,
  maxTokens = 4096,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  thinking = null,
  reasoningEffort = '',
} = {}) {
  if (!apiKey) throw new Error('基模未配置 API Key');
  if (!model) throw new Error('基模未配置模型标识');
  if (!Array.isArray(messages) || !messages.length) throw new Error('模型消息不能为空');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(5000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
  const started = Date.now();
  try {
    const response = await fetch(chatUrl(baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: Number(temperature),
        max_tokens: Math.max(1, Number(maxTokens) || 4096),
        stream: false,
        ...(thinking ? { thinking } : {}),
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      }),
      signal: ctrl.signal,
    });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    if (!response.ok) {
      const detail = cleanMessage(json?.error?.message || json?.message || text, `HTTP ${response.status}`);
      const error = new Error(`模型接口 HTTP ${response.status}：${detail}`);
      error.status = 502;
      error.providerStatus = response.status;
      throw error;
    }
    const content = stripThinking(json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? '');
    if (!content) {
      const error = new Error('模型接口没有返回文本内容');
      error.status = 502;
      throw error;
    }
    return {
      content,
      usage: json?.usage || null,
      model: json?.model || model,
      ms: Date.now() - started,
    };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      const timeout = new Error(`模型接口超时（${Math.round(timeoutMs / 1000)} 秒）`);
      timeout.status = 504;
      throw timeout;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
