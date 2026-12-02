"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "../lib/supabase";
import styles from "./HomeQuickModals.module.css";

export type QuickModalKind = "task" | "event" | "opportunity" | null;

type HomeQuickModalsProps = {
  activeModal: QuickModalKind;
  userId: string | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
};

const EVENT_CATEGORIES = [
  "Personal",
  "Education",
  "Career",
  "Hackathons",
  "Events",
  "Deadlines",
] as const;

const OPPORTUNITY_CATEGORIES = [
  "Scholarships",
  "Internships",
  "Jobs",
  "Hackathons",
  "Competitions",
  "Courses",
  "Events",
] as const;

const OPPORTUNITY_STATUSES = [
  "Interested",
  "Planning to Apply",
  "Applied",
  "Accepted",
] as const;

function toLocalDateTimeInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export default function HomeQuickModals({
  activeModal,
  userId,
  onClose,
  onSaved,
}: HomeQuickModalsProps) {
  const supabase = useMemo(() => createClient(), []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [taskForm, setTaskForm] = useState({
    title: "",
    description: "",
    priority: "Medium" as "High" | "Medium" | "Low",
    category: "General",
    due_at: "",
  });

  const [eventForm, setEventForm] = useState({
    title: "",
    description: "",
    starts_at: "",
    ends_at: "",
    category: "Personal" as (typeof EVENT_CATEGORIES)[number],
    all_day: false,
  });

  const [opportunityForm, setOpportunityForm] = useState({
    title: "",
    organization: "",
    category: "Internships" as (typeof OPPORTUNITY_CATEGORIES)[number],
    status: "Interested" as (typeof OPPORTUNITY_STATUSES)[number],
    priority: "Medium" as "High" | "Medium" | "Low",
    deadline: "",
    source_url: "",
    personal_notes: "",
  });

  useEffect(() => {
    if (!activeModal) return;
    setError("");
    setSaving(false);

    if (activeModal === "task") {
      setTaskForm({
        title: "",
        description: "",
        priority: "Medium",
        category: "General",
        due_at: "",
      });
    } else if (activeModal === "event") {
      const nextHour = new Date();
      nextHour.setMinutes(0, 0, 0);
      nextHour.setHours(nextHour.getHours() + 1);
      setEventForm({
        title: "",
        description: "",
        starts_at: toLocalDateTimeInput(nextHour),
        ends_at: "",
        category: "Personal",
        all_day: false,
      });
    } else if (activeModal === "opportunity") {
      setOpportunityForm({
        title: "",
        organization: "",
        category: "Internships",
        status: "Interested",
        priority: "Medium",
        deadline: "",
        source_url: "",
        personal_notes: "",
      });
    }
  }, [activeModal]);

  useEffect(() => {
    if (!activeModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeModal, saving, onClose]);

  if (!activeModal) return null;

  async function handleTaskSubmit(event: FormEvent) {
    event.preventDefault();
    if (!userId) {
      setError("Please sign in to create a task.");
      return;
    }
    if (!taskForm.title.trim()) {
      setError("Please enter a task title.");
      return;
    }

    setSaving(true);
    setError("");

    let dueIso: string | null = null;
    if (taskForm.due_at) {
      const parsed = new Date(taskForm.due_at);
      if (Number.isNaN(parsed.getTime())) {
        setError("Please choose a valid due date.");
        setSaving(false);
        return;
      }
      dueIso = parsed.toISOString();
    }

    const { error: insertError } = await supabase.from("action_items").insert({
      user_id: userId,
      title: taskForm.title.trim(),
      description: taskForm.description.trim() || null,
      status: "Pending",
      priority: taskForm.priority,
      category: taskForm.category.trim() || "General",
      due_at: dueIso,
      completed_at: null,
    });

    if (insertError) {
      setError(insertError.message);
      setSaving(false);
      return;
    }

    await onSaved();
    setSaving(false);
    onClose();
  }

  async function handleEventSubmit(event: FormEvent) {
    event.preventDefault();
    if (!userId) {
      setError("Please sign in to add a calendar event.");
      return;
    }
    if (!eventForm.title.trim() || !eventForm.starts_at) {
      setError("Please provide an event title and start date.");
      return;
    }

    const startsDate = new Date(eventForm.starts_at);
    if (Number.isNaN(startsDate.getTime())) {
      setError("Please enter a valid start date.");
      return;
    }

    let endsIso: string | null = null;
    if (eventForm.ends_at) {
      const endsDate = new Date(eventForm.ends_at);
      if (Number.isNaN(endsDate.getTime())) {
        setError("Please enter a valid end date.");
        return;
      }
      endsIso = endsDate.toISOString();
    }

    setSaving(true);
    setError("");

    const { error: insertError } = await supabase
      .from("calendar_events")
      .insert({
        user_id: userId,
        title: eventForm.title.trim(),
        description: eventForm.description.trim() || null,
        starts_at: startsDate.toISOString(),
        ends_at: endsIso,
        category: eventForm.category,
        all_day: eventForm.all_day,
      });

    if (insertError) {
      setError(insertError.message);
      setSaving(false);
      return;
    }

    await onSaved();
    setSaving(false);
    onClose();
  }

  async function handleOpportunitySubmit(event: FormEvent) {
    event.preventDefault();
    if (!userId) {
      setError("Please sign in to save an opportunity.");
      return;
    }
    if (!opportunityForm.title.trim()) {
      setError("Please enter an opportunity title.");
      return;
    }

    let deadlineIso: string | null = null;
    if (opportunityForm.deadline) {
      const parsed = new Date(opportunityForm.deadline);
      if (Number.isNaN(parsed.getTime())) {
        setError("Please choose a valid deadline.");
        return;
      }
      deadlineIso = parsed.toISOString();
    }

    setSaving(true);
    setError("");

    const { error: insertError } = await supabase.from("opportunities").insert({
      user_id: userId,
      title: opportunityForm.title.trim(),
      organization: opportunityForm.organization.trim() || null,
      category: opportunityForm.category,
      status: opportunityForm.status,
      priority: opportunityForm.priority,
      deadline: deadlineIso,
      source_url: opportunityForm.source_url.trim() || null,
      personal_notes: opportunityForm.personal_notes.trim() || null,
      is_favorite: false,
    });

    if (insertError) {
      setError(insertError.message);
      setSaving(false);
      return;
    }

    await onSaved();
    setSaving(false);
    onClose();
  }

  const meta =
    activeModal === "task"
      ? { eyebrow: "ACTION ITEMS", title: "Quick Add Task" }
      : activeModal === "event"
      ? { eyebrow: "CALENDAR", title: "Quick Add Event" }
      : { eyebrow: "OPPORTUNITIES", title: "Save Opportunity" };

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <section
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label={meta.title}
      >
        <header className={styles.modalHeader}>
          <div>
            <span className={styles.eyebrow}>{meta.eyebrow}</span>
            <h2 className={styles.modalTitle}>{meta.title}</h2>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close modal"
            disabled={saving}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        {error && (
          <div className={styles.errorBox} role="alert">
            {error}
          </div>
        )}

        {activeModal === "task" && (
          <form className={styles.form} onSubmit={(e) => void handleTaskSubmit(e)}>
            <label className={styles.field}>
              Task title
              <input
                type="text"
                value={taskForm.title}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, title: e.target.value })
                }
                placeholder="e.g., Submit scholarship recommendation form"
                autoFocus
              />
            </label>

            <label className={styles.field}>
              Notes
              <textarea
                value={taskForm.description}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, description: e.target.value })
                }
                placeholder="Optional context or next steps"
              />
            </label>

            <div className={styles.row}>
              <label className={styles.field}>
                Priority
                <select
                  value={taskForm.priority}
                  onChange={(e) =>
                    setTaskForm({
                      ...taskForm,
                      priority: e.target.value as "High" | "Medium" | "Low",
                    })
                  }
                >
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </label>

              <label className={styles.field}>
                Category
                <input
                  type="text"
                  value={taskForm.category}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, category: e.target.value })
                  }
                  placeholder="General"
                />
              </label>
            </div>

            <label className={styles.field}>
              Due date &amp; time
              <input
                type="datetime-local"
                value={taskForm.due_at}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, due_at: e.target.value })
                }
              />
            </label>

            <footer className={styles.modalFooter}>
              <button
                type="button"
                className={styles.cancelButton}
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.submitButton}
                disabled={saving}
              >
                {saving ? "Saving..." : "Create task"}
              </button>
            </footer>
          </form>
        )}

        {activeModal === "event" && (
          <form className={styles.form} onSubmit={(e) => void handleEventSubmit(e)}>
            <label className={styles.field}>
              Event title
              <input
                type="text"
                value={eventForm.title}
                onChange={(e) =>
                  setEventForm({ ...eventForm, title: e.target.value })
                }
                placeholder="e.g., Technical interview or team sync"
                autoFocus
              />
            </label>

            <label className={styles.field}>
              Description
              <textarea
                value={eventForm.description}
                onChange={(e) =>
                  setEventForm({ ...eventForm, description: e.target.value })
                }
                placeholder="Optional agenda, link, or location"
              />
            </label>

            <div className={styles.row}>
              <label className={styles.field}>
                Starts at
                <input
                  type="datetime-local"
                  value={eventForm.starts_at}
                  onChange={(e) =>
                    setEventForm({ ...eventForm, starts_at: e.target.value })
                  }
                />
              </label>

              <label className={styles.field}>
                Ends at
                <input
                  type="datetime-local"
                  value={eventForm.ends_at}
                  onChange={(e) =>
                    setEventForm({ ...eventForm, ends_at: e.target.value })
                  }
                />
              </label>
            </div>

            <div className={styles.row}>
              <label className={styles.field}>
                Category
                <select
                  value={eventForm.category}
                  onChange={(e) =>
                    setEventForm({
                      ...eventForm,
                      category: e.target.value as (typeof EVENT_CATEGORIES)[number],
                    })
                  }
                >
                  {EVENT_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>

              <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 10 }}>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={eventForm.all_day}
                    onChange={(e) =>
                      setEventForm({ ...eventForm, all_day: e.target.checked })
                    }
                  />
                  <span>All day event</span>
                </label>
              </div>
            </div>

            <footer className={styles.modalFooter}>
              <button
                type="button"
                className={styles.cancelButton}
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.submitButton}
                disabled={saving}
              >
                {saving ? "Saving..." : "Create event"}
              </button>
            </footer>
          </form>
        )}

        {activeModal === "opportunity" && (
          <form
            className={styles.form}
            onSubmit={(e) => void handleOpportunitySubmit(e)}
          >
            <div className={styles.row}>
              <label className={styles.field}>
                Opportunity title
                <input
                  type="text"
                  value={opportunityForm.title}
                  onChange={(e) =>
                    setOpportunityForm({
                      ...opportunityForm,
                      title: e.target.value,
                    })
                  }
                  placeholder="e.g., Summer Engineering Internship"
                  autoFocus
                />
              </label>

              <label className={styles.field}>
                Organization
                <input
                  type="text"
                  value={opportunityForm.organization}
                  onChange={(e) =>
                    setOpportunityForm({
                      ...opportunityForm,
                      organization: e.target.value,
                    })
                  }
                  placeholder="Company, university, or host"
                />
              </label>
            </div>

            <div className={styles.row}>
              <label className={styles.field}>
                Category
                <select
                  value={opportunityForm.category}
                  onChange={(e) =>
                    setOpportunityForm({
                      ...opportunityForm,
                      category: e.target.value as (typeof OPPORTUNITY_CATEGORIES)[number],
                    })
                  }
                >
                  {OPPORTUNITY_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.field}>
                Status
                <select
                  value={opportunityForm.status}
                  onChange={(e) =>
                    setOpportunityForm({
                      ...opportunityForm,
                      status: e.target.value as (typeof OPPORTUNITY_STATUSES)[number],
                    })
                  }
                >
                  {OPPORTUNITY_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className={styles.row}>
              <label className={styles.field}>
                Priority
                <select
                  value={opportunityForm.priority}
                  onChange={(e) =>
                    setOpportunityForm({
                      ...opportunityForm,
                      priority: e.target.value as "High" | "Medium" | "Low",
                    })
                  }
                >
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </label>

              <label className={styles.field}>
                Deadline
                <input
                  type="datetime-local"
                  value={opportunityForm.deadline}
                  onChange={(e) =>
                    setOpportunityForm({
                      ...opportunityForm,
                      deadline: e.target.value,
                    })
                  }
                />
              </label>
            </div>

            <label className={styles.field}>
              Source link
              <input
                type="url"
                value={opportunityForm.source_url}
                onChange={(e) =>
                  setOpportunityForm({
                    ...opportunityForm,
                    source_url: e.target.value,
                  })
                }
                placeholder="https://..."
              />
            </label>

            <label className={styles.field}>
              Notes
              <textarea
                value={opportunityForm.personal_notes}
                onChange={(e) =>
                  setOpportunityForm({
                    ...opportunityForm,
                    personal_notes: e.target.value,
                  })
                }
                placeholder="Requirements or key dates"
              />
            </label>

            <footer className={styles.modalFooter}>
              <button
                type="button"
                className={styles.cancelButton}
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.submitButton}
                disabled={saving}
              >
                {saving ? "Saving..." : "Save opportunity"}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
}
