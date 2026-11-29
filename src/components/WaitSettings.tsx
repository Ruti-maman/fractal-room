import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { GlassButton } from "./ui/Glass";
import { InlineNotice } from "./ui/Feedback";
import { useToast } from "./ui/Toast";

/**
 * "לא לחכות לכל המחשבים" (2026-11-30, דרישת הלקוחה):
 *   "חשוב מאוד שתהיה בממשק ניהול אפשרות שהמחשב לא יחכה לכל המחשבים - מחשב
 *    אחד נשבר וזה יוצר הרבה באגים, גם כשניסיתי להיכנס ממחשב אחר"
 *
 * לכל מסך: מתג "לא לחכות למסך הזה" (workshops.skip_wait_screens). שאר המסכים
 * לא ייעצרו בגללו במסכי ההמתנה ("ממתינים לשאר הצוותים", "מי בחדר").
 * "אף מחשב לא מחכה" = כל מסך ממשיך בקצב שלו לגמרי.
 * ובנוסף - העברת מסך לשלב מסוים, כדי להחזיר מחשב חלופי בדיוק למקום.
 */

interface GroupRow {
  id: string;
  screen_number: number;
  name: string | null;
  current_stage: number;
}

const SCREENS = [1, 2, 3];

function WaitSettings() {
  const toast = useToast();
  const [workshopId, setWorkshopId] = useState<string | null>(null);
  const [skip, setSkip] = useState<number[]>([]);
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [stageNumbers, setStageNumbers] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const { data: w } = await supabase
      .from("workshops")
      .select("id, program_id, skip_wait_screens")
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    setLoaded(true);
    if (!w) {
      setWorkshopId(null);
      return;
    }
    setWorkshopId(w.id);
    setSkip((w.skip_wait_screens as number[] | null) ?? []);
    const [{ data: g }, { data: st }] = await Promise.all([
      supabase.from("groups").select("id, screen_number, name, current_stage").eq("workshop_id", w.id),
      supabase.from("program_stages").select("stage_number").eq("program_id", w.program_id),
    ]);
    setGroups(((g as GroupRow[] | null) ?? []).sort((a, b) => a.screen_number - b.screen_number));
    setStageNumbers(((st ?? []) as { stage_number: number }[]).map((s) => s.stage_number).sort((a, b) => a - b));
  }, []);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
  }, [load]);

  async function saveSkip(next: number[]) {
    if (!workshopId) return;
    setBusy(true);
    const { error } = await supabase
      .from("workshops")
      .update({ skip_wait_screens: next.slice().sort() })
      .eq("id", workshopId);
    setBusy(false);
    if (error) {
      toast(`לא נשמר: ${error.message}`, { tone: "danger" });
      return;
    }
    setSkip(next);
    toast(
      next.length === 0
        ? "כל המחשבים מחכים זה לזה (רגיל)"
        : next.length === SCREENS.length
          ? "אף מחשב לא מחכה לאחר"
          : `לא מחכים למסך ${next.sort().join(", ")}`,
      { tone: "ok" },
    );
  }

  async function moveToStage(groupId: string, stage: number) {
    setBusy(true);
    const { error } = await supabase
      .from("groups")
      .update({ current_stage: stage, stage_started_at: new Date().toISOString() })
      .eq("id", groupId);
    setBusy(false);
    if (error) toast(`ההעברה נכשלה: ${error.message}`, { tone: "danger" });
    else {
      toast(`המסך הועבר לשלב ${stage}`, { tone: "ok" });
      load();
    }
  }

  const noneWait = skip.length === SCREENS.length;

  return (
    <section
      className="glass glass-brick glass-card"
      style={{ animation: "glass-in var(--ds-dur-slow) 140ms var(--ds-ease) both" }}
    >
      <h2 className="text-ink mb-1 text-center text-2xl font-extrabold">המתנה בין המחשבים</h2>
      <p className="text-ink-2 mb-5 text-center leading-relaxed">
        מחשב נשבר או לא בשימוש? סמנו &quot;לא לחכות&quot; - ושאר המסכים ימשיכו בלי לחכות לו.
        אפשר גם להעביר מסך לשלב מסוים (למשל מחשב חלופי שנכנס באמצע).
      </p>

      {loaded && !workshopId && (
        <InlineNotice tone="warn" title="אין סדנה פעילה">
          פתחו סדנה חדשה, ואז אפשר לקבוע כאן את ההמתנה.
        </InlineNotice>
      )}

      {workshopId && (
        <>
          <div className="mb-4 flex flex-wrap justify-center gap-3">
            <GlassButton
              variant={noneWait ? "primary" : "glass"}
              onClick={() => saveSkip(SCREENS)}
              disabled={busy || noneWait}
            >
              אף מחשב לא מחכה לאחר
            </GlassButton>
            <GlassButton
              variant={skip.length === 0 ? "primary" : "glass"}
              onClick={() => saveSkip([])}
              disabled={busy || skip.length === 0}
            >
              כולם מחכים לכולם (רגיל)
            </GlassButton>
          </div>

          <ul className="flex flex-col gap-3">
            {SCREENS.map((n) => {
              const g = groups.find((x) => x.screen_number === n);
              const skipped = skip.includes(n);
              return (
                <li key={n} className="glass glass-dim flex flex-wrap items-center justify-between gap-3 rounded-lg p-4">
                  <div className="min-w-0">
                    <p className="text-ink font-bold">
                      מסך {n}
                      {g?.name ? ` - ${g.name}` : ""}
                    </p>
                    <p className="text-ink-3 text-sm">
                      {g ? `עכשיו בשלב ${g.current_stage}` : "אין קבוצה"}
                      {skipped ? " · לא מחכים לו" : " · מחכים לו"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {g && stageNumbers.length > 0 && (
                      <label className="text-ink-2 flex items-center gap-2 text-sm font-bold">
                        העברה לשלב
                        <select
                          className="lib-select"
                          value={g.current_stage}
                          disabled={busy}
                          onChange={(e) => moveToStage(g.id, Number(e.target.value))}
                        >
                          {stageNumbers.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <GlassButton
                      variant={skipped ? "primary" : "glass"}
                      size="sm"
                      disabled={busy}
                      onClick={() => saveSkip(skipped ? skip.filter((x) => x !== n) : [...skip, n])}
                    >
                      {skipped ? "✓ לא מחכים לו" : "לא לחכות למסך הזה"}
                    </GlassButton>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

export default WaitSettings;
