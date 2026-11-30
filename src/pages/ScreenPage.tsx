import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useScreenData } from "../hooks/useScreenData";
import { useProgramStages } from "../hooks/useProgramStages";
import { useDilemma } from "../hooks/useDilemmas";
import { applyDilemma } from "../lib/applyDilemma";
import { useKioskMode } from "../hooks/useKioskMode";
import StageRouter from "../components/StageRouter";
import RoomScreen from "../components/RoomScreen";
import IntroVideo from "../components/IntroVideo";
import { EmptyState, ErrorState, LoadingState, GlassButton } from "../components/ui";
import { startIntroIfEmpty, startNewWorkshop } from "../lib/workshopActions";

const VALID_SCREENS = [1, 2, 3, 4];
/** המסך הרביעי - פלזמה משותפת לכל החדר, לא קבוצה (RoomScreen). */
const ROOM_SCREEN = 4;

/*
 * כניסה מקישור (2026-11-25, דרישת הלקוחה: "כשנכנסים לסדנה מתוך אחד הקישורים
 * להגיע להתחלה ולא לאמצע, אבל אם נכנסים שוב באמצע סדנה - למקום האחרון").
 * סדנה שהסתיימה (כל הקבוצות בשלב האחרון) או שאין בה פעילות כבר STALE_HOURS
 * שעות - נחשבת ישנה, ומי שנכנס מקבל בחירה: סדנה חדשה מההתחלה, או להמשיך.
 * לא פותחים סדנה חדשה לבד: "סדנה חדשה" מוחקת את הנתונים של הקודמת, ולכן זו
 * תמיד לחיצה מפורשת. סדנה פעילה ועדכנית - חוזרים בדיוק למקום, כמו קודם.
 */
const STALE_HOURS = 3;

function ScreenPage() {
  useKioskMode();
  const { screenNumber: screenNumberParam } = useParams<{
    screenNumber: string;
  }>();
  const screenNumber = Number(screenNumberParam);
  const { loading, workshop, myGroup, allGroups, advanceMyStage, goBackStage } =
    useScreenData(screenNumber);
  const { stages: programStages, loading: programStagesLoading } = useProgramStages(workshop?.program_id);
  // הדילמה שנבחרה מהספרייה ב-/admin נכנסת לתוכן של שלבים 2-4 (applyDilemma)
  const { dilemma, loading: dilemmaLoading } = useDilemma(workshop?.dilemma_id);
  const stages = useMemo(() => applyDilemma(programStages, dilemma), [programStages, dilemma]);
  const stagesLoading = programStagesLoading || dilemmaLoading;

  // השלב הקיים הבא / הקודם בתוכנית. המספרים לא בהכרח רציפים (שלב 9 הוסר),
  // ולכן לא מוסיפים/מחסירים 1 - אחרת הקבוצה נוחתת על שלב שלא קיים.
  const stageNumbers = stages.map((s) => s.stage_number).sort((a, b) => a - b);
  const current = myGroup?.current_stage ?? 0;
  const nextStage = stageNumbers.find((n) => n > current);
  const previousStage = [...stageNumbers].reverse().find((n) => n < current);

  // התאוששות: קבוצה שכבר נתקעה על שלב שלא קיים בתוכנית (למשל 9, מלפני
  // התיקון) ממשיכה לבד לשלב הקיים הבא, בלי מסך שגיאה.
  // "להמשיך מאיפה שעצרנו" - נזכר לסדנה הזו בלבד (בדפדפן הזה)
  const [resumeChosen, setResumeChosen] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem("fractal-resume");
    } catch {
      return null;
    }
  });
  const [starting, setStarting] = useState(false);

  /*
    סרטון ההסבר על הפרקטל - "ההתחלה ממש", במסך מלא לפני "ברוכות הבאות",
    **בכל המסכים במקביל** (2026-11-30, דרישת הלקוחה: "בסיומו לפתוח את הממשק
    בכל המחשבים"). זמן ההתחלה משותף (workshops.intro_started_at): המסך הראשון
    שמגיע לפתיחה רושם אותו, וכל שאר המסכים מצטרפים לאותה שנייה בסרטון. כשהזמן
    מגיע לסוף הסרטון - כולם עוברים יחד ל"ברוכות הבאות". מסך שנפתח אחרי
    שהסרטון נגמר - ישר ל"ברוכות הבאות". /admin יכול להפעיל אותו מחדש לכולם.
  */
  const introContent = stages.find((s) => s.stage_number === 1)?.content as
    | { intro_video_url?: string; intro_poster_url?: string; intro_duration_seconds?: number }
    | undefined;
  const introUrl = introContent?.intro_video_url;
  const introPoster = introContent?.intro_poster_url;
  const introDuration = introContent?.intro_duration_seconds;
  const roomAtOpening =
    screenNumber === ROOM_SCREEN && allGroups.length > 0 && allGroups.every((g) => g.current_stage <= 1);
  const groupAtOpening = screenNumber !== ROOM_SCREEN && myGroup?.current_stage === 1;
  const atOpening = roomAtOpening || groupAtOpening;
  const introStartedAt = workshop?.intro_started_at ?? null;
  // המסך הראשון בפתיחה רושם את זמן ההתחלה (רק אם עוד ריק - כתיבה אחת לכולם)
  const [localIntroStart, setLocalIntroStart] = useState<string | null>(null);
  // ?intro=1 (תצוגה מקדימה) - מתחיל מרגע פתיחת הדף, לא נוגע במסד
  const [previewStart] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (!workshop || !introUrl || !atOpening || introStartedAt || localIntroStart) return;
    const now = new Date().toISOString();
    setLocalIntroStart(now);
    startIntroIfEmpty(workshop.id, now);
  }, [workshop, introUrl, atOpening, introStartedAt, localIntroStart]);
  const effectiveIntroStart = introStartedAt ?? localIntroStart;
  // סיום/דילוג מקומי - לפי זמן ההתחלה, כך שהפעלה מחדש מ-/admin מציגה שוב
  const [introDoneFor, setIntroDoneFor] = useState<string | null>(null);
  const introEnded =
    !!effectiveIntroStart &&
    !!introDuration &&
    Date.now() - new Date(effectiveIntroStart).getTime() >= introDuration * 1000;
  const showIntro =
    !!introUrl && atOpening && !!effectiveIntroStart && introDoneFor !== effectiveIntroStart && !introEnded;
  const lastStage = stageNumbers[stageNumbers.length - 1];
  const lastActivity = Math.max(
    workshop ? new Date(workshop.created_at).getTime() : 0,
    ...allGroups.map((g) => (g.stage_started_at ? new Date(g.stage_started_at).getTime() : 0)),
  );
  const finished = allGroups.length > 0 && lastStage !== undefined && allGroups.every((g) => g.current_stage >= lastStage);
  const stale = !!workshop && allGroups.length > 0 && (finished || Date.now() - lastActivity > STALE_HOURS * 3600_000);
  const askFresh = stale && screenNumber !== ROOM_SCREEN && resumeChosen !== workshop?.id;

  const stuckOnMissingStage =
    !stagesLoading && !!myGroup && stageNumbers.length > 0 && !stageNumbers.includes(current) && nextStage !== undefined;
  useEffect(() => {
    if (stuckOnMissingStage && nextStage !== undefined) advanceMyStage(nextStage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stuckOnMissingStage, nextStage]);

  // כתובת כמו /screen/7 או /screen/abc - עדיף מסך שמסביר מה לעשות על פני
  // ניסיון להתחבר לקבוצה שלא קיימת ואז "אין הפעלה פעילה" מבלבל.
  if (!VALID_SCREENS.includes(screenNumber)) {
    return (
      <ErrorState
        title="כתובת מסך לא תקינה"
        description="בסדנה יש ארבעה מסכים: שלושה לקבוצות (1-3) ומסך משותף לחדר (4)."
        detail={`הכתובת שהתקבלה: /screen/${screenNumberParam}`}
      />
    );
  }

  if (loading || stagesLoading) {
    return <LoadingState title="מתחבר..." description="טוען..." />;
  }

  // אין הפעלה פעילה במסד - זה המצב הרגיל לפני שנפתחה סדנה, לא תקלה.
  if (!workshop) {
    return (
      <EmptyState
        title="אין סדנה פעילה"
        description="כדי להתחיל, פתחו סדנה חדשה במסך הניהול. שלושת המסכים יתאפסו ויתחילו משלב 1."
        icon="hourglass"
      >
        <GlassButton
          variant="primary"
          icon="settings"
          onClick={() => {
            window.location.href = "/admin";
          }}
        >
          למסך הניהול
        </GlassButton>
      </EmptyState>
    );
  }

  // סרטון ההסבר על הפרקטל - לפני הכול (גם לפני "ברוכות הבאות")
  const previewingLoop = screenNumber === ROOM_SCREEN && new URLSearchParams(location.search).has("loop");
  // ?intro=1 - תצוגה מקדימה של סרטון הפתיחה בכל מסך, בלי לפתוח סדנה חדשה
  const previewIntro = new URLSearchParams(location.search).get("intro") === "1" && introDoneFor !== "preview";
  if (introUrl && previewIntro) {
    return (
      <IntroVideo
        src={introUrl}
        poster={introPoster}
        startedAt={previewStart}
        durationSec={introDuration}
        onDone={() => setIntroDoneFor("preview")}
      />
    );
  }
  if (showIntro && effectiveIntroStart && !askFresh && !previewingLoop) {
    return (
      <IntroVideo
        key={effectiveIntroStart}
        src={introUrl!}
        poster={introPoster}
        startedAt={effectiveIntroStart}
        durationSec={introDuration}
        onDone={() => setIntroDoneFor(effectiveIntroStart)}
      />
    );
  }

  // המסך הרביעי: לא קבוצה - מציג את כל החדר (בלי myGroup, בלי "הבא")
  if (screenNumber === ROOM_SCREEN) {
    // תוכן "room" של כל שלב (program_stages.content.room) - הטקסטים של המסך הרביעי
    const roomContent = Object.fromEntries(
      stages.map((st) => [st.stage_number, (st.content as { room?: { title?: string } } | null)?.room]),
    );
    // תוכן שלב 2 - הטיפים, "כלל הפרקטל" ו"מי בחדר" מוצגים גם במסך הגדול
    const stage2Content = stages.find((st) => st.stage_number === 2)?.content as
      | { identification?: Record<string, unknown>; room?: Record<string, unknown> }
      | null
      | undefined;
    return (
      <RoomScreen
        allGroups={allGroups}
        stageNumbers={stageNumbers}
        skipWaitScreens={workshop.skip_wait_screens}
        roomContent={roomContent}
        stage2Content={stage2Content ?? undefined}
        stage6Content={
          (stages.find((st) => st.stage_number === 6)?.content as
            | { tips_title?: string; tips?: { title: string; text: string }[]; fractal_title?: string; fractal_text?: string }
            | null
            | undefined) ?? undefined
        }
      />
    );
  }

  if (askFresh) {
    return (
      <EmptyState
        title={finished ? "הסדנה הקודמת הסתיימה" : "הסדנה הקודמת לא פעילה כבר כמה שעות"}
        description="להתחיל סדנה חדשה מההתחלה? הנתונים של הסדנה הקודמת יימחקו - אם צריך אותם, אפשר לייצא אותם קודם במסך הניהול."
        icon="hourglass"
      >
        <GlassButton
          variant="primary"
          disabled={starting}
          onClick={async () => {
            setStarting(true);
            const { error } = await startNewWorkshop();
            if (error) {
              setStarting(false);
              window.alert(error);
            }
            // שלושת המסכים עוברים לסדנה החדשה לבד (useScreenData)
          }}
        >
          {starting ? "פותחות סדנה חדשה..." : "סדנה חדשה מההתחלה"}
        </GlassButton>
        <GlassButton
          variant="glass"
          onClick={() => {
            try {
              sessionStorage.setItem("fractal-resume", workshop.id);
            } catch {
              // בלי אחסון - הבחירה תישאר רק עד הרענון
            }
            setResumeChosen(workshop.id);
          }}
        >
          להמשיך מאיפה שעצרנו
        </GlassButton>
      </EmptyState>
    );
  }

  // יש הפעלה, אבל אין קבוצה שמשויכת למסך הזה - כאן זו כן תקלת נתונים.
  if (!myGroup) {
    return (
      <ErrorState
        title={`לא נמצאה קבוצה למסך ${screenNumber}`}
        description="הסדנה פעילה, אבל אין קבוצה שמשויכת למסך הזה. פתיחת סדנה חדשה במסך הניהול תיצור מחדש את שלוש הקבוצות."
        retryLabel="לרענן את המסך"
        onRetry={() => window.location.reload()}
      />
    );
  }

  return (
    <StageRouter
      screenNumber={screenNumber}
      myGroup={myGroup}
      allGroups={allGroups}
      stages={stages}
      workshopId={workshop.id}
      workshopCreatedAt={workshop.created_at}
      sharedStageStartedAt={workshop.shared_stage_started_at}
      sharedStageNumber={workshop.shared_stage_number}
      onAdvance={() => advanceMyStage(nextStage)}
      onGoBack={() => goBackStage(previousStage)}
      skipWaitScreens={workshop.skip_wait_screens}
    />
  );
}

export default ScreenPage;
