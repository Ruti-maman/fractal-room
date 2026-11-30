-- סרטון ההסבר על הפרקטל (2026-11-30, דרישת הלקוחה): מתנגן במסך מלא לפני
-- "ברוכות הבאות" בכל המסכים, ובסיומו נפתח מסך הפתיחה. נשמר בתוכן שלב 1
-- (intro_video_url), ואפשר להחליף אותו ב-/admin. ריק = בלי סרטון פתיחה.
update program_stages
set content = jsonb_set(content, '{intro_video_url}',
  to_jsonb('https://zbgsishvublrwfzhiail.supabase.co/storage/v1/object/public/media/intro/fractal-intro.mp4'::text))
where stage_number = 1;

-- תמונה מתוך הסרטון (פריים ב-4.5 שניות): מוצגת כשהסינון חוסם את הסרטון,
-- כדי שיהיה ברור שהסרטון קיים. הקובץ באתר עצמו (public/brand) - תמונות לא נחסמות.
update program_stages
set content = jsonb_set(content, '{intro_poster_url}', to_jsonb('/brand/fractal-intro-poster.jpg'::text))
where stage_number = 1;
