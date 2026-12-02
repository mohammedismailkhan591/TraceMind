"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient, isSupabaseConfigured } from "../../lib/supabase";
import {
  DEFAULT_TIME_ZONE,
  dateTimeLocalInZoneToISO,
  isoToDateTimeLocalInZone,
  normalizeTimeZone,
} from "../../lib/ai-analysis";
import styles from "./action-items.module.css";

type Task = {
  id: string;
  title: string;
  description: string | null;
  status: "Pending" | "In Progress" | "Completed";
  priority: "High" | "Medium" | "Low";
  category: string;
  due_at: string | null;
  memory_id: string | null;
  completed_at: string | null;
};

type MemorySummary = {
  id: string;
  title: string;
};

type StatusTab = "all" | "pending" | "in_progress" | "overdue" | "completed";
type PriorityFilter = "all" | "High" | "Medium" | "Low";
type SortOrder = "due" | "priority" | "title";

export default function ActionItemsPage() {
  const supabase = useMemo(() => createClient(), []);

  const [userId, setUserId] = useState<string | null>(null);
  const [timeZone, setTimeZone] = useState(DEFAULT_TIME_ZONE);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [memoryMap, setMemoryMap] = useState<Map<string, MemorySummary>>(
    () => new Map()
  );

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");

  const [tab, setTab] = useState<StatusTab>("all");
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("due");
  const [search, setSearch] = useState("");
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: "",
    description: "",
    status: "Pending" as Task["status"],
    priority: "Medium" as Task["priority"],
    category: "General",
    due_at: "",
    memory_id: "",
  });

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

  useEffect(() => {
    if (!modalOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        setModalOpen(false);
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [modalOpen, saving]);

  const loadData = useCallback(
    async (background = false) => {
      if (background) {
        setSyncing(true);
      } else {
        setLoading(true);
      }
      setError("");

      if (!isSupabaseConfigured()) {
        setUserId(null);
        setLoading(false);
        setSyncing(false);
        return;
      }

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError) throw authError;

        if (!user) {
          setUserId(null);
          setTasks([]);
          setLoading(false);
          setSyncing(false);
          return;
        }

        setUserId(user.id);

        const [tasksRes, memoriesRes, prefsRes] = await Promise.all([
          supabase
            .from("action_items")
            .select("*")
            .eq("user_id", user.id)
            .order("due_at", { ascending: true, nullsFirst: false }),
          supabase
            .from("memories")
            .select("id,title")
            .eq("user_id", user.id),
          supabase
            .from("notification_preferences")
            .select("timezone")
            .eq("user_id", user.id)
            .maybeSingle(),
        ]);

        if (tasksRes.error) {
          throw tasksRes.error;
        }

        if (prefsRes.data?.timezone) {
          setTimeZone(normalizeTimeZone(prefsRes.data.timezone));
        }

        const nextMemoryMap = new Map<string, MemorySummary>();
        (memoriesRes.data || []).forEach((m) => {
          nextMemoryMap.set(m.id, m as MemorySummary);
        });
        setMemoryMap(nextMemoryMap);

        setTasks((tasksRes.data || []) as Task[]);
      } catch (err) {
        console.error("Action items load error:", err);
        setError(
          err instanceof Error
            ? err.message
            : "Could not load your action items."
        );
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [supabase]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  function openCreate() {
    setEditing(null);
    setModalError("");
    setForm({
      title: "",
      description: "",
      status: "Pending",
      priority: "Medium",
      category: "General",
      due_at: "",
      memory_id: "",
    });
    setModalOpen(true);
  }

  function openEdit(task: Task) {
    setEditing(task);
    setModalError("");
    setForm({
      title: task.title,
      description: task.description || "",
      status: task.status,
      priority: task.priority,
      category: task.category || "General",
      due_at: task.due_at
        ? isoToDateTimeLocalInZone(task.due_at, timeZone)
        : "",
      memory_id: task.memory_id || "",
    });
    setModalOpen(true);
  }

  async function saveTask(event?: FormEvent) {
    event?.preventDefault();
    if (!form.title.trim()) {
      setModalError("Please add a task title.");
      return;
    }
    if (!userId) return;

    let dueIso: string | null = null;
    if (form.due_at) {
      dueIso = dateTimeLocalInZoneToISO(form.due_at, timeZone);
      if (!dueIso) {
        setModalError("Please choose a valid due date.");
        return;
      }
    }

    setSaving(true);
    setModalError("");

    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      status: form.status,
      priority: form.priority,
      category: form.category.trim() || "General",
      due_at: dueIso,
      memory_id: form.memory_id || null,
      completed_at:
        form.status === "Completed"
          ? editing?.completed_at || new Date().toISOString()
          : null,
    };

    const result = editing
      ? await supabase
          .from("action_items")
          .update(payload)
          .eq("id", editing.id)
          .eq("user_id", userId)
      : await supabase
          .from("action_items")
          .insert({ ...payload, user_id: userId });

    if (result.error) {
      setModalError(result.error.message);
      setSaving(false);
      return;
    }

    setSaving(false);
    setModalOpen(false);
    setEditing(null);
    await loadData(true);
  }

  async function toggleCompleted(task: Task) {
    if (!userId || togglingId === task.id) return;
    setTogglingId(task.id);
    const nextStatus: Task["status"] =
      task.status === "Completed" ? "Pending" : "Completed";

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
      await loadData(true);
    }
    setTogglingId(null);
  }

  async function deleteTask(task: Task) {
    if (!userId) return;
    if (!window.confirm("Delete this action item?")) return;

    const { error: deleteError } = await supabase
      .from("action_items")
      .delete()
      .eq("id", task.id)
      .eq("user_id", userId);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }

    if (editing?.id === task.id) {
      setModalOpen(false);
      setEditing(null);
    }
    await loadData(true);
  }

  const nowMs = Date.now();

  const summary = useMemo(() => {
    const open = tasks.filter((t) => t.status !== "Completed");
    const completed = tasks.filter((t) => t.status === "Completed");
    const pending = tasks.filter((t) => t.status === "Pending");
    const inProgress = tasks.filter((t) => t.status === "In Progress");
    const high = open.filter((t) => t.priority === "High");
    const overdue = open.filter(
      (t) => Boolean(t.due_at) && new Date(t.due_at as string).getTime() < nowMs
    );
    const completionPct =
      tasks.length > 0 ? Math.round((completed.length / tasks.length) * 100) : 0;

    return {
      all: tasks.length,
      open: open.length,
      pending: pending.length,
      inProgress: inProgress.length,
      completed: completed.length,
      high: high.length,
      overdue: overdue.length,
      completionPct,
    };
  }, [tasks, nowMs]);

  const spotlightTask = useMemo(() => {
    const open = tasks.filter((t) => t.status !== "Completed");
    if (open.length === 0) return null;
    const priorityRank = { High: 0, Medium: 1, Low: 2 };
    return [...open].sort((a, b) => {
      const aOverdue =
        a.due_at && new Date(a.due_at).getTime() < nowMs ? 0 : 1;
      const bOverdue =
        b.due_at && new Date(b.due_at).getTime() < nowMs ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      if (a.due_at && b.due_at) {
        return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
      }
      if (a.due_at) return -1;
      if (b.due_at) return 1;
      return priorityRank[a.priority] - priorityRank[b.priority];
    })[0];
  }, [tasks, nowMs]);

  const visibleTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const priorityRank = { High: 0, Medium: 1, Low: 2 };

    const filtered = tasks.filter((task) => {
      const isOverdue =
        task.status !== "Completed" &&
        Boolean(task.due_at) &&
        new Date(task.due_at as string).getTime() < nowMs;

      if (tab === "pending" && task.status !== "Pending") return false;
      if (tab === "in_progress" && task.status !== "In Progress") return false;
      if (tab === "completed" && task.status !== "Completed") return false;
      if (tab === "overdue" && !isOverdue) return false;

      if (priorityFilter !== "all" && task.priority !== priorityFilter) {
        return false;
      }

      if (!q) return true;

      const linkedTitle = task.memory_id
        ? memoryMap.get(task.memory_id)?.title || ""
        : "";
      const haystack = [
        task.title,
        task.description || "",
        task.category,
        task.priority,
        task.status,
        linkedTitle,
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (sortOrder === "title") {
        return a.title.localeCompare(b.title);
      }
      if (sortOrder === "priority") {
        if (priorityRank[a.priority] !== priorityRank[b.priority]) {
          return priorityRank[a.priority] - priorityRank[b.priority];
        }
      }
      const aTime = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER;
      const bTime = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    });
  }, [tasks, tab, priorityFilter, sortOrder, search, memoryMap, nowMs]);

  const activeFilterCount =
    (priorityFilter !== "all" ? 1 : 0) + (sortOrder !== "due" ? 1 : 0);

  function formatDueDate(iso: string) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Invalid date";
    return new Intl.DateTimeFormat(undefined, {
      timeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  }

  function formatRelativeDue(iso: string) {
    const diff = new Date(iso).getTime() - Date.now();
    if (diff <= 0) return "Overdue";
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `in ${mins} min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `in ${hours}h`;
    const days = Math.floor(hours / 24);
    return `in ${days}d`;
  }

  if (!loading && !userId) {
    return (
      <main className={styles.page}>
        <section className={styles.signedOutCard}>
          <div className={styles.eyebrowRow}>
            <p className={styles.eyebrow}>ORGANIZE</p>
            <span className={styles.syncBadge}>
              <span className={styles.statusDot} />
              <span>Private Workspace</span>
            </span>
          </div>
          <h1 className={styles.title}>Action Items</h1>
          <p className={styles.subtitle}>
            Sign in to organize your tasks, set priorities, and stay ahead of
            deadlines.
          </p>
          <div className={styles.signedOutActions}>
            <Link
              href="/login?next=/action-items"
              className={styles.primaryButton}
            >
              Log in to continue
            </Link>
            <Link href="/signup" className={styles.secondaryButton}>
              Create account
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      {/* HEADER */}
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <div className={styles.headerCopy}>
            <div className={styles.eyebrowRow}>
              <p className={styles.eyebrow}>ORGANIZE</p>
              <div className={styles.syncBadge} aria-live="polite">
                <span
                  className={
                    loading || syncing
                      ? `${styles.statusDot} ${styles.statusDotSyncing}`
                      : styles.statusDot
                  }
                />
                <span>{loading || syncing ? "Syncing" : "Synced"}</span>
              </div>
            </div>

            <h1 className={styles.title}>Action Items</h1>
            <p className={styles.subtitle}>
              Turn saved information and deadlines into clear next steps.
            </p>
          </div>

          <button
            type="button"
            className={styles.primaryButton}
            onClick={openCreate}
          >
            <PlusIcon />
            <span>Add task</span>
          </button>
        </div>

        <div className={styles.headerToolbar}>
          <div className={styles.searchWrap}>
            <SearchIcon className={styles.searchIcon} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks by title, description, or category..."
              aria-label="Search action items"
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
                aria-label="Filter and sort action items"
              >
                <div className={styles.filterMenuGroup}>
                  <span className={styles.filterMenuLabel}>Priority</span>
                  <div className={styles.filterMenuOptions}>
                    {(
                      [
                        { value: "all", label: "All priorities" },
                        { value: "High", label: "High" },
                        { value: "Medium", label: "Medium" },
                        { value: "Low", label: "Low" },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={`${styles.filterMenuOption} ${
                          priorityFilter === option.value
                            ? styles.filterMenuOptionSelected
                            : ""
                        }`}
                        onClick={() => setPriorityFilter(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.filterMenuGroup}>
                  <span className={styles.filterMenuLabel}>Sort by</span>
                  <div className={styles.filterMenuOptions}>
                    {(
                      [
                        { value: "due", label: "Due date" },
                        { value: "priority", label: "Priority" },
                        { value: "title", label: "Title A–Z" },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={`${styles.filterMenuOption} ${
                          sortOrder === option.value
                            ? styles.filterMenuOptionSelected
                            : ""
                        }`}
                        onClick={() => setSortOrder(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    className={styles.filterMenuReset}
                    onClick={() => {
                      setPriorityFilter("all");
                      setSortOrder("due");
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
          <strong>Action items sync issue</strong>
          <span>{error}</span>
        </div>
      )}

      {/* SUMMARY CARDS */}
      <section className={styles.summaryGrid} aria-label="Task summary">
        <button
          type="button"
          className={`${styles.summaryCard} ${
            tab === "pending" ? styles.summaryCardActive : ""
          }`}
          onClick={() => setTab(tab === "pending" ? "all" : "pending")}
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Open tasks</span>
            <span className={styles.summaryIcon} aria-hidden="true">
              <TaskIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>{summary.open}</strong>
          <span className={styles.summaryCaption}>
            {summary.inProgress} in progress
          </span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            priorityFilter === "High" ? styles.summaryCardActive : ""
          }`}
          onClick={() =>
            setPriorityFilter(priorityFilter === "High" ? "all" : "High")
          }
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>High priority</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconHigh}`}
              aria-hidden="true"
            >
              <FlagIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>{summary.high}</strong>
          <span className={styles.summaryCaption}>Urgent open tasks</span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            tab === "overdue" ? styles.summaryCardActive : ""
          }`}
          onClick={() => setTab(tab === "overdue" ? "all" : "overdue")}
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Overdue</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconOverdue}`}
              aria-hidden="true"
            >
              <ClockIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>{summary.overdue}</strong>
          <span className={styles.summaryCaption}>Past due date</span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            tab === "completed" ? styles.summaryCardActive : ""
          }`}
          onClick={() => setTab(tab === "completed" ? "all" : "completed")}
        >
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Completed</span>
            <span
              className={`${styles.summaryIcon} ${styles.summaryIconDone}`}
              aria-hidden="true"
            >
              <CheckCircleIcon />
            </span>
          </div>
          <strong className={styles.summaryValue}>{summary.completed}</strong>
          <span className={styles.summaryCaption}>
            {summary.completionPct}% completion rate
          </span>
        </button>
      </section>

      {/* SPOTLIGHT */}
      {spotlightTask && (
        <section className={styles.spotlightCard} aria-label="Up next task">
          <div className={styles.spotlightLeft}>
            <div className={styles.spotlightIcon} aria-hidden="true">
              <FlagIcon />
            </div>
            <div className={styles.spotlightCopy}>
              <p className={styles.spotlightLabel}>UP NEXT</p>
              <h2 className={styles.spotlightTitle}>{spotlightTask.title}</h2>
              <p className={styles.spotlightMeta}>
                {spotlightTask.priority} priority ·{" "}
                {spotlightTask.due_at
                  ? formatDueDate(spotlightTask.due_at)
                  : spotlightTask.category || "No due date"}
              </p>
            </div>
          </div>

          <div className={styles.spotlightRight}>
            <div className={styles.progressMini}>
              <span>
                {summary.completed} of {summary.all} done ({summary.completionPct}%)
              </span>
              <div className={styles.progressTrack} aria-hidden="true">
                <div
                  className={styles.progressFill}
                  style={{ width: `${summary.completionPct}%` }}
                />
              </div>
            </div>

            {spotlightTask.due_at && (
              <span
                className={`${styles.spotlightBadge} ${
                  new Date(spotlightTask.due_at).getTime() <= nowMs
                    ? styles.spotlightBadgeOverdue
                    : ""
                }`}
              >
                {formatRelativeDue(spotlightTask.due_at)}
              </span>
            )}
          </div>
        </section>
      )}

      {/* FILTER TABS */}
      <section className={styles.tabsBar} aria-label="Filter action items">
        <div className={styles.tabsList} role="tablist" aria-label="Task status">
          {(
            [
              { id: "all", label: "All", count: summary.all },
              { id: "pending", label: "Pending", count: summary.pending },
              {
                id: "in_progress",
                label: "In Progress",
                count: summary.inProgress,
              },
              { id: "overdue", label: "Overdue", count: summary.overdue },
              { id: "completed", label: "Completed", count: summary.completed },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`${styles.tabButton} ${
                tab === item.id ? styles.tabButtonActive : ""
              }`}
              onClick={() => setTab(item.id)}
            >
              <span>{item.label}</span>
              <span className={styles.tabCount}>{item.count}</span>
            </button>
          ))}
        </div>

        <div className={styles.sortIndicator}>
          <SortIcon />
          <span>
            Sorted by{" "}
            {sortOrder === "due"
              ? "due date"
              : sortOrder === "priority"
              ? "priority"
              : "title"}
            {priorityFilter !== "all" ? ` · ${priorityFilter} priority` : ""}
          </span>
        </div>
      </section>

      {/* TASK LIST */}
      {loading ? (
        <div className={styles.loadingBox}>Loading action items...</div>
      ) : visibleTasks.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon} aria-hidden="true">
            <TaskIcon />
          </div>
          <h2>
            {tasks.length > 0 ? "No matching action items" : "No action items yet"}
          </h2>
          <p>
            {tasks.length > 0
              ? "Try switching status tabs or clearing your search and priority filters."
              : "Create a task to track deadlines, follow-ups, and next steps from your memories."}
          </p>
          {tasks.length > 0 ? (
            <button
              type="button"
              className={styles.emptyAction}
              onClick={() => {
                setTab("all");
                setPriorityFilter("all");
                setSortOrder("due");
                setSearch("");
              }}
            >
              Reset filters
            </button>
          ) : (
            <button
              type="button"
              className={styles.emptyAction}
              onClick={openCreate}
            >
              + Add your first task
            </button>
          )}
        </div>
      ) : (
        <section className={styles.taskList} aria-label="Action items list">
          {visibleTasks.map((task) => {
            const isOverdue =
              task.status !== "Completed" &&
              Boolean(task.due_at) &&
              new Date(task.due_at as string).getTime() < nowMs;
            const linkedMemory = task.memory_id
              ? memoryMap.get(task.memory_id)
              : null;

            const statusLabel =
              task.status === "Completed"
                ? "Completed"
                : isOverdue
                ? "Overdue"
                : task.status;

            const statusClass =
              task.status === "Completed"
                ? styles.statusCompleted
                : isOverdue
                ? styles.statusOverdue
                : task.status === "In Progress"
                ? styles.statusInProgress
                : styles.statusPending;

            const priorityClass =
              task.priority === "High"
                ? styles.priorityHigh
                : task.priority === "Medium"
                ? styles.priorityMedium
                : styles.priorityLow;

            return (
              <article
                key={task.id}
                className={`${styles.taskCard} ${
                  task.status === "Completed" ? styles.taskCompleted : ""
                }`}
              >
                <button
                  type="button"
                  className={`${styles.checkButton} ${
                    task.status === "Completed"
                      ? styles.checkButtonCompleted
                      : ""
                  }`}
                  onClick={() => void toggleCompleted(task)}
                  disabled={togglingId === task.id}
                  aria-label={
                    task.status === "Completed"
                      ? "Reopen task"
                      : "Complete task"
                  }
                >
                  {task.status === "Completed" ? <CheckIcon /> : null}
                </button>

                <div className={styles.taskMain}>
                  <button
                    type="button"
                    className={styles.taskTop}
                    onClick={() => openEdit(task)}
                  >
                    <div className={styles.taskTitleWrap}>
                      <h3 className={styles.taskTitle}>{task.title}</h3>
                      {task.description && (
                        <p className={styles.taskDescription}>
                          {task.description}
                        </p>
                      )}
                    </div>

                    <div className={styles.taskBadges}>
                      <span className={`${styles.statusPill} ${statusClass}`}>
                        {statusLabel}
                      </span>
                      <span
                        className={`${styles.priorityPill} ${priorityClass}`}
                      >
                        {task.priority}
                      </span>
                      <span className={styles.categoryBadge}>
                        {task.category || "General"}
                      </span>
                    </div>
                  </button>

                  <div className={styles.taskMeta}>
                    <span className={styles.metaItem}>
                      <ClockIcon />
                      <span>
                        {task.due_at
                          ? formatDueDate(task.due_at)
                          : "No due date"}
                      </span>
                    </span>

                    {task.due_at && task.status !== "Completed" && (
                      <span
                        className={`${styles.dueChip} ${
                          isOverdue ? styles.dueChipOverdue : ""
                        }`}
                      >
                        {formatRelativeDue(task.due_at)}
                      </span>
                    )}

                    {linkedMemory && (
                      <Link
                        href={`/memories/${linkedMemory.id}`}
                        className={styles.memoryLink}
                      >
                        From memory: {linkedMemory.title}
                      </Link>
                    )}
                  </div>
                </div>

                <div className={styles.rowActions}>
                  <button
                    type="button"
                    className={styles.iconActionButton}
                    onClick={() => openEdit(task)}
                    aria-label="Edit task"
                    title="Edit task"
                  >
                    <EditIcon />
                  </button>
                  <button
                    type="button"
                    className={styles.deleteActionButton}
                    onClick={() => void deleteTask(task)}
                    aria-label="Delete task"
                    title="Delete task"
                  >
                    <TrashIcon />
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* CREATE / EDIT MODAL */}
      {modalOpen && (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <section
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-label={editing ? "Edit action item" : "Add action item"}
          >
            <header className={styles.modalHeader}>
              <div>
                <p className={styles.eyebrow}>ACTION ITEM</p>
                <h2 className={styles.modalTitle}>
                  {editing ? "Edit task" : "Add task"}
                </h2>
              </div>
              <button
                type="button"
                className={styles.modalCloseButton}
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                disabled={saving}
              >
                <CloseIcon />
              </button>
            </header>

            {modalError && (
              <div className={styles.errorBox} role="alert">
                {modalError}
              </div>
            )}

            <form
              className={styles.modalForm}
              onSubmit={(e) => void saveTask(e)}
            >
              <label className={styles.modalField}>
                Title
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) =>
                    setForm({ ...form, title: e.target.value })
                  }
                  placeholder="e.g., Submit scholarship recommendation letter"
                  autoFocus
                />
              </label>

              <label className={styles.modalField}>
                Description
                <textarea
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Optional details or checklist notes"
                />
              </label>

              <div className={styles.modalRow}>
                <label className={styles.modalField}>
                  Status
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status: e.target.value as Task["status"],
                      })
                    }
                  >
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Completed">Completed</option>
                  </select>
                </label>

                <label className={styles.modalField}>
                  Priority
                  <select
                    value={form.priority}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        priority: e.target.value as Task["priority"],
                      })
                    }
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </label>
              </div>

              <div className={styles.modalRow}>
                <label className={styles.modalField}>
                  Category
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value })
                    }
                    placeholder="General"
                  />
                </label>

                <label className={styles.modalField}>
                  Due date
                  <input
                    type="datetime-local"
                    value={form.due_at}
                    onChange={(e) =>
                      setForm({ ...form, due_at: e.target.value })
                    }
                  />
                </label>
              </div>

              <footer className={styles.modalFooter}>
                {editing && (
                  <button
                    type="button"
                    className={styles.modalDeleteButton}
                    onClick={() => void deleteTask(editing)}
                    disabled={saving}
                  >
                    Delete
                  </button>
                )}
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.primaryButton}
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : editing
                    ? "Save changes"
                    : "Create task"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </main>
  );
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

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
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

function FilterIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h18M7 12h10M10 18h4" />
    </svg>
  );
}

function SortIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h11M4 12h8M4 17h5M17 6v12m0 0-3-3m3 3 3-3" />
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

function FlagIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 4v17" />
      <path d="M5 5h11l-2 4 2 4H5" />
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

function CheckCircleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.5 2.3 2.3 4.7-5.1" />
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

function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20h4l10.5-10.5a2 2 0 0 0-4-4L4 16v4Z" />
      <path d="m13.5 6.5 4 4" />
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
