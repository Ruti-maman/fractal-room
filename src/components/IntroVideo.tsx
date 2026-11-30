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

/** כמה זמן מוצג מסך "הסרטון חסום" לפני שממשיכים לבד (יש גם כפתור "המשך") */
const FAILED_NOTICE_MS = 20000;

function IntroVideo({ src, poster, onDone }: { src: string; poster?: string; onDone: () => void }) {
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
      {/* כשחסום - מסירים את הסרטון: NetFree מלביש על סרטון חסום שכבה משלו
          ("שלח בקשה לבדיקה") שהסתירה את מסך ההסבר ואת כפתור ההמשך. את
          הבקשה לבדיקה שולחים מ-/admin, שם הסרטונים מוצגים בנגן רגיל. */}
      {!failed && <AutoPlayVideo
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
        poster={poster}
        className="intro-video__media"
      />}
      {/* הסרטון חסום (NetFree): התמונה מהסרטון על כל המסך + הסבר וכפתור
          המשך - כדי שיהיה ברור שהסרטון קיים ורק הסינון מונע אותו */}
      {failed && (
        <div className="intro-video__failed" role="alert">
          {poster && <img className="intro-video__failed-poster" src={poster} alt="" />}
          <div className="intro-video__failed-box">
            <p className="intro-video__failed-title">סרטון ההסבר על הפרקטל</p>
            <p className="intro-video__failed-text">
              הסרטון לא יכול להתנגן ברשת הזו - הסינון (NetFree) חוסם סרטונים עד לאישור.
            </p>
            <button type="button" className="intro-video__continue" onClick={finish}>
              המשך לסדנה
            </button>
          </div>
        </div>
      )}
      {blocked && !failed && (
        <div className="intro-video__tap" aria-live="polite">
          <span className="intro-video__tap-dot" aria-hidden="true" />
          געו במסך להפעלת הסרטון עם קול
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
