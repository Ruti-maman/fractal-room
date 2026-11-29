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

/** כמה זמן מוצגת ההודעה "הסרטון לא נטען" לפני שממשיכים */
const FAILED_NOTICE_MS = 6000;

function IntroVideo({ src, onDone }: { src: string; onDone: () => void }) {
  const [blocked, setBlocked] = useState(false);
  // הסרטון לא נטען (בפועל: NetFree חוסם קובצי וידאו - HTTP 418). במקום לדלג
  // בשקט - הודעה ברורה לכמה שניות, ואז ממשיכים, כדי שיהיה ברור מה קרה.
  const [failed, setFailed] = useState(false);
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
        onError={() => {
          setFailed(true);
          window.setTimeout(finish, FAILED_NOTICE_MS);
        }}
        onSoundBlockedChange={setBlocked}
        className="intro-video__media"
      />
      {failed && (
        <div className="intro-video__failed" role="alert">
          <p className="intro-video__failed-title">סרטון ההסבר על הפרקטל לא נטען</p>
          <p className="intro-video__failed-text">
            ייתכן שהסינון ברשת חוסם סרטונים. ממשיכים לסדנה בעוד כמה שניות...
          </p>
        </div>
      )}
      {blocked && !failed && (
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
