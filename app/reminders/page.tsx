"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "../../lib/supabase";
import styles from "./reminders.module.css";

type Memory = {
  id: string;
  title: string;
  summary: string | null;
  deadline: string | null;
  category: string | null;
  source_type: string | null;
};

type CalendarEvent = {
  id: string;
  memory_id: string | null;
  title: string;
  description: string | null;
  starts_at: string | null;
  category: string | null;
  all_day: boolean;
};

type Opportunity = {
  id: string;
  memory_id: string | null;
  title: string;
  organization: string | null;
  deadline: string | null;
  category: string | null;
};

type ActionItem = {
  id: string;
  memory_id: string | null;
  title: string;
  status: string | null;
  due_at: string | null;
  priority: string | null;
};

type Reminder = {
  id: string;
  title: string;
  reminder_at: string;
  completed: boolean;
  memory_id: string | null;
  reminder_kind: string | null;
};

const REMINDER_WINDOWS = [
  {
    kind: "24_hours",
    label: "24 hours before",
    milliseconds: 24 * 60 * 60 * 1000,
  },
  {
    kind: "7_hours",
    label: "7 hours before",
    milliseconds: 7 * 60 * 60 * 1000,
  },
  {
    kind: "1_hour",
    label: "1 hour before",
    milliseconds: 60 * 60 * 1000,
  },
];

export default function RemindersPage() {
  const supabase = useMemo(() => createClient(), []);

  const [userId, setUserId] = useState<string | null>(null);

  const [memories, setMemories] = useState<Memory[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const [error, setError] = useState("");

  const [filter, setFilter] = useState<
    "all" | "upcoming" | "sent" | "pending"
  >("all");
  const [windowFilter, setWindowFilter] = useState<string>("all");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!filterMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        filterMenuRef.current &&
        !filterMenuRef.current.contains(event.target as Node)
      ) {
        setFilterMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFilterMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [filterMenuOpen]);

  /* =========================
     LOAD USER
  ========================= */

  const loadUser = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user) {
      setUserId(null);
      setLoading(false);
      return;
    }

    setUserId(session.user.id);
  }, [supabase]);

  /* =========================
     LOAD MEMORIES
  ========================= */

  const loadMemories = useCallback(
    async (uid: string) => {
      const { data, error } = await supabase
        .from("memories")
        .select(
          "id,title,summary,deadline,category,source_type"
        )
        .eq("user_id", uid)
        .order("created_at", {
          ascending: false,
        });

      if (error) {
        throw error;
      }

      setMemories((data || []) as Memory[]);
    },
    [supabase]
  );

  /* =========================
     LOAD CALENDAR EVENTS
  ========================= */

  const loadCalendarEvents = useCallback(
    async (uid: string) => {
      const { data, error } = await supabase
        .from("calendar_events")
        .select("id,memory_id,title,description,starts_at,category,all_day")
        .eq("user_id", uid)
        .order("starts_at", { ascending: true });

      if (error) {
        throw error;
      }

      setCalendarEvents((data || []) as CalendarEvent[]);
    },
    [supabase]
  );

  /* =========================
     LOAD OPPORTUNITIES
  ========================= */

  const loadOpportunities = useCallback(
    async (uid: string) => {
      const { data, error } = await supabase
        .from("opportunities")
        .select("id,memory_id,title,organization,deadline,category")
        .eq("user_id", uid)
        .order("deadline", { ascending: true });

      if (error) {
        throw error;
      }

      setOpportunities((data || []) as Opportunity[]);
    },
    [supabase]
  );

  /* =========================
     LOAD ACTION ITEMS
  ========================= */

  const loadActionItems = useCallback(
    async (uid: string) => {
      const { data, error } = await supabase
        .from("action_items")
        .select("id,memory_id,title,status,due_at,priority")
        .eq("user_id", uid)
        .order("due_at", { ascending: true });

      if (error) {
        throw error;
      }

      setActionItems((data || []) as ActionItem[]);
    },
    [supabase]
  );

  /* =========================
     LOAD REMINDERS
  ========================= */

  const loadReminders = useCallback(
    async (uid: string) => {
      const { data, error } = await supabase
        .from("reminders")
        .select(
          "id,title,reminder_at,completed,memory_id,reminder_kind"
        )
        .eq("user_id", uid)
        .order("reminder_at", {
          ascending: true,
        });

      if (error) {
        throw error;
      }

      setReminders((data || []) as Reminder[]);
    },
    [supabase]
  );

  /* =========================
     INITIAL LOAD
  ========================= */

  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        setLoading(true);
        setError("");

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!mounted) return;

        if (!session?.user) {
          setUserId(null);
          setLoading(false);
          return;
        }

        const uid = session.user.id;

        setUserId(uid);

        await Promise.all([
          loadMemories(uid),
          loadCalendarEvents(uid),
          loadOpportunities(uid),
          loadActionItems(uid),
          loadReminders(uid),
        ]);

        if (mounted) {
          setLoading(false);
        }
      } catch (err: any) {
        console.error(err);

        if (mounted) {
          setError(
            err?.message ||
              "Could not load reminders."
          );

          setLoading(false);
        }
      }
    }

    init();

    return () => {
      mounted = false;
    };
  }, [
    supabase,
    loadMemories,
    loadCalendarEvents,
    loadOpportunities,
    loadActionItems,
    loadReminders,
  ]);

  /* =========================
     SYNC REMINDERS
  ========================= */

  const syncReminders = useCallback(
    async (
      uid: string,
      memoryList: Memory[],
      calendarList: CalendarEvent[],
      opportunityList: Opportunity[],
      actionList: ActionItem[]
    ) => {
      setSyncing(true);
      setError("");

      try {
        const now = Date.now();

        // Remove obsolete schedules from older TraceMind builds so a deadline
        // can never accidentally keep a 7-day notification.
        const { error: obsoleteError } = await supabase
          .from("reminders")
          .delete()
          .eq("user_id", uid)
          .in("reminder_kind", ["7_days", "7d"]);

        if (obsoleteError) {
          throw obsoleteError;
        }

        type SourceRecord = {
          id: string;
          memory_id: string | null;
          title: string;
          date: string | null;
        };

        // Normalize every record type that can carry a future date into a
        // single shape, then create reminders for each one. Only records with
        // a memory_id are scheduled so dedup by (memory_id, reminder_kind)
        // stays consistent with the existing memory-based sync.
        const sources: SourceRecord[] = [];

        for (const memory of memoryList) {
          if (memory.deadline) {
            sources.push({
              id: memory.id,
              memory_id: memory.id,
              title: memory.title,
              date: memory.deadline,
            });
          }
        }

        for (const event of calendarList) {
          if (event.memory_id && event.starts_at) {
            sources.push({
              id: event.id,
              memory_id: event.memory_id,
              title: event.title,
              date: event.starts_at,
            });
          }
        }

        for (const opportunity of opportunityList) {
          if (opportunity.memory_id && opportunity.deadline) {
            sources.push({
              id: opportunity.id,
              memory_id: opportunity.memory_id,
              title: opportunity.title,
              date: opportunity.deadline,
            });
          }
        }

        for (const action of actionList) {
          if (action.memory_id && action.due_at) {
            sources.push({
              id: action.id,
              memory_id: action.memory_id,
              title: action.title,
              date: action.due_at,
            });
          }
        }

        const futureSources = sources.filter((source) => {
          const dateTime = new Date(source.date as string).getTime();
          return Number.isFinite(dateTime) && dateTime > now;
        });

        for (const source of futureSources) {
          const dateTime = new Date(source.date as string).getTime();

          for (const window of REMINDER_WINDOWS) {
            const reminderTime = dateTime - window.milliseconds;

            if (reminderTime <= now) {
              continue;
            }

            /*
             * We deliberately do NOT use upsert/onConflict.
             * This avoids the constraint error you had earlier.
             */

            const { data: existing, error: findError } =
              await supabase
                .from("reminders")
                .select("id")
                .eq("user_id", uid)
                .eq("memory_id", source.memory_id)
                .eq("reminder_kind", window.kind)
                .maybeSingle();

            if (findError) {
              throw findError;
            }

            const reminderTitle = source.title + " · " + window.label;

            if (existing?.id) {
              const { error: updateError } =
                await supabase
                  .from("reminders")
                  .update({
                    title: reminderTitle,
                    reminder_at:
                      new Date(reminderTime).toISOString(),
                  })
                  .eq("id", existing.id)
                  .eq("user_id", uid);

              if (updateError) {
                throw updateError;
              }
            } else {
              const { error: insertError } =
                await supabase
                  .from("reminders")
                  .insert({
                    user_id: uid,
                    memory_id: source.memory_id,
                    title: reminderTitle,
                    reminder_at:
                      new Date(reminderTime).toISOString(),
                    completed: false,
                    reminder_kind: window.kind,
                  });

              if (insertError) {
                throw insertError;
              }
            }
          }
        }

        await loadReminders(uid);
      } catch (err: any) {
        console.error(
          "Reminder sync error:",
          err
        );

        setError(
          err?.message ||
            "Reminder schedule could not be synced."
        );
      } finally {
        setSyncing(false);
      }
    },
    [supabase, loadReminders]
  );

  /* =========================
     RUN SYNC ONCE
  ========================= */



useEffect(() => {
  if (!userId || loading) {
    return;
  }

  void syncReminders(
    userId,
    memories,
    calendarEvents,
    opportunities,
    actionItems
  );
}, [userId, loading, memories, calendarEvents, opportunities, actionItems, syncReminders]);


  /* =========================
     MEMORY LOOKUP
  ========================= */

  const memoryMap = useMemo(() => {
    const map = new Map<string, Memory>();

    memories.forEach((memory) => {
      map.set(memory.id, memory);
    });

    return map;
  }, [memories]);

  const actionItemsMap = useMemo(() => {
    const map = new Map<string, ActionItem[]>();

    actionItems.forEach((action) => {
      if (action.status === "Completed" || !action.memory_id) {
        return;
      }

      const list = map.get(action.memory_id) ?? [];
      list.push(action);
      map.set(action.memory_id, list);
    });

    return map;
  }, [actionItems]);

  /* =========================
     SUMMARY & FILTERING
  ========================= */

  const {
    summaryCounts,
    visibleReminders,
  } = useMemo(() => {
    const now = Date.now();
    let upcoming = 0;
    let sent = 0;
    let pending = 0;

    reminders.forEach((reminder) => {
      if (reminder.completed) {
        sent += 1;
      } else if (new Date(reminder.reminder_at).getTime() > now) {
        upcoming += 1;
      } else {
        pending += 1;
      }
    });

    const q = search.trim().toLowerCase();

    const filtered = reminders.filter((reminder) => {
      const bucket = reminder.completed
        ? "sent"
        : new Date(reminder.reminder_at).getTime() > now
        ? "upcoming"
        : "pending";

      if (filter !== "all" && bucket !== filter) {
        return false;
      }

      if (
        windowFilter !== "all" &&
        reminder.reminder_kind !== windowFilter
      ) {
        return false;
      }

      if (!q) {
        return true;
      }

      const memory = reminder.memory_id
        ? memoryMap.get(reminder.memory_id)
        : null;

      const text = [
        reminder.title,
        memory?.title || "",
        memory?.summary || "",
        memory?.category || "",
      ]
        .join(" ")
        .toLowerCase();

      return text.includes(q);
    });

    const sorted =
      sortOrder === "desc" ? [...filtered].reverse() : filtered;

    return {
      summaryCounts: {
        all: reminders.length,
        upcoming,
        sent,
        pending,
      },
      visibleReminders: sorted,
    };
  }, [reminders, filter, windowFilter, sortOrder, search, memoryMap]);

  const activeFilterCount =
    (windowFilter !== "all" ? 1 : 0) + (sortOrder !== "asc" ? 1 : 0);

  /* =========================
     NEXT REMINDER
  ========================= */

  const nextReminder = useMemo(() => {
    return reminders.find(
      (reminder) =>
        !reminder.completed &&
        new Date(
          reminder.reminder_at
        ).getTime() > Date.now()
    );
  }, [reminders]);

  /* =========================
     COMPLETE
  ========================= */

  async function toggleCompleted(
    reminder: Reminder
  ) {
    if (!userId) return;

    const { error } =
      await supabase
        .from("reminders")
        .update({
          completed:
            !reminder.completed,
        })
        .eq("id", reminder.id)
        .eq("user_id", userId);

    if (error) {
      setError(error.message);
      return;
    }

    await loadReminders(userId);
  }

  /* =========================
     DELETE
  ========================= */

  async function deleteReminder(
    reminder: Reminder
  ) {
    if (!userId) return;

    const { error } =
      await supabase
        .from("reminders")
        .delete()
        .eq("id", reminder.id)
        .eq("user_id", userId);

    if (error) {
      setError(error.message);
      return;
    }

    await loadReminders(userId);
  }

  /* =========================
     HAS ANY DATE
  ========================= */

  function hasAnyDate() {
    return (
      memories.some((m) => m.deadline) ||
      calendarEvents.some((e) => e.starts_at) ||
      opportunities.some((o) => o.deadline) ||
      actionItems.some((a) => a.due_at)
    );
  }

  /* =========================
     FORMAT DATE
  ========================= */

  function formatDate(
    value: string
  ) {
    return new Intl.DateTimeFormat(
      undefined,
      {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }
    ).format(new Date(value));
  }

  /* =========================
     TIME UNTIL
  ========================= */

  function timeUntil(
    value: string
  ) {
    const difference =
      new Date(value).getTime() -
      Date.now();

    if (difference <= 0) {
      return "Due";
    }

    const minutes = Math.floor(
      difference / 60000
    );

    if (minutes < 60) {
      return `${minutes} min`;
    }

    const hours = Math.floor(
      minutes / 60
    );

    if (hours < 24) {
      return `${hours}h`;
    }

    const days = Math.floor(
      hours / 24
    );

    return `${days}d`;
  }

  /* =========================
     NOT LOGGED IN
  ========================= */

  if (loading) {
    return (
      <main className="tm-public-loading" aria-live="polite">
        <div className="tm-loading-mark">T</div>
        <p>Getting TraceMind ready…</p>
        <style jsx>{`
          .tm-public-loading{min-height:100vh;display:grid;place-content:center;justify-items:center;background:var(--tm-page, #f8faff);color:var(--tm-muted, #667085);font-family:Inter,ui-sans-serif,system-ui,sans-serif}
          .tm-loading-mark{display:grid;place-items:center;width:48px;height:48px;border-radius:16px;background:var(--tm-brand, #6958f5);color:#fff;font-weight:850;font-size:24px;box-shadow:0 10px 28px rgba(105,88,245,.2)}
          .tm-public-loading p{font-size:14px;margin-top:15px}
        `}</style>
      </main>
    );
  }

  if (!userId) {
    return (
      <main className="tm-landing">
        <nav className="tm-nav">
          <div className="tm-nav-links">
            <a href="#features">Features</a>
            <a href="#how-it-works">How it works</a>
            <a href="#about">About</a>
          </div>
          <div className="tm-nav-actions">
            <Link href="/login" className="tm-login">Log in</Link>
            <Link href="/signup" className="tm-nav-cta">Get started <span aria-hidden="true">↗</span></Link>
          </div>
        </nav>

        <section className="tm-hero" id="about">
          <div className="tm-hero-copy">
            <div className="tm-eyebrow"><span className="tm-eyebrow-dot" /> YOUR SECOND BRAIN, IN SYNC</div>
            <h1>Never lose track<br />of <span>what matters.</span></h1>
            <p className="tm-hero-description">Your ideas, deadlines, and important moments deserve a place you can find again. Keep everything organized with TraceMind Reminders.</p>
            <div className="tm-hero-actions">
              <Link href="/signup" className="tm-primary-cta">Get started free <span aria-hidden="true">→</span></Link>
              <a href="#features" className="tm-secondary-cta"><span className="tm-play-icon">▶</span> Explore TraceMind</a>
            </div>
            <div className="tm-trust-row"><div className="tm-avatar-stack"><span>✓</span><span>✦</span><span>∞</span></div><p><strong>Your life, a little more organized.</strong><br />Private by design. Made for your mind.</p></div>
          </div>

          <div className="tm-hero-visual" aria-label="Illustration of a TraceMind reminder dashboard">
            <div className="tm-orbit tm-orbit-one" /><div className="tm-orbit tm-orbit-two" />
            <div className="tm-glow" />
            <div className="tm-float-note tm-note-top"><span className="tm-note-icon purple">✦</span><div><strong>Memory saved</strong><small>Everything in its place</small></div><span className="tm-note-check">✓</span></div>
            <div className="tm-preview-window">
              <div className="tm-preview-top"><div className="tm-window-dots"><i /><i /><i /></div><span>tracemind / reminders</span><span className="tm-live-pill"><i /> LIVE PREVIEW</span></div>
              <div className="tm-preview-body">
                <div className="tm-preview-heading"><div><small>MONDAY, YOUR WAY</small><h3>Good things, on time.</h3></div><span className="tm-preview-calendar">▦</span></div>
                <div className="tm-preview-summary"><div><span className="tm-summary-icon blue">◷</span><div><small>UP NEXT</small><strong>Project check-in</strong></div></div><span className="tm-time-pill">in 2 hours</span></div>
                <div className="tm-preview-list-title">COMING UP <span>VIEW ALL ↗</span></div>
                <div className="tm-preview-item"><span className="tm-item-check purple-check">✦</span><div><strong>Review project notes</strong><small>Today · 2:30 PM</small></div><span className="tm-item-tag">WORK</span></div>
                <div className="tm-preview-item"><span className="tm-item-check green-check">✓</span><div><strong>Call with the team</strong><small>Today · 4:00 PM</small></div><span className="tm-item-tag green-tag">MEETING</span></div>
                <div className="tm-preview-item"><span className="tm-item-check orange-check">↗</span><div><strong>Submit final assignment</strong><small>Tomorrow · 10:00 AM</small></div><span className="tm-item-tag orange-tag">DEADLINE</span></div>
                <div className="tm-preview-footer"><span className="tm-footer-spark">✦</span> Your memories and deadlines, together.</div>
              </div>
            </div>
            <div className="tm-float-note tm-note-bottom"><span className="tm-note-bell">♧</span><div><strong>Deadline protected</strong><small>Gentle reminders, right on time</small></div></div>
          </div>
        </section>

        <section className="tm-feature-section" id="features">
          <div className="tm-section-heading"><span>LESS TO REMEMBER. MORE ROOM TO LIVE.</span><h2>Your mind has better things to do.</h2><p>TraceMind helps you keep the important stuff close, without keeping it all in your head.</p></div>
          <div className="tm-feature-grid">
            <article className="tm-feature-card"><div className="tm-feature-icon blue-feature">◷</div><span className="tm-card-kicker">01 / STAY AHEAD</span><h3>Upcoming reminders</h3><p>See what’s next at a glance and give every important task the attention it deserves.</p><div className="tm-mini-timeline"><span /><div><strong>Project check-in</strong><small>Today, 2:30 PM</small></div><b>2h</b></div></article>
            <article className="tm-feature-card"><div className="tm-feature-icon violet-feature">✳</div><span className="tm-card-kicker">02 / FEEL PREPARED</span><h3>Smart deadlines</h3><p>Keep deadlines visible with timely checkpoints, so last-minute surprises become less likely.</p><div className="tm-deadline-bars"><span><i />24 hours before</span><span><i />7 hours before</span><span><i />1 hour before</span></div></article>
            <article className="tm-feature-card"><div className="tm-feature-icon mint-feature">⌘</div><span className="tm-card-kicker">03 / FIND IT AGAIN</span><h3>Personal memory</h3><p>Bring saved notes and meaningful details together, ready when you need them.</p><div className="tm-memory-chips"><span>Ideas</span><span>Notes</span><span>Moments</span></div></article>
          </div>
        </section>

        <section className="tm-how-section" id="how-it-works"><div><span className="tm-section-label">A CALMER WAY TO KEEP UP</span><h2>Capture it once.<br /><em>Find it when it counts.</em></h2></div><div className="tm-how-steps"><div><span>01</span><section><strong>Save what matters</strong><p>Keep your ideas, notes, and important details together.</p></section></div><div><span>02</span><section><strong>Set your reminders</strong><p>Connect a deadline and keep the next step in view.</p></section></div><div><span>03</span><section><strong>Get back to your life</strong><p>Spend less energy remembering and more energy doing.</p></section></div></div></section>

        <section className="tm-bottom-cta"><div><span className="tm-section-label">MAKE SPACE FOR WHAT MATTERS</span><h2>A little less mental clutter<br />starts right here.</h2><p>Start building a calmer, more organized personal memory.</p></div><Link href="/signup" className="tm-primary-cta">Get started for free <span aria-hidden="true">→</span></Link></section>
        <footer className="tm-footer"><Link href="/" className="tm-brand"><span className="tm-brand-mark">T</span><span className="tm-brand-name"><span className="tm-brand-trace">Trace</span><span className="tm-brand-mind">Mind</span></span></Link><p>Keep what matters. Find it when it counts.</p><span>© {new Date().getFullYear()} TraceMind</span></footer>

        <style jsx>{`
          .tm-landing{--ink:#18223b;--muted:#707b91;--blue:#365cf5;--line:#e9edf5;min-height:100vh;background:#fbfcff;color:var(--ink);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow:hidden}
          .tm-landing *{box-sizing:border-box}.tm-nav{max-width:1240px;height:84px;margin:auto;padding:0 34px;display:flex;align-items:center;justify-content:space-between;gap:28px;border-bottom:1px solid #edf0f6}
          .tm-brand{display:inline-flex;align-items:center;gap:10px;color:#171717;text-decoration:none;font-size:20px;font-weight:750;letter-spacing:-.8px;white-space:nowrap}.tm-brand-mark{display:grid;place-items:center;width:35px;height:35px;flex-shrink:0;border-radius:12px;background:#6958f5;color:#fff;font-size:19px;font-weight:750;box-shadow:0 6px 15px rgba(105,88,245,.24)}.tm-brand-name{display:inline-flex;align-items:center}.tm-brand-trace{color:#171717;font-weight:750}.tm-brand-mind{color:#6958f5;font-weight:750}
          .tm-nav-links,.tm-nav-actions{display:flex;align-items:center;gap:29px}.tm-nav-links a,.tm-login{font-size:13px;color:#626e85;text-decoration:none;transition:color .2s}.tm-nav-links a:hover,.tm-login:hover{color:var(--blue)}.tm-nav-actions{gap:22px}.tm-nav-cta{display:inline-flex;align-items:center;gap:12px;background:#365cf5;color:#fff;text-decoration:none;padding:12px 16px;border-radius:11px;font-size:12px;font-weight:750;box-shadow:0 7px 18px #365cf52b;transition:transform .2s,box-shadow .2s}.tm-nav-cta:hover,.tm-primary-cta:hover{transform:translateY(-2px);box-shadow:0 12px 24px #365cf538}
          .tm-hero{max-width:1240px;margin:0 auto;padding:90px 34px 98px;display:grid;grid-template-columns:.94fr 1.06fr;align-items:center;gap:44px;min-height:620px}.tm-hero-copy{position:relative;z-index:2;padding-bottom:12px}.tm-eyebrow,.tm-section-label{display:inline-flex;align-items:center;gap:9px;font-size:10px;letter-spacing:1.6px;font-weight:800;color:#596887}.tm-eyebrow{padding:9px 12px;border:1px solid #e5eaff;border-radius:30px;background:#f5f7ff}.tm-eyebrow-dot{width:7px;height:7px;background:#5270fa;border-radius:50%;box-shadow:0 0 0 4px #5270fa18}.tm-hero h1{font-size:clamp(45px,5.1vw,68px);line-height:1.06;letter-spacing:-3.7px;margin:25px 0 22px;font-weight:830;color:#18223b}.tm-hero h1 span{color:#4163f4}.tm-hero-description{max-width:490px;font-size:15px;line-height:1.9;color:#748096;margin:0}.tm-hero-actions{display:flex;align-items:center;gap:22px;margin-top:31px;flex-wrap:wrap}.tm-primary-cta{display:inline-flex;align-items:center;justify-content:center;gap:18px;padding:15px 19px;border-radius:12px;background:#365cf5;color:#fff;text-decoration:none;font-size:13px;font-weight:750;box-shadow:0 8px 19px #365cf52b;transition:transform .2s,box-shadow .2s}.tm-secondary-cta{display:inline-flex;align-items:center;gap:10px;text-decoration:none;color:#45516a;font-size:12px;font-weight:700}.tm-play-icon{display:grid;place-items:center;width:29px;height:29px;border:1px solid #dce2f1;border-radius:50%;font-size:9px;color:#365cf5;background:#fff}.tm-trust-row{display:flex;align-items:center;gap:13px;margin-top:39px}.tm-avatar-stack{display:flex;padding-left:4px}.tm-avatar-stack span{display:grid;place-items:center;width:29px;height:29px;margin-left:-4px;border:2px solid #fbfcff;border-radius:50%;background:#e9edff;color:#365cf5;font-size:12px;font-weight:800}.tm-avatar-stack span:nth-child(2){background:#e1f6ef;color:#21866a}.tm-avatar-stack span:nth-child(3){background:#fff0dd;color:#b8792c}.tm-trust-row p{font-size:10px;line-height:1.7;color:#8b94a7;margin:0}.tm-trust-row strong{font-size:11px;color:#515e77;font-weight:750}
          .tm-hero-visual{min-width:0;position:relative;min-height:465px;display:flex;align-items:center;justify-content:center}.tm-glow{position:absolute;width:78%;height:76%;border-radius:50%;background:radial-gradient(ellipse,#e6eaff 0%,#f1f3ff 42%,transparent 72%);filter:blur(9px)}.tm-orbit{position:absolute;border:1px solid #dfe5ff;border-radius:50%;transform:rotate(-18deg)}.tm-orbit-one{width:97%;height:72%}.tm-orbit-two{width:85%;height:94%;transform:rotate(37deg);border-color:#edf0ff}.tm-preview-window{position:relative;z-index:1;width:min(100%,500px);border:1px solid #e2e7f3;border-radius:19px;background:#fff;overflow:hidden;box-shadow:0 28px 75px #2b3e7a1b,0 4px 14px #2b3e7a0b;transform:rotate(-1.2deg);animation:tm-float 6s ease-in-out infinite}.tm-preview-top{height:43px;padding:0 15px;display:flex;align-items:center;justify-content:space-between;gap:10px;background:#fcfdff;border-bottom:1px solid #edf0f6;color:#a1a9ba;font-size:9px}.tm-window-dots{display:flex;gap:4px}.tm-window-dots i{width:6px;height:6px;border-radius:50%;background:#d7dce8}.tm-window-dots i:first-child{background:#ffb5ad}.tm-window-dots i:nth-child(2){background:#ffd58a}.tm-window-dots i:nth-child(3){background:#9edbc1}.tm-live-pill{display:flex;align-items:center;gap:5px;font-size:8px;color:#7885a1;letter-spacing:.5px}.tm-live-pill i{width:5px;height:5px;background:#3dc79a;border-radius:50%}.tm-preview-body{padding:25px 25px 15px}.tm-preview-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:19px}.tm-preview-heading small,.tm-summary-icon+div small{font-size:8px;letter-spacing:1.3px;color:#929cb1;font-weight:800}.tm-preview-heading h3{font-size:20px;letter-spacing:-.6px;margin:7px 0 0;color:#25314e}.tm-preview-calendar{display:grid;place-items:center;width:37px;height:37px;border-radius:11px;background:#f0f3ff;color:#4263f5;font-size:20px}.tm-preview-summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px;border:1px solid #e8edff;border-radius:13px;background:linear-gradient(105deg,#f7f8ff,#fff)}.tm-preview-summary>div{display:flex;align-items:center;gap:11px}.tm-summary-icon{display:grid;place-items:center;width:35px;height:35px;border-radius:10px;font-size:18px}.tm-summary-icon.blue{background:#e8edff;color:#4564f4}.tm-preview-summary small,.tm-preview-summary strong{display:block}.tm-preview-summary strong{font-size:11px;color:#34405b;margin-top:4px}.tm-time-pill{font-size:9px;color:#4764e9;background:#edf0ff;padding:6px 8px;border-radius:7px;white-space:nowrap}.tm-preview-list-title{display:flex;justify-content:space-between;margin:21px 0 9px;color:#8993a8;font-size:8px;letter-spacing:1px;font-weight:800}.tm-preview-list-title span{color:#5570eb}.tm-preview-item{display:flex;align-items:center;gap:11px;padding:12px 0;border-bottom:1px solid #f0f2f7}.tm-item-check{display:grid;place-items:center;width:29px;height:29px;flex-shrink:0;border-radius:9px;font-size:12px}.purple-check{background:#f0eaff;color:#8b69df}.green-check{background:#e5f8ef;color:#2aab7e}.orange-check{background:#fff1df;color:#c9862d}.tm-preview-item>div{min-width:0;flex:1}.tm-preview-item strong,.tm-preview-item small{display:block}.tm-preview-item strong{font-size:10px;color:#3b4660;font-weight:750}.tm-preview-item small{font-size:9px;color:#9aa3b4;margin-top:5px}.tm-item-tag{font-size:7px;letter-spacing:.6px;color:#7e88a1;background:#f3f5f9;border-radius:5px;padding:5px 6px}.green-tag{color:#288a69;background:#e9f8f1}.orange-tag{color:#b17b32;background:#fff5e7}.tm-preview-footer{display:flex;align-items:center;gap:7px;padding-top:14px;color:#8a94aa;font-size:9px}.tm-footer-spark{color:#6d7ef5}.tm-float-note{position:absolute;z-index:2;display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid #e8ebf4;border-radius:13px;background:#ffffffed;box-shadow:0 14px 35px #283b7817;backdrop-filter:blur(10px);animation:tm-float-note 5s ease-in-out infinite}.tm-float-note strong,.tm-float-note small{display:block}.tm-float-note strong{font-size:10px;color:#34405a}.tm-float-note small{font-size:9px;color:#9aa3b3;margin-top:4px}.tm-note-top{top:23px;right:-5px}.tm-note-bottom{bottom:18px;left:-17px;animation-delay:-2s}.tm-note-icon,.tm-note-bell{display:grid;place-items:center;width:31px;height:31px;border-radius:9px;background:#eee9ff;color:#8566d9}.tm-note-check{display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:#e3f8ee;color:#2ba879;font-size:10px}.tm-note-bell{background:#e9efff;color:#4567ed;font-size:16px}
          .tm-feature-section{padding:76px 34px 93px;background:#fff;border-top:1px solid #f0f2f7}.tm-section-heading{text-align:center;max-width:660px;margin:0 auto 38px}.tm-section-heading>span{font-size:9px;font-weight:850;letter-spacing:1.8px;color:#6576ca}.tm-section-heading h2{font-size:clamp(28px,3.3vw,39px);letter-spacing:-1.7px;color:#202b46;margin:14px 0 11px}.tm-section-heading p{font-size:13px;color:#8490a4;line-height:1.8;margin:0}.tm-feature-grid{max-width:1120px;margin:auto;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.tm-feature-card{padding:25px 23px 21px;border:1px solid #e9edf5;border-radius:17px;background:#fff;box-shadow:0 8px 30px #293e7605;transition:transform .25s,border-color .25s,box-shadow .25s}.tm-feature-card:hover{transform:translateY(-5px);border-color:#dce3ff;box-shadow:0 18px 40px #293e760b}.tm-feature-icon{display:grid;place-items:center;width:43px;height:43px;border-radius:13px;font-size:22px;margin-bottom:22px}.blue-feature{background:#eaf0ff;color:#4264f3}.violet-feature{background:#f0eaff;color:#8964d6}.mint-feature{background:#e6f8f0;color:#229a71}.tm-card-kicker{font-size:8px;letter-spacing:1.5px;font-weight:850;color:#a0a8b8}.tm-feature-card h3{font-size:17px;letter-spacing:-.4px;color:#26324c;margin:10px 0 9px}.tm-feature-card>p{font-size:11px;line-height:1.8;color:#8791a5;min-height:60px;margin:0 0 22px}.tm-mini-timeline{display:flex;align-items:center;gap:10px;padding:12px;border-radius:11px;background:#f8f9ff}.tm-mini-timeline>span{width:7px;height:7px;border-radius:50%;background:#5571f7;box-shadow:0 0 0 4px #e3e9ff}.tm-mini-timeline>div{flex:1}.tm-mini-timeline strong,.tm-mini-timeline small{display:block}.tm-mini-timeline strong{font-size:9px;color:#47536e}.tm-mini-timeline small{font-size:8px;color:#9ba4b5;margin-top:4px}.tm-mini-timeline b{font-size:8px;color:#526cf1}.tm-deadline-bars{display:grid;gap:7px}.tm-deadline-bars span{display:flex;align-items:center;gap:8px;font-size:9px;color:#76829a;padding:6px 9px;border-radius:7px;background:#fafaff}.tm-deadline-bars i{width:6px;height:6px;border-radius:50%;background:#8063d5}.tm-deadline-bars span:nth-child(2) i{background:#5372f2}.tm-deadline-bars span:nth-child(3) i{background:#34b38a}.tm-memory-chips{display:flex;gap:7px;flex-wrap:wrap}.tm-memory-chips span{padding:8px 11px;border:1px solid #e9edf5;border-radius:8px;background:#fbfcff;color:#738099;font-size:9px}
          .tm-how-section{max-width:1120px;margin:auto;padding:87px 34px;display:grid;grid-template-columns:1fr 1fr;gap:80px;align-items:center}.tm-how-section h2{font-size:clamp(30px,3.6vw,43px);line-height:1.17;letter-spacing:-1.8px;margin:16px 0;color:#202b46}.tm-how-section h2 em{font-style:normal;color:#4b68ef}.tm-how-steps{display:grid;gap:23px}.tm-how-steps>div{display:flex;gap:16px;align-items:flex-start}.tm-how-steps>div>span{display:grid;place-items:center;width:34px;height:34px;flex-shrink:0;border-radius:10px;background:#eef1ff;color:#526cf0;font-size:10px;font-weight:850}.tm-how-steps strong{font-size:13px;color:#35415b}.tm-how-steps p{font-size:11px;line-height:1.8;color:#8b95a8;margin:6px 0 0}.tm-bottom-cta{margin:0 34px 54px;padding:37px 43px;max-width:1172px;margin-left:auto;margin-right:auto;border:1px solid #e4e9ff;border-radius:20px;background:linear-gradient(115deg,#f1f4ff,#fafaff 65%,#f4f0ff);display:flex;align-items:center;justify-content:space-between;gap:25px}.tm-bottom-cta h2{font-size:clamp(24px,3vw,34px);line-height:1.2;letter-spacing:-1.2px;margin:12px 0;color:#202b46}.tm-bottom-cta p{font-size:11px;color:#7e89a0;margin:0}.tm-footer{max-width:1240px;margin:auto;padding:24px 34px 32px;border-top:1px solid #edf0f6;display:flex;align-items:center;justify-content:space-between;gap:20px}.tm-footer .tm-brand{font-size:16px}.tm-footer .tm-brand-mark{width:29px;height:29px;border-radius:9px;font-size:15px}.tm-footer p,.tm-footer>span{font-size:10px;color:#9aa3b4;margin:0}.tm-footer>span{white-space:nowrap}
          @keyframes tm-float{0%,100%{transform:translateY(0) rotate(-1.2deg)}50%{transform:translateY(-8px) rotate(-.3deg)}}@keyframes tm-float-note{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
          @media(max-width:900px){.tm-nav{padding:0 24px}.tm-nav-links{gap:17px}.tm-hero{padding:65px 24px 78px;gap:22px;grid-template-columns:1fr 1fr}.tm-hero h1{font-size:clamp(42px,5.5vw,56px);letter-spacing:-2.8px}.tm-hero-visual{min-height:400px}.tm-preview-body{padding:19px 17px 13px}.tm-note-top{right:-3px}.tm-note-bottom{left:-4px}.tm-feature-section{padding-left:24px;padding-right:24px}.tm-feature-card{padding:21px 18px}.tm-how-section{padding:72px 24px;gap:45px}}
          @media(max-width:680px){.tm-nav{height:70px;padding:0 18px}.tm-nav-links{display:none}.tm-nav-actions{gap:14px}.tm-nav-cta{padding:10px 12px}.tm-hero{grid-template-columns:1fr;padding:54px 22px 70px;gap:28px}.tm-hero-copy{padding:0}.tm-hero h1{font-size:clamp(43px,11vw,62px);letter-spacing:-2.7px;margin-top:22px}.tm-hero-description{font-size:14px}.tm-hero-visual{min-height:390px;margin:0 5px}.tm-preview-window{width:100%}.tm-note-top{right:-5px;top:5px}.tm-note-bottom{left:-6px;bottom:0}.tm-feature-section{padding:61px 20px 68px}.tm-feature-grid{grid-template-columns:1fr;max-width:440px}.tm-feature-card>p{min-height:0}.tm-how-section{grid-template-columns:1fr;gap:31px;padding:65px 22px}.tm-bottom-cta{margin:0 18px 38px;padding:27px 23px;align-items:flex-start;flex-direction:column}.tm-footer{padding:22px 20px 28px;flex-wrap:wrap}.tm-footer p{order:3;width:100%}}
          @media(max-width:390px){.tm-brand{font-size:17px}.tm-brand-mark{width:31px;height:31px}.tm-nav-actions{gap:10px}.tm-login{font-size:12px}.tm-nav-cta{font-size:11px;padding:9px}.tm-hero{padding-left:17px;padding-right:17px}.tm-hero-actions{gap:15px}.tm-primary-cta{padding:13px 14px}.tm-hero-visual{min-height:340px}.tm-preview-top{padding:0 9px}.tm-preview-body{padding:15px 12px 12px}.tm-preview-heading h3{font-size:17px}.tm-preview-item{gap:7px}.tm-item-tag{font-size:6px}.tm-float-note{padding:9px 10px}.tm-float-note small{font-size:8px}}
          @media(prefers-reduced-motion:reduce){.tm-preview-window,.tm-float-note{animation:none}.tm-feature-card,.tm-nav-cta,.tm-primary-cta{transition:none}}
      html[data-theme="dark"] .tm-landing{--ink:#e7edf7;--muted:#94a3b8;--blue:#7c75f8;--line:rgba(255,255,255,.12);background:#0b1120}
      html[data-theme="dark"] .tm-nav{border-bottom-color:rgba(255,255,255,.12)}
      html[data-theme="dark"] .tm-brand{color:#e7edf7}
      html[data-theme="dark"] .tm-brand-mark{background:#7c75f8;box-shadow:0 6px 15px rgba(124,117,248,.35)}
      html[data-theme="dark"] .tm-brand-trace{color:#e7edf7}
      html[data-theme="dark"] .tm-brand-mind{color:#c4b5fd}
      html[data-theme="dark"] .tm-nav-links a,html[data-theme="dark"] .tm-login{color:#94a3b8}
      html[data-theme="dark"] .tm-nav-links a:hover,html[data-theme="dark"] .tm-login:hover{color:#7c75f8}
      html[data-theme="dark"] .tm-nav-cta{background:#7c75f8;box-shadow:0 7px 18px rgba(124,117,248,.35)}
      html[data-theme="dark"] .tm-nav-cta:hover{box-shadow:0 12px 24px rgba(124,117,248,.4)}
      html[data-theme="dark"] .tm-eyebrow,html[data-theme="dark"] .tm-section-label{color:#94a3b8}
      html[data-theme="dark"] .tm-eyebrow{border-color:rgba(255,255,255,.12);background:#1e293b}
      html[data-theme="dark"] .tm-eyebrow-dot{background:#7c75f8;box-shadow:0 0 0 4px rgba(124,117,248,.25)}
      html[data-theme="dark"] .tm-hero h1{color:#f1f5f9}
      html[data-theme="dark"] .tm-hero h1 span{color:#c4b5fd}
      html[data-theme="dark"] .tm-hero-description{color:#94a3b8}
      html[data-theme="dark"] .tm-primary-cta{background:#7c75f8;box-shadow:0 8px 19px rgba(124,117,248,.35)}
      html[data-theme="dark"] .tm-primary-cta:hover{box-shadow:0 12px 24px rgba(124,117,248,.4)}
      html[data-theme="dark"] .tm-secondary-cta{color:#cbd5e1}
      html[data-theme="dark"] .tm-play-icon{border-color:rgba(255,255,255,.1);color:#7c75f8;background:#151f32}
      html[data-theme="dark"] .tm-trust-row p{color:#94a3b8}
      html[data-theme="dark"] .tm-trust-row strong{color:#f1f5f9}
      html[data-theme="dark"] .tm-avatar-stack span{border-color:rgba(255,255,255,.2);background:#1e293b;color:#7c75f8}
      html[data-theme="dark"] .tm-avatar-stack span:nth-child(2){background:rgba(34,197,94,.15);color:#4ade80}
      html[data-theme="dark"] .tm-avatar-stack span:nth-child(3){background:rgba(251,191,36,.15);color:#fbbf24}
      html[data-theme="dark"] .tm-glow{background:radial-gradient(ellipse,#3b3b6b 0%,#2a2a4a 42%,transparent 72%)}
      html[data-theme="dark"] .tm-orbit{border-color:rgba(255,255,255,.08)}
      html[data-theme="dark"] .tm-orbit-two{border-color:rgba(255,255,255,.08)}
      html[data-theme="dark"] .tm-preview-window{border-color:rgba(255,255,255,.12);background:#151f32;box-shadow:0 28px 75px rgba(0,0,0,.4),0 4px 14px rgba(0,0,0,.2)}
      html[data-theme="dark"] .tm-preview-top{background:#111827;border-bottom-color:rgba(255,255,255,.08);color:#94a3b8}
      html[data-theme="dark"] .tm-window-dots i{background:#334155}
      html[data-theme="dark"] .tm-window-dots i:first-child{background:#f87171}
      html[data-theme="dark"] .tm-window-dots i:nth-child(2){background:#fbbf24}
      html[data-theme="dark"] .tm-window-dots i:nth-child(3){background:#4ade80}
      html[data-theme="dark"] .tm-live-pill{color:#94a3b8}
      html[data-theme="dark"] .tm-live-pill i{background:#4ade80}
      html[data-theme="dark"] .tm-preview-heading small{color:#94a3b8}
      html[data-theme="dark"] .tm-preview-heading h3{color:#f1f5f9}
      html[data-theme="dark"] .tm-preview-calendar{background:#1e293b;color:#7c75f8}
      html[data-theme="dark"] .tm-preview-summary{border-color:rgba(255,255,255,.08);background:linear-gradient(105deg,#1e293b,#111827)}
      html[data-theme="dark"] .tm-summary-icon.blue{background:rgba(69,100,244,.15);color:#7c75f8}
      html[data-theme="dark"] .tm-preview-summary strong{color:#cbd5e1}
      html[data-theme="dark"] .tm-time-pill{color:#7c75f8;background:#1e293b}
      html[data-theme="dark"] .tm-preview-list-title{color:#94a3b8}
      html[data-theme="dark"] .tm-preview-list-title span{color:#7c75f8}
      html[data-theme="dark"] .tm-preview-item{border-color:rgba(255,255,255,.06)}
      html[data-theme="dark"] .purple-check{background:rgba(139,105,223,.15);color:#c4b5fd}
      html[data-theme="dark"] .green-check{background:rgba(42,171,126,.15);color:#4ade80}
      html[data-theme="dark"] .orange-check{background:rgba(201,134,45,.15);color:#fbbf24}
      html[data-theme="dark"] .tm-preview-item strong{color:#cbd5e1}
      html[data-theme="dark"] .tm-preview-item small{color:#94a3b8}
      html[data-theme="dark"] .tm-item-tag{color:#94a3b8;background:#1e293b}
      html[data-theme="dark"] .green-tag{color:#4ade80;background:rgba(34,197,94,.15)}
      html[data-theme="dark"] .orange-tag{color:#fbbf24;background:rgba(245,158,11,.15)}
      html[data-theme="dark"] .tm-preview-footer{color:#94a3b8}
      html[data-theme="dark"] .tm-footer-spark{color:#7c75f8}
      html[data-theme="dark"] .tm-float-note{border-color:rgba(255,255,255,.1);background:rgba(255,255,255,.05);box-shadow:0 14px 35px rgba(0,0,0,.4)}
      html[data-theme="dark"] .tm-float-note strong{color:#f1f5f9}
      html[data-theme="dark"] .tm-float-note small{color:#94a3b8}
      html[data-theme="dark"] .tm-note-icon,html[data-theme="dark"] .tm-note-bell{background:#1e293b}
      html[data-theme="dark"] .tm-note-icon{color:#c4b5fd}
      html[data-theme="dark"] .tm-note-bell{color:#7c75f8}
      html[data-theme="dark"] .tm-note-check{background:rgba(43,168,121,.15);color:#4ade80}
      html[data-theme="dark"] .tm-feature-section{background:#0b1120;border-top-color:rgba(255,255,255,.1)}
      html[data-theme="dark"] .tm-section-heading>span{color:#94a3b8}
      html[data-theme="dark"] .tm-section-heading h2{color:#f1f5f9}
      html[data-theme="dark"] .tm-section-heading p{color:#94a3b8}
      html[data-theme="dark"] .tm-feature-card{border-color:rgba(255,255,255,.1);background:#151f32;box-shadow:0 8px 30px rgba(0,0,0,.3)}
      html[data-theme="dark"] .tm-feature-card:hover{border-color:rgba(124,117,248,.35);box-shadow:0 18px 40px rgba(0,0,0,.35)}
      html[data-theme="dark"] .blue-feature{background:rgba(66,100,243,.15);color:#7c75f8}
      html[data-theme="dark"] .violet-feature{background:rgba(137,100,214,.15);color:#c4b5fd}
      html[data-theme="dark"] .mint-feature{background:rgba(34,154,113,.15);color:#4ade80}
      html[data-theme="dark"] .tm-card-kicker{color:#94a3b8}
      html[data-theme="dark"] .tm-feature-card h3{color:#f1f5f9}
      html[data-theme="dark"] .tm-feature-card>p{color:#94a3b8}
      html[data-theme="dark"] .tm-mini-timeline{background:#1e293b}
      html[data-theme="dark"] .tm-mini-timeline>span{background:#7c75f8;box-shadow:0 0 0 4px rgba(124,117,248,.25)}
      html[data-theme="dark"] .tm-mini-timeline strong{color:#cbd5e1}
      html[data-theme="dark"] .tm-mini-timeline small{color:#94a3b8}
      html[data-theme="dark"] .tm-mini-timeline b{color:#7c75f8}
      html[data-theme="dark"] .tm-deadline-bars span{color:#94a3b8;background:#1e293b}
      html[data-theme="dark"] .tm-deadline-bars i{background:#c4b5fd}
      html[data-theme="dark"] .tm-deadline-bars span:nth-child(2) i{background:#7c75f8}
      html[data-theme="dark"] .tm-deadline-bars span:nth-child(3) i{background:#4ade80}
      html[data-theme="dark"] .tm-memory-chips span{border-color:rgba(255,255,255,.08);background:#151f32;color:#94a3b8}
      html[data-theme="dark"] .tm-how-section h2{color:#f1f5f9}
      html[data-theme="dark"] .tm-how-section h2 em{color:#7c75f8}
      html[data-theme="dark"] .tm-how-steps>div>span{background:#1e293b;color:#7c75f8}
      html[data-theme="dark"] .tm-how-steps strong{color:#f1f5f9}
      html[data-theme="dark"] .tm-how-steps p{color:#94a3b8}
      html[data-theme="dark"] .tm-bottom-cta{border-color:rgba(255,255,255,.1);background:linear-gradient(115deg,#1e293b,#111827 65%,#0f172a)}
      html[data-theme="dark"] .tm-bottom-cta h2{color:#f1f5f9}
      html[data-theme="dark"] .tm-bottom-cta p{color:#94a3b8}
      html[data-theme="dark"] .tm-footer{border-top-color:rgba(255,255,255,.1)}
      html[data-theme="dark"] .tm-footer p,html[data-theme="dark"] .tm-footer>span{color:#94a3b8}
    `}</style>
      </main>
    );
  }

  /* =========================
     PAGE
  ========================= */

  function getReminderWindowLabel(kind: string | null) {
    const match = REMINDER_WINDOWS.find((w) => w.kind === kind);
    if (match) return match.label;
    if (kind === "5_days") return "5 days before";
    if (kind === "at_deadline") return "At deadline";
    return "Reminder";
  }

  return (
    <main className={styles.page}>
      {/* HEADER */}
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <div className={styles.headerCopy}>
            <div className={styles.eyebrowRow}>
              <p className={styles.eyebrow}>REFLECT</p>
              <div className={styles.syncBadge} aria-live="polite">
                <span
                  className={
                    syncing
                      ? `${styles.statusDot} ${styles.statusDotSyncing}`
                      : styles.statusDot
                  }
                />
                <span>{syncing ? "Syncing" : "Synced"}</span>
              </div>
            </div>

            <h1 className={styles.title}>Reminders</h1>
            <p className={styles.subtitle}>
              Stay on top of your deadlines and important tasks.
            </p>
          </div>
        </div>

        <div className={styles.headerToolbar}>
          <div className={styles.searchWrap}>
            <SearchIcon className={styles.searchIcon} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reminders by title, memory, or category..."
              aria-label="Search reminders"
              className={styles.searchInput}
            />
            {search && (
              <button
                type="button"
                className={styles.clearSearchButton}
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                <CloseIcon />
              </button>
            )}
          </div>

          <div className={styles.filterControlWrap} ref={filterMenuRef}>
            <button
              type="button"
              className={`${styles.filterButton} ${
                filterMenuOpen || activeFilterCount > 0
                  ? styles.filterButtonActive
                  : ""
              }`}
              aria-expanded={filterMenuOpen}
              aria-haspopup="true"
              onClick={() => setFilterMenuOpen((open) => !open)}
            >
              <FilterIcon />
              <span>Filter</span>
              {activeFilterCount > 0 && (
                <span className={styles.filterCountBadge}>
                  {activeFilterCount}
                </span>
              )}
            </button>

            {filterMenuOpen && (
              <div
                className={styles.filterMenu}
                role="dialog"
                aria-label="Filter and sort reminders"
              >
                <div className={styles.filterMenuGroup}>
                  <span className={styles.filterMenuLabel}>Reminder window</span>
                  <div className={styles.filterMenuOptions}>
                    {[
                      { value: "all", label: "All windows" },
                      { value: "5_days", label: "5 days" },
                      { value: "24_hours", label: "24 hours" },
                      { value: "7_hours", label: "7 hours" },
                      { value: "1_hour", label: "1 hour" },
                      { value: "at_deadline", label: "At deadline" },
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={`${styles.filterMenuOption} ${
                          windowFilter === option.value
                            ? styles.filterMenuOptionSelected
                            : ""
                        }`}
                        onClick={() => setWindowFilter(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.filterMenuGroup}>
                  <span className={styles.filterMenuLabel}>Sort by time</span>
                  <div className={styles.filterMenuOptions}>
                    <button
                      type="button"
                      className={`${styles.filterMenuOption} ${
                        sortOrder === "asc"
                          ? styles.filterMenuOptionSelected
                          : ""
                      }`}
                      onClick={() => setSortOrder("asc")}
                    >
                      Soonest first
                    </button>
                    <button
                      type="button"
                      className={`${styles.filterMenuOption} ${
                        sortOrder === "desc"
                          ? styles.filterMenuOptionSelected
                          : ""
                      }`}
                      onClick={() => setSortOrder("desc")}
                    >
                      Latest first
                    </button>
                  </div>
                </div>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    className={styles.filterMenuReset}
                    onClick={() => {
                      setWindowFilter("all");
                      setSortOrder("asc");
                      setFilterMenuOpen(false);
                    }}
                  >
                    Reset filters
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ERROR */}
      {error && (
        <div className={styles.errorBox} role="alert">
          <strong>Reminder sync issue</strong>
          <span>{error}</span>
        </div>
      )}

      {/* SUMMARY CARDS */}
      <section className={styles.summaryGrid} aria-label="Reminder summary">
        <button
          type="button"
          className={`${styles.summaryCard} ${
            filter === "all" ? styles.summaryCardActive : ""
          }`}
          onClick={() => setFilter("all")}
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>All reminders</span>
            <span className={styles.summaryIcon} aria-hidden="true">
              <LayersIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>{summaryCounts.all}</strong>
          <span className={styles.summaryCaption}>Total tracked items</span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            filter === "upcoming" ? styles.summaryCardActive : ""
          }`}
          onClick={() => setFilter("upcoming")}
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Upcoming</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconUpcoming}`}
              aria-hidden="true"
            >
              <BellIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>
            {summaryCounts.upcoming}
          </strong>
          <span className={styles.summaryCaption}>Scheduled ahead</span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            filter === "sent" ? styles.summaryCardActive : ""
          }`}
          onClick={() => setFilter("sent")}
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Sent</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconSent}`}
              aria-hidden="true"
            >
              <SendIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>{summaryCounts.sent}</strong>
          <span className={styles.summaryCaption}>Completed reminders</span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            filter === "pending" ? styles.summaryCardActive : ""
          }`}
          onClick={() => setFilter("pending")}
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Pending</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconPending}`}
              aria-hidden="true"
            >
              <HourglassIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>
            {summaryCounts.pending}
          </strong>
          <span className={styles.summaryCaption}>Due for attention</span>
        </button>
      </section>

      {/* NEXT REMINDER */}
      {nextReminder && (
        <section className={styles.nextCard} aria-label="Next reminder">
          <div className={styles.nextLeft}>
            <div className={styles.nextIcon} aria-hidden="true">
              <BellIcon />
            </div>
            <div className={styles.nextCopy}>
              <p className={styles.nextLabel}>UP NEXT</p>
              <h2 className={styles.nextTitle}>{nextReminder.title}</h2>
              <p className={styles.nextDate}>
                {formatDate(nextReminder.reminder_at)}
              </p>
            </div>
          </div>

          <div className={styles.countdown}>
            {timeUntil(nextReminder.reminder_at)}
          </div>
        </section>
      )}

      {/* FILTER TABS */}
      <section className={styles.tabsBar} aria-label="Filter reminders">
        <div className={styles.tabsList} role="tablist" aria-label="Reminder status">
          {(
            [
              { id: "all", label: "All", count: summaryCounts.all },
              {
                id: "upcoming",
                label: "Upcoming",
                count: summaryCounts.upcoming,
              },
              { id: "sent", label: "Sent", count: summaryCounts.sent },
              {
                id: "pending",
                label: "Pending",
                count: summaryCounts.pending,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`${styles.tabButton} ${
                filter === tab.id ? styles.tabButtonActive : ""
              }`}
              onClick={() => setFilter(tab.id)}
            >
              <span>{tab.label}</span>
              <span className={styles.tabCount}>{tab.count}</span>
            </button>
          ))}
        </div>

        <div className={styles.protectionStrip}>
          <CheckIcon />
          <span>Deadline alerts · 24h, 7h &amp; 1h checkpoints</span>
        </div>
      </section>

      {/* LIST */}
      {loading ? (
        <div className={styles.loadingBox}>Loading reminders...</div>
      ) : visibleReminders.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon} aria-hidden="true">
            {memories.some((m) => m.deadline) ? <BellIcon /> : <CalendarIcon />}
          </div>

          <h2>
            {reminders.length > 0
              ? "No matching reminders"
              : hasAnyDate()
              ? "No reminders yet"
              : "No deadlines found"}
          </h2>

          <p>
            {reminders.length > 0
              ? "Try switching tabs or clearing your search and window filters."
              : hasAnyDate()
                ? "Your upcoming reminders will appear here."
                : "Add a deadline to a saved memory, calendar event, opportunity, or action item and TraceMind will create reminders automatically."}
          </p>

          {reminders.length > 0 ? (
            <button
              type="button"
              className={styles.emptyAction}
              onClick={() => {
                setFilter("all");
                setWindowFilter("all");
                setSortOrder("asc");
                setSearch("");
              }}
            >
              Reset filters
            </button>
          ) : (
            !memories.some((m) => m.deadline) && (
              <Link href="/memories" className={styles.emptyAction}>
                View memories
              </Link>
            )
          )}
        </div>
      ) : (
        <section className={styles.reminderList} aria-label="Reminders list">
          {visibleReminders.map((reminder) => {
            const memory = reminder.memory_id
              ? memoryMap.get(reminder.memory_id)
              : null;

            const isFuture =
              new Date(reminder.reminder_at).getTime() > Date.now();
            const statusLabel = reminder.completed
              ? "Sent"
              : isFuture
              ? "Upcoming"
              : "Pending";
            const statusClass = reminder.completed
              ? styles.statusSent
              : isFuture
              ? styles.statusUpcoming
              : styles.statusPending;

            return (
              <article
                key={reminder.id}
                className={`${styles.reminderCard} ${
                  reminder.completed ? styles.reminderCompleted : ""
                }`}
              >
                <button
                  type="button"
                  className={`${styles.checkButton} ${
                    reminder.completed ? styles.checkButtonCompleted : ""
                  }`}
                  onClick={() => toggleCompleted(reminder)}
                  aria-label={
                    reminder.completed ? "Mark incomplete" : "Mark complete"
                  }
                >
                  {reminder.completed ? <CheckIcon /> : null}
                </button>

                <div className={styles.reminderMain}>
                  <div className={styles.reminderTop}>
                    <div className={styles.reminderTitleWrap}>
                      <h3 className={styles.reminderTitle}>{reminder.title}</h3>
                      {memory && (
                        <>
                          <p className={styles.memoryName}>
                            From memory: {memory.title}
                          </p>
                          {(() => {
                            const related = actionItemsMap.get(memory.id);
                            if (!related || related.length === 0) {
                              return null;
                            }
                            return (
                              <div className={styles.relatedTasks}>
                                <span className={styles.relatedTasksLabel}>
                                  Related tasks
                                </span>
                                <ul className={styles.relatedTasksList}>
                                  {related.map((action) => (
                                    <li
                                      key={action.id}
                                      className={styles.relatedTaskItem}
                                    >
                                      {action.title}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            );
                          })()}
                        </>
                      )}
                    </div>

                    <div className={styles.reminderBadges}>
                      <span className={`${styles.statusPill} ${statusClass}`}>
                        {statusLabel}
                      </span>
                      <span className={styles.kindBadge}>
                        {getReminderWindowLabel(reminder.reminder_kind)}
                      </span>
                    </div>
                  </div>

                  <div className={styles.reminderMeta}>
                    <span className={styles.metaItem}>
                      <ClockIcon />
                      <span>{formatDate(reminder.reminder_at)}</span>
                    </span>

                    {!reminder.completed && (
                      <span className={styles.dueChip}>
                        {timeUntil(reminder.reminder_at)}
                      </span>
                    )}

                    {memory?.deadline && (
                      <span className={styles.metaItem}>
                        <CalendarIcon />
                        <span>Deadline: {formatDate(memory.deadline)}</span>
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className={styles.deleteActionButton}
                  onClick={() => deleteReminder(reminder)}
                  aria-label="Delete reminder"
                  title="Delete reminder"
                >
                  <TrashIcon />
                </button>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5.5" width="17" height="15" rx="3" />
      <path d="M7.5 3.5v4M16.5 3.5v4M3.5 10h17" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function FilterIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h18M7 12h10M10 18h4" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M10 11v6M14 11v6" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
    </svg>
  );
}

function LayersIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.5 2.3 2.3 4.7-5.1" />
    </svg>
  );
}

function HourglassIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 3h12M6 21h12" />
      <path d="M8 3v4a4 4 0 0 0 8 0V3M8 21v-4a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
