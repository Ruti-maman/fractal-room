import { useEffect, useRef, useState } from "react";
import AutoPlayVideo from "./AutoPlayVideo";
import BlockedVideoBar from "./BlockedVideoBar";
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
 * סרטון חסום (NetFree): הסרטון נשאר במקומו, כך ש-NetFree מציג עליו את מסך
 * החסימה שלו ("שלח בקשה לבדיקה") - ורואים שכאן אמור להיות סרטון. מעליו
 * BlockedVideoBar עם "המשך". כשיאשרו - הסרטון יתנגן כאן כרגיל.
 *
 * רשת ביטחון: סרטון שלא נגמר אחרי MAX_MS - ממשיכים הלאה.
 */
const MAX_MS = 6 * 60 * 1000;

function IntroVideo({ src, poster, onDone }: { src: string; poster?: string; onDone: () => void }) {
  const [blocked, setBlocked] = useState(false);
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
        onError={() => setFailed(true)}
        onSoundBlockedChange={setBlocked}
        poster={poster}
        className="intro-video__media"
      />
      {failed && <BlockedVideoBar title="סרטון ההסבר על הפרקטל" onContinue={finish} />}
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
