/* التسجيل: يفتح الميكروفون ويسجّل ذكرها بصوتها، ثم يعيد Blob. */
const CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

function pickMime() {
  if (!window.MediaRecorder) return '';
  for (let i = 0; i < CANDIDATES.length; i++) {
    try { if (MediaRecorder.isTypeSupported(CANDIDATES[i])) return CANDIDATES[i]; } catch (e) {}
  }
  return '';
}

export function createRecorder() {
  let stream = null;
  let rec = null;
  let chunks = [];
  let startedAt = 0;
  let mime = '';

  async function start() {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
    });
    mime = pickMime();
    chunks = [];
    rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    startedAt = performance.now();
    rec.start();
  }

  function stop() {
    return new Promise(function (res) {
      if (!rec || rec.state === 'inactive') { res(null); return; }
      rec.onstop = function () {
        const blob = new Blob(chunks, { type: mime || 'audio/webm' });
        const ms = Math.round(performance.now() - startedAt);
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        stream = null;
        res({ blob: blob, ms: ms });
      };
      rec.stop();
    });
  }

  function cancel() {
    try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) {}
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    stream = null;
  }

  return { start: start, stop: stop, cancel: cancel };
}
