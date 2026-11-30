import { useEffect, useRef } from "react";

/**
 * פס שמופיע מעל סרטון שלא נטען (2026-11-30, בקשת המפתחת): "אני רוצה לראות
 * חסימה של NetFree בהתחלה, לדעת שאמור להיות שם סרטון, וברגע שיפתחו - לראות".
 *
 * הסרטון עצמו נשאר במקומו, ולכן NetFree מציג עליו את מסך החסימה שלו (עם
 * "שלח בקשה לבדיקה"). כשיאשרו - הסרטון פשוט יתנגן שם. הפס יושב **למעלה**,
 * כדי לא להסתיר את הכפתור של NetFree שבמרכז, ונותן "המשך" כדי שהסדנה לא
 * תיתקע. אם לא לוחצים - ממשיכים לבד אחרי autoContinueMs.
 */
function BlockedVideoBar({
  title,
  onContinue,
  autoContinueMs = 60000,
}: {
  title: string;
  onContinue: () => void;
  autoContinueMs?: number;
}) {
  const cb = useRef(onContinue);
  cb.current = onContinue;
  useEffect(() => {
    const t = window.setTimeout(() => cb.current(), autoContinueMs);
    return () => window.clearTimeout(t);
  }, [autoContinueMs]);

  return (
    <div className="blocked-video-bar" role="alert">
      <div className="blocked-video-bar__text">
        <p className="blocked-video-bar__title">כאן מתנגן {title}</p>
        <p className="blocked-video-bar__sub">
          הסינון (NetFree) חוסם את הסרטון ברשת הזו. אחרי שיאשרו אותו - הוא יתנגן כאן.
        </p>
      </div>
      <button type="button" className="blocked-video-bar__btn" onClick={() => cb.current()}>
        המשך
      </button>
    </div>
  );
}

export default BlockedVideoBar;
