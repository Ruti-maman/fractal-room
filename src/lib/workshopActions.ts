import { supabase } from "./supabase";

/**
 * מוצאת את התוכנית (program) שההפעלה החדשה תרוץ עליה, בשלושה מדרגים:
 *
 * 1. ההפעלה הפעילה - המקרה הרגיל, ממשיכים עם אותה תוכנית.
 * 2. אם אין פעילה: ההפעלה האחרונה שהייתה, בכל סטטוס. זה קורה אחרי שמסיימים
 *    סדנה, או אחרי ניקוי נתוני בדיקה - ואז אין שום סיבה שלא נוכל להתחיל מחדש.
 * 3. אם אין אף הפעלה (מסד נקי לגמרי): התוכנית הראשונה בטבלת programs.
 *
 * בלי המדרגים האלה "סדנה חדשה" נופל ברגע שאין הפעלה פעילה, והמערכת נתקעת
 * במצב שאי אפשר לצאת ממנו דרך הממשק.
 */
async function findProgramId(): Promise<{ programId: string | null; activeId: string | null; error: string | null }> {
  const { data: active, error: activeError } = await supabase
    .from("workshops")
    .select("id, program_id")
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (activeError) return { programId: null, activeId: null, error: activeError.message };
  if (active) return { programId: active.program_id, activeId: active.id, error: null };

  const { data: last } = await supabase
    .from("workshops")
    .select("program_id")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last?.program_id) return { programId: last.program_id, activeId: null, error: null };

  const { data: program } = await supabase
    .from("programs")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (program?.id) return { programId: program.id, activeId: null, error: null };

  return {
    programId: null,
    activeId: null,
    error: "אין אף תוכנית במסד הנתונים. צריך להריץ את קובצי ה-seed שבתיקיית supabase.",
  };
}

/**
 * מוחקת הפעלה קודמת על כל מה שנתלה בה: משתתפות, תשובות, מדיה, קבוצות.
 * הסדר חשוב - משתתפות תלויות בקבוצות, ולכן הן נמחקות ראשונות.
 */
async function deleteWorkshop(workshopId: string): Promise<string | null> {
  const { data: groups, error: groupsError } = await supabase
    .from("groups")
    .select("id")
    .eq("workshop_id", workshopId);
  if (groupsError) return groupsError.message;

  const groupIds = (groups ?? []).map((g) => g.id);
  if (groupIds.length > 0) {
    const { error } = await supabase.from("participants").delete().in("group_id", groupIds);
    if (error) return error.message;
  }

  for (const table of ["responses", "media"] as const) {
    const { error } = await supabase.from(table).delete().eq("workshop_id", workshopId);
    if (error) return error.message;
  }

  const { error: gError } = await supabase.from("groups").delete().eq("workshop_id", workshopId);
  if (gError) return gError.message;

  const { error: wError } = await supabase.from("workshops").delete().eq("id", workshopId);
  return wError ? wError.message : null;
}

/**
 * יוצרת הפעלה חדשה ומאפסת את שלושת המסכים לשלב 1.
 *
 * **ההפעלות הקודמות נמחקות לגמרי** - לפי בקשה מפורשת של הלקוחה, כדי שמסד
 * הנתונים לא יתמלא בשאריות בדיקה. זה שינוי ממה שתוכנן במקור בסעיף 6
 * ב-CLAUDE.md ("הנתונים הישנים נשמרים"), ולכן לפני הסדנה האמיתית חייבים
 * ייצוא נתונים - אחרת לחיצה על "סדנה חדשה" אחרי סדנה אמיתית מוחקת הכול.
 */
export async function startNewWorkshop(dilemmaId?: string | null): Promise<{ error: string | null }> {
  const { programId, error: findError } = await findProgramId();
  if (findError || !programId) return { error: findError ?? "לא נמצאה תוכנית." };

  // הדילמה שנבחרה בספרייה עוברת להפעלה החדשה (אלא אם נבחרה אחרת במפורש)
  let chosenDilemma = dilemmaId;
  if (chosenDilemma === undefined) {
    const { data: active } = await supabase
      .from("workshops")
      .select("dilemma_id")
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    chosenDilemma = (active?.dilemma_id as string | null | undefined) ?? null;
  }

  // מחיקת כל ההפעלות הקודמות (כולל הפעילה), עם כל הנתונים שלהן
  const { data: previous, error: listError } = await supabase.from("workshops").select("id");
  if (listError) return { error: listError.message };
  for (const w of previous ?? []) {
    const error = await deleteWorkshop(w.id);
    if (error) return { error };
  }

  const { data: newWorkshop, error: createError } = await supabase
    .from("workshops")
    .insert({ program_id: programId, status: "active", dilemma_id: chosenDilemma })
    .select("id")
    .single();
  if (createError || !newWorkshop) return { error: createError?.message ?? "יצירת ההפעלה נכשלה." };

  const { error: groupsError } = await supabase.from("groups").insert(
    [1, 2, 3].map((screen_number) => ({
      workshop_id: newWorkshop.id,
      screen_number,
      current_stage: 1,
      // זמן ההתחלה נקבע כבר עכשיו, כדי שהטיימר של שלב 1 ירוץ מהרגע שהסדנה
      // נפתחת ולא יישאר ריק עד הלחיצה הראשונה.
      stage_started_at: new Date().toISOString(),
    })),
  );
  if (groupsError) return { error: groupsError.message };

  // ניקוי ההקלטות שנשמרו כקבצים בפרויקט מהפעלות קודמות. קיים רק בשרת
  // הפיתוח (ראו vite-plugin-local-clips.ts); באתר שבענן הקריאה פשוט נכשלת
  // בשקט ואין מה לנקות שם.
  try {
    await fetch(`/__clips/cleanup?keep=${newWorkshop.id}`, { method: "POST" });
  } catch {
    // אין תוסף/אין שרת פיתוח - לא קריטי.
  }

  return { error: null };
}

/**
 * סרטון ההסבר על הפרקטל במקביל בכל המסכים: המסך הראשון שמגיע לפתיחה רושם
 * את זמן ההתחלה - רק אם עוד ריק, כדי שכל המסכים יצטרפו לאותו זמן (ראו ScreenPage).
 */
export async function startIntroIfEmpty(workshopId: string, startedAt: string) {
  await supabase
    .from("workshops")
    .update({ intro_started_at: startedAt })
    .eq("id", workshopId)
    .is("intro_started_at", null)
    .then();
}

/** "הפעלת סרטון הפתיחה בכל המסכים" ב-/admin - מתחיל אותו מחדש לכולם, עכשיו. */
export async function restartIntroForAll(): Promise<string | null> {
  const { error } = await supabase
    .from("workshops")
    .update({ intro_started_at: new Date().toISOString() })
    .eq("status", "active");
  return error ? error.message : null;
}

/** ההפעלה הפעילה (או האחרונה) והתוכנית שלה - למסך ספריית הדילמות ב-/admin. */
export async function getAdminWorkshop(): Promise<{
  workshopId: string | null;
  programId: string | null;
  dilemmaId: string | null;
  error: string | null;
}> {
  const { programId, activeId, error } = await findProgramId();
  if (error) return { workshopId: null, programId: null, dilemmaId: null, error };
  if (!activeId) return { workshopId: null, programId, dilemmaId: null, error: null };
  const { data } = await supabase.from("workshops").select("dilemma_id").eq("id", activeId).maybeSingle();
  return { workshopId: activeId, programId, dilemmaId: (data?.dilemma_id as string | null) ?? null, error: null };
}

/**
 * בוחרת את הדילמה שתוביל את הסדנה הפעילה. המסכים מתעדכנים לבד (realtime על
 * workshops), כך שאפשר לבחור גם אחרי שהמסכים בחדר כבר פתוחים.
 */
export async function setWorkshopDilemma(dilemmaId: string | null): Promise<string | null> {
  /*
    תמיד על הסדנה שפעילה **ברגע הלחיצה** (באג שנתפס 2026-11-30): קודם נשמר
    מזהה הסדנה מטעינת /admin. אחרי "סדנה חדשה" באותו דף, הבחירה נכתבה על
    הסדנה הישנה שכבר נמחקה - "נבחרה" הוצג, אבל המסכים נשארו על הדילמה הקודמת.
    .select() - כדי לוודא שבאמת עודכנה שורה, ולא רק שלא הייתה שגיאה.
  */
  const { data, error } = await supabase
    .from("workshops")
    .update({ dilemma_id: dilemmaId })
    .eq("status", "active")
    .select("id");
  if (error) return error.message;
  if (!data || data.length === 0) return "אין סדנה פעילה. פתחו סדנה חדשה ואז בחרו דילמה.";
  return null;
}
