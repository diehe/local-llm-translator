/**
 * popup.js - Settings UI + translation trigger
 * Config is saved DIRECTLY via chrome.storage.local (not through background worker)
 * to avoid async race when popup closes.
 */
(async function () {

  const STORAGE_KEY = 'llmTranslatorConfig';

  const DEFAULT_CFG = {
    apiEndpoint: 'http://192.168.3.200:8000',
    apiKey: 'hao123',
    apiFormat: 'openai',
    model: 'Huihui-Qwen3.5-35B-A3B-abliterated-mxfp4',
    targetLanguage: '中文',
    sourceLanguage: 'English',
    batchSize: 10
  };

  const els = {
    apiEndpoint: q('#apiEndpoint'),
    apiKey: q('#apiKey'),
    apiFormat: q('#apiFormat'),
    model: q('#model'),
    targetLang: q('#targetLang'),
    sourceLang: q('#sourceLang'),
    batchSize: q('#batchSize'),
    btnSave: q('#btnSave'),
    btnTranslate: q('#btnTranslate'),
    btnRestore: q('#btnRestore'),
    status: q('#status')
  };

  // Load config directly from storage (not via bg worker)
  const cfg = await loadConfig();
  els.apiEndpoint.value = cfg.apiEndpoint;
  els.apiKey.value = cfg.apiKey;
  els.apiFormat.value = cfg.apiFormat;
  els.model.value = cfg.model;
  els.targetLang.value = cfg.targetLanguage;
  els.sourceLang.value = cfg.sourceLanguage;
  els.batchSize.value = cfg.batchSize;

  // Save DIRECTLY on every keystroke (synchronous, no async delay)
  [els.apiEndpoint, els.apiKey, els.apiFormat, els.model, els.targetLang, els.sourceLang, els.batchSize]
    .forEach(el => el.addEventListener('input', saveDirect));

  els.btnSave.addEventListener('click', () => {
    saveDirect();
    setStatus('配置已保存', 'ok');
  });

  els.btnTranslate.addEventListener('click', async () => {
    saveDirect();
    els.btnTranslate.disabled = true;
    setStatus('正在翻译，请稍候…');

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return setStatus('无活动标签页', 'error');

    chrome.tabs.sendMessage(tab.id, { action: 'translatePage' }, (result) => {
      els.btnTranslate.disabled = false;
      if (chrome.runtime.lastError) {
        setStatus('连接错误: ' + chrome.runtime.lastError.message, 'error');
      } else if (result?.success) {
        setStatus(`翻译完成 (${result.count} 处)`, 'ok');
      } else if (result?.error) {
        setStatus(result.error, 'error');
      } else {
        setStatus('翻译失败，请重试', 'error');
      }
    });
  });

  els.btnRestore.addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (!tab) return;
      chrome.tabs.sendMessage(tab.id, { action: 'restorePage' }, () => {
        if (chrome.runtime.lastError) {
          setStatus('错误: ' + chrome.runtime.lastError.message, 'error');
        } else {
          setStatus('已恢复原文', 'ok');
        }
      });
    });
  });

  // ─── Storage (direct, no background worker) ─────────────────────────
  function loadConfig() {
    return new Promise(resolve => {
      chrome.storage.local.get(STORAGE_KEY, (result) => {
        const cfg = result[STORAGE_KEY] || {};
        resolve({
          apiEndpoint: cfg.apiEndpoint || DEFAULT_CFG.apiEndpoint,
          apiKey: cfg.apiKey || DEFAULT_CFG.apiKey,
          apiFormat: cfg.apiFormat || DEFAULT_CFG.apiFormat,
          model: cfg.model || DEFAULT_CFG.model,
          targetLanguage: cfg.targetLanguage || DEFAULT_CFG.targetLanguage,
          sourceLanguage: cfg.sourceLanguage || DEFAULT_CFG.sourceLanguage,
          batchSize: cfg.batchSize || DEFAULT_CFG.batchSize
        });
      });
    });
  }

  function saveDirect() {
    const cfg = {
      apiEndpoint: els.apiEndpoint.value.trim().replace(/\/+$/, ''),
      apiKey: els.apiKey.value,  // NO trim - preserve exact key
      apiFormat: els.apiFormat.value,
      model: els.model.value.trim(),
      targetLanguage: els.targetLang.value.trim(),
      sourceLanguage: els.sourceLang.value.trim(),
      batchSize: parseInt(els.batchSize.value, 10) || 10
    };
    chrome.storage.local.set({ [STORAGE_KEY]: cfg });
  }

  // ─── Helpers ────────────────────────────────────────────────────────
  function q(sel) { return document.querySelector(sel); }

  function setStatus(text, type) {
    els.status.textContent = text;
    els.status.className = 'status' + (type ? ' ' + type : '');
  }
})();
