-- תיקון ניסוח של הלקוחה (2026-11-30): "מבינים ופותרים במקום מבינות, פותרות".
update program_stages
set content = replace(content::text, 'קודם מבינות. אחר כך פותרות.', 'קודם מבינים. אחר כך פותרים.')::jsonb
where stage_number = 6 and content::text like '%קודם מבינות%';
