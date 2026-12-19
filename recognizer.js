/* التعرّف على الكلام على الجهاز فقط (Chrome on-device Web Speech).
   لا يُستخدم أي تعرّف عبر الشبكة: إن لم يكن التعرّف المحلي متاحًا للعربية
   يبقى العدّ حسب الصوت، ولا يخرج أي صوت من الهاتف. */

export function createRecognizer() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let active = false;
  let handlers = {};
  let localCache = null;

  function supported() {
    return !!SR;
  }

  /* حالة التعرّف المحلي للغة: available / downloadable / downloading / unavailable / unsupported */
  async function localStatus(lang) {
    if (!SR) return 'unsupported';
    if (typeof SR.available !== 'function') return 'unsupported';
    if (localCache && localCache.lang === lang) return localCache.status;
    let status = 'unsupported';
    try {
      const r = await SR.available({ langs: [lang], processLocally: true });
      status = typeof r === 'string' ? r : (r === true ? 'available' : 'unavailable');
    } catch (e) {
      status = 'unsupported';
    }
    localCache = { lang: lang, status: status };
    return status;
  }

  async function localReady(lang) {
    return (await localStatus(lang)) === 'available';
  }

  function startLocal(opts) {
    handlers = opts || {};
    if (!SR || active) return false;
    rec = new SR();
    rec.lang = handlers.lang || 'ar-SA';
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    try { rec.processLocally = true; } catch (e) {}

    rec.onresult = function (e) {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal && handlers.onFinal) {
          try { handlers.onFinal(res[0].transcript); } catch (err) {}
        }
      }
    };

    rec.onerror = function (e) {
      if (handlers.onError) { try { handlers.onError(e.error); } catch (err) {} }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'language-not-supported') active = false;
    };

    rec.onend = function () {
      if (!active) return;
      try { rec.start(); } catch (err) { active = false; }
    };

    active = true;
    try { rec.start(); } catch (err) { active = false; }
    return active;
  }

  function stop() {
    active = false;
    try { if (rec) rec.stop(); } catch (e) {}
    rec = null;
  }

  return {
    supported: supported,
    localStatus: localStatus,
    localReady: localReady,
    startLocal: startLocal,
    stop: stop,
    get active() { return active; }
  };
}
