-- כל הסדנה בלשון זכר (2026-11-30, דרישת הלקוחה: "שכל הפרויקט יהיה בלשון זכר,
-- לא נקבה. רבים או יחיד כמו שיש, אבל בלשון זכר"). מחליף בתוכן השלבים בלבד.
-- דמויות בדילמות (תלמידה, מורה צעירה) נשארות כמו שהן - הן חלק מהסיפור.
update program_stages set content = replace(replace(replace(replace(replace(replace(content::text,
  'ברוכות הבאות לחדר פרקטל', 'ברוכים הבאים לחדר פרקטל'),
  'בחרנה שם מקורי', 'בחרו שם מקורי'),
  'פרטי המשתתפות', 'פרטי המשתתפים'),
  '"שלכן"', '"שלכם"'),
  'מהרעיון שלכן', 'מהרעיון שלכם'),
  'התחלקנה לשולחנות', 'התחלקו לשולחנות')::jsonb
where stage_number in (1, 2);

update program_stages set content = replace(replace(content::text,
  'שעולה לכן עכשיו', 'שעולה לכם עכשיו'),
  'לסייע לכן בהמשך', 'לסייע לכם בהמשך')::jsonb
where stage_number = 3;

update program_stages set content = replace(replace(replace(content::text,
  'אנחנו משנות את הצורניות', 'אנחנו משנים את הצורניות'),
  'כמורות לעתיד', 'כמורים לעתיד'),
  'מה אנחנו יכולות לשנות', 'מה אנחנו יכולים לשנות')::jsonb
where stage_number = 5;

update program_stages set content = replace(replace(replace(replace(replace(replace(content::text,
  'מה אנחנו יכולות לשנות', 'מה אנחנו יכולים לשנות'),
  'יש לכן 10 דקות', 'יש לכם 10 דקות'),
  'שזיהיתן', 'שזיהיתם'),
  'מי שהציעה אותו', 'מי שהציע אותו'),
  'עשיתן מספיק זום', 'עשיתם מספיק זום'),
  'אם כולן מסכימות מיד', 'אם כולם מסכימים מיד')::jsonb
where stage_number = 6;
