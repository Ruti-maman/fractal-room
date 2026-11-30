import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { getAdminWorkshop, restartIntroForAll } from "../lib/workshopActions";
import { dilemmaVideoSrc } from "../lib/dilemmaVideo";
import { GlassButton } from "./ui/Glass";
import { useToast } from "./ui/Toast";

/**
 * סרטון ההסבר על הפרקטל (2026-11-30) - מתנגן במסך מלא לפני "ברוכים הבאים"
 * בכל המסכים (IntroVideo). נשמר בתוכן שלב 1 של התוכנית (intro_video_url),
 * כך שהלקוחה מחליפה אותו כאן בלי מתכנתת.
 */
const MAX_MB = 50; // מגבלת העלאה של Supabase בתוכנית החינמית

function IntroVideoSettings() {
  const toast = useToast();
  const [programId, setProgramId] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { programId: pid } = await getAdminWorkshop();
    setProgramId(pid);
    if (!pid) return;
    const { data } = await supabase
      .from("program_stages")
      .select("content")
      .eq("program_id", pid)
      .eq("stage_number", 1)
      .maybeSingle();
    setUrl(((data?.content as { intro_video_url?: string } | null)?.intro_video_url as string | undefined) ?? null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /** אורך קובץ וידאו בשניות - נקרא מהקובץ עצמו בדפדפן, לפני ההעלאה */
  function readDuration(f: File): Promise<number | null> {
    return new Promise((resolve) => {
      const v = document.createElement("video");
      const objectUrl = URL.createObjectURL(f);
      const done = (d: number | null) => {
        URL.revokeObjectURL(objectUrl);
        resolve(d);
      };
      v.preload = "metadata";
      v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
      v.onerror = () => done(null);
      v.src = objectUrl;
    });
  }

  async function saveUrl(next: string | null, durationSec?: number | null) {
    if (!programId) return false;
    const { data } = await supabase
      .from("program_stages")
      .select("content")
      .eq("program_id", programId)
      .eq("stage_number", 1)
      .maybeSingle();
    const content = { ...((data?.content as Record<string, unknown> | null) ?? {}) };
    if (next) content.intro_video_url = next;
    else delete content.intro_video_url;
    // התמונה והמשך של הסרטון הקודם כבר לא מתאימים לסרטון חדש
    delete content.intro_poster_url;
    delete content.intro_duration_seconds;
    if (next && durationSec) content.intro_duration_seconds = Math.round(durationSec * 10) / 10;
    const { error } = await supabase
      .from("program_stages")
      .update({ content })
      .eq("program_id", programId)
      .eq("stage_number", 1);
    if (error) {
      toast(`לא נשמר: ${error.message}`, { tone: "danger" });
      return false;
    }
    setUrl(next);
    return true;
  }

  async function upload() {
    if (!file) return;
    if (file.size > MAX_MB * 1024 * 1024) {
      toast(`הסרטון גדול מ-${MAX_MB}MB. צריך לכווץ אותו קודם.`, { tone: "danger" });
      return;
    }
    setBusy(true);
    const durationSec = await readDuration(file);
    const ext = (file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `intro/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type || "video/mp4" });
    if (error) {
      setBusy(false);
      toast(`ההעלאה נכשלה: ${error.message}`, { tone: "danger" });
      return;
    }
    const { data } = supabase.storage.from("media").getPublicUrl(path);
    const ok = await saveUrl(data.publicUrl, durationSec);
    setBusy(false);
    if (ok) {
      setFile(null);
      toast("סרטון הפתיחה הוחלף.", { tone: "ok" });
    }
  }

  return (
    <section
      className="glass glass-brick glass-card"
      style={{ animation: "glass-in var(--ds-dur-slow) 160ms var(--ds-ease) both" }}
    >
      <h2 className="text-ink mb-1 text-center text-2xl font-extrabold">סרטון ההסבר על הפרקטל</h2>
      <p className="text-ink-2 mb-4 text-center leading-relaxed">
        מתנגן במסך מלא בכל המסכים, לפני &quot;ברוכים הבאים&quot;. בסיומו נפתח מסך הפתיחה.
      </p>

      {url ? (
        <video src={dilemmaVideoSrc(url) ?? url} controls preload="metadata" playsInline className="mb-4 w-full" />
      ) : (
        <p className="text-ink-3 mb-4 text-center font-bold">אין סרטון פתיחה - הסדנה מתחילה ישר ב&quot;ברוכים הבאים&quot;.</p>
      )}

      {url && (
        <div className="mb-5 flex flex-col items-center gap-2">
          <GlassButton
            variant="primary"
            size="lg"
            disabled={busy}
            onClick={async () => {
              const err = await restartIntroForAll();
              if (err) toast(`לא הופעל: ${err}`, { tone: "danger" });
              else toast("הסרטון מתחיל עכשיו בכל המסכים שבפתיחה.", { tone: "ok" });
            }}
          >
            הפעלת הסרטון בכל המסכים עכשיו
          </GlassButton>
          <p className="text-ink-3 text-center text-sm">
            מתנגן במקביל בכל המסכים שעוד בפתיחה (לפני &quot;התחילו&quot;), ובסיומו כולם עוברים יחד ל&quot;ברוכים הבאים&quot;.
          </p>
        </div>
      )}

      <div className="flex flex-col items-center gap-3">
        <label className="lib-field w-full">
          <span>{url ? "החלפת הסרטון" : "העלאת סרטון"} (עד {MAX_MB}MB)</span>
          <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className="flex flex-wrap justify-center gap-3">
          <GlassButton variant="primary" onClick={upload} loading={busy} disabled={!file || busy}>
            העלאה
          </GlassButton>
          {url && (
            <GlassButton
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                if (await saveUrl(null)) toast("סרטון הפתיחה הוסר.", { tone: "ok" });
              }}
            >
              הסרת הסרטון
            </GlassButton>
          )}
        </div>
      </div>
    </section>
  );
}

export default IntroVideoSettings;
