import { useEffect, useRef, useState } from "react";
import AutoPlayVideo from "./AutoPlayVideo";
import { primeAudio } from "../lib/audioUnlock";
import { requestKioskPermissions } from "../hooks/useKioskMode";
import { dilemmaVideoSrc } from "../lib/dilemmaVideo";

/**
 * סרטון ההסבר על הפרקטל (2026-11-30, דרישת הלקוחה):
 *   "סרטון ההסבר על הפרקטל צריך להיות ההתחלה ממש, ומיד בסיומו לפתוח את
 *    הממשק בכל המחשבים" - "מופיע על מסך מלא לפני ה'ברוכות הבאות' בכל המסכים".
 *
 * מכסה את כל המסך, מתנגן פעם אחת, ובסיומו (onDone) נפתח מסך הפתיחה.
 * הכתובת מגיעה מתוכן שלב 1 (intro_video_url) - מחליפים ב-/admin.
 *
 * קול: לפני נגיעה ראשונה הדפדפן מנגן רק מושתק (סעיף 2 ב-CLAUDE.md). אז מוצגת
 * בקשה גדולה לגעת במסך - והנגיעה מחזירה את הקול ומתחילה את הסרטון מההתחלה
 * (AutoPlayVideo), ובאותה נגיעה נפתחות גם הרשאות הקול/מסך מלא של כל הסדנה.
 *
 * רשת ביטחון: שגיאת טעינה, או סרטון שלא נגמר אחרי MAX_MS - ממשיכים הלאה, כדי
 * שסרטון תקול לעולם לא ינעל את הסדנה.
 */
const MAX_MS = 6 * 60 * 1000;

function IntroVideo({ src, onDone }: { src: string; onDone: () => void }) {
  const [blocked, setBlocked] = useState(false);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone();
  };

  useEffect(() => {
    const t = window.setTimeout(finish, MAX_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="intro-video"
      onPointerDown={() => {
        primeAudio();
        requestKioskPermissions();
      }}
    >
      <AutoPlayVideo
        src={dilemmaVideoSrc(src) ?? src}
        fill
        loop={false}
        controls={false}
        onEnded={finish}
        onError={finish}
        onSoundBlockedChange={setBlocked}
        className="intro-video__media"
      />
      {blocked && (
        <div className="intro-video__tap" aria-live="polite">
          <span className="intro-video__tap-dot" aria-hidden="true" />
          געו במסך להפעלת הסרטון עם קול
        </div>
      )}
      <button type="button" className="intro-video__skip" onClick={finish}>
        דילוג
      </button>
    </div>
  );
}

export default IntroVideo;
