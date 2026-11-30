// Edge Function: "סטודיו דילמות" - יצירת סרטון דילמה חדש מתיאור (2026-11-30, בקשת הלקוחה:
// "המנהלת נכנסת לפאנל ניהול, כותבת מה היא רוצה שיהיה בסרטון, ומיוצר לה סרטון כמו הקיימים").
//
// הסרטונים בספרייה הם פאנלים מאוירים (קומיקס / ציור במחברת) עם בלוני דיבור בעברית.
// לכן:
//   action "script" - Gemini כותב תסריט: פאנלים, תיאור ציור באנגלית (למודל התמונות),
//                     והטקסט בעברית לבלונים ולכיתוב. וגם כותרת/משפט לשמש/תיאור לסימון.
//                     טקסט בלבד - עובד במפתח החינמי.
//   action "image"  - מצייר פאנל אחד, עם תמונת סגנון מהסרטונים הקיימים כדוגמה.
//                     **דורש חיוב פעיל על מפתח ה-Gemini** (בתוכנית החינמית המכסה לתמונות
//                     היא 0 - נבדק 2026-11-30). בלי חיוב מוחזר code "billing_required".
// הטקסט בעברית לא נכתב בתוך התמונה (מודלי תמונות טועים בעברית) - המסך מצייר אותו מעל.
// הכול רץ בשרת של סופאבייס - אין דומיין חדש שהמסכים בחדר פונים אליו (סעיף 9).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const API = "https://generativelanguage.googleapis.com/v1beta";
// המהיר קודם: פונקציה בתוכנית החינמית נקטעת אחרי 150 שניות (נתפס בבדיקה).
const TEXT_MODELS = ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash-lite"];
/** זמן מקסימלי לבקשה אחת ל-Gemini לפני שעוברים למודל הבא */
const TEXT_TIMEOUT_MS = 40_000;
// Pro קודם (2026-12-01): לפי ההשוואות הוא החזק ביותר בעקביות דמויות. יקר יותר (~50 אגורות
// לציור), ולכן אם הוא נכשל/איטי עוברים לזולים.
const IMAGE_MODELS = ["gemini-3-pro-image", "gemini-3.1-flash-image", "gemini-2.5-flash-image"];
const IMAGE_TIMEOUT_MS = 75_000;
const STORAGE = "https://zbgsishvublrwfzhiail.supabase.co/storage/v1/object/public/media/styles";

// ארבעת הסגנונות של סרטוני הספרייה (2026-12-01). "custom" = תמונת דוגמה שהמנהלת מעלה.
const STYLES: Record<string, { ref: string; prompt: string }> = {
  paper: {
    ref: `${STORAGE}/style-paper.jpg`,
    prompt:
      "Flat paper cut-out illustration, layered colored paper with soft subtle shadows, simple shapes, " +
      "pastel sky and warm wood tones, small cute characters with round faces, full-bleed scene (no frame).",
  },
  felt: {
    ref: `${STORAGE}/style-felt.jpg`,
    prompt:
      "Handmade felt and fabric craft style, visible stitched edges and fabric textures, burlap/linen background, " +
      "small cute felt doll characters, full-bleed scene (no frame).",
  },
  comic: {
    ref: `${STORAGE}/style-comic.jpg`,
    prompt:
      "Flat 2D comic-strip panel, thick black outlines, bold flat colors with halftone dot shading, " +
      "sunburst or solid colored background, cute cartoon characters with simple faces and rosy cheeks.",
  },
  notebook: {
    ref: `${STORAGE}/style-notebook.jpg`,
    prompt:
      "Hand-drawn colored-pencil sketch on lined notebook paper (light blue lines, red margin), " +
      "scribbly hatching, soft muted colors, simple cute characters.",
  },
};

// צניעות וקהל: סמינר חרדי. נשלח בכל ציור.
const MODESTY =
  "All characters are Orthodox Jewish girls and women in a girls' school: modest clothing only - " +
  "long sleeves, high collars, skirts well below the knee, no trousers; girls with braids or ponytails, " +
  "married women with covered hair. No boys or men. " +
  "School uniform as in the reference videos: pink long-sleeved blouse and burgundy/maroon pleated skirt. " +
  "Teachers wear a modest long dark-blue dress. No text, letters or words anywhere in the image. " +
  "Leave clear empty space in the upper part of the panel for speech bubbles that will be added later.";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function textJson(apiKey: string, prompt: string, schema: unknown) {
  let last = "";
  const started = Date.now();
  for (const model of TEXT_MODELS) {
    // לא מתחילים ניסיון חדש כשכבר עברו 100 שניות - שהפונקציה תספיק לענות
    if (Date.now() - started > 100_000) break;
    {
      let res: Response;
      try {
        res = await fetch(`${API}/models/${model}:generateContent?key=${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(TEXT_TIMEOUT_MS),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.7, responseMimeType: "application/json", responseSchema: schema },
          }),
        });
      } catch {
        last = `${model}: timeout`;
        continue;
      }
      if (!res.ok) {
        last = `${model} ${res.status}`;
        continue;
      }
      const data = await res.json();
      const raw = (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
      try {
        return JSON.parse(raw.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, ""));
      } catch {
        last = `${model}: bad JSON`;
      }
    }
  }
  throw new Error(`כתיבת התסריט נכשלה (${last})`);
}

// מזהי הצלילים - חייבים להתאים ל-src/lib/studioSounds.ts (הצלילים עצמם נוצרים בדפדפן)
const MUSIC_IDS = ["none", "soft", "playful", "tension"];
const EFFECT_IDS = ["none", "bell", "clock", "murmur", "knock", "whoosh", "chime", "writing"];

const SCRIPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    summary: { type: "STRING" },
    profile_text: { type: "STRING" },
    music: { type: "STRING", enum: MUSIC_IDS },
    panels: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          scene: { type: "STRING" },
          caption: { type: "STRING" },
          sound: { type: "STRING", enum: EFFECT_IDS },
          bubbles: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { text: { type: "STRING" }, kind: { type: "STRING" }, side: { type: "STRING" } },
              required: ["text", "kind", "side"],
            },
          },
        },
        required: ["scene", "caption", "sound", "bubbles"],
      },
    },
  },
  required: ["title", "summary", "profile_text", "music", "panels"],
};

async function writeScript(apiKey: string, b: Record<string, unknown>) {
  const panels = Math.min(8, Math.max(3, Number(b.panels) || 6));
  const prompt = [
    "את/ה כותב/ת תסריט לסרטון דילמה פדגוגית קצר לסדנה למורות ולמתכשרות בסמינר חרדי לבנות.",
    "הסרטון בנוי מפאנלים מאוירים (כמו רצועת קומיקס), בלי דיבור מוקלט - רק בלוני דיבור/מחשבה וכיתוב קצר.",
    `תיאור הדילמה מהמנהלת: ${String(b.description ?? "")}`,
    b.characters ? `דמויות ושמות: ${String(b.characters)}` : "",
    `מספר פאנלים: בדיוק ${panels}.`,
    "הפאנלים מספרים את הסיטואציה בלי לפתור אותה: מה קורה, מה המורה עושה, איך התלמידות מגיבות. הפאנל האחרון משאיר את השאלה פתוחה.",
    "לכל פאנל:",
    "- scene: תיאור הציור **באנגלית** למודל תמונות: מי בפאנל, מה עושים, תנוחות והבעות, מה ברקע. תאר את הדמויות בעקביות (אותו מראה בכל פאנל: צבע שיער, צמות, צבע חולצה). בלי טקסט בתמונה.",
    "- caption: כיתוב קצר בעברית לפינת הפאנל (למשל: \"עוד עשרים דקות לשיעור...\"), או מחרוזת ריקה.",
    "- bubbles: 0-2 בלונים בעברית, כל אחד עד 8 מילים. kind = speech או thought. side = right / left / center (איפה הדמות שמדברת).",
    "- sound: אפקט קולי שמתאים לפאנל: bell (צלצול בית ספר), clock (תקתוק שעון - המתנה/שעמום), murmur (רחש כיתה/רעש), knock (דפיקה בדלת), whoosh (מעבר/הפתעה), chime (רגע של הבנה), writing (כתיבה בעיפרון), או none.",
    "- music (פעם אחת לכל הסרטון): soft (רגוע/רגשי), playful (קליל/יומיומי), tension (מתח/קונפליקט), או none.",
    "בנוסף, לסדנה עצמה:",
    "- title: כותרת קצרה לדילמה, 2-6 מילים.",
    "- summary: משפט אחד או שניים, עד 140 תווים, שמסתיים בשאלה פדגוגית פתוחה.",
    "- profile_text: תיאור עובדתי של המצב, 6-9 משפטים (550-750 תווים), בגוף שלישי, שכולל גם חוזקות וגם קשיים/חסמים, כל אחד במשפט נפרד. בלי פתרונות.",
    "כל הטקסט בעברית תקנית, בלי ניקוד ובלי אימוג'י. התוכן צנוע ומתאים לסמינר חרדי.",
  ].filter(Boolean).join("\n");
  const out = await textJson(apiKey, prompt, SCRIPT_SCHEMA);
  out.panels = (out.panels ?? []).slice(0, panels);
  return out;
}

async function toBase64(url: string): Promise<string | null> {
  const r = await fetch(url);
  if (!r.ok) return null;
  const bytes = new Uint8Array(await r.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}

async function drawPanel(apiKey: string, b: Record<string, unknown>) {
  // "custom": תמונת הסגנון מגיעה מהדפדפן (המנהלת העלתה), בלי תיאור סגנון קבוע
  const custom = String(b.style) === "custom" && typeof b.style_image === "string";
  const style = custom ? null : STYLES[String(b.style)] ?? STYLES.comic;
  const ref = custom ? String(b.style_image) : await toBase64(style!.ref);
  // עקביות דמויות: הפאנל הראשון שכבר צויר נשלח כדוגמה לדמויות
  const charRef = typeof b.character_ref === "string" && b.character_ref ? String(b.character_ref) : null;
  const prompt =
    `Draw ONE wide 16:9 illustration panel for a short educational story video. Match the art style of the FIRST reference image exactly ` +
    `(technique, line weight, colors, textures, character design), but draw a NEW scene: ${String(b.scene ?? "")}\n` +
    (style ? `Style: ${style.prompt}\n` : "") +
    (charRef
      ? "The SECOND reference image is an earlier panel of this same story: keep the SAME characters - identical faces, " +
        "hair color and hairstyle, clothing and proportions - so they are clearly recognizable as the same people.\n"
      : "") +
    MODESTY;
  const parts: unknown[] = [{ text: prompt }];
  if (ref) parts.push({ inline_data: { mime_type: custom ? String(b.style_mime || "image/jpeg") : "image/jpeg", data: ref } });
  if (charRef) parts.push({ inline_data: { mime_type: "image/jpeg", data: charRef } });

  let sawQuota = false;
  let last = "";
  const started = Date.now();
  for (const model of IMAGE_MODELS) {
    // שהפונקציה תספיק לענות לפני הקטיעה של 150 שניות
    if (Date.now() - started > 70_000) break;
    let res: Response;
    try {
      res = await fetch(`${API}/models/${model}:generateContent?key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9" } },
        }),
      });
    } catch {
      last = `${model}: timeout`;
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 429 && /quota|billing/i.test(body)) sawQuota = true;
      last = `${model} ${res.status}`;
      continue;
    }
    const data = await res.json();
    const img = (data?.candidates?.[0]?.content?.parts ?? []).find(
      (p: { inlineData?: { data: string; mimeType: string } }) => p.inlineData?.data,
    );
    if (img) return { image: img.inlineData.data, mime: img.inlineData.mimeType || "image/png" };
    last = `${model}: no image (${data?.candidates?.[0]?.finishReason ?? "?"})`;
  }
  if (sawQuota) {
    return {
      error: "ציור הפאנלים דורש להפעיל חיוב על מפתח ה-Gemini. עד אז אפשר להעלות ציור משלך לכל פאנל.",
      code: "billing_required",
    };
  }
  return { error: `הציור נכשל (${last})`, code: "failed" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return json({ error: "חסר GEMINI_API_KEY בהגדרות הפרויקט" }, 500);
  try {
    const b = await req.json();
    if (b.action === "script") return json(await writeScript(apiKey, b));
    if (b.action === "image") {
      const r = await drawPanel(apiKey, b);
      return json(r, "error" in r ? 402 : 200);
    }
    return json({ error: "action לא מוכר" }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
