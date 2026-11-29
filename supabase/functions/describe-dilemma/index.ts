// Edge Function: "צופה" בסרטון דילמה ומנסחת ממנו את הטקסטים של הסדנה
// (2026-11-30, דרישת הלקוחה: "צריך לסנכרן בין הדילמה בהסרטה לדילמה הכתובה
// בתוכנה וכן בטבלת הסנכרון - דיברנו שייווצר מחיבור ב-AI").
//
// מקבלת video_url (סרטון שכבר עלה ל-Storage) ומחזירה:
//   title        - כותרת קצרה (כרטיס הספרייה, מסך הסרטון בשלב 2)
//   summary      - המשפט שבמרכז השמש בשלב 3 (מסתיים בשאלה)
//   profile_text - התיאור שמסמנים עליו חוזקות וחסמים בשלב 4 (וממנו טבלת הסנכרון)
// אם נשלח גם dilemma_id - הטקסטים נשמרים ישר על הדילמה.
//
// הסרטונים גדולים (7-21MB) - יותר ממה ש-Gemini מקבלת inline - ולכן הם
// עולים דרך ה-File API של Gemini. הכול קורה בשרת של סופאבייס: אין דומיין
// חדש שהמסכים בחדר פונים אליו (סעיף 9 ב-CLAUDE.md).

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const API = "https://generativelanguage.googleapis.com";
const MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
const TRANSIENT = new Set([429, 500, 502, 503, 504]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const FOREIGN_SCRIPT = /[^א-תװ-״\s\p{P}\p{S}0-9A-Za-z]/gu;
function hasForeignScript(text: string): boolean {
  return new RegExp(FOREIGN_SCRIPT.source, "u").test(text.normalize("NFKC"));
}

/** מעלה את הסרטון ל-File API של Gemini ומחכה שיהיה מוכן לשימוש */
async function uploadToGemini(apiKey: string, bytes: Uint8Array, mime: string): Promise<{ uri: string; name: string }> {
  const start = await fetch(`${API}/upload/v1beta/files?key=${apiKey}`, {
    method: "POST",
    headers: {
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.length),
      "X-Goog-Upload-Header-Content-Type": mime,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: "dilemma" } }),
  });
  const uploadUrl = start.headers.get("x-goog-upload-url");
  if (!start.ok || !uploadUrl) throw new Error(`Gemini upload start failed (${start.status}): ${(await start.text()).slice(0, 200)}`);

  const up = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Length": String(bytes.length),
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
    },
    body: bytes,
  });
  if (!up.ok) throw new Error(`Gemini upload failed (${up.status}): ${(await up.text()).slice(0, 200)}`);
  const file = (await up.json()).file as { name: string; uri: string; state?: string };

  // וידאו עובר עיבוד אצל Gemini לפני שאפשר לשאול עליו
  let state = file.state;
  for (let i = 0; i < 45 && state !== "ACTIVE"; i++) {
    if (state === "FAILED") throw new Error("Gemini לא הצליחה לעבד את הסרטון");
    await new Promise((r) => setTimeout(r, 2000));
    const res = await fetch(`${API}/v1beta/${file.name}?key=${apiKey}`);
    if (res.ok) state = (await res.json()).state;
  }
  if (state !== "ACTIVE") throw new Error("עיבוד הסרטון אצל Gemini לקח יותר מדי זמן");
  return { uri: file.uri, name: file.name };
}

interface DilemmaTexts {
  title: string;
  summary: string;
  profile_text: string;
}

const PROMPT = [
  "את/ה עוזר/ת פדגוגי/ת בסדנה למורות ולמתכשרות להוראה בסמינר חרדי.",
  "צפה/י בסרטון הדילמה המצורף (תמונה, דיבור וכתוביות) ונסח/י ממנו בדיוק את מה שקורה בו - בלי להמציא פרטים שאינם בסרטון.",
  "החזר/י JSON עם שלושה שדות:",
  'title - כותרת קצרה וקולעת לדילמה, 2-6 מילים (למשל: "שיינדי מסיימת ראשונה").',
  'summary - משפט אחד או שניים, עד 140 תווים: מה המצב, ובסופו שאלה פדגוגית פתוחה (למשל: "שיינדי מסיימת ראשונה, ואין לה מה לעשות. אז היא מדברת, וכל הכיתה איתה. מה עושים עם הזמן שנשאר?").',
  "profile_text - תיאור עובדתי של המצב, 6-9 משפטים קצרים (550-750 תווים), בגוף שלישי ובזמן הווה.",
  "  התיאור משמש את המורות לסמן בו חוזקות (בירוק) וחסמים (באדום), ולכן חייב לכלול גם חוזקות אמיתיות",
  "  (של התלמידות, הכיתה או המורה) וגם קשיים וחסמים - כל אחד במשפט נפרד וברור. בלי פתרונות, בלי שיפוט ובלי מסקנות.",
  "כתבו בעברית תקנית בלבד, בלי ניקוד, בלי אימוג'י ובלי תווים מכתב אחר. שמות בנות כמו בסרטון.",
].join("\n");

async function askGemini(apiKey: string, fileUri: string, mime: string, hint: string): Promise<DilemmaTexts> {
  const body = JSON.stringify({
    contents: [
      {
        parts: [
          { file_data: { mime_type: mime, file_uri: fileUri } },
          { text: PROMPT + (hint ? `\nהכותרת שנתנה המנחה לסרטון (להתחשב בה): ${hint}` : "") },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.3,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          summary: { type: "STRING" },
          profile_text: { type: "STRING" },
        },
        required: ["title", "summary", "profile_text"],
      },
    },
  });

  let lastErr = "";
  for (const model of MODELS) {
    for (let t = 1; t <= 2; t++) {
      const res = await fetch(`${API}/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (!res.ok) {
        lastErr = `${model} ${res.status}: ${(await res.text()).slice(0, 200)}`;
        console.error("Gemini error", lastErr);
        if (!TRANSIENT.has(res.status)) break;
        await new Promise((r) => setTimeout(r, 1500 * t));
        continue;
      }
      const data = await res.json();
      const raw: string = (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
      try {
        const cleaned = raw.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim();
        const parsed = JSON.parse(cleaned) as DilemmaTexts;
        const out = {
          title: String(parsed.title ?? "").trim(),
          summary: String(parsed.summary ?? "").trim(),
          profile_text: String(parsed.profile_text ?? "").trim(),
        };
        if (!out.summary || !out.profile_text) throw new Error("empty");
        if (hasForeignScript(out.title + out.summary + out.profile_text)) {
          lastErr = `${model}: foreign script`;
          continue;
        }
        return out;
      } catch {
        lastErr = `${model}: bad JSON ${raw.slice(0, 200)}`;
        console.error(lastErr);
      }
    }
  }
  throw new Error(`ה-AI לא הצליח לנסח: ${lastErr}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  let geminiFile: string | null = null;
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  try {
    const { video_url, dilemma_id, title_hint } = await req.json();
    if (!apiKey) return json({ error: "חסר GEMINI_API_KEY בהגדרות הפרויקט" }, 500);

    const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

    let url: string | null = video_url ?? null;
    let hint: string = title_hint ?? "";
    if (!url && dilemma_id) {
      const { data } = await supabase.from("dilemmas").select("video_url, title").eq("id", dilemma_id).maybeSingle();
      url = (data?.video_url as string | null) ?? null;
      hint = hint || ((data?.title as string | null) ?? "");
    }
    if (!url) return json({ error: "לדילמה הזו אין סרטון" }, 400);

    const videoRes = await fetch(url);
    if (!videoRes.ok) return json({ error: `הורדת הסרטון נכשלה (${videoRes.status})` }, 502);
    const mime = (videoRes.headers.get("content-type") || "video/mp4").split(";")[0];
    const bytes = new Uint8Array(await videoRes.arrayBuffer());

    const file = await uploadToGemini(apiKey, bytes, mime.startsWith("video/") ? mime : "video/mp4");
    geminiFile = file.name;
    const texts = await askGemini(apiKey, file.uri, mime.startsWith("video/") ? mime : "video/mp4", hint);

    if (dilemma_id) {
      const { error } = await supabase
        .from("dilemmas")
        .update({ summary: texts.summary, profile_text: texts.profile_text })
        .eq("id", dilemma_id);
      if (error) return json({ error: `השמירה נכשלה: ${error.message}` }, 500);
    }
    return json(texts);
  } catch (err) {
    console.error(err);
    return json({ error: String(err instanceof Error ? err.message : err) }, 500);
  } finally {
    // לא משאירים את הסרטון אצל Google
    if (geminiFile && apiKey) {
      fetch(`${API}/v1beta/${geminiFile}?key=${apiKey}`, { method: "DELETE" }).catch(() => {});
    }
  }
});
