// sound.js: original synthesized interface sounds (WebAudio). Off by default; stored only as a UI preference.
import { state } from './state.js';
import { LS } from './config.js';
let ac = null;
function tone(freqs, dur, type = 'sine', vol = 0.05) {
  if (!state.get('sound')) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const t = ac.currentTime;
    freqs.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.06);
      g.gain.linearRampToValueAtTime(vol, t + i * 0.06 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + dur);
      o.connect(g).connect(ac.destination);
      o.start(t + i * 0.06); o.stop(t + i * 0.06 + dur + 0.02);
    });
  } catch { /* audio unavailable */ }
}
export const snd = {
  tick: () => tone([1320], 0.07, 'triangle', 0.025),
  select: () => tone([660, 990], 0.22),
  confirm: () => tone([523, 659, 784], 0.4),
  error: () => tone([196, 165], 0.3, 'triangle', 0.06),
};
export function setSound(on) { LS.set('sound', on ? '1' : '0'); state.set({ sound: !!on }); if (on) snd.select(); }
