-- סרטון ההסבר על הפרקטל בכל המסכים **במקביל** (2026-11-30, דרישת הלקוחה):
-- המסך הראשון שנפתח רושם את זמן ההתחלה, וכל שאר המסכים מצטרפים לאותה שנייה
-- בסרטון. כשהוא נגמר - כל המסכים עוברים יחד ל"ברוכות הבאות".
-- "הפעלת סרטון הפתיחה בכל המסכים" ב-/admin מאפס אותו לעכשיו.
alter table workshops add column if not exists intro_started_at timestamptz;

-- משך הסרטון (שניות) - כדי שגם מסך שהסינון חוסם אצלו את הסרטון יעבור יחד עם כולם
update program_stages
set content = jsonb_set(content, '{intro_duration_seconds}', to_jsonb(139.3))
where stage_number = 1;
