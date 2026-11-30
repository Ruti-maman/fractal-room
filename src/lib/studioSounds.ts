/*
 * צלילים לסטודיו הדילמות (2026-12-01, בקשת הלקוחה: "צלילי רקע מתאימים").
 *
 * שני מקורות:
 *   1. צלילים מובנים - נוצרים בקוד (Web Audio), בלי קבצים ובלי דומיין חדש (סעיף 9).
 *      מוזיקת רקע לכל הסרטון + אפקט לכל פאנל.
 *   2. קובץ קול משלך (mp3/wav/...) - מוזיקה לכל הסרטון או אפקט לפאנל.
 *
 * הכול מתוזמן על AudioContext אחד, אל "out" - בסרטון זה MediaStreamDestination
 * שנכנס להקלטה, ובהשמעה לדוגמה זה הרמקולים.
 * המזהים חייבים להתאים ל-MUSIC_IDS/EFFECT_IDS ב-supabase/functions/dilemma-studio.
 */

export type MusicId = "none" | "soft" | "playful" | "tension";
export type EffectId = "none" | "bell" | "clock" | "murmur" | "knock" | "whoosh" | "chime" | "writing";

export const MUSIC_LABELS: Record<MusicId, string> = {
  none: "בלי מוזיקה",
  soft: "רגועה ורגשית",
  playful: "קלילה ויומיומית",
  tension: "מתח",
};

export const EFFECT_LABELS: Record<EffectId, string> = {
  none: "בלי אפקט",
  bell: "צלצול בית ספר",
  clock: "תקתוק שעון",
  murmur: "רחש כיתה",
  knock: "דפיקה בדלת",
  whoosh: "מעבר / הפתעה",
  chime: "רגע של הבנה",
  writing: "כתיבה בעיפרון",
};

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

/** צליל קצר עם מעטפת: התקפה מהירה ודעיכה */
function tone(
  ctx: BaseAudioContext,
  out: AudioNode,
  freq: number,
  at: number,
  len: number,
  vol: number,
  type: OscillatorType = "sine",
  attack = 0.01,
) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + len + 0.05);
}

/** פרץ רעש מסונן (תקתוק, דפיקה, כתיבה) */
function noiseHit(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  len: number,
  vol: number,
  filter: BiquadFilterType,
  freq: number,
  q = 1,
) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  s.connect(f).connect(g).connect(out);
  s.start(at, Math.random());
  s.stop(at + len + 0.02);
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/**
 * יציאה משותפת: מגביל עוצמה + הגברה. הצלילים עצמם מתוזמנים בעוצמה נמוכה
 * (כדי שלא ירוו כשהם חופפים), וכאן הם מוגברים לעוצמה של סרטון רגיל
 * (נמדד: בלי זה השיא היה 20dB- בלבד).
 */
export function createOutput(ctx: BaseAudioContext, target: AudioNode): AudioNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 4;
  const gain = ctx.createGain();
  gain.gain.value = 4;
  comp.connect(gain).connect(target);
  return comp;
}

/** מוזיקת רקע לאורך dur שניות, החל מ-start */
export function scheduleMusic(ctx: BaseAudioContext, out: AudioNode, id: MusicId, start: number, dur: number) {
  if (id === "none") return;
  const bus = ctx.createGain();
  bus.gain.setValueAtTime(0, start);
  bus.gain.linearRampToValueAtTime(1, start + 1.2);
  bus.gain.setValueAtTime(1, start + Math.max(1.3, dur - 1.5));
  bus.gain.linearRampToValueAtTime(0, start + dur);
  bus.connect(out);

  if (id === "soft") {
    // I-vi-IV-V בדו מז'ור: פד רך + ארפג'ו עדין
    const chords = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
    const bar = 2.4;
    for (let t = 0, c = 0; t < dur; t += bar, c++) {
      const ch = chords[c % 4];
      ch.forEach((n) => tone(ctx, bus, midi(n - 12), start + t, bar + 0.4, 0.035, "triangle", 0.6));
      for (let k = 0; k < 4; k++) {
        const at = start + t + k * (bar / 4);
        if (at - start < dur - 0.3) tone(ctx, bus, midi(ch[k % 3] + 12), at, 0.9, 0.03, "sine", 0.02);
      }
    }
  } else if (id === "playful") {
    // מנגינה פנטטונית מקופצת + בס
    const mel = [72, 74, 76, 79, 76, 74, 72, 69, 72, 76, 79, 81, 79, 76, 74, 72];
    const bass = [48, 48, 53, 55];
    const step = 0.28;
    for (let t = 0, k = 0; t < dur - 0.2; t += step, k++) {
      if (k % 8 !== 7) tone(ctx, bus, midi(mel[k % mel.length]), start + t, 0.22, 0.03, "square", 0.005);
      if (k % 4 === 0) tone(ctx, bus, midi(bass[(k / 4) % 4]), start + t, step * 3.5, 0.06, "triangle", 0.01);
    }
  } else if (id === "tension") {
    // צליל נמוך מתמשך + דופק איטי + צליל גבוה רועד
    const drone = ctx.createOscillator();
    const dg = ctx.createGain();
    drone.type = "sawtooth";
    drone.frequency.value = 55;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 220;
    dg.gain.value = 0.05;
    drone.connect(lp).connect(dg).connect(bus);
    drone.start(start);
    drone.stop(start + dur);
    for (let t = 0; t < dur - 0.2; t += 1.1) tone(ctx, bus, 65, start + t, 0.5, 0.12, "sine", 0.01);
    const hi = ctx.createOscillator();
    const hg = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    hi.frequency.value = midi(87);
    hg.gain.value = 0.008;
    lfo.frequency.value = 6;
    lg.gain.value = 0.006;
    lfo.connect(lg).connect(hg.gain);
    hi.connect(hg).connect(bus);
    hi.start(start);
    lfo.start(start);
    hi.stop(start + dur);
    lfo.stop(start + dur);
  }
}

/** אפקט לפאנל שמתחיל ב-start ונמשך dur שניות */
export function scheduleEffect(ctx: BaseAudioContext, out: AudioNode, id: EffectId, start: number, dur: number) {
  const at = start + 0.25;
  switch (id) {
    case "bell": {
      // צלצול חשמלי: צליל מתכתי שמוכה מהר
      for (let t = 0; t < 1.6; t += 0.045) {
        tone(ctx, out, 1250, at + t, 0.08, 0.05, "square", 0.002);
        tone(ctx, out, 1870, at + t, 0.06, 0.02, "sine", 0.002);
      }
      break;
    }
    case "clock":
      for (let t = 0, k = 0; t < dur - 0.4; t += 0.5, k++) noiseHit(ctx, out, at + t, 0.04, 0.35, "bandpass", k % 2 ? 2400 : 3300, 8);
      break;
    case "murmur": {
      const s = ctx.createBufferSource();
      s.buffer = noise(ctx);
      s.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 550;
      f.Q.value = 0.8;
      const g = ctx.createGain();
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = 2.3;
      lg.gain.value = 0.04;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.09, start + 0.6);
      g.gain.setValueAtTime(0.09, start + Math.max(0.7, dur - 0.6));
      g.gain.linearRampToValueAtTime(0, start + dur);
      lfo.connect(lg).connect(g.gain);
      s.connect(f).connect(g).connect(out);
      s.start(start);
      lfo.start(start);
      s.stop(start + dur);
      lfo.stop(start + dur);
      break;
    }
    case "knock":
      [0, 0.22, 0.44].forEach((t) => {
        noiseHit(ctx, out, at + t, 0.12, 0.6, "lowpass", 380);
        tone(ctx, out, 110, at + t, 0.14, 0.25, "sine", 0.002);
      });
      break;
    case "whoosh": {
      const s = ctx.createBufferSource();
      s.buffer = noise(ctx);
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 2;
      f.frequency.setValueAtTime(300, start);
      f.frequency.exponentialRampToValueAtTime(3500, start + 0.7);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.35, start + 0.35);
      g.gain.linearRampToValueAtTime(0, start + 0.8);
      s.connect(f).connect(g).connect(out);
      s.start(start);
      s.stop(start + 0.85);
      break;
    }
    case "chime":
      [84, 88, 91, 96].forEach((n, k) => tone(ctx, out, midi(n), at + k * 0.12, 1.4, 0.08, "sine", 0.005));
      break;
    case "writing":
      for (let t = 0; t < Math.min(dur - 0.5, 3); t += 0.07 + Math.random() * 0.12)
        noiseHit(ctx, out, at + t, 0.05 + Math.random() * 0.06, 0.12, "bandpass", 4500 + Math.random() * 2500, 2);
      break;
    default:
  }
}

/** קובץ קול משלך: מתנגן מ-start למשך dur (חוזר על עצמו אם loop), עם דהייה בסוף */
export async function scheduleFile(
  ctx: BaseAudioContext,
  out: AudioNode,
  file: Blob | AudioBuffer,
  start: number,
  dur: number,
  loop: boolean,
  volume: number,
) {
  const buf = file instanceof AudioBuffer ? file : await ctx.decodeAudioData(await file.arrayBuffer());
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = loop;
  const g = ctx.createGain();
  g.gain.setValueAtTime(volume, start);
  g.gain.setValueAtTime(volume, start + Math.max(0.1, dur - 0.8));
  g.gain.linearRampToValueAtTime(0, start + dur);
  s.connect(g).connect(out);
  s.start(start);
  s.stop(start + dur);
}

/** בחירת צליל: מובנה (id) או קובץ שהועלה */
export interface SoundChoice<T extends string> {
  id: T | "file";
  file?: File;
}

let previewCtx: AudioContext | null = null;
/** השמעה לדוגמה ברמקולים (כפתור "השמעה" בסטודיו) */
export async function previewSound(kind: "music" | "effect", choice: SoundChoice<string>, seconds: number) {
  previewCtx?.close().catch(() => {});
  const ctx = new AudioContext();
  previewCtx = ctx;
  const t = ctx.currentTime + 0.05;
  if (choice.id === "file") {
    // קובץ משלך - בעוצמה המקורית שלו, בלי ההגברה של הצלילים המובנים
    if (choice.file) await scheduleFile(ctx, ctx.destination, choice.file, t, seconds, kind === "music", 0.6);
    return;
  }
  const out = createOutput(ctx, ctx.destination);
  if (kind === "music") scheduleMusic(ctx, out, choice.id as MusicId, t, seconds);
  else scheduleEffect(ctx, out, choice.id as EffectId, t, seconds);
}

export function stopPreview() {
  previewCtx?.close().catch(() => {});
  previewCtx = null;
}
