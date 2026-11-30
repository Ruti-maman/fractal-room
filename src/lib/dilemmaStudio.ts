import { supabase } from "./supabase";
import {
  createOutput,
  scheduleEffect,
  scheduleFile,
  scheduleMusic,
  type EffectId,
  type MusicId,
  type SoundChoice,
} from "./studioSounds";

/*
 * "סטודיו דילמות" (2026-11-30, בקשת הלקוחה): יצירת סרטון דילמה חדש מתיאור, באותו
 * סגנון של הסרטונים בספרייה - פאנלים מאוירים עם בלוני דיבור בעברית.
 *
 *   1. תסריט   - Edge Function dilemma-studio (action "script"), טקסט בלבד, חינם.
 *   2. ציור    - action "image" לכל פאנל. דורש חיוב על מפתח ה-Gemini; בלי חיוב
 *                מוחזר billing_required, ואפשר להעלות ציור משלך לכל פאנל.
 *   3. סרטון   - כאן בדפדפן: כל פאנל מצויר על canvas עם הבלונים והכיתוב בעברית
 *                (מודלי תמונות טועים בעברית, לכן הטקסט לא בתוך הציור), ומוקלט
 *                ל-webm. אין שרת וידאו ואין דומיין חדש.
 */

/** ארבעת הסגנונות של סרטוני הספרייה + "custom" (תמונת דוגמה שהמנהלת מעלה) */
export type StudioStyle = "comic" | "notebook" | "paper" | "felt" | "custom";

export interface StudioBubble {
  text: string;
  kind: "speech" | "thought" | string;
  side: "right" | "left" | "center" | string;
}

export interface StudioPanel {
  scene: string;
  caption: string;
  bubbles: StudioBubble[];
  /** כתובת תמונה (data: מה-AI, או blob: מהעלאה) */
  image?: string;
  /** אפקט קולי: מזהה מובנה (studioSounds.ts) או "file" */
  sound?: EffectId | "file" | string;
  soundFile?: File;
}

export interface StudioScript {
  title: string;
  summary: string;
  profile_text: string;
  /** מוזיקת רקע שה-AI הציע */
  music?: string;
  panels: StudioPanel[];
}

/** מוזיקת הרקע של הסרטון */
export type StudioMusic = SoundChoice<MusicId>;

async function invoke(body: Record<string, unknown>): Promise<{ data: Record<string, unknown> | null; error: string | null; code?: string }> {
  const { data, error } = await supabase.functions.invoke("dilemma-studio", { body });
  if (error) {
    let detail = error.message;
    let code: string | undefined;
    try {
      const b = await (error as { context?: Response }).context?.json();
      if (b?.error) detail = b.error;
      code = b?.code;
    } catch {
      /* אין גוף */
    }
    return { data: null, error: detail, code };
  }
  return { data: data as Record<string, unknown>, error: null };
}

export async function writeStudioScript(args: {
  description: string;
  characters: string;
  panels: number;
}): Promise<{ script: StudioScript | null; error: string | null }> {
  const { data, error } = await invoke({ action: "script", ...args });
  if (error || !data) return { script: null, error: error ?? "התסריט חזר ריק" };
  return { script: data as unknown as StudioScript, error: null };
}

/** תמונה (כל כתובת) -> JPEG ב-base64, מוקטנת ל-max פיקסלים בצלע הארוכה */
export async function imageToJpegBase64(src: string, max = 1024): Promise<string | null> {
  try {
    const img = await loadImage(src);
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * s);
    c.height = Math.round(img.height * s);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1] ?? null;
  } catch {
    return null;
  }
}

export async function drawStudioPanel(
  scene: string,
  style: StudioStyle,
  opts: { styleImage?: string | null; characterRef?: string | null } = {},
): Promise<{ image: string | null; error: string | null; billing?: boolean }> {
  const { data, error, code } = await invoke({
    action: "image",
    scene,
    style,
    style_image: opts.styleImage ?? undefined,
    style_mime: "image/jpeg",
    character_ref: opts.characterRef ?? undefined,
  });
  if (error || !data?.image) return { image: null, error: error ?? "הציור חזר ריק", billing: code === "billing_required" };
  return { image: `data:${String(data.mime || "image/png")};base64,${String(data.image)}`, error: null };
}

// ---------------------------------------------------------------------------
// ציור פאנל על canvas (גם לתצוגה המקדימה וגם לסרטון)
// ---------------------------------------------------------------------------

export const VIDEO_W = 1920;
export const VIDEO_H = 1080;
type Frame = { x: number; y: number; w: number; h: number };
/** קומיקס - פאנל ממוסגר על רקע נקודות; שאר הסגנונות - ציור על כל המסך, כמו בסרטוני הספרייה */
const FRAME_COMIC: Frame = { x: 96, y: 66, w: 1728, h: 948 };
const FRAME_FULL: Frame = { x: 0, y: 0, w: VIDEO_W, h: VIDEO_H };
const frameOf = (style: StudioStyle) => (style === "comic" ? FRAME_COMIC : FRAME_FULL);
/** ריווח פנימי של בלונים/כיתוב מהשוליים בציור על כל המסך */
const INSET = (f: Frame) => (f === FRAME_FULL ? 30 : 0);
const NAVY = "#0b1b3f";

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("התמונה לא נטענה"));
    img.src = src;
  });
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(ctx: CanvasRenderingContext2D, style: StudioStyle) {
  if (style === "notebook") {
    ctx.fillStyle = "#faf7f0";
    ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);
    ctx.strokeStyle = "rgba(120,150,200,0.35)";
    ctx.lineWidth = 2;
    for (let y = 60; y < VIDEO_H; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VIDEO_W, y);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(220,80,80,0.55)";
    ctx.beginPath();
    ctx.moveTo(VIDEO_W - 110, 0);
    ctx.lineTo(VIDEO_W - 110, VIDEO_H);
    ctx.stroke();
    return;
  }
  ctx.fillStyle = "#fbf3e4";
  ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);
  ctx.fillStyle = "rgba(240,160,150,0.35)";
  for (let y = 18; y < VIDEO_H; y += 36) for (let x = (y / 36) % 2 ? 18 : 0; x < VIDEO_W; x += 36) {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBubble(ctx: CanvasRenderingContext2D, b: StudioBubble, i: number, F: Frame) {
  ctx.font = "800 46px Heebo, Arial";
  ctx.direction = "rtl";
  const lines = wrapLines(ctx, b.text, 460);
  const w = Math.min(560, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 90);
  const h = lines.length * 58 + 56;
  const pad = 80 + INSET(F);
  const cx = b.side === "left" ? F.x + pad + w / 2 : b.side === "center" ? VIDEO_W / 2 : F.x + F.w - pad - w / 2;
  const y = F.y + 60 + INSET(F) + i * (h + 30);
  ctx.lineWidth = 6;
  ctx.strokeStyle = NAVY;
  ctx.fillStyle = "#ffffff";
  if (b.kind === "thought") {
    ctx.beginPath();
    ctx.ellipse(cx, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (const [dx, dy, r] of [[0, h + 22, 14], [-18, h + 52, 9]] as const) {
      ctx.beginPath();
      ctx.arc(cx + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    roundRect(ctx, cx - w / 2, y, w, h, 40);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 20, y + h - 3);
    ctx.lineTo(cx + 10, y + h + 44);
    ctx.lineTo(cx + 30, y + h - 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(cx - 17, y + h - 8, 44, 10);
  }
  ctx.fillStyle = NAVY;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((l, li) => ctx.fillText(l, cx, y + 28 + 29 + li * 58));
}

/**
 * מצייר פאנל אחד: רקע בסגנון, הציור (או מקום ריק), מסגרת, כיתוב, בלונים ומספר.
 * zoom - תנועת "קן ברנס" עדינה בסרטון (1 = בלי).
 */
export function renderPanel(
  ctx: CanvasRenderingContext2D,
  style: StudioStyle,
  panel: StudioPanel,
  img: HTMLImageElement | null,
  index: number,
  zoom = 1,
) {
  drawBackground(ctx, style);
  const F = frameOf(style);
  const { x, y, w, h } = F;
  const ins = INSET(F);
  if (style === "comic") {
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(x + 14, y + 14, w, h);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (img) {
    const s = Math.max(w / img.width, h / img.height) * zoom;
    const iw = img.width * s;
    const ih = img.height * s;
    ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  } else {
    ctx.fillStyle = style === "comic" ? "#ffd66b" : style === "notebook" ? "rgba(255,255,255,0.6)" : "#efe6d6";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "rgba(11,27,63,0.45)";
    ctx.font = "700 44px Heebo, Arial";
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("כאן יופיע הציור של הפאנל", x + w / 2, y + h / 2);
  }
  ctx.restore();
  if (style === "comic") {
    ctx.lineWidth = 12;
    ctx.strokeStyle = "#141414";
    ctx.strokeRect(x, y, w, h);
  }
  if (panel.caption.trim()) {
    ctx.font = "800 44px Heebo, Arial";
    ctx.direction = "rtl";
    const tw = Math.min(900, ctx.measureText(panel.caption).width + 60);
    const bx = x + w - 40 - ins - tw;
    const by = y + h - 120 - ins;
    ctx.fillStyle = "#fff4b8";
    ctx.fillRect(bx, by, tw, 76);
    ctx.lineWidth = 5;
    ctx.strokeStyle = NAVY;
    ctx.strokeRect(bx, by, tw, 76);
    ctx.fillStyle = NAVY;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(panel.caption, bx + tw - 30, by + 40, tw - 60);
  }
  panel.bubbles.filter((b) => b.text.trim()).slice(0, 2).forEach((b, i) => drawBubble(ctx, b, i, F));
  const nx = x + 70 + ins;
  const ny = y + h - 70 - ins;
  ctx.beginPath();
  ctx.arc(nx, ny, 38, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = NAVY;
  ctx.stroke();
  ctx.fillStyle = NAVY;
  ctx.font = "800 40px Heebo, Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(index + 1), nx, ny + 2);
}

/**
 * בונה סרטון webm מכל הפאנלים, בזמן אמת: secondsPerPanel לכל פאנל, עם זום
 * עדין ומעבר דהייה. onProgress מקבל 0..1.
 */
export async function buildStudioVideo(
  style: StudioStyle,
  panels: StudioPanel[],
  secondsPerPanel: number,
  onProgress: (p: number) => void,
  music: StudioMusic = { id: "none" },
): Promise<Blob> {
  await document.fonts.load("800 46px Heebo").catch(() => {});
  const images = await Promise.all(panels.map((p) => (p.image ? loadImage(p.image) : Promise.resolve(null))));
  const canvas = document.createElement("canvas");
  canvas.width = VIDEO_W;
  canvas.height = VIDEO_H;
  const ctx = canvas.getContext("2d")!;
  const stream = canvas.captureStream(30);

  // פס הקול: מוזיקה לכל הסרטון + אפקט לכל פאנל, מתוזמנים מראש על AudioContext
  // ונכנסים להקלטה דרך MediaStreamDestination (לא נשמע ברמקולים בזמן הבנייה).
  const ac = new AudioContext();
  await ac.resume().catch(() => {});
  const dest = ac.createMediaStreamDestination();
  dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));

  const vp9 = "video/webm;codecs=vp9,opus";
  const mime = MediaRecorder.isTypeSupported(vp9) ? vp9 : "video/webm";
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((r) => (recorder.onstop = () => r()));
  renderPanel(ctx, style, panels[0], images[0], 0, 1);

  const per = secondsPerPanel * 1000;
  const total = per * panels.length;
  const fade = 450;
  // קבצי קול מפוענחים מראש, כדי שהתזמון לא יזוז בזמן הפענוח
  const decodeFile = async (f?: File) => {
    if (!f) return null;
    try {
      return await ac.decodeAudioData(await f.arrayBuffer());
    } catch {
      return null;
    }
  };
  const musicBuf = music.id === "file" ? await decodeFile(music.file) : null;
  const panelBufs = await Promise.all(panels.map((p) => (p.sound === "file" ? decodeFile(p.soundFile) : null)));

  // צלילים מובנים עוברים דרך הגברה; קבצים משלך - בעוצמה המקורית שלהם
  const built = createOutput(ac, dest);
  const t0 = ac.currentTime + 0.15;
  const totalSec = total / 1000;
  if (musicBuf) void scheduleFile(ac, dest, musicBuf, t0, totalSec, true, 0.45);
  else if (music.id !== "file") scheduleMusic(ac, built, music.id, t0, totalSec);
  panels.forEach((p, i) => {
    const at = t0 + i * secondsPerPanel;
    const buf = panelBufs[i];
    if (buf) void scheduleFile(ac, dest, buf, at, secondsPerPanel, false, 0.9);
    else if (p.sound && p.sound !== "file") scheduleEffect(ac, built, p.sound as EffectId, at, secondsPerPanel);
  });
  // ההקלטה מתחילה יחד עם הצליל הראשון
  await new Promise((r) => setTimeout(r, Math.max(0, (t0 - ac.currentTime) * 1000)));
  recorder.start(500);
  const start = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = performance.now() - start;
      if (t >= total) return resolve();
      const i = Math.min(panels.length - 1, Math.floor(t / per));
      const local = (t - i * per) / per;
      renderPanel(ctx, style, panels[i], images[i], i, 1 + 0.05 * local);
      const inFade = t - i * per;
      if (i > 0 && inFade < fade) {
        ctx.fillStyle = `rgba(251,243,228,${1 - inFade / fade})`;
        ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);
      }
      onProgress(t / total);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  recorder.stop();
  await done;
  stream.getTracks().forEach((tr) => tr.stop());
  ac.close().catch(() => {});
  onProgress(1);
  return new Blob(chunks, { type: "video/webm" });
}
