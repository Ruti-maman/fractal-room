import { useEffect, useState } from "react";
import { useDilemmaLibrary } from "../hooks/useDilemmas";
import { getAdminWorkshop, setWorkshopDilemma } from "../lib/workshopActions";
import { dilemmaVideoSrc } from "../lib/dilemmaVideo";
import { GlassButton } from "./ui/Glass";
import { InlineNotice } from "./ui/Feedback";
import { useToast } from "./ui/Toast";
import GlassModal from "./ui/GlassModal";
import {
  addDilemma,
  deleteDilemma,
  describeDilemmaVideo,
  updateDilemma,
  uploadDilemmaVideo,
  type DilemmaTexts,
} from "../lib/libraryActions";
import type { Dilemma } from "../types/dilemma";
import DilemmaStudio from "./DilemmaStudio";

/**
 * ספריית הדילמות (2026-11-19, דרישת הלקוחה):
 *   "ספריית דילמות, מסך ראשוני שמרוכזים בו כל הדילמות, ויש אפשרות לבחור את
 *    הדילמה שתוביל את הסדנה."
 *
 * כל הדילמות של התוכנית ככרטיסים: הסרטון (אפשר לצפות בו ישר מהכרטיס),
 * הכותרת והמשפט המסכם. "בחירה" שומרת את הדילמה על ההפעלה הפעילה
 * (workshops.dilemma_id) - והמסכים בחדר מתעדכנים לבד. "סדנה חדשה" ממשיכה
 * עם הדילמה שנבחרה (startNewWorkshop).
 */
function DilemmaLibrary() {
  const toast = useToast();
  const [info, setInfo] = useState<{ workshopId: string | null; programId: string | null; dilemmaId: string | null }>(
    { workshopId: null, programId: null, dilemmaId: null },
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const { dilemmas, loading, reload } = useDilemmaLibrary(info.programId ?? undefined);

  // הוספה ומחיקה (2026-11-25, דרישת הלקוחה)
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [studio, setStudio] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    const err = await deleteDilemma(toDelete.id);
    setDeleting(false);
    if (err) {
      toast(err, { tone: "danger" });
      return;
    }
    if (toDelete.id === info.dilemmaId) setInfo((s) => ({ ...s, dilemmaId: null }));
    setToDelete(null);
    await reload();
    toast("הדילמה נמחקה.", { tone: "ok" });
  }

  // נטען מחדש כל כמה שניות: אחרי "סדנה חדשה" באותו דף, הכרטיס המסומן ו"הדילמה
  // שמובילה את הסדנה" מראים את הסדנה הפעילה עכשיו, לא את זו מטעינת הדף
  useEffect(() => {
    const load = () =>
      getAdminWorkshop().then((r) => {
        setError(r.error);
        setInfo((s) =>
          s.workshopId === r.workshopId && s.programId === r.programId && s.dilemmaId === r.dilemmaId
            ? s
            : { workshopId: r.workshopId, programId: r.programId, dilemmaId: r.dilemmaId },
        );
      });
    load();
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, []);

  async function choose(id: string) {
    setSaving(id);
    const err = await setWorkshopDilemma(id);
    setSaving(null);
    if (err) {
      toast(`הבחירה לא נשמרה: ${err}`, { tone: "danger" });
      return;
    }
    setInfo((s) => ({ ...s, dilemmaId: id }));
    toast("הדילמה נבחרה. המסכים בחדר מתעדכנים.", { tone: "ok" });
  }

  const chosen = dilemmas.find((d) => d.id === info.dilemmaId);

  return (
    <section className="dl-library" aria-labelledby="dl-title">
      <header className="dl-head">
        <h2 id="dl-title" className="dl-title">
          <span className="dl-title__sq" aria-hidden="true" />
          ספריית הדילמות
        </h2>
        <p className="dl-sub">
          {chosen ? (
            <>
              הדילמה שמובילה את הסדנה: <b>{chosen.title}</b>
            </>
          ) : (
            "בחרו את הדילמה שתוביל את הסדנה."
          )}
        </p>
      </header>

      {error && (
        <InlineNotice tone="danger" title="לא הצלחנו לטעון את הסדנה">
          {error}
        </InlineNotice>
      )}

      {!loading && dilemmas.length === 0 && !error && (
        <InlineNotice tone="warn" title="הספרייה ריקה">
          עוד אין דילמות בתוכנית הזו (supabase/add_dilemmas.sql).
        </InlineNotice>
      )}

      <ol className="dl-grid">
        {dilemmas.map((d, i) => {
          const isChosen = d.id === info.dilemmaId;
          if (editingId === d.id && info.programId) {
            return (
              <li key={d.id} className="dl-card dl-card--add">
                <DilemmaForm
                  programId={info.programId}
                  initial={d}
                  onCancel={() => setEditingId(null)}
                  onSaved={async () => {
                    setEditingId(null);
                    await reload();
                    toast("הדילמה עודכנה. המסכים בחדר מתעדכנים.", { tone: "ok" });
                  }}
                />
              </li>
            );
          }
          return (
            <li key={d.id} className={`dl-card${isChosen ? " is-chosen" : ""}`}>
              <div className="dl-card__media">
                {d.video_url ? (
                  // #t=6 - פריים מתוך הסרטון כתמונת כרטיס, לפני שמנגנים
                  <video src={`${dilemmaVideoSrc(d.video_url)}#t=6`} controls preload="metadata" playsInline />
                ) : (
                  <span className="dl-card__novideo">אין סרטון</span>
                )}
              </div>
              <div className="dl-card__body">
                <span className="dl-card__num">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="dl-card__title">{d.title}</h3>
                {d.summary && <p className="dl-card__summary">{d.summary}</p>}
              </div>
              <div className="dl-card__foot">
                <button
                  type="button"
                  className="dl-card__delete"
                  onClick={() => setToDelete({ id: d.id, title: d.title })}
                  aria-label={`מחיקת ${d.title}`}
                >
                  מחיקה
                </button>
                <button
                  type="button"
                  className="dl-card__delete"
                  onClick={() => setEditingId(d.id)}
                  aria-label={`עריכת ${d.title}`}
                >
                  עריכה / ניסוח מהסרטון
                </button>
                {isChosen ? (
                  <span className="dl-card__chosen">✓ הדילמה של הסדנה</span>
                ) : (
                  <GlassButton
                    variant="primary"
                    onClick={() => choose(d.id)}
                    loading={saving === d.id}
                    disabled={saving !== null}
                  >
                    בחירה
                  </GlassButton>
                )}
              </div>
            </li>
          );
        })}
        <li className="dl-card dl-card--add">
          {adding && info.programId ? (
            <DilemmaForm
              programId={info.programId}
              onCancel={() => setAdding(false)}
              onSaved={async () => {
                setAdding(false);
                await reload();
                toast("הדילמה נוספה לספרייה.", { tone: "ok" });
              }}
            />
          ) : (
            <button type="button" className="dl-add" onClick={() => setAdding(true)} disabled={!info.programId}>
              <span className="dl-add__plus" aria-hidden="true">+</span>
              הוספת דילמה
            </button>
          )}
        </li>
        <li className="dl-card dl-card--add">
          <button type="button" className="dl-add" onClick={() => setStudio(true)} disabled={!info.programId || studio}>
            <span className="dl-add__plus" aria-hidden="true">✦</span>
            יצירת דילמה חדשה ב-AI
            <span className="dl-add__sub">מתארים את הסיטואציה, ומקבלים סרטון באותו סגנון</span>
          </button>
        </li>
      </ol>

      {studio && info.programId && (
        <DilemmaStudio
          programId={info.programId}
          onClose={() => setStudio(false)}
          onSaved={async () => {
            setStudio(false);
            await reload();
            toast("הדילמה החדשה נוספה לספרייה.", { tone: "ok" });
          }}
        />
      )}

      <GlassModal
        open={toDelete !== null}
        tone="danger"
        title="למחוק את הדילמה?"
        description={toDelete ? `"${toDelete.title}" תימחק מהספרייה. אם היא הדילמה של הסדנה, הסדנה תחזור לתוכן הרגיל של השלבים.` : undefined}
        confirmLabel="מחיקה"
        confirmLoading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </section>
  );
}

/**
 * טופס דילמה - חדשה או עריכה: כותרת, משפט לשמש (שלב 3), תיאור לסימון
 * (שלב 4, וממנו טבלת הסנכרון), סרטון (שלב 2).
 *
 * סנכרון סרטון-טקסט (2026-11-30, דרישת הלקוחה): "ניסוח מהסרטון" מעלה את
 * הסרטון ומבקש מה-AI לצפות בו ולנסח את שלושת הטקסטים, כדי שהכתוב בתוכנה
 * יתאים בדיוק למה שרואים בהסרטה. השדות מתמלאים לבדיקה ועריכה לפני שמירה,
 * וגם שמירה עם שדות ריקים מנסחת אותם אוטומטית מהסרטון.
 */
function DilemmaForm({
  programId,
  initial,
  onCancel,
  onSaved,
}: {
  programId: string;
  initial?: Dilemma;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [profileText, setProfileText] = useState(initial?.profile_text ?? "");
  const [video, setVideo] = useState<File | null>(null);
  // הסרטון שכבר נמצא ב-Storage (של דילמה קיימת, או שהועלה לצורך הניסוח)
  const [videoUrl, setVideoUrl] = useState<string | null>(initial?.video_url ?? null);
  const [videoChanged, setVideoChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** מוודא שהסרטון ב-Storage ומחזיר את הכתובת שלו */
  async function ensureVideoUrl(): Promise<string | null> {
    if (video && !videoChanged && videoUrl) return videoUrl;
    if (video) {
      const up = await uploadDilemmaVideo(video);
      if (up.error || !up.url) {
        setError(up.error ?? "העלאת הסרטון נכשלה.");
        return null;
      }
      setVideoUrl(up.url);
      setVideoChanged(false);
      return up.url;
    }
    return videoUrl;
  }

  /** ה-AI צופה בסרטון ומנסח. מחזיר את הטקסטים (וגם ממלא את השדות). */
  async function writeFromVideo(): Promise<DilemmaTexts | null> {
    setError(null);
    setAiNote(null);
    setAiBusy(true);
    const url = await ensureVideoUrl();
    if (!url) {
      setAiBusy(false);
      if (!video) setError("קודם בחרו קובץ סרטון.");
      return null;
    }
    const { texts, error: err } = await describeDilemmaVideo({ videoUrl: url, titleHint: title });
    setAiBusy(false);
    if (err || !texts) {
      setError(err);
      return null;
    }
    if (!title.trim()) setTitle(texts.title);
    setSummary(texts.summary);
    setProfileText(texts.profile_text);
    setAiNote("הטקסטים נוסחו מתוך הסרטון. עברו עליהם, תקנו אם צריך ושמרו.");
    return texts;
  }

  async function save() {
    setError(null);
    let t = title;
    let s = summary;
    let p = profileText;
    // שדות ריקים + יש סרטון - מנסחים אוטומטית מהסרטון, כדי שלא תישמר דילמה לא מסונכרנת
    if ((!s.trim() || !p.trim()) && (video || videoUrl)) {
      const texts = await writeFromVideo();
      if (!texts) return;
      t = t.trim() || texts.title;
      s = s.trim() || texts.summary;
      p = p.trim() || texts.profile_text;
    }
    if (!t.trim()) {
      setError("חסרה כותרת לדילמה.");
      return;
    }
    setSaving(true);
    const url = await ensureVideoUrl();
    if ((video && !url)) {
      setSaving(false);
      return;
    }
    const err = initial
      ? await updateDilemma(initial.id, { title: t, summary: s, profileText: p, videoUrl: url })
      : await addDilemma({ programId, title: t, summary: s, profileText: p, video: null, videoUrl: url });
    setSaving(false);
    if (err) setError(err);
    else onSaved();
  }

  const busy = saving || aiBusy;

  return (
    <form
      className="lib-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3 className="lib-form__title">{initial ? "עריכת דילמה" : "דילמה חדשה"}</h3>
      <label className="lib-field">
        <span>{initial ? "החלפת סרטון (לא חובה)" : "סרטון הדילמה (שלב 2)"}</span>
        <input
          type="file"
          accept="video/*"
          onChange={(e) => {
            setVideo(e.target.files?.[0] ?? null);
            setVideoChanged(true);
          }}
        />
      </label>
      <div className="lib-form__actions">
        <GlassButton
          variant="glass"
          type="button"
          onClick={() => writeFromVideo()}
          loading={aiBusy}
          disabled={busy || (!video && !videoUrl)}
        >
          ניסוח הטקסטים מהסרטון (AI)
        </GlassButton>
      </div>
      {aiBusy && <p className="lib-form__note">ה-AI צופה בסרטון ומנסח... זה לוקח בערך דקה.</p>}
      {aiNote && !aiBusy && <p className="lib-form__note">{aiNote}</p>}
      <label className="lib-field">
        <span>כותרת</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="lib-field">
        <span>משפט קצר (במרכז השמש, שלב 3)</span>
        <input value={summary} onChange={(e) => setSummary(e.target.value)} />
      </label>
      <label className="lib-field">
        <span>תיאור הדילמה (מסמנים עליו חוזקות וחסמים, שלב 4)</span>
        <textarea rows={7} value={profileText} onChange={(e) => setProfileText(e.target.value)} />
      </label>
      {error && <p className="lib-form__error">{error}</p>}
      <div className="lib-form__actions">
        <GlassButton variant="primary" type="submit" loading={saving} disabled={busy}>
          שמירה
        </GlassButton>
        <GlassButton variant="ghost" type="button" onClick={onCancel} disabled={busy}>
          ביטול
        </GlassButton>
      </div>
    </form>
  );
}

export default DilemmaLibrary;
