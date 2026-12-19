/* التعرّف على الكلام عبر المتصفح. يُستخدم لالتقاط عبارة الذكر وقت التسجيل،
   وللعدّ بالتعرّف على الكلام في وضع الاستماع.
   ملاحظة: خدمة التعرّف في كروم تُرسل الصوت إلى خدمتها على الشبكة،
   فإذا لم يوجد اتصال يتوقف التطبيق إلى العدّ حسب الصوت. */

export function createRecognizer() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let active = false;
  let handlers = {};

  function available() {
    return !!SR;
  }

  function start(opts) {
    handlers = opts || {};
    if (!SR || active) return false;
    rec = new SR();
    rec.lang = handlers.lang || 'ar-SA';
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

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
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') active = false;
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

  return { available: available, start: start, stop: stop, get active() { return active; } };
}
