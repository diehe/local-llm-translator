/**
 * content.js - Stream-like translation: updates DOM as each micro-batch completes
 */
(function () {
  if (window.__lt3) return;
  window.__lt3 = true;

  const SKIP = new Set([
    'script','style','noscript','svg','code','pre',
    'img','video','audio','iframe','canvas','br','hr',
    'object','embed','select','meta','link','title'
  ]);

  let savedPairs = [];
  let translating = false;

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'translatePage') {
      if (translating) { sendResponse({ success: false, error: '翻译中' }); return true; }
      doTranslate().then(sendResponse);
      return true;
    }
    if (msg.action === 'restorePage') { restore(); sendResponse({ success: true }); return true; }
  });

  function collectBlocks() {
    const blocks = [];
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent.trim();
      if (text.length < 2) continue;
      const el = node.parentElement;
      if (!el || seen.has(node)) continue;
      let cur = el, ignored = false;
      while (cur && cur !== document.body) {
        if (SKIP.has(cur.tagName?.toLowerCase())) { ignored = true; break; }
        cur = cur.parentElement;
      }
      if (ignored) continue;
      if (text.length > 3) {
        const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
        if (cjk / text.length > 0.5) continue;
      }
      seen.add(node);
      blocks.push({ text, el });
    }
    return blocks;
  }

  async function doTranslate() {
    translating = true;
    status('正在提取文本…');
    try {
      const blocks = collectBlocks();
      if (!blocks.length) { show('未找到可翻译的文本'); return { success: false }; }

      const BATCH = 50;  // micro-batch: returns fast
      let translated = 0;

      for (let b = 0; b < blocks.length; b += BATCH) {
        const chunk = blocks.slice(b, b + BATCH);
        const texts = chunk.map(bl => bl.text);
        status(`翻译 ${b + 1}/${blocks.length}`);

        const resp = await sendBg('translateBatch', { texts });
        if (!resp.success) throw new Error(resp.error || 'API error');

        const results = resp.results || [];
        for (let i = 0; i < chunk.length; i++) {
          const t = (results[i] || '').trim();
          if (t && t !== chunk[i].text) {
            savedPairs.push({ el: chunk[i].el, orig: chunk[i].text });
            chunk[i].el.textContent = t;
            translated++;
          }
        }
      }

      show(`翻译完成 (${translated}/${blocks.length})`);
      return { success: true, count: translated };
    } catch (e) {
      show('翻译失败: ' + e.message);
      return { success: false, error: e.message };
    } finally {
      translating = false;
      setTimeout(removeOverlay, 2500);
    }
  }

  function restore() {
    savedPairs.forEach(({ el, orig }) => { el.textContent = orig; });
    savedPairs = [];
    show('已恢复原文');
    setTimeout(removeOverlay, 1500);
  }

  function sendBg(action, data) {
    return new Promise(r => chrome.runtime.sendMessage({ action, ...data }, r));
  }

  let overlay;
  function status(t) {
    if (!overlay) {
      overlay = document.createElement('div');
      Object.assign(overlay.style, {
        position:'fixed',top:'20px',right:'20px',background:'#4285f4',color:'#fff',
        padding:'10px 18px',borderRadius:'8px',fontSize:'14px',fontFamily:'-apple-system,sans-serif',
        zIndex:'2147483647',boxShadow:'0 4px 16px rgba(0,0,0,0.18)',pointerEvents:'none',
        transition:'opacity 0.2s'
      });
      document.documentElement.appendChild(overlay);
    }
    overlay.textContent = t;
    overlay.style.opacity = '1';
  }
  function show(t) { status(t); }
  function removeOverlay() { if (overlay) { overlay.style.opacity = '0'; setTimeout(() => { if (overlay) { overlay.remove(); overlay = null; } }, 300); } }

  console.log('[LT] loaded');
})();
