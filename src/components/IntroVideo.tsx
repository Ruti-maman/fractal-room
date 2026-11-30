import { useEffect, useRef, useState } from "react";
import BlockedVideoBar from "./BlockedVideoBar";
import { primeAudio } from "../lib/audioUnlock";
import { requestKioskPermissions } from "../hooks/useKioskMode";
import { dilemmaVideoSrc } from "../lib/dilemmaVideo";

/**
 * סרטון ההסבר על הפרקטל - **בכל המסכים במקביל** (2026-11-30, דרישת הלקוחה):
 *   "סרטון ההסבר על הפרקטל צריך להיות ההתחלה ממש, ומיד בסיומו לפתוח את
 *    הממשק בכל המחשבים" - על מסך מלא, לפני "ברוכות הבאות", בכל המסכים.
 *
 * סנכרון: כל המסכים מקבלים את אותו startedAt (workshops.intro_started_at).
 * כל מסך מחשב איפה הסרטון אמור להיות עכשיו (עכשיו פחות startedAt), קופץ לשם,
 * ומתקן את עצמו אם הוא סוטה ביותר משנייה וחצי. כשהזמן מגיע לסוף הסרטון -
 * כל המסכים עוברים יחד ל"ברוכות הבאות" (onDone). מסך שרוענן באמצע חוזר
 * לאותה נקודה בדיוק.
 *
 * קול: דפדפן מנגן עם קול רק אחרי נגיעה (סעיף 2 ב-CLAUDE.md). אם נחסם -
 * מנגנים מושתק (כדי שהסנכרון יימשך) עם בקשה לגעת, והנגיעה מחזירה את הקול
 * **בלי** לחזור להתחלה (כדי לא לצאת מהסנכרון).
 *
 * סרטון חסום (NetFree): נשאר במקומו, ו-NetFree מציג עליו את מסך החסימה שלו,
 * עם BlockedVideoBar מעליו. המסך ממשיך יחד עם כולם בסוף הסרטון (לפי
 * durationSec), או מוקדם יותר ב"המשך".
 */
const DRIFT_SEC = 1.5;

function IntroVideo({
  src,
  poster,
  startedAt,
  durationSec,
  onDone,
}: {
  src: string;
  poster?: string;
  /** מתי הסרטון התחיל - משותף לכל המסכים */
  startedAt: string;
  /** משך הסרטון בשניות (מהתוכן). אם חסר - נלקח מהסרטון עצמו כשהוא נטען. */
  durationSec?: number;
  onDone: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const done = useRef(false);
  const startRef = useRef(startedAt);
  startRef.current = startedAt;
  const durRef = useRef<number | undefined>(durationSec);
  if (durationSec) durRef.current = durationSec;

  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  /** איפה הסרטון אמור להיות עכשיו, בשניות */
  const elapsed = () => Math.max(0, (Date.now() - new Date(startRef.current).getTime()) / 1000);

  // ניגון: קודם עם קול; אם נחסם - מושתק (מותר תמיד) עם בקשה לגעת
  async function play() {
    const v = videoRef.current;
    if (!v) return;
    v.muted = false;
    try {
      await v.play();
      setSoundBlocked(false);
    } catch {
      v.muted = true;
      v.play().catch(() => {});
      setSoundBlocked(true);
    }
  }

  // סנכרון: כל חצי שנייה - האם נגמר, והאם צריך לתקן מיקום
  useEffect(() => {
    const tick = () => {
      const e = elapsed();
      const dur = durRef.current;
      if (dur && e >= dur) {
        finishRef.current();
        return;
      }
      const v = videoRef.current;
      if (v && v.readyState >= 1 && Math.abs(v.currentTime - e) > DRIFT_SEC) {
        v.currentTime = e;
      }
    };
    tick();
    const t = window.setInterval(tick, 500);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="intro-video"
      onPointerDown={() => {
        primeAudio();
        requestKioskPermissions();
        // נגיעה מחזירה את הקול - בלי לחזור להתחלה, כדי להישאר בסנכרון
        const v = videoRef.current;
        if (v && v.muted && !failed) {
          v.muted = false;
          v.play()
            .then(() => setSoundBlocked(false))
            .catch(() => {
              v.muted = true;
              v.play().catch(() => {});
            });
        }
      }}
    >
      <video
        ref={videoRef}
        src={dilemmaVideoSrc(src) ?? src}
        poster={poster}
        playsInline
        autoPlay
        preload="auto"
        className="intro-video__media"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (!durRef.current && Number.isFinite(v.duration)) durRef.current = v.duration;
          const pos = elapsed();
          if (durRef.current && pos >= durRef.current) {
            finish();
            return;
          }
          v.currentTime = pos;
          void play();
        }}
        onEnded={finish}
        onError={() => setFailed(true)}
      />
      {failed && (
        <BlockedVideoBar
          title="סרטון ההסבר על הפרקטל"
          onContinue={finish}
          // ממשיכים יחד עם כל המסכים - בסוף הסרטון (הטיימר שלמעלה), כאן רק רשת ביטחון
          autoContinueMs={10 * 60 * 1000}
        />
      )}
      {soundBlocked && !failed && (
        <div className="intro-video__tap" aria-live="polite">
          <span className="intro-video__tap-dot" aria-hidden="true" />
          געו במסך להפעלת הקול
        </div>
      )}
      {!failed && (
        <button type="button" className="intro-video__skip" onClick={finish}>
          דילוג
        </button>
      )}
    </div>
  );
}

export default IntroVideo;
