import fs from 'fs';
import { extract } from './features.js';
import { dtw } from './dtw.js';

function readWav(path) {
  const b = fs.readFileSync(path);
  let off = 12, fmt = null, data = null;
  while (off < b.length - 8) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { channels: b.readUInt16LE(off + 10), rate: b.readUInt32LE(off + 12) };
    if (id === 'data') { data = b.subarray(off + 8, off + 8 + size); break; }
    off += 8 + size + (size % 2);
  }
  const n = data.length / 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = data.readInt16LE(i * 2) / 32768;
  return { samples: out, rate: fmt.rate };
}

const T = extract(readWav('tmpl.wav').samples, 16000);
const cases = [
  ['pos_noise.wav', true], ['pos_quiet.wav', true], ['pos_loud.wav', true],
  ['pos_pitch.wav', true], ['pos_speed.wav', true],
  ['neg_phraseB.wav', false], ['neg_phraseB_noise.wav', false],
  ['neg_phraseC.wav', false], ['neg_noise.wav', false], ['neg_silence_tone.wav', false]
];
const rows = [];
for (const [f, positive] of cases) {
  const X = extract(readWav(f).samples, 16000);
  rows.push({ f, positive, score: Number(dtw(T, X).toFixed(4)) });
}
rows.sort((a, b) => a.score - b.score);
for (const r of rows) console.log((r.positive ? 'POS ' : 'NEG ') + r.f.padEnd(22) + r.score);
const pos = rows.filter(r => r.positive).map(r => r.score);
const neg = rows.filter(r => !r.positive).map(r => r.score);
const maxPos = Math.max(...pos), minNeg = Math.min(...neg);
console.log('\nmax positive =', maxPos.toFixed(4), ' min negative =', minNeg.toFixed(4));
const thr = (maxPos + minNeg) / 2;
console.log('threshold', thr.toFixed(4));
console.log('FRR', ((pos.filter(s => s > thr).length / pos.length) * 100).toFixed(0) + '%',
            'FAR', ((neg.filter(s => s <= thr).length / neg.length) * 100).toFixed(0) + '%');
