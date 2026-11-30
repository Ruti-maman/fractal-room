-- סבב תיקוני ניסוח של הלקוחה (2026-11-30): שלב 3 "מצוין." -> "אכן,",
-- שלב 6 "משהו אחר במקום זום".
update program_stages set content = replace(content::text, '{"text": "מצוין."}', '{"text": "אכן,"}')::jsonb where stage_number = 3;
update program_stages set content = replace(content::text, 'כנראה עוד לא עשיתם מספיק זום.', 'כנראה עוד לא העמקתם מספיק.')::jsonb where stage_number = 6;
