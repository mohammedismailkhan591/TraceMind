"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import styles from "./page.module.css";
import { createClient, isSupabaseConfigured } from "../lib/supabase";
import {
  DEFAULT_TIME_ZONE,
  getZonedDateParts,
  normalizeTimeZone,
} from "../lib/ai-analysis";
import HomeQuickModals, {
  type QuickModalKind,
} from "../components/HomeQuickModals";

type MemoryRow = {
  id: string;
  title: string;
  summary: string | null;
  category: string | null;
  source_type: string;
  source_url: string | null;
  deadline: string | null;
  is_favorite: boolean | null;
  created_at: string;
};

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: "Pending" | "In Progress" | "Completed";
  priority: "High" | "Medium" | "Low";
  category: string;
  due_at: string | null;
  completed_at: string | null;
};

type ReminderRow = {
  id: string;
  title: string;
  reminder_at: string;
  completed: boolean;
  memory_id: string | null;
  reminder_kind: string | null;
};

type CalendarEventRow = {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  category: string;
  all_day: boolean;
};

type OpportunityRow = {
  id: string;
  title: string;
  organization: string | null;
  category: string;
  status: string;
  priority: string;
  deadline: string | null;
  source_url: string | null;
  is_favorite: boolean | null;
  created_at: string;
};

type AchievementRow = {
  id: string;
  title: string;
  organization: string | null;
  achieved_at: string;
  category: string;
};

type ConversationRow = {
  id: string;
  title: string;
  updated_at: string;
};

type TodayFilter = "all" | "pending" | "overdue" | "completed";

type TodayItem = {
  id: string;
  kind: "task" | "event" | "deadline" | "reminder";
  title: string;
  subtitle: string;
  timeLabel: string;
  sortTime: number;
  state: "completed" | "pending" | "overdue";
  href: string;
  taskRecord?: TaskRow;
};

const ACHIEVEMENT_CATEGORY_COUNT = 7;

export default function HomePage() {
  const supabase = useMemo(() => createClient(), []);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [timeZone, setTimeZone] = useState(DEFAULT_TIME_ZONE);
  const [error, setError] = useState("");

  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [reminders, setReminders] = useState<ReminderRow[]>([]);
  const [events, setEvents] = useState<CalendarEventRow[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityRow[]>([]);
  const [achievements, setAchievements] = useState<AchievementRow[]>([]);
  const [conversations, setConversations] = useState<ConversationRow[]>([]);

  const [todayFilter, setTodayFilter] = useState<TodayFilter>("all");
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<QuickModalKind>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadDashboard = useCallback(
    async (backgroundRefresh = false) => {
      if (backgroundRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");

      if (!isSupabaseConfigured()) {
        setUserId(null);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError) {
          throw userError;
        }

        if (!user) {
          setUserId(null);
          setMemories([]);
          setTasks([]);
          setReminders([]);
          setEvents([]);
          setOpportunities([]);
          setAchievements([]);
          setConversations([]);
          setLoading(false);
          setRefreshing(false);
          return;
        }

        setUserId(user.id);
        setEmail(user.email || "");

        const [
          profileRes,
          prefsRes,
          memoriesRes,
          tasksRes,
          remindersRes,
          eventsRes,
          opportunitiesRes,
          achievementsRes,
          conversationsRes,
        ] = await Promise.all([
          supabase
            .from("profiles")
            .select("full_name, avatar_url")
            .eq("id", user.id)
            .maybeSingle(),
          supabase
            .from("notification_preferences")
            .select("timezone")
            .eq("user_id", user.id)
            .maybeSingle(),
          supabase
            .from("memories")
            .select(
              "id,title,summary,category,source_type,source_url,deadline,is_favorite,created_at"
            )
            .eq("user_id", user.id)
            .order("created_at", { ascending: false }),
          supabase
            .from("action_items")
            .select(
              "id,title,description,status,priority,category,due_at,completed_at"
            )
            .eq("user_id", user.id)
            .order("due_at", { ascending: true, nullsFirst: false }),
          supabase
            .from("reminders")
            .select("id,title,reminder_at,completed,memory_id,reminder_kind")
            .eq("user_id", user.id)
            .order("reminder_at", { ascending: true }),
          supabase
            .from("calendar_events")
            .select("id,title,description,starts_at,ends_at,category,all_day")
            .eq("user_id", user.id)
            .order("starts_at", { ascending: true }),
          supabase
            .from("opportunities")
            .select(
              "id,title,organization,category,status,priority,deadline,source_url,is_favorite,created_at"
            )
            .eq("user_id", user.id)
            .order("created_at", { ascending: false }),
          supabase
            .from("achievements")
            .select("id,title,organization,achieved_at,category")
            .eq("user_id", user.id)
            .order("achieved_at", { ascending: false }),
          supabase
            .from("assistant_conversations")
            .select("id,title,updated_at")
            .eq("user_id", user.id)
            .order("updated_at", { ascending: false })
            .limit(3),
        ]);

        const resolvedName =
          profileRes.data?.full_name ||
          (user.user_metadata?.full_name as string | undefined) ||
          (user.user_metadata?.name as string | undefined) ||
          (user.email ? user.email.split("@")[0] : "");
        setFullName(resolvedName || "");

        if (prefsRes.data?.timezone) {
          setTimeZone(normalizeTimeZone(prefsRes.data.timezone));
        } else {
          setTimeZone(DEFAULT_TIME_ZONE);
        }

        const rawAvatar = profileRes.data?.avatar_url || "";
        if (!rawAvatar) {
          setAvatarUrl("");
        } else if (
          rawAvatar.includes("/profile-avatars/") ||
          !/^https?:\/\//i.test(rawAvatar)
        ) {
          const path = rawAvatar.includes("/profile-avatars/")
            ? rawAvatar.split("/profile-avatars/")[1] || ""
            : rawAvatar;
          if (path) {
            const { data: signed } = await supabase.storage
              .from("profile-avatars")
              .createSignedUrl(path, 3600);
            setAvatarUrl(signed?.signedUrl || "");
          } else {
            setAvatarUrl("");
          }
        } else {
          setAvatarUrl(rawAvatar);
        }

        const firstError = [
          memoriesRes.error,
          tasksRes.error,
          remindersRes.error,
          eventsRes.error,
          opportunitiesRes.error,
          achievementsRes.error,
        ].find(Boolean);

        if (firstError) {
          setError(
            "Some workspace sections could not be loaded completely. Refresh to try again."
          );
        }

        setMemories((memoriesRes.data || []) as MemoryRow[]);
        setTasks((tasksRes.data || []) as TaskRow[]);
        setReminders((remindersRes.data || []) as ReminderRow[]);
        setEvents((eventsRes.data || []) as CalendarEventRow[]);
        setOpportunities((opportunitiesRes.data || []) as OpportunityRow[]);
        setAchievements((achievementsRes.data || []) as AchievementRow[]);
        setConversations((conversationsRes.data || []) as ConversationRow[]);
        setNowMs(Date.now());
      } catch (err) {
        console.error("Home dashboard load error:", err);
        setError("We could not load your TraceMind workspace right now.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [supabase]
  );

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  useEffect(() => {
    const onProfileUpdated = () => {
      void loadDashboard(true);
    };
    window.addEventListener("tracemind-profile-updated", onProfileUpdated);
    return () =>
      window.removeEventListener("tracemind-profile-updated", onProfileUpdated);
  }, [loadDashboard]);

  async function toggleTaskStatus(task: TaskRow) {
    if (!userId || togglingTaskId === task.id) return;
    setTogglingTaskId(task.id);
    const nextStatus = task.status === "Completed" ? "Pending" : "Completed";

    const { error: updateError } = await supabase
      .from("action_items")
      .update({
        status: nextStatus,
        completed_at:
          nextStatus === "Completed" ? new Date().toISOString() : null,
      })
      .eq("id", task.id)
      .eq("user_id", userId);

    if (updateError) {
      setError(updateError.message);
    } else {
      setTasks((prev) =>
        prev.map((item) =>
          item.id === task.id
            ? {
                ...item,
                status: nextStatus,
                completed_at:
                  nextStatus === "Completed" ? new Date().toISOString() : null,
              }
            : item
        )
      );
    }
    setTogglingTaskId(null);
  }

  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const todayParts = useMemo(
    () => getZonedDateParts(now, timeZone),
    [now, timeZone]
  );
  const memoryMap = useMemo(() => {
    const map = new Map<string, MemoryRow>();
    memories.forEach((m) => map.set(m.id, m));
    return map;
  }, [memories]);
  const todayKey = `${todayParts.year}-${String(todayParts.month).padStart(
    2,
    "0"
  )}-${String(todayParts.day).padStart(2, "0")}`;

  const dateKeyInZone = useCallback(
    (iso: string | null | undefined) => {
      if (!iso) return "";
      const parsed = new Date(iso);
      if (Number.isNaN(parsed.getTime())) return "";
      const p = getZonedDateParts(parsed, timeZone);
      return `${p.year}-${String(p.month).padStart(2, "0")}-${String(
        p.day
      ).padStart(2, "0")}`;
    },
    [timeZone]
  );

  const openTasks = useMemo(
    () => tasks.filter((t) => t.status !== "Completed"),
    [tasks]
  );
  const completedTasks = useMemo(
    () => tasks.filter((t) => t.status === "Completed"),
    [tasks]
  );
  const highPriorityTasks = useMemo(
    () => openTasks.filter((t) => t.priority === "High"),
    [openTasks]
  );
  const overdueTasks = useMemo(
    () =>
      openTasks.filter(
        (t) => t.due_at && new Date(t.due_at).getTime() < nowMs
      ),
    [openTasks, nowMs]
  );

  const reminderStats = useMemo(() => {
    let upcoming = 0;
    let sent = 0;
    let overdue = 0;

    reminders.forEach((r) => {
      if (r.completed) {
        sent += 1;
      } else if (new Date(r.reminder_at).getTime() > nowMs) {
        upcoming += 1;
      } else {
        overdue += 1;
      }
    });

    const nextReminder =
      reminders.find(
        (r) => !r.completed && new Date(r.reminder_at).getTime() > nowMs
      ) || null;

    return {
      all: reminders.length,
      upcoming,
      sent,
      overdue,
      nextReminder,
    };
  }, [reminders, nowMs]);

  const upcomingEvents = useMemo(
    () =>
      events.filter((ev) => {
        const key = dateKeyInZone(ev.starts_at);
        return (
          new Date(ev.starts_at).getTime() >= nowMs || key === todayKey
        );
      }),
    [events, dateKeyInZone, nowMs, todayKey]
  );
  const nextImportantEvent = upcomingEvents[0] || null;

  const favoriteMemoriesCount = useMemo(
    () => memories.filter((m) => m.is_favorite).length,
    [memories]
  );

  const upcomingDeadlinesList = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      deadline: string;
      source: "Memory" | "Task" | "Opportunity";
      href: string;
      isOverdue: boolean;
    }> = [];

    memories.forEach((m) => {
      if (!m.deadline) return;
      const ms = new Date(m.deadline).getTime();
      if (Number.isNaN(ms)) return;
      items.push({
        id: `mem-${m.id}`,
        title: m.title,
        deadline: m.deadline,
        source: "Memory",
        href: `/memories/${m.id}`,
        isOverdue: ms < nowMs,
      });
    });

    openTasks.forEach((t) => {
      if (!t.due_at) return;
      const ms = new Date(t.due_at).getTime();
      if (Number.isNaN(ms)) return;
      items.push({
        id: `task-${t.id}`,
        title: t.title,
        deadline: t.due_at,
        source: "Task",
        href: "/action-items",
        isOverdue: ms < nowMs,
      });
    });

    opportunities.forEach((o) => {
      if (!o.deadline) return;
      const ms = new Date(o.deadline).getTime();
      if (Number.isNaN(ms)) return;
      items.push({
        id: `opp-${o.id}`,
        title: o.title,
        deadline: o.deadline,
        source: "Opportunity",
        href: "/opportunities",
        isOverdue: ms < nowMs,
      });
    });

    return items.sort(
      (a, b) =>
        new Date(a.deadline).getTime() - new Date(b.deadline).getTime()
    );
  }, [memories, openTasks, opportunities, nowMs]);

  const activeDeadlines = useMemo(
    () => upcomingDeadlinesList.filter((d) => !d.isOverdue),
    [upcomingDeadlinesList]
  );

  const todayOverviewItems = useMemo(() => {
    const list: TodayItem[] = [];

    tasks.forEach((t) => {
      const dueKey = dateKeyInZone(t.due_at);
      const completedKey = dateKeyInZone(t.completed_at);
      const isOverdue =
        t.status !== "Completed" &&
        Boolean(t.due_at) &&
        new Date(t.due_at as string).getTime() < nowMs;
      const isToday = dueKey === todayKey || completedKey === todayKey;

      if (isOverdue || isToday) {
        list.push({
          id: `today-task-${t.id}`,
          kind: "task",
          title: t.title,
          subtitle: `${t.priority} priority · ${t.category || "Task"}`,
          timeLabel: t.due_at
            ? formatShortDateTime(t.due_at, timeZone)
            : "Completed today",
          sortTime: t.due_at ? new Date(t.due_at).getTime() : nowMs,
          state:
            t.status === "Completed"
              ? "completed"
              : isOverdue
              ? "overdue"
              : "pending",
          href: "/action-items",
          taskRecord: t,
        });
      }
    });

    events.forEach((ev) => {
      if (dateKeyInZone(ev.starts_at) !== todayKey) return;
      const endsMs = ev.ends_at
        ? new Date(ev.ends_at).getTime()
        : new Date(ev.starts_at).getTime();
      list.push({
        id: `today-ev-${ev.id}`,
        kind: "event",
        title: ev.title,
        subtitle: `Event · ${ev.category}`,
        timeLabel: ev.all_day
          ? "All day"
          : formatTimeOnly(ev.starts_at, timeZone),
        sortTime: new Date(ev.starts_at).getTime(),
        state: !ev.all_day && endsMs < nowMs ? "completed" : "pending",
        href: "/calendar",
      });
    });

    reminders.forEach((r) => {
      const remKey = dateKeyInZone(r.reminder_at);
      const remMs = new Date(r.reminder_at).getTime();
      const isOverdue = !r.completed && remMs < nowMs;
      if (remKey === todayKey || isOverdue) {
        list.push({
          id: `today-rem-${r.id}`,
          kind: "reminder",
          title: r.title,
          subtitle: `Reminder · ${getReminderWindowLabel(r.reminder_kind)}`,
          timeLabel: formatShortDateTime(r.reminder_at, timeZone),
          sortTime: remMs,
          state: r.completed
            ? "completed"
            : isOverdue
            ? "overdue"
            : "pending",
          href: "/reminders",
        });
      }
    });

    upcomingDeadlinesList.forEach((d) => {
      if (d.source === "Task") return;
      const ms = new Date(d.deadline).getTime();
      const withinWeek = ms >= nowMs && ms - nowMs <= 7 * 24 * 60 * 60 * 1000;
      const dueKey = dateKeyInZone(d.deadline);
      if (dueKey === todayKey || withinWeek) {
        list.push({
          id: `today-dl-${d.id}`,
          kind: "deadline",
          title: d.title,
          subtitle: `${d.source} deadline`,
          timeLabel: formatShortDateTime(d.deadline, timeZone),
          sortTime: ms,
          state: d.isOverdue ? "overdue" : "pending",
          href: d.href,
        });
      }
    });

    return list.sort((a, b) => {
      const rank = { overdue: 0, pending: 1, completed: 2 };
      if (rank[a.state] !== rank[b.state]) {
        return rank[a.state] - rank[b.state];
      }
      return a.sortTime - b.sortTime;
    });
  }, [
    tasks,
    events,
    reminders,
    upcomingDeadlinesList,
    dateKeyInZone,
    todayKey,
    nowMs,
    timeZone,
  ]);

  const todayCounts = useMemo(
    () => ({
      all: todayOverviewItems.length,
      pending: todayOverviewItems.filter((i) => i.state === "pending").length,
      overdue: todayOverviewItems.filter((i) => i.state === "overdue").length,
      completed: todayOverviewItems.filter((i) => i.state === "completed")
        .length,
    }),
    [todayOverviewItems]
  );

  const filteredTodayItems = useMemo(() => {
    if (todayFilter === "all") return todayOverviewItems;
    return todayOverviewItems.filter((item) => item.state === todayFilter);
  }, [todayOverviewItems, todayFilter]);

  const achievementCategoriesCovered = useMemo(
    () => new Set(achievements.map((a) => a.category)).size,
    [achievements]
  );
  const achievementsThisYear = useMemo(
    () =>
      achievements.filter(
        (a) =>
          new Date(a.achieved_at + "T00:00:00").getFullYear() ===
          todayParts.year
      ).length,
    [achievements, todayParts.year]
  );
  const achievementProgressPct = Math.min(
    100,
    Math.round(
      (achievementCategoriesCovered / ACHIEVEMENT_CATEGORY_COUNT) * 100
    )
  );

  const taskCompletionPct =
    tasks.length > 0
      ? Math.round((completedTasks.length / tasks.length) * 100)
      : 0;

  const opportunityCategorySummary = useMemo(() => {
    const counts = new Map<string, number>();
    opportunities.forEach((o) => {
      counts.set(o.category, (counts.get(o.category) || 0) + 1);
    });
    return Array.from(counts.entries()).slice(0, 5);
  }, [opportunities]);

  const firstName = fullName.trim().split(/\s+/)[0] || "there";
  const initials = (fullName || email || "T")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  const greetingText =
    todayParts.hour < 12
      ? "Good morning"
      : todayParts.hour < 17
      ? "Good afternoon"
      : "Good evening";

  const formattedCurrentDate = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);

  const contextualSubtitle = useMemo(() => {
    if (loading) return "Preparing your TraceMind workspace...";
    const parts: string[] = [];
    if (openTasks.length > 0) {
      parts.push(
        `${openTasks.length} pending ${openTasks.length === 1 ? "task" : "tasks"}`
      );
    }
    if (activeDeadlines.length > 0) {
      parts.push(
        `${activeDeadlines.length} upcoming ${
          activeDeadlines.length === 1 ? "deadline" : "deadlines"
        }`
      );
    }
    if (todayCounts.overdue > 0) {
      parts.push(`${todayCounts.overdue} overdue`);
    }
    if (parts.length === 0) {
      return "Your workspace is calm and caught up. Capture something new or plan your next step.";
    }
    return `Here's your pulse: ${parts.join(" · ")}.`;
  }, [loading, openTasks.length, activeDeadlines.length, todayCounts.overdue]);

  // Pure SVG completion ring geometry
  const ringRadius = 21;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringStrokeOffset =
    ringCircumference - (taskCompletionPct / 100) * ringCircumference;

  if (!loading && !userId) {
    return (
      <main className={styles.page}>
        <section className={styles.signedOutCard}>
          <div className={styles.eyebrowRow}>
            <span className={styles.eyebrow}>WORKSPACE</span>
            <span className={styles.syncBadge}>
              <span className={styles.statusDot} />
              <span>Private Space</span>
            </span>
          </div>

          <h1 className={styles.title}>Welcome to TraceMind</h1>
          <p className={styles.subtitle}>
            Sign in to view your saved memories, deadlines, reminders, calendar
            events, action items, opportunities, and AI Assistant.
          </p>

          <div className={styles.signedOutActions}>
            <Link href="/login" className={styles.primaryButton}>
              Log in to workspace
            </Link>
            <Link href="/signup" className={styles.secondaryButton}>
              Create account
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const actionableTasksPreview = [
    ...highPriorityTasks,
    ...openTasks.filter((t) => t.priority !== "High"),
    ...completedTasks,
  ].slice(0, 4);

  const remindersPreview = reminders
    .filter((r) => !r.completed)
    .concat(reminders.filter((r) => r.completed))
    .slice(0, 4);

  return (
    <main className={styles.page}>
      {/* 1. WELCOME HEADER & INTEGRATED QUICK ACTIONS */}
      <header className={styles.heroCard}>
        <div className={styles.headerTop}>
          <div className={styles.headerIdentity}>
            <div className={styles.eyebrowRow}>
              <p className={styles.eyebrow}>CONTROL CENTER</p>
              <span className={styles.datePill} suppressHydrationWarning>
                <CalendarIcon />
                <span suppressHydrationWarning>{formattedCurrentDate}</span>
              </span>
              <span className={styles.syncBadge} aria-live="polite">
                <span
                  className={
                    loading || refreshing
                      ? `${styles.statusDot} ${styles.statusDotSyncing}`
                      : styles.statusDot
                  }
                />
                <span>{loading || refreshing ? "Syncing" : "Live"}</span>
              </span>
            </div>

            <div className={styles.greetingRow}>
              <Link
                href="/settings"
                className={styles.profileChip}
                title={fullName || email || "Workspace settings"}
              >
                {avatarUrl ? (
                  <img src={avatarUrl} alt="" />
                ) : (
                  <span>{initials || "T"}</span>
                )}
              </Link>

              <div className={styles.headerCopy}>
                <h1 className={styles.title} suppressHydrationWarning>
                  {greetingText}, {firstName}.
                </h1>
                <p className={styles.subtitle}>{contextualSubtitle}</p>
              </div>
            </div>
          </div>

          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setActiveModal("task")}
            >
              <PlusIcon />
              <span>Quick Add Task</span>
            </button>
            <Link href="/capture" className={styles.primaryButton}>
              <PlusIcon />
              <span>Quick Capture</span>
            </Link>
          </div>
        </div>

        {/* 12. QUICK ACTIONS STRIP */}
        <div className={styles.quickStrip} aria-label="Quick actions">
          <span className={styles.quickStripLabel}>Quick actions</span>
          <div className={styles.quickStripPills}>
            <Link href="/capture" className={styles.quickPill}>
              <CaptureIcon />
              <span>Capture Memory</span>
            </Link>
            <button
              type="button"
              className={styles.quickPill}
              onClick={() => setActiveModal("task")}
            >
              <TaskIcon />
              <span>Add Task</span>
            </button>
            <button
              type="button"
              className={styles.quickPill}
              onClick={() => setActiveModal("event")}
            >
              <CalendarIcon />
              <span>Add Event</span>
            </button>
            <button
              type="button"
              className={styles.quickPill}
              onClick={() => setActiveModal("opportunity")}
            >
              <OpportunityIcon />
              <span>Add Opportunity</span>
            </button>
            <Link href="/assistant" className={styles.quickPill}>
              <SparkIcon />
              <span>Open AI Assistant</span>
            </Link>
            <Link href="/search" className={styles.quickPill}>
              <SearchIcon />
              <span>Search Memories</span>
            </Link>
          </div>
        </div>
      </header>

      {error && (
        <div className={styles.errorBox} role="alert">
          <strong>Workspace sync notice</strong>
          <span>{error}</span>
        </div>
      )}

      {/* 2. OVERALL STATISTICS (Spacious 3x2 grid) */}
      <section className={styles.summaryGrid} aria-label="Workspace statistics">
        <Link href="/memories" className={styles.summaryCard}>
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Total Memories</span>
            <span className={styles.summaryIcon} aria-hidden="true">
              <MemoryIcon />
            </span>
          </div>
          <div className={styles.summaryValueRow}>
            <strong className={styles.summaryValue}>
              {loading ? <span className={styles.skeletonNum} /> : memories.length}
            </strong>
            <span className={styles.cardArrow} aria-hidden="true">↗</span>
          </div>
          <span className={styles.summaryCaption}>
            {favoriteMemoriesCount} favorites saved
          </span>
        </Link>

        <Link href="/action-items" className={styles.summaryCard}>
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Pending Tasks</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconAmber}`}
              aria-hidden="true"
            >
              <TaskIcon />
            </span>
          </div>
          <div className={styles.summaryValueRow}>
            <strong className={styles.summaryValue}>
              {loading ? <span className={styles.skeletonNum} /> : openTasks.length}
            </strong>
            <span className={styles.cardArrow} aria-hidden="true">↗</span>
          </div>
          <span className={styles.summaryCaption}>
            {overdueTasks.length > 0
              ? `${overdueTasks.length} overdue attention`
              : `${completedTasks.length} completed`}
          </span>
        </Link>

        <Link href="/reminders" className={styles.summaryCard}>
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Upcoming Reminders</span>
            <span className={styles.summaryIcon} aria-hidden="true">
              <BellIcon />
            </span>
          </div>
          <div className={styles.summaryValueRow}>
            <strong className={styles.summaryValue}>
              {loading ? (
                <span className={styles.skeletonNum} />
              ) : (
                reminderStats.upcoming
              )}
            </strong>
            <span className={styles.cardArrow} aria-hidden="true">↗</span>
          </div>
          <span className={styles.summaryCaption}>
            {reminderStats.overdue > 0
              ? `${reminderStats.overdue} due for review`
              : `${reminderStats.sent} delivered`}
          </span>
        </Link>

        <Link href="/calendar" className={styles.summaryCard}>
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Calendar Events</span>
            <span className={styles.summaryIcon} aria-hidden="true">
              <CalendarIcon />
            </span>
          </div>
          <div className={styles.summaryValueRow}>
            <strong className={styles.summaryValue}>
              {loading ? <span className={styles.skeletonNum} /> : events.length}
            </strong>
            <span className={styles.cardArrow} aria-hidden="true">↗</span>
          </div>
          <span className={styles.summaryCaption}>
            {upcomingEvents.length} upcoming scheduled
          </span>
        </Link>

        <Link href="/opportunities" className={styles.summaryCard}>
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Saved Opportunities</span>
            <span className={styles.summaryIcon} aria-hidden="true">
              <OpportunityIcon />
            </span>
          </div>
          <div className={styles.summaryValueRow}>
            <strong className={styles.summaryValue}>
              {loading ? (
                <span className={styles.skeletonNum} />
              ) : (
                opportunities.length
              )}
            </strong>
            <span className={styles.cardArrow} aria-hidden="true">↗</span>
          </div>
          <span className={styles.summaryCaption}>
            {
              opportunities.filter(
                (o) =>
                  o.status === "Applied" || o.status === "Planning to Apply"
              ).length
            }{" "}
            active applications
          </span>
        </Link>

        <Link href="/achievements" className={styles.summaryCard}>
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Completed Achievements</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconSuccess}`}
              aria-hidden="true"
            >
              <AchievementIcon />
            </span>
          </div>
          <div className={styles.summaryValueRow}>
            <strong className={styles.summaryValue}>
              {loading ? (
                <span className={styles.skeletonNum} />
              ) : (
                achievements.length
              )}
            </strong>
            <span className={styles.cardArrow} aria-hidden="true">↗</span>
          </div>
          <span className={styles.summaryCaption}>
            {achievementsThisYear} recorded this year
          </span>
        </Link>
      </section>

      {/* FOCUS ROW: 3. TODAY'S OVERVIEW + 6. REMINDERS OVERVIEW */}
      <div className={styles.focusGrid}>
        <section className={styles.panel} aria-label="Today's overview">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>TODAY&apos;S PULSE</p>
              <h2 className={styles.panelTitle}>Today&apos;s Overview</h2>
            </div>

            <div className={styles.tabsList} role="tablist" aria-label="Today filter">
              {(
                [
                  { id: "all", label: "All", count: todayCounts.all },
                  { id: "pending", label: "Pending", count: todayCounts.pending },
                  { id: "overdue", label: "Overdue", count: todayCounts.overdue },
                  {
                    id: "completed",
                    label: "Done",
                    count: todayCounts.completed,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={todayFilter === tab.id}
                  className={`${styles.tabButton} ${
                    todayFilter === tab.id ? styles.tabButtonActive : ""
                  }`}
                  onClick={() => setTodayFilter(tab.id)}
                >
                  <span>{tab.label}</span>
                  <span className={styles.tabCount}>{tab.count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={styles.panelBody}>
            {loading ? (
              <div className={styles.quietState}>Loading today&apos;s items...</div>
            ) : filteredTodayItems.length === 0 ? (
              <div className={styles.quietEmpty}>
                <span className={styles.quietEmptyIcon} aria-hidden="true">
                  <CheckIcon />
                </span>
                <strong>
                  {todayOverviewItems.length > 0
                    ? "No items in this status filter"
                    : "All caught up for today"}
                </strong>
                <p>
                  {todayOverviewItems.length > 0
                    ? "Switch tabs above to inspect other items."
                    : "Tasks due today, events, deadlines, and urgent reminders appear here."}
                </p>
                {todayOverviewItems.length > 0 ? (
                  <button
                    type="button"
                    className={styles.subtleActionButton}
                    onClick={() => setTodayFilter("all")}
                  >
                    Show all items
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.subtleActionButton}
                    onClick={() => setActiveModal("task")}
                  >
                    + Add a task
                  </button>
                )}
              </div>
            ) : (
              <div className={styles.dividerList}>
                {filteredTodayItems.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className={`${styles.dividerRow} ${
                      item.state === "completed" ? styles.rowCompleted : ""
                    }`}
                  >
                    {item.taskRecord ? (
                      <button
                        type="button"
                        className={`${styles.checkButton} ${
                          item.state === "completed" ? styles.checkButtonDone : ""
                        }`}
                        onClick={() => void toggleTaskStatus(item.taskRecord!)}
                        disabled={togglingTaskId === item.taskRecord.id}
                        aria-label={
                          item.state === "completed"
                            ? "Mark task pending"
                            : "Mark task complete"
                        }
                      >
                        {item.state === "completed" ? <CheckIcon /> : null}
                      </button>
                    ) : (
                      <span className={styles.rowIcon} aria-hidden="true">
                        {item.kind === "event" ? (
                          <CalendarIcon />
                        ) : item.kind === "reminder" ? (
                          <BellIcon />
                        ) : (
                          <ClockIcon />
                        )}
                      </span>
                    )}

                    <Link href={item.href as never} className={styles.dividerRowLink}>
                      <div className={styles.rowText}>
                        <strong className={styles.rowTitle}>{item.title}</strong>
                        <span className={styles.rowMeta}>
                          {item.subtitle} · {item.timeLabel}
                        </span>
                      </div>

                      <span
                        className={`${styles.statusPill} ${
                          item.state === "completed"
                            ? styles.statusCompleted
                            : item.state === "overdue"
                            ? styles.statusOverdue
                            : styles.statusUpcoming
                        }`}
                      >
                        {item.state === "completed"
                          ? "Completed"
                          : item.state === "overdue"
                          ? "Overdue"
                          : "Pending"}
                      </span>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <footer className={styles.panelFooter}>
            <span className={styles.footerHint}>
              {todayCounts.overdue > 0
                ? `${todayCounts.overdue} overdue · ${todayCounts.pending} pending`
                : `${todayCounts.pending} active today`}
            </span>
            <Link href="/action-items" className={styles.viewAllLink}>
              View all tasks →
            </Link>
          </footer>
        </section>

        {/* 6. REMINDERS OVERVIEW */}
        <section className={styles.panel} aria-label="Reminders Overview">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>REFLECT</p>
              <h2 className={styles.panelTitle}>Reminders Overview</h2>
            </div>

            <div className={styles.inlineCounters}>
              <span>
                <b>{reminderStats.upcoming}</b> Upcoming
              </span>
              <span>
                <b>{reminderStats.overdue}</b> Overdue
              </span>
              <span>
                <b>{reminderStats.sent}</b> Sent
              </span>
            </div>
          </div>

          <div className={styles.panelBody}>
            {reminderStats.nextReminder && (
              <div className={styles.spotlightBand}>
                <div className={styles.spotlightLeft}>
                  <span className={styles.spotlightIcon} aria-hidden="true">
                    <BellIcon />
                  </span>
                  <div className={styles.spotlightCopy}>
                    <span className={styles.spotlightKicker}>NEXT NOTIFICATION</span>
                    <strong className={styles.spotlightTitle}>
                      {reminderStats.nextReminder.title}
                    </strong>
                    <span className={styles.spotlightMeta}>
                      {formatShortDateTime(
                        reminderStats.nextReminder.reminder_at,
                        timeZone
                      )}
                    </span>
                  </div>
                </div>
                <span className={styles.countdownBadge}>
                  {timeUntil(reminderStats.nextReminder.reminder_at)}
                </span>
              </div>
            )}

            {loading ? (
              <div className={styles.quietState}>Loading reminders...</div>
            ) : reminders.length === 0 ? (
              <div className={styles.quietEmpty}>
                <span className={styles.quietEmptyIcon} aria-hidden="true">
                  <BellIcon />
                </span>
                <strong>No reminders scheduled</strong>
                <p>
                  Memories with deadlines automatically schedule 24h, 7h &amp; 1h
                  checkpoints.
                </p>
                <Link href="/capture" className={styles.subtleActionButton}>
                  Capture a deadline
                </Link>
              </div>
            ) : (
              <div className={styles.dividerList}>
                {remindersPreview.map((rem) => {
                  const isFuture =
                    new Date(rem.reminder_at).getTime() > nowMs;
                  const linkedMemory = rem.memory_id
                    ? memoryMap.get(rem.memory_id)
                    : null;
                  const statusLabel = rem.completed
                    ? "Sent"
                    : isFuture
                    ? "Upcoming"
                    : "Overdue";
                  const statusClass = rem.completed
                    ? styles.statusCompleted
                    : isFuture
                    ? styles.statusUpcoming
                    : styles.statusOverdue;

                  return (
                    <Link
                      key={rem.id}
                      href="/reminders"
                      className={styles.dividerRowClickable}
                    >
                      <span className={styles.rowIcon} aria-hidden="true">
                        <BellIcon />
                      </span>
                      <div className={styles.rowText}>
                        <strong className={styles.rowTitle}>{rem.title}</strong>
                        <span className={styles.rowMeta}>
                          {formatShortDateTime(rem.reminder_at, timeZone)} ·{" "}
                          {getReminderWindowLabel(rem.reminder_kind)}
                          {linkedMemory?.deadline
                            ? ` · Deadline ${formatShortDate(
                                linkedMemory.deadline,
                                timeZone
                              )}`
                            : ""}
                        </span>
                      </div>
                      <span className={`${styles.statusPill} ${statusClass}`}>
                        {statusLabel}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <footer className={styles.panelFooter}>
            <span className={styles.footerHint}>
              {activeDeadlines.length} active deadlines tracked
            </span>
            <Link href="/reminders" className={styles.viewAllLink}>
              View all reminders →
            </Link>
          </footer>
        </section>
      </div>

      {/* 11. PRODUCTIVITY OVERVIEW (Full-width insights band) */}
      <section className={styles.productivityBand} aria-label="Productivity Overview">
        <div className={styles.productivityHeader}>
          <div>
            <p className={styles.panelEyebrow}>PRODUCTIVITY OVERVIEW</p>
            <h2 className={styles.panelTitle}>Workspace Momentum</h2>
          </div>
          <Link href="/analytics" className={styles.viewAllLink}>
            Open analytics →
          </Link>
        </div>

        <div className={styles.productivityCards}>
          <div className={styles.prodMetricCard}>
            <div className={styles.ringWrap} aria-hidden="true">
              <svg viewBox="0 0 52 52">
                <circle
                  cx="26"
                  cy="26"
                  r={ringRadius}
                  className={styles.ringTrack}
                />
                <circle
                  cx="26"
                  cy="26"
                  r={ringRadius}
                  className={styles.ringFill}
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringStrokeOffset}
                />
              </svg>
              <span>{taskCompletionPct}%</span>
            </div>
            <div className={styles.prodMetricCopy}>
              <span className={styles.prodLabel}>Task Completion</span>
              <strong>
                {completedTasks.length} of {tasks.length} done
              </strong>
              <small>{openTasks.length} tasks still pending</small>
            </div>
          </div>

          <div className={styles.prodMetricCard}>
            <div className={styles.prodMetricTop}>
              <span className={styles.prodLabel}>Achievement Progress</span>
              <strong>{achievementProgressPct}%</strong>
            </div>
            <div className={styles.progressTrack} aria-hidden="true">
              <div
                className={`${styles.progressFill} ${styles.progressFillSuccess}`}
                style={{ width: `${achievementProgressPct}%` }}
              />
            </div>
            <small>
              {achievementCategoriesCovered} of {ACHIEVEMENT_CATEGORY_COUNT}{" "}
              milestone categories covered
            </small>
          </div>

          <div className={styles.prodMetricCard}>
            <div className={styles.prodMetricTop}>
              <span className={styles.prodLabel}>Upcoming Deadlines</span>
              <strong>{activeDeadlines.length}</strong>
            </div>
            <div className={styles.prodMetricLine}>
              <ClockIcon />
              <span>
                {activeDeadlines.length > 0
                  ? `${activeDeadlines[0].title} (${formatShortDate(
                      activeDeadlines[0].deadline,
                      timeZone
                    )})`
                  : "No upcoming deadlines pending"}
              </span>
            </div>
            <small>Across memories, tasks &amp; opportunities</small>
          </div>

          <div className={styles.prodMetricCard}>
            <div className={styles.prodMetricTop}>
              <span className={styles.prodLabel}>Knowledge Captured</span>
              <strong>{memories.length}</strong>
            </div>
            <div className={styles.prodSplitPills}>
              <span>{favoriteMemoriesCount} starred</span>
              <span>{opportunities.length} opportunities</span>
            </div>
            <small>Updated with real workspace records</small>
          </div>
        </div>
      </section>

      {/* ORGANIZE & SCHEDULE ROW: 4. CALENDAR OVERVIEW + 5. ACTION ITEMS OVERVIEW */}
      <div className={styles.balancedGrid}>
        <section className={styles.panel} aria-label="Calendar Overview">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>SCHEDULE</p>
              <h2 className={styles.panelTitle}>Calendar Overview</h2>
            </div>
            <button
              type="button"
              className={styles.subtleActionButton}
              onClick={() => setActiveModal("event")}
            >
              + Quick Add Event
            </button>
          </div>

          <div className={styles.panelBody}>
            <div className={styles.spotlightBand}>
              <div className={styles.spotlightLeft}>
                <div className={styles.todayDateTile} suppressHydrationWarning>
                  <span suppressHydrationWarning>
                    {new Intl.DateTimeFormat("en-US", {
                      timeZone,
                      month: "short",
                    }).format(now)}
                  </span>
                  <strong suppressHydrationWarning>{todayParts.day}</strong>
                </div>

                <div className={styles.spotlightCopy}>
                  <span className={styles.spotlightKicker}>
                    {nextImportantEvent ? "NEXT IMPORTANT EVENT" : "TODAY"}
                  </span>
                  <strong className={styles.spotlightTitle}>
                    {nextImportantEvent
                      ? nextImportantEvent.title
                      : "Your schedule is clear"}
                  </strong>
                  <span className={styles.spotlightMeta}>
                    {nextImportantEvent
                      ? `${formatShortDateTime(
                          nextImportantEvent.starts_at,
                          timeZone
                        )} · ${nextImportantEvent.category}`
                      : formattedCurrentDate}
                  </span>
                </div>
              </div>
            </div>

            {loading ? (
              <div className={styles.quietState}>Loading events...</div>
            ) : upcomingEvents.length === 0 ? (
              <div className={styles.quietEmpty}>
                <span className={styles.quietEmptyIcon} aria-hidden="true">
                  <CalendarIcon />
                </span>
                <strong>No upcoming calendar events</strong>
                <p>Schedule key dates, interviews, or study blocks.</p>
                <button
                  type="button"
                  className={styles.subtleActionButton}
                  onClick={() => setActiveModal("event")}
                >
                  Schedule event
                </button>
              </div>
            ) : (
              <div className={styles.dividerList}>
                {upcomingEvents.slice(0, 3).map((ev) => (
                  <Link
                    key={ev.id}
                    href="/calendar"
                    className={styles.dividerRowClickable}
                  >
                    <div className={styles.miniDateTile}>
                      <span>{getShortMonth(ev.starts_at, timeZone)}</span>
                      <strong>{getDayNumber(ev.starts_at, timeZone)}</strong>
                    </div>
                    <div className={styles.rowText}>
                      <strong className={styles.rowTitle}>{ev.title}</strong>
                      <span className={styles.rowMeta}>
                        {ev.all_day
                          ? "All day"
                          : formatTimeOnly(ev.starts_at, timeZone)}{" "}
                        · {ev.category}
                      </span>
                    </div>
                    <span className={styles.neutralPill}>{ev.category}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <footer className={styles.panelFooter}>
            <span className={styles.footerHint}>
              {upcomingEvents.length} upcoming events
            </span>
            <Link href="/calendar" className={styles.viewAllLink}>
              View Calendar →
            </Link>
          </footer>
        </section>

        {/* 5. ACTION ITEMS OVERVIEW */}
        <section className={styles.panel} aria-label="Action Items Overview">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>TASKS</p>
              <h2 className={styles.panelTitle}>Action Items</h2>
            </div>

            <div className={styles.inlineCounters}>
              <span>
                <b>{highPriorityTasks.length}</b> High
              </span>
              <span>
                <b>{openTasks.length}</b> Pending
              </span>
              <span>
                <b>{completedTasks.length}</b> Done
              </span>
            </div>
          </div>

          <div className={styles.panelBody}>
            <div className={styles.inlineProgress}>
              <div className={styles.progressTrack} aria-hidden="true">
                <div
                  className={styles.progressFill}
                  style={{ width: `${taskCompletionPct}%` }}
                />
              </div>
              <span>{taskCompletionPct}% completed</span>
            </div>

            {loading ? (
              <div className={styles.quietState}>Loading tasks...</div>
            ) : tasks.length === 0 ? (
              <div className={styles.quietEmpty}>
                <span className={styles.quietEmptyIcon} aria-hidden="true">
                  <TaskIcon />
                </span>
                <strong>No action items yet</strong>
                <p>Break captured deadlines into concrete next steps.</p>
                <button
                  type="button"
                  className={styles.subtleActionButton}
                  onClick={() => setActiveModal("task")}
                >
                  + Add task
                </button>
              </div>
            ) : (
              <div className={styles.dividerList}>
                {actionableTasksPreview.map((task) => {
                  const isOverdue =
                    task.status !== "Completed" &&
                    Boolean(task.due_at) &&
                    new Date(task.due_at as string).getTime() < nowMs;

                  return (
                    <div
                      key={task.id}
                      className={`${styles.dividerRow} ${
                        task.status === "Completed" ? styles.rowCompleted : ""
                      }`}
                    >
                      <button
                        type="button"
                        className={`${styles.checkButton} ${
                          task.status === "Completed"
                            ? styles.checkButtonDone
                            : ""
                        }`}
                        onClick={() => void toggleTaskStatus(task)}
                        disabled={togglingTaskId === task.id}
                        aria-label={
                          task.status === "Completed"
                            ? "Reopen task"
                            : "Complete task"
                        }
                      >
                        {task.status === "Completed" ? <CheckIcon /> : null}
                      </button>

                      <Link href="/action-items" className={styles.dividerRowLink}>
                        <div className={styles.rowText}>
                          <strong className={styles.rowTitle}>{task.title}</strong>
                          <span className={styles.rowMeta}>
                            {task.due_at
                              ? formatShortDateTime(task.due_at, timeZone)
                              : task.category || "No due date"}
                          </span>
                        </div>
                        <span
                          className={`${styles.statusPill} ${
                            isOverdue
                              ? styles.statusOverdue
                              : task.priority === "High"
                              ? styles.statusPending
                              : task.status === "Completed"
                              ? styles.statusCompleted
                              : styles.neutralPill
                          }`}
                        >
                          {isOverdue ? "Overdue" : task.priority}
                        </span>
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <footer className={styles.panelFooter}>
            <button
              type="button"
              className={styles.textActionButton}
              onClick={() => setActiveModal("task")}
            >
              + Add new task
            </button>
            <Link href="/action-items" className={styles.viewAllLink}>
              View all tasks →
            </Link>
          </footer>
        </section>
      </div>

      {/* GROWTH ROW: 7. OPPORTUNITIES OVERVIEW + 8. ACHIEVEMENTS OVERVIEW */}
      <div className={styles.balancedGrid}>
        <section className={styles.panel} aria-label="Opportunities Overview">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>DISCOVER</p>
              <h2 className={styles.panelTitle}>Opportunities Overview</h2>
            </div>
            <button
              type="button"
              className={styles.subtleActionButton}
              onClick={() => setActiveModal("opportunity")}
            >
              + Save opportunity
            </button>
          </div>

          <div className={styles.panelBody}>
            {opportunityCategorySummary.length > 0 && (
              <div className={styles.categoryTagStrip}>
                {opportunityCategorySummary.map(([cat, count]) => (
                  <span key={cat} className={styles.neutralPill}>
                    {cat} · {count}
                  </span>
                ))}
              </div>
            )}

            {loading ? (
              <div className={styles.quietState}>Loading opportunities...</div>
            ) : opportunities.length === 0 ? (
              <div className={styles.quietEmpty}>
                <span className={styles.quietEmptyIcon} aria-hidden="true">
                  <OpportunityIcon />
                </span>
                <strong>No opportunities saved</strong>
                <p>
                  Track jobs, internships, hackathons, scholarships, courses, and
                  events with deadlines.
                </p>
                <button
                  type="button"
                  className={styles.subtleActionButton}
                  onClick={() => setActiveModal("opportunity")}
                >
                  Save first opportunity
                </button>
              </div>
            ) : (
              <div className={styles.dividerList}>
                {opportunities.slice(0, 4).map((opp) => (
                  <Link
                    key={opp.id}
                    href="/opportunities"
                    className={styles.dividerRowClickable}
                  >
                    <span className={styles.rowIcon} aria-hidden="true">
                      <OpportunityIcon />
                    </span>
                    <div className={styles.rowText}>
                      <strong className={styles.rowTitle}>
                        {opp.title}
                        {opp.is_favorite ? " ★" : ""}
                      </strong>
                      <span className={styles.rowMeta}>
                        {opp.organization || opp.category}
                        {opp.deadline
                          ? ` · Due ${formatShortDate(opp.deadline, timeZone)}`
                          : ""}
                      </span>
                    </div>
                    <div className={styles.pillGroup}>
                      <span className={styles.neutralPill}>{opp.category}</span>
                      <span className={`${styles.statusPill} ${styles.statusUpcoming}`}>
                        {opp.status}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <footer className={styles.panelFooter}>
            <span className={styles.footerHint}>
              {opportunities.length} tracked opportunities
            </span>
            <Link href="/opportunities" className={styles.viewAllLink}>
              View all opportunities →
            </Link>
          </footer>
        </section>

        {/* 8. ACHIEVEMENTS OVERVIEW */}
        <section className={styles.panel} aria-label="Achievements Overview">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>MILESTONES</p>
              <h2 className={styles.panelTitle}>Achievements Overview</h2>
            </div>

            <div className={styles.inlineCounters}>
              <span>
                <b>{achievements.length}</b> Total
              </span>
              <span>
                <b>{achievementsThisYear}</b> This year
              </span>
              <span>
                <b>{achievementCategoriesCovered}</b> Categories
              </span>
            </div>
          </div>

          <div className={styles.panelBody}>
            <div className={styles.inlineProgress}>
              <div className={styles.progressTrack} aria-hidden="true">
                <div
                  className={`${styles.progressFill} ${styles.progressFillSuccess}`}
                  style={{ width: `${achievementProgressPct}%` }}
                />
              </div>
              <span>{achievementProgressPct}% goal breadth</span>
            </div>

            {loading ? (
              <div className={styles.quietState}>Loading achievements...</div>
            ) : achievements.length === 0 ? (
              <div className={styles.quietEmpty}>
                <span className={styles.quietEmptyIcon} aria-hidden="true">
                  <AchievementIcon />
                </span>
                <strong>No achievements recorded yet</strong>
                <p>
                  Build a timeline of certificates, courses, awards, and completed
                  projects.
                </p>
                <Link href="/achievements" className={styles.subtleActionButton}>
                  Record achievement
                </Link>
              </div>
            ) : (
              <div className={styles.dividerList}>
                {achievements.slice(0, 4).map((ach) => (
                  <Link
                    key={ach.id}
                    href="/achievements"
                    className={styles.dividerRowClickable}
                  >
                    <span
                      className={`${styles.rowIcon} ${styles.rowIconSuccess}`}
                      aria-hidden="true"
                    >
                      <AchievementIcon />
                    </span>
                    <div className={styles.rowText}>
                      <strong className={styles.rowTitle}>{ach.title}</strong>
                      <span className={styles.rowMeta}>
                        {ach.organization ? `${ach.organization} · ` : ""}
                        {formatShortDate(ach.achieved_at + "T00:00:00", timeZone)}
                      </span>
                    </div>
                    <span className={styles.neutralPill}>{ach.category}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <footer className={styles.panelFooter}>
            <span className={styles.footerHint}>
              {achievements.length} milestones logged
            </span>
            <Link href="/achievements" className={styles.viewAllLink}>
              View achievements →
            </Link>
          </footer>
        </section>
      </div>

      {/* KNOWLEDGE & AI ROW: 9. RECENT MEMORIES + 10. AI ASSISTANT OVERVIEW */}
      <div className={styles.focusGrid}>
        <section className={styles.panel} aria-label="Recent Memories">
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>WORKSPACE</p>
              <h2 className={styles.panelTitle}>Recent Memories</h2>
            </div>
            <Link href="/capture" className={styles.subtleActionButton}>
              + Quick Capture
            </Link>
          </div>

          <div className={styles.panelBody}>
            {loading ? (
              <div className={styles.quietState}>Loading recent memories...</div>
            ) : memories.length === 0 ? (
              <div className={styles.quietEmpty}>
                <span className={styles.quietEmptyIcon} aria-hidden="true">
                  <MemoryIcon />
                </span>
                <strong>No memories saved yet</strong>
                <p>
                  Capture images, PDFs, website links, notes, or voice recordings.
                </p>
                <Link href="/capture" className={styles.subtleActionButton}>
                  Capture your first item
                </Link>
              </div>
            ) : (
              <div className={styles.dividerList}>
                {memories.slice(0, 5).map((mem) => (
                  <Link
                    key={mem.id}
                    href={`/memories/${mem.id}`}
                    className={styles.memoryDividerRow}
                  >
                    <span className={styles.sourceBadge}>
                      {formatSourceType(mem.source_type)}
                    </span>

                    <div className={styles.rowText}>
                      <div className={styles.memoryTitleRow}>
                        <strong className={styles.rowTitle}>{mem.title}</strong>
                        {mem.is_favorite && (
                          <span
                            className={styles.favoriteStar}
                            title="Favorite memory"
                            aria-label="Favorite"
                          >
                            ★
                          </span>
                        )}
                      </div>
                      {mem.summary && (
                        <p className={styles.memorySummary}>{mem.summary}</p>
                      )}
                      <div className={styles.memoryMetaRow}>
                        <span className={styles.neutralPill}>
                          {mem.category || "Other"}
                        </span>
                        <span>{formatShortDate(mem.created_at, timeZone)}</span>
                        {mem.deadline && (
                          <span className={styles.deadlinePill}>
                            Deadline {formatShortDate(mem.deadline, timeZone)}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <footer className={styles.panelFooter}>
            <span className={styles.footerHint}>
              Images, PDFs, links, text &amp; voice
            </span>
            <Link href="/memories" className={styles.viewAllLink}>
              View all memories →
            </Link>
          </footer>
        </section>

        {/* 10. AI ASSISTANT OVERVIEW */}
        <section
          className={`${styles.panel} ${styles.assistantPanel}`}
          aria-label="AI Assistant Overview"
        >
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.panelEyebrow}>TRACEMIND AI</p>
              <h2 className={styles.panelTitle}>AI Assistant</h2>
            </div>
            <Link href="/assistant" className={styles.primaryButtonSmall}>
              Open Assistant
            </Link>
          </div>

          <div className={styles.panelBody}>
            <div className={styles.assistantHeroBox}>
              <span className={styles.spotlightIcon} aria-hidden="true">
                <SparkIcon />
              </span>
              <div>
                <strong>
                  Ask across {memories.length} memories &amp;{" "}
                  {activeDeadlines.length} deadlines
                </strong>
                <p>
                  TraceMind AI uses your saved workspace to surface upcoming
                  deadlines, organize notes, and prioritize action items.
                </p>
              </div>
            </div>

            {conversations.length > 0 && (
              <Link href="/assistant" className={styles.recentThreadLink}>
                <span>Continue recent chat</span>
                <strong>{conversations[0].title}</strong>
              </Link>
            )}

            <div className={styles.dividerList}>
              <Link href="/assistant" className={styles.dividerRowClickable}>
                <span className={styles.rowIcon} aria-hidden="true">
                  <SparkIcon />
                </span>
                <div className={styles.rowText}>
                  <strong className={styles.rowTitle}>
                    Identify upcoming deadlines
                  </strong>
                  <span className={styles.rowMeta}>
                    Summarize time-sensitive items in AI Assistant
                  </span>
                </div>
                <span className={styles.rowArrow} aria-hidden="true">
                  →
                </span>
              </Link>

              <Link href="/assistant" className={styles.dividerRowClickable}>
                <span className={styles.rowIcon} aria-hidden="true">
                  <MemoryIcon />
                </span>
                <div className={styles.rowText}>
                  <strong className={styles.rowTitle}>
                    Organize captured memories
                  </strong>
                  <span className={styles.rowMeta}>
                    Group related links, PDFs, and notes
                  </span>
                </div>
                <span className={styles.rowArrow} aria-hidden="true">
                  →
                </span>
              </Link>

              <Link href="/reminders" className={styles.dividerRowClickable}>
                <span className={styles.rowIcon} aria-hidden="true">
                  <BellIcon />
                </span>
                <div className={styles.rowText}>
                  <strong className={styles.rowTitle}>
                    Check scheduled alerts
                  </strong>
                  <span className={styles.rowMeta}>
                    {reminderStats.upcoming} upcoming reminder checkpoints
                  </span>
                </div>
                <span className={styles.rowArrow} aria-hidden="true">
                  →
                </span>
              </Link>
            </div>
          </div>

          <footer className={styles.panelFooter}>
            <span className={styles.footerHint}>Connected to TraceMind AI</span>
            <Link href="/assistant" className={styles.viewAllLink}>
              Open AI Assistant →
            </Link>
          </footer>
        </section>
      </div>

      <HomeQuickModals
        activeModal={activeModal}
        userId={userId}
        onClose={() => setActiveModal(null)}
        onSaved={() => loadDashboard(true)}
      />
    </main>
  );
}

/* =========================
   HELPERS
========================= */

function formatSourceType(source: string) {
  const value = (source || "").toLowerCase();
  if (value.includes("screenshot") || value.includes("image")) return "IMG";
  if (value.includes("pdf")) return "PDF";
  if (value.includes("link") || value.includes("url") || value.includes("web"))
    return "URL";
  if (value.includes("voice") || value.includes("audio")) return "VOX";
  return "TXT";
}

function getReminderWindowLabel(kind: string | null) {
  if (kind === "5_days") return "5 days before";
  if (kind === "24_hours" || kind === "24h") return "24 hours before";
  if (kind === "7_hours" || kind === "7h") return "7 hours before";
  if (kind === "1_hour" || kind === "1h") return "1 hour before";
  if (kind === "at_deadline") return "At deadline";
  return "Reminder";
}

function formatShortDate(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatShortDateTime(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatTimeOnly(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function getShortMonth(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
  }).format(date);
}

function getDayNumber(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return String(getZonedDateParts(date, timeZone).day).padStart(2, "0");
}

function timeUntil(value: string) {
  const difference = new Date(value).getTime() - Date.now();
  if (difference <= 0) return "Due";
  const minutes = Math.floor(difference / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

/* =========================
   ICONS
========================= */

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function MemoryIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4.5a3.5 3.5 0 0 0-3.4 2.7 3 3 0 0 0-2.6 3c0 1.1.6 2.1 1.5 2.6a3 3 0 0 0 1 4.9c.7.5 1.6.8 2.5.8h1V4.5Z" />
      <path d="M12 4.5a3.5 3.5 0 0 1 3.4 2.7 3 3 0 0 1 2.6 3c0 1.1-.6 2.1-1.5 2.6a3 3 0 0 1-1 4.9c-.7.5-1.6.8-2.5.8h-1V4.5Z" />
    </svg>
  );
}

function CaptureIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  );
}

function TaskIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="m8.5 12.2 2.3 2.3 4.7-4.8" />
    </svg>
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

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5.5" width="17" height="15" rx="3" />
      <path d="M7.5 3.5v4M16.5 3.5v4M3.5 10h17" />
    </svg>
  );
}

function OpportunityIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.5 14.6 8.8l5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8L12 3.5Z" />
    </svg>
  );
}

function AchievementIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="9" r="5" />
      <path d="M8 14.5h8v6H8zM10 20.5h4" />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3 14.3 9.7 21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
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

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}
