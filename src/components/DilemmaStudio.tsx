import { useEffect, useRef, useState } from "react";
import { GlassButton } from "./ui/Glass";
import { addDilemma, uploadDilemmaVideo } from "../lib/libraryActions";
import {
  buildStudioVideo,
  drawStudioPanel,
  imageToJpegBase64,
  loadImage,
  renderPanel,
  VIDEO_H,
  VIDEO_W,
  writeStudioScript,
  type StudioPanel,
  type StudioScript,
  type StudioMusic,
  type StudioStyle,
} from "../lib/dilemmaStudio";
import {
  EFFECT_LABELS,
  MUSIC_LABELS,
  previewSound,
  stopPreview,
  type EffectId,
  type MusicId,
} from "../lib/studioSounds";

/**
 * "יצירת דילמה חדשה ב-AI" (2026-11-30, בקשת הלקוחה): המנהלת כותבת מה קורה
 * בדילמה, בוחרת סגנון, ומקבלת סרטון באותו סגנון של הסרטונים בספרייה.
 * שלבים: תיאור -> תסריט (עריכה חופשית) -> ציור לכל פאנל (AI, או העלאת ציור
 * משלך) -> סרטון -> נשמר כדילמה בספרייה. ראו src/lib/dilemmaStudio.ts.
 */

// הסגנונות של סרטוני הספרייה (2026-12-01: "לא תמיד זה יהיה בסגנון של קומיקס")
const STYLE_LABELS: Record<StudioStyle, string> = {
  notebook: "ציור עיפרון במחברת (כמו \"שליש מהכיתה\")",
  paper: "איור נייר צבעוני (חצר וכיתה)",
  comic: "קומיקס צבעוני (כמו \"שיינדי מסיימת ראשונה\")",
  felt: "בובות לבד ובד (עבודת יד)",
  custom: "סגנון משלי - מעלים תמונת דוגמה",
};

const isMusic = (v: unknown): v is MusicId => typeof v === "string" && v in MUSIC_LABELS;
const isEffect = (v: unknown): v is EffectId => typeof v === "string" && v in EFFECT_LABELS;

/** בחירת צליל: רשימה מובנית + "קובץ משלי" + השמעה לדוגמה */
function SoundPicker({
  kind,
  value,
  file,
  seconds,
  onChange,
}: {
  kind: "music" | "effect";
  value: string;
  file?: File;
  seconds: number;
  onChange: (id: string, file?: File) => void;
}) {
  const labels: Record<string, string> = kind === "music" ? MUSIC_LABELS : EFFECT_LABELS;
  return (
    <div className="ds-row ds-sound">
      <select className="lib-select" value={value} onChange={(e) => onChange(e.target.value, file)}>
        {Object.entries(labels).map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
        <option value="file">{file ? `קובץ: ${file.name}` : "קובץ קול משלי..."}</option>
      </select>
      {value === "file" && (
        <label className="ds-upload">
          {file ? "החלפת קובץ" : "בחירת קובץ"}
          <input
            type="file"
            accept="audio/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onChange("file", f);
            }}
          />
        </label>
      )}
      <GlassButton
        variant="ghost"
        size="sm"
        disabled={value === "none" || (value === "file" && !file)}
        onClick={() => void previewSound(kind, { id: value, file }, kind === "music" ? 8 : seconds)}
      >
        השמעה
      </GlassButton>
    </div>
  );
}

/** הבלון במקום bi, או בלון ריק בברירת מחדל (דיבור, ימין/שמאל) */
function bubbleAt(p: StudioPanel, bi: number) {
  return p.bubbles[bi] ?? { text: "", kind: "speech", side: bi ? "left" : "right" };
}

function PanelPreview({ style, panel, index }: { style: StudioStyle; panel: StudioPanel; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    (panel.image ? loadImage(panel.image) : Promise.resolve(null))
      .catch(() => null)
      .then(async (img) => {
        await document.fonts.load("800 46px Heebo").catch(() => {});
        if (alive) renderPanel(ctx, style, panel, img, index);
      });
    return () => {
      alive = false;
    };
  }, [style, panel, index]);
  return <canvas ref={ref} width={VIDEO_W} height={VIDEO_H} className="ds-preview" />;
}

function DilemmaStudio({ programId, onClose, onSaved }: { programId: string; onClose: () => void; onSaved: () => void }) {
  const [description, setDescription] = useState("");
  const [characters, setCharacters] = useState("");
  const [style, setStyle] = useState<StudioStyle>("notebook");
  /** "סגנון משלי": התמונה שהועלתה (תצוגה + base64 ל-AI) */
  const [customStyle, setCustomStyle] = useState<{ url: string; data: string } | null>(null);
  const [music, setMusic] = useState<StudioMusic>({ id: "soft" });
  useEffect(() => stopPreview, []);
  const [panelCount, setPanelCount] = useState(6);
  const [seconds, setSeconds] = useState(5);
  const [script, setScript] = useState<StudioScript | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [billingNote, setBillingNote] = useState(false);
  const [progress, setProgress] = useState(0);

  const setPanel = (i: number, patch: Partial<StudioPanel>) =>
    setScript((s) => (s ? { ...s, panels: s.panels.map((p, pi) => (pi === i ? { ...p, ...patch } : p)) } : s));

  async function makeScript() {
    if (!description.trim()) {
      setError("כתבו קודם מה קורה בדילמה.");
      return;
    }
    setError(null);
    setBusy("script");
    const { script: s, error: err } = await writeStudioScript({ description, characters, panels: panelCount });
    setBusy(null);
    if (err || !s) setError(err);
    else {
      // הצעות הצליל של ה-AI (אפשר לשנות)
      setScript({ ...s, panels: s.panels.map((p) => ({ ...p, sound: isEffect(p.sound) ? p.sound : "none" })) });
      if (isMusic(s.music)) setMusic({ id: s.music });
    }
  }

  async function draw(i: number, panels = script?.panels): Promise<string | null> {
    if (!script || !panels) return null;
    if (style === "custom" && !customStyle) {
      setError("בסגנון משלי צריך קודם להעלות תמונת דוגמה.");
      return null;
    }
    setBusy(`draw-${i}`);
    // עקביות דמויות: פאנל אחר שכבר צויר (הראשון שיש) נשלח כדוגמה לדמויות
    const refSrc = panels.find((p, pi) => pi !== i && p.image)?.image;
    const characterRef = refSrc ? await imageToJpegBase64(refSrc, 768) : null;
    const { image, error: err, billing } = await drawStudioPanel(panels[i].scene, style, {
      styleImage: style === "custom" ? customStyle?.data : null,
      characterRef,
    });
    setBusy(null);
    if (billing) {
      setBillingNote(true);
      return null;
    }
    if (err || !image) {
      setError(err);
      return null;
    }
    setPanel(i, { image });
    return image;
  }

  async function drawAll() {
    if (!script) return;
    setError(null);
    // עותק מקומי, כדי שכל פאנל יקבל את הציור הקודם כדוגמה לדמויות
    const panels = [...script.panels];
    for (let i = 0; i < panels.length; i++) {
      if (panels[i].image) continue;
      const img = await draw(i, panels);
      if (!img) break;
      panels[i] = { ...panels[i], image: img };
    }
  }

  async function save() {
    if (!script) return;
    if (!script.title.trim()) {
      setError("חסרה כותרת לדילמה.");
      return;
    }
    if (script.panels.some((p) => !p.image)) {
      setError("לכל פאנל צריך ציור - מה-AI או העלאה של ציור משלך.");
      return;
    }
    setError(null);
    setBusy("video");
    setProgress(0);
    try {
      stopPreview();
      const blob = await buildStudioVideo(style, script.panels, seconds, setProgress, music);
      setBusy("upload");
      const up = await uploadDilemmaVideo(new File([blob], "dilemma.webm", { type: "video/webm" }));
      if (up.error || !up.url) throw new Error(up.error ?? "העלאת הסרטון נכשלה");
      const err = await addDilemma({
        programId,
        title: script.title,
        summary: script.summary,
        profileText: script.profile_text,
        video: null,
        videoUrl: up.url,
      });
      if (err) throw new Error(err);
      setBusy(null);
      onSaved();
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const locked = busy !== null;

  return (
    <section className="ds-studio" aria-labelledby="ds-title">
      <header className="ds-studio__head">
        <h3 id="ds-title" className="lib-form__title">יצירת דילמה חדשה ב-AI</h3>
        <GlassButton variant="ghost" onClick={onClose} disabled={locked}>
          סגירה
        </GlassButton>
      </header>

      {/* שלב 1: תיאור */}
      <div className="lib-form">
        <label className="lib-field">
          <span>מה קורה בדילמה? (במילים שלך)</span>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="למשל: תלמידה בכיתה ד שמסיימת ראשונה, משתעממת ומתחילה לדבר, והמורה מעירה לה מול כולן"
          />
        </label>
        <label className="lib-field">
          <span>דמויות ושמות (לא חובה)</span>
          <input value={characters} onChange={(e) => setCharacters(e.target.value)} placeholder="למשל: התלמידה: רבקי" />
        </label>
        <div className="ds-row">
          <label className="lib-field">
            <span>סגנון</span>
            <select className="lib-select" value={style} onChange={(e) => setStyle(e.target.value as StudioStyle)}>
              {(Object.keys(STYLE_LABELS) as StudioStyle[]).map((k) => (
                <option key={k} value={k}>
                  {STYLE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="lib-field">
            <span>מספר פאנלים</span>
            <select className="lib-select" value={panelCount} onChange={(e) => setPanelCount(Number(e.target.value))}>
              {[4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="lib-field">
            <span>שניות לכל פאנל</span>
            <select className="lib-select" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
              {[3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        {style === "custom" && (
          <div className="ds-row ds-custom-style">
            {customStyle && <img src={customStyle.url} alt="תמונת הדוגמה לסגנון" />}
            <label className="ds-upload">
              {customStyle ? "החלפת תמונת הדוגמה" : "העלאת תמונת דוגמה לסגנון"}
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const url = URL.createObjectURL(f);
                  const data = await imageToJpegBase64(url, 1024);
                  if (data) setCustomStyle({ url, data });
                  else setError("התמונה לא נטענה. נסו קובץ אחר (jpg / png).");
                }}
              />
            </label>
            <p className="lib-form__note">הציורים יהיו בסגנון של התמונה הזו (צבעים, טכניקה, דמויות).</p>
          </div>
        )}
        <label className="lib-field">
          <span>מוזיקת רקע לכל הסרטון</span>
          <SoundPicker kind="music" value={music.id} file={music.file} seconds={seconds} onChange={(id, file) => setMusic({ id: id as MusicId | "file", file })} />
        </label>
        <div className="lib-form__actions">
          <GlassButton variant="primary" onClick={makeScript} loading={busy === "script"} disabled={locked}>
            {script ? "כתיבת תסריט חדש" : "כתיבת תסריט (AI)"}
          </GlassButton>
        </div>
        {busy === "script" && <p className="lib-form__note">ה-AI כותב את התסריט... עד דקה.</p>}
      </div>

      {/* שלב 2-3: התסריט והציורים */}
      {script && (
        <div className="lib-form">
          <label className="lib-field">
            <span>כותרת הדילמה</span>
            <input value={script.title} onChange={(e) => setScript({ ...script, title: e.target.value })} />
          </label>
          <label className="lib-field">
            <span>משפט קצר (במרכז השמש, שלב 3)</span>
            <input value={script.summary} onChange={(e) => setScript({ ...script, summary: e.target.value })} />
          </label>
          <label className="lib-field">
            <span>תיאור הדילמה (מסמנים עליו חוזקות וחסמים, שלב 4)</span>
            <textarea rows={5} value={script.profile_text} onChange={(e) => setScript({ ...script, profile_text: e.target.value })} />
          </label>

          <div className="lib-form__actions">
            <GlassButton variant="glass" onClick={drawAll} disabled={locked}>
              ציור כל הפאנלים (AI)
            </GlassButton>
          </div>
          {billingNote && (
            <p className="lib-form__error">
              ציור ב-AI דורש להפעיל חיוב על מפתח ה-Gemini. עד אז אפשר להעלות לכל פאנל ציור משלך (כפתור
              &quot;העלאת ציור&quot;), והסרטון ייבנה ממנו עם הבלונים בעברית.
            </p>
          )}

          <ol className="ds-panels">
            {script.panels.map((p, i) => (
              <li key={i} className="ds-panel">
                <PanelPreview style={style} panel={p} index={i} />
                <div className="ds-panel__fields">
                  <label className="lib-field">
                    <span>כיתוב (בפינה)</span>
                    <input value={p.caption} onChange={(e) => setPanel(i, { caption: e.target.value })} />
                  </label>
                  {[0, 1].map((bi) => (
                    <label key={bi} className="lib-field">
                      <span>בלון {bi + 1}</span>
                      <div className="ds-row">
                        <input
                          value={p.bubbles[bi]?.text ?? ""}
                          onChange={(e) => {
                            const bubbles = [...p.bubbles];
                            bubbles[bi] = { ...bubbleAt(p, bi), text: e.target.value };
                            setPanel(i, { bubbles });
                          }}
                        />
                        <select
                          className="lib-select"
                          value={p.bubbles[bi]?.kind ?? "speech"}
                          onChange={(e) => {
                            const bubbles = [...p.bubbles];
                            bubbles[bi] = { ...bubbleAt(p, bi), kind: e.target.value };
                            setPanel(i, { bubbles });
                          }}
                        >
                          <option value="speech">דיבור</option>
                          <option value="thought">מחשבה</option>
                        </select>
                        <select
                          className="lib-select"
                          value={p.bubbles[bi]?.side ?? "right"}
                          onChange={(e) => {
                            const bubbles = [...p.bubbles];
                            bubbles[bi] = { ...bubbleAt(p, bi), side: e.target.value };
                            setPanel(i, { bubbles });
                          }}
                        >
                          <option value="right">ימין</option>
                          <option value="center">אמצע</option>
                          <option value="left">שמאל</option>
                        </select>
                      </div>
                    </label>
                  ))}
                  <label className="lib-field">
                    <span>צליל בפאנל</span>
                    <SoundPicker
                      kind="effect"
                      value={p.sound ?? "none"}
                      file={p.soundFile}
                      seconds={seconds}
                      onChange={(id, file) => setPanel(i, { sound: id, soundFile: file })}
                    />
                  </label>
                  <details>
                    <summary className="ds-summary">תיאור הציור ל-AI (באנגלית)</summary>
                    <textarea rows={3} value={p.scene} onChange={(e) => setPanel(i, { scene: e.target.value })} dir="ltr" />
                  </details>
                  <div className="ds-row">
                    <GlassButton variant="glass" size="sm" onClick={() => draw(i)} loading={busy === `draw-${i}`} disabled={locked}>
                      {p.image ? "ציור מחדש (AI)" : "ציור (AI)"}
                    </GlassButton>
                    <label className="ds-upload">
                      העלאת ציור
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setPanel(i, { image: URL.createObjectURL(f) });
                        }}
                      />
                    </label>
                  </div>
                </div>
              </li>
            ))}
          </ol>

          {error && <p className="lib-form__error">{error}</p>}
          <div className="lib-form__actions">
            <GlassButton variant="primary" size="lg" onClick={save} loading={busy === "video" || busy === "upload"} disabled={locked}>
              יצירת הסרטון ושמירה בספרייה
            </GlassButton>
          </div>
          {busy === "video" && (
            <p className="lib-form__note">
              בונה את הסרטון... {Math.round(progress * 100)}% (בערך {script.panels.length * seconds} שניות). להשאיר את הלשונית פתוחה וגלויה.
            </p>
          )}
          {busy === "upload" && <p className="lib-form__note">מעלה את הסרטון ושומר את הדילמה...</p>}
        </div>
      )}
      {!script && error && <p className="lib-form__error">{error}</p>}
    </section>
  );
}

export default DilemmaStudio;
