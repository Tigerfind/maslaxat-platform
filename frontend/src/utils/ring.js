import { isNative } from './native';

// Звук звонка без файлов, через Web Audio: [частоты, [начало, длина]…, громкость, повтор]
const SOUNDS = {
  incoming: { tones: [440, 480], bursts: [[0, 0.4], [0.6, 0.4]], volume: 0.18, every: 3000, shake: [600, 400, 600] },
  outgoing: { tones: [425], bursts: [[0, 1]], volume: 0.06, every: 5000 }, // гудок как в телефонной сети: секунда звука, четыре тишины
};

/** Мелодия входящего или гудки звонящему. start() вернёт false, если браузер не дал включить звук без нажатия. */
export const createRing = (kind) => {
  const { tones, bursts, volume, every, shake } = SOUNDS[kind];
  let ctx = null, timer = null;
  const burst = () => {
    if (ctx?.state === 'running') {
      const now = ctx.currentTime;
      bursts.forEach(([from, long]) => tones.forEach((freq) => {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + from);
        gain.gain.exponentialRampToValueAtTime(volume, now + from + 0.05);
        gain.gain.setValueAtTime(volume, now + from + long - 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + from + long);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + from); osc.stop(now + from + long + 0.02);
      }));
    }
    if (shake && document.visibilityState === 'visible') {
      if (isNative()) window.Capacitor.Plugins.Haptics?.vibrate({ duration: shake[0] }).catch(() => {});
      else navigator.vibrate?.(shake);
    }
  };
  const stop = () => {
    clearInterval(timer); timer = null;
    ctx?.close().catch(() => {}); ctx = null;
    if (shake && !isNative()) navigator.vibrate?.(0);
  };
  return {
    stop,
    async start() {
      stop();
      const AC = window.AudioContext || window.webkitAudioContext;
      const mine = AC ? new AC() : null;
      ctx = mine;
      timer = setInterval(burst, every); // дрожит, даже если звук не дали
      // resume() без нажатия может не завершиться никогда — не ждём его дольше мига
      if (mine?.state === 'suspended') await Promise.race([mine.resume().catch(() => {}), new Promise((r) => { setTimeout(r, 300); })]);
      if (ctx !== mine) return true; // уже остановили
      burst();
      return mine?.state === 'running';
    },
  };
};
