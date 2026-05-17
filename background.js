/**
 * background.js - API calls to local LLM
 * Handles models that output "Thinking Process:" reasoning blocks
 */

const STORAGE_KEY = 'llmTranslatorConfig';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'getConfig':
      getConfig().then(cfg => sendResponse({ config: cfg })); return true;
    case 'translateBatch':
      translateBatch(message.texts).then(r => sendResponse({ success: true, results: r }))
        .catch(e => sendResponse({ success: false, error: e.message }));
      return true;
  }
});

async function getConfig() {
  const r = await chrome.storage.local.get(STORAGE_KEY);
  const c = r[STORAGE_KEY] || {};
  return {
    apiEndpoint: c.apiEndpoint || 'http://192.168.3.200:8000',
    apiKey: c.apiKey || '',
    apiFormat: c.apiFormat || 'openai',
    model: c.model || 'Huihui-Qwen3.5-35B-A3B-abliterated-mxfp4',
    targetLanguage: c.targetLanguage || '中文',
    sourceLanguage: c.sourceLanguage || 'English',
    timeout: c.timeout || 180000
  };
}

async function translateBatch(texts) {
  if (!texts || texts.length === 0) return [];
  const cfg = await getConfig();

  if (texts.length === 1) {
    const msg = `Translate to ${cfg.targetLanguage}, return ONLY the translation:\n\n${texts[0]}`;
    const raw = await apiCall(cfg, msg);
    return [extractTranslation(raw)];
  }

  const lines = texts.map((t, i) => `${i + 1}. ${t}`);
  const msg = `Translate each line to ${cfg.targetLanguage}. Return EXACTLY N lines numbered 1 to ${texts.length}:\n\n${lines.join('\n')}`;
  const raw = await apiCall(cfg, msg);

  const results = [];
  for (let i = 0; i < texts.length; i++) {
    const regex = new RegExp(`^\\s*${i + 1}[\\.：:]\\s*(.+)$`, 'gm');
    let last = '';
    let match;
    while ((match = regex.exec(raw)) !== null) {
      last = match[1].trim();
    }
    results.push(last || '');
  }
  return results;
}

async function apiCall(cfg, userMsg) {
  let url, headers, body;
  if (cfg.apiFormat === 'anthropic') {
    url = cfg.apiEndpoint + '/v1/messages';
    headers = { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' };
    body = { model: cfg.model, messages: [{ role: 'user', content: userMsg }], max_tokens: 16384, temperature: 0.1 };
  } else {
    url = cfg.apiEndpoint + '/v1/chat/completions';
    headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` };
    body = { model: cfg.model, messages: [{ role: 'user', content: userMsg }], max_tokens: 16384, temperature: 0.1 };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), parseInt(cfg.timeout) || 180000);

  const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
  if (!resp.ok) throw new Error(`${resp.status}: ${await resp.text()}`);

  const data = await resp.json();
  clearTimeout(timer);

  let raw = '';
  if (data.choices) raw = data.choices[0]?.message?.content || '';
  else if (data.content) raw = Array.isArray(data.content) ? data.content.map(c => c.text).join('') : String(data.content || '');
  else if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return raw;
}

function extractTranslation(raw) {
  if (!raw || !raw.trim()) return '';
  let text = raw.trim();

  // Remove thinking blocks
  const thinkMatch = text.match(/Thinking Process:[\s\S]*$/m);
  if (thinkMatch && !text.match(/^(?![Tt]hink)/)) {
    const afterThinkIdx = thinkMatch.index;
    if (afterThinkIdx > 0) {
      text = text.substring(0, afterThinkIdx).trim();
    }
  }

  // Get last meaningful line that isn't English
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const isEnglish = l => /[a-zA-Z]{2}/.test(l) && !/[\u4e00-\u9fff]/.test(l);

  // If last line is Chinese, use it
  const lastLine = lines[lines.length - 1] || '';
  if (/[\u4e00-\u9fff]/.test(lastLine)) return lastLine;

  // Find first non-English, non-thinking line
  const notThinking = /^(Thinking|Reasoning|OK|Wait|Sure|Here|Note|Draft|Analysis|Step|Output|Translation)/i;
  for (let i = 0; i < lines.length; i++) {
    if (!notThinking.test(lines[i]) && !isEnglish(lines[i]) && lines[i].length > 0) {
      return lines.slice(i).join('\n');
    }
  }

  // Fallback: last line
  return lines[lines.length - 1] || text;
}
