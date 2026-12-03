"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient, isSupabaseConfigured } from "../../lib/supabase";

type Memory = {
  id: string;
  category: string | null;
  source_type: string;
  created_at: string;
  is_favorite: boolean;
  deadline: string | null;
};

export default function AnalyticsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stats, setStats] = useState({
    memories: 0,
    favorites: 0,
    tasksCompleted: 0,
    openTasks: 0,
    opportunities: 0,
    achievements: 0,
    upcomingEvents: 0,
    upcomingReminders: 0,
  });
  const [memories, setMemories] = useState<Memory[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [sourceCounts, setSourceCounts] = useState<Record<string, number>>({});
  const [monthlyCounts, setMonthlyCounts] = useState<Array<{ label: string; count: number }>>([]);

  useEffect(() => {
    void loadAnalytics();
  }, []);

  async function loadAnalytics() {
    setLoading(true);
    setError("");

    if (!isSupabaseConfigured()) {
      setError("Supabase is not configured.");
      setLoading(false);
      return;
    }

    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      setError("Please sign in to view your analysis.");
      setLoading(false);
      return;
    }

    const userId = auth.user.id;
    const now = new Date();
    const nowIso = now.toISOString();

    try {
      const [memoriesResult, tasksResult, opportunitiesResult, achievementsResult, eventsResult, remindersResult, assetsResult] =
        await Promise.all([
          supabase
            .from("memories")
            .select("id,category,source_type,created_at,is_favorite,deadline")
            .eq("user_id", userId)
            .order("created_at", { ascending: false }),
          supabase
            .from("action_items")
            .select("id,status", { count: "exact" })
            .eq("user_id", userId),
          supabase
            .from("opportunities")
            .select("id", { count: "exact" })
            .eq("user_id", userId),
          supabase
            .from("achievements")
            .select("id", { count: "exact" })
            .eq("user_id", userId),
          supabase
            .from("calendar_events")
            .select("id", { count: "exact" })
            .eq("user_id", userId)
            .gte("starts_at", nowIso),
          supabase
            .from("reminders")
            .select("id", { count: "exact" })
            .eq("user_id", userId)
            .eq("completed", false)
            .gte("reminder_at", nowIso),
          supabase
            .from("memory_assets")
            .select("file_size")
            .eq("user_id", userId),
        ]);

      const queryError = [
        memoriesResult.error,
        tasksResult.error,
        opportunitiesResult.error,
        achievementsResult.error,
        eventsResult.error,
        remindersResult.error,
        assetsResult.error,
      ].find(Boolean);

      if (queryError) {
        setError(queryError.message);
        setLoading(false);
        return;
      }

      const memoryRows = (memoriesResult.data || []) as Memory[];
      setMemories(memoryRows);

      const categories: Record<string, number> = {};
      const sources: Record<string, number> = {};
      memoryRows.forEach((memory) => {
        const category = memory.category || "Other";
        categories[category] = (categories[category] || 0) + 1;
        sources[memory.source_type || "Other"] = (sources[memory.source_type || "Other"] || 0) + 1;
      });
      setCategoryCounts(categories);
      setSourceCounts(sources);

      const monthRows: Array<{ label: string; count: number }> = [];
      for (let index = 5; index >= 0; index -= 1) {
        const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
        const label = date.toLocaleDateString(undefined, { month: "short" });
        const count = memoryRows.filter((memory) => {
          const created = new Date(memory.created_at);
          return created.getFullYear() === date.getFullYear() && created.getMonth() === date.getMonth();
        }).length;
        monthRows.push({ label, count });
      }
      setMonthlyCounts(monthRows);

      const taskRows = (tasksResult.data || []) as Array<{ status: string }>;
      setStats({
        memories: memoryRows.length,
        favorites: memoryRows.filter((memory) => memory.is_favorite).length,
        tasksCompleted: taskRows.filter((task) => task.status === "Completed").length,
        openTasks: taskRows.filter((task) => task.status !== "Completed").length,
        opportunities: opportunitiesResult.count || 0,
        achievements: achievementsResult.count || 0,
        upcomingEvents: eventsResult.count || 0,
        upcomingReminders: remindersResult.count || 0,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load analysis data.");
    } finally {
      setLoading(false);
    }
  }

  const maxMonthly = Math.max(1, ...monthlyCounts.map((item) => item.count));

  return (
    <main className="analysis-page">
      <header className="page-header">
        <div>
          <span className="eyebrow">REFLECT</span>
          <h1>Analysis</h1>
          <p>Understand how your TraceMind workspace is growing.</p>
        </div>
        <button type="button" className="refresh-button" onClick={() => void loadAnalytics()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {error && <div className="error-state">{error}</div>}

      {loading ? (
        <div className="loading-state">Loading your workspace analysis…</div>
      ) : stats.memories === 0 && stats.opportunities === 0 && stats.achievements === 0 && stats.openTasks === 0 ? (
        <div className="empty-state">
          <span>TM</span>
          <h2>Your analysis will appear here</h2>
          <p>Capture memories and organize tasks to begin seeing real workspace activity.</p>
          <Link href="/capture">Capture a memory</Link>
        </div>
      ) : (
        <>
          <section className="stats-grid" aria-label="Workspace statistics">
            <article><span>Memories</span><strong>{stats.memories}</strong></article>
            <article><span>Favorites</span><strong>{stats.favorites}</strong></article>
            <article><span>Open tasks</span><strong>{stats.openTasks}</strong></article>
            <article><span>Completed tasks</span><strong>{stats.tasksCompleted}</strong></article>
            <article><span>Opportunities</span><strong>{stats.opportunities}</strong></article>
            <article><span>Achievements</span><strong>{stats.achievements}</strong></article>
            <article><span>Upcoming events</span><strong>{stats.upcomingEvents}</strong></article>
            <article><span>Upcoming reminders</span><strong>{stats.upcomingReminders}</strong></article>
          </section>

          <section className="chart-grid">
            <article className="panel">
              <div className="panel-heading"><div><span>ACTIVITY</span><h2>Memory activity</h2></div></div>
              {memories.length === 0 ? (
                <p className="muted">No memory activity yet.</p>
              ) : (
                <div className="bar-chart" aria-label="Memory activity over the last six months">
                  {monthlyCounts.map((item) => (
                    <div className="bar-column" key={item.label}>
                      <span className="bar-value">{item.count}</span>
                      <div className="bar-track"><div className="bar-fill" style={{ height: `${Math.max(item.count ? 12 : 3, (item.count / maxMonthly) * 100)}%` }} /></div>
                      <span className="bar-label">{item.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="panel">
              <div className="panel-heading"><div><span>DISTRIBUTION</span><h2>Memory categories</h2></div></div>
              {Object.keys(categoryCounts).length === 0 ? (
                <p className="muted">No categories available.</p>
              ) : (
                <div className="distribution-list">
                  {Object.entries(categoryCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => (
                    <div key={name}><span>{name}</span><div><i style={{ width: `${(count / stats.memories) * 100}%` }} /></div><strong>{count}</strong></div>
                  ))}
                </div>
              )}
            </article>

            <article className="panel">
              <div className="panel-heading"><div><span>CAPTURE TYPES</span><h2>Where memories come from</h2></div></div>
              {Object.keys(sourceCounts).length === 0 ? (
                <p className="muted">No capture sources available.</p>
              ) : (
                <div className="source-grid">
                  {Object.entries(sourceCounts).sort((a, b) => b[1] - a[1]).map(([name, count]) => (
                    <div key={name}><strong>{count}</strong><span>{name}</span></div>
                  ))}
                </div>
              )}
            </article>
          </section>

          <section className="digest">
            <span>WEEKLY SUMMARY</span>
            <h2>Your week in one glance</h2>
            <p>{stats.memories} memories saved, {stats.tasksCompleted} tasks completed, {stats.upcomingReminders} upcoming reminders, and {stats.opportunities} saved opportunities.</p>
          </section>
        </>
      )}

      <style jsx>{`
        .analysis-page { max-width: 1180px; margin: auto; padding: 38px 36px 80px; }
        .page-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-bottom: 24px; }
        .eyebrow, .panel-heading span, .digest > span { color: #6958f5; font-size: 10px; font-weight: 850; letter-spacing: .14em; }
        .page-header h1 { margin-top: 6px; font-size: 34px; letter-spacing: -.04em; }
        .page-header p { margin-top: 6px; color: var(--muted); }
        .refresh-button { border: 1px solid var(--border); border-radius: 11px; background: var(--card); color: var(--foreground); padding: 10px 14px; font-weight: 700; }
        .error-state { margin-bottom: 14px; padding: 12px 14px; border: 1px solid rgba(220,38,38,.18); border-radius: 12px; background: rgba(220,38,38,.06); color: #b91c1c; }
        .loading-state, .empty-state { border: 1px solid var(--border); border-radius: 18px; background: var(--card); }
        .loading-state { padding: 48px; text-align: center; color: var(--muted); }
        .empty-state { display: grid; justify-items: center; gap: 8px; padding: 64px 20px; text-align: center; }
        .empty-state > span { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 14px; background: linear-gradient(135deg,#6d5df2,#4f46e5); color: white; font-weight: 900; }
        .empty-state p { color: var(--muted); }
        .empty-state a { margin-top: 8px; border-radius: 10px; background: #5b5ce6; color: white; padding: 10px 14px; text-decoration: none; font-weight: 750; }
        .stats-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
        .stats-grid article { min-height: 108px; display: flex; flex-direction: column; justify-content: space-between; padding: 16px; border: 1px solid var(--border); border-radius: 16px; background: var(--card); }
        .stats-grid span { color: var(--muted); font-size: 12px; }
        .stats-grid strong { font-size: 30px; letter-spacing: -.04em; }
        .chart-grid { display: grid; grid-template-columns: 1.25fr .75fr; gap: 12px; }
        .panel { min-height: 260px; padding: 18px; border: 1px solid var(--border); border-radius: 16px; background: var(--card); }
        .panel-heading { margin-bottom: 18px; }
        .panel-heading h2 { margin-top: 5px; font-size: 16px; }
        .muted { color: var(--muted); }
        .bar-chart { height: 190px; display: flex; align-items: flex-end; gap: 12px; }
        .bar-column { height: 100%; flex: 1; display: grid; grid-template-rows: 18px 1fr 18px; justify-items: center; }
        .bar-value, .bar-label { color: var(--muted); font-size: 10px; }
        .bar-track { width: min(38px, 70%); height: 100%; display: flex; align-items: flex-end; border-radius: 8px 8px 3px 3px; background: var(--surface-subtle); overflow: hidden; }
        .bar-fill { width: 100%; border-radius: 8px 8px 3px 3px; background: linear-gradient(180deg,#7c88ff,#5b5ce6); }
        .distribution-list { display: grid; gap: 12px; }
        .distribution-list div { display: grid; grid-template-columns: 92px 1fr 24px; align-items: center; gap: 8px; font-size: 11px; }
        .distribution-list div > div { height: 7px; border-radius: 999px; background: var(--surface-subtle); overflow: hidden; }
        .distribution-list i { display: block; height: 100%; border-radius: 999px; background: #5b5ce6; }
        .distribution-list strong { text-align: right; }
        .source-grid { display: grid; grid-template-columns: repeat(2,1fr); gap: 8px; }
        .source-grid div { display: grid; gap: 4px; min-height: 72px; padding: 12px; border-radius: 12px; background: var(--surface-subtle); }
        .source-grid strong { font-size: 20px; }
        .source-grid span { color: var(--muted); font-size: 11px; }
        .digest { margin-top: 12px; padding: 22px; border: 1px solid rgba(91,92,230,.18); border-radius: 16px; background: linear-gradient(135deg,var(--surface-soft),var(--card)); }
        .digest h2 { margin-top: 6px; }
        .digest p { margin-top: 6px; color: var(--muted); }
        html[data-theme="dark"] {
          .eyebrow, .panel-heading span, .digest > span { color: #7c75f8; }
          .error-state { border-color: rgba(239,68,68,.25); background: rgba(239,68,68,.12); color: #f87171; }
          .empty-state > span { background: linear-gradient(135deg,#7c75f8,#6b60e8); }
          .empty-state a { background: #7c75f8; }
          .bar-fill { background: linear-gradient(180deg,#7c75f8,#6b60e8); }
          .distribution-list i { background: #7c75f8; }
          .digest { border-color: rgba(124,117,248,.25); }
        }
        @media (max-width: 900px) { .stats-grid { grid-template-columns: repeat(2,minmax(0,1fr)); } .chart-grid { grid-template-columns: 1fr; } }
        @media (max-width: 760px) { .analysis-page { padding: 28px 16px 100px; } .page-header { align-items: center; } }
        @media (max-width: 420px) { .stats-grid { grid-template-columns: 1fr 1fr; } }
      `}</style>
    </main>
  );
}
