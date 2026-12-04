import {
  createServerSupabaseClient,
} from "./supabase/server";
import {
  normalizeAnalysisResult,
  planWorkspaceRecords,
  type AnalysisResult,
  type WorkspacePlanInput,
  type ExtractedDeadline,
  UNKNOWN_ACHIEVEMENT_DATE,
} from "./ai-analysis";

export type OrganizationRecord =
  | { kind: "calendar_event"; id: string }
  | { kind: "action_item"; id: string }
  | { kind: "opportunity"; id: string }
  | { kind: "achievement"; id: string };

export type OrganizationResult = {
  created: OrganizationRecord[];
  errors: string[];
  skipped: string[];
  memoryId: string;
};

type PlanInput = {
  title: string;
  category: string;
  summary: string | null;
  actionItems: string[];
  deadlines: ExtractedDeadline[];
  isImportant: boolean;
  sourceType: string;
  sourceUrl: string | null;
  isOpportunity: boolean;
  opportunityOrganization: string | null;
  opportunityEligibility: string | null;
  opportunityUrl: string | null;
  isAchievement: boolean;
  achievementOrganization: string | null;
  achievedAt: string | null;
  achievementCategory: string | null;
  timeZone?: string;
  referenceNow?: Date | string;
};

function toPlanInput(analysis: AnalysisResult, timeZone?: string): PlanInput {
  return {
    title: analysis.title,
    category: analysis.category,
    summary: analysis.summary,
    actionItems: analysis.actionItems,
    deadlines: analysis.deadlines,
    isImportant: analysis.isImportant,
    sourceType: analysis.sourceType ?? "text",
    sourceUrl: analysis.sourceUrl ?? null,
    isOpportunity: analysis.isOpportunity,
    opportunityOrganization: analysis.opportunityOrganization,
    opportunityEligibility: analysis.opportunityEligibility,
    opportunityUrl: analysis.opportunityUrl,
    isAchievement: analysis.isAchievement,
    achievementOrganization: analysis.achievementOrganization,
    achievedAt: analysis.achievedAt,
    achievementCategory: analysis.achievementCategory,
    timeZone,
  };
}

function validateRecord(
  kind: string,
  record: Record<string, unknown>,
): { valid: boolean; error?: string } {
  switch (kind) {
    case "calendar_event": {
      if (!record.title || typeof record.title !== "string") {
        return { valid: false, error: "calendar_event: missing title" };
      }
      if (!record.starts_at || typeof record.starts_at !== "string") {
        return { valid: false, error: "calendar_event: missing starts_at" };
      }
      if (Number.isNaN(new Date(record.starts_at).getTime())) {
        return { valid: false, error: "calendar_event: invalid starts_at" };
      }
      if (!record.user_id || typeof record.user_id !== "string") {
        return { valid: false, error: "calendar_event: missing user_id" };
      }
      break;
    }
    case "action_item": {
      if (!record.title || typeof record.title !== "string") {
        return { valid: false, error: "action_item: missing title" };
      }
      if (!record.user_id || typeof record.user_id !== "string") {
        return { valid: false, error: "action_item: missing user_id" };
      }
      if (record.due_at !== null && record.due_at !== undefined) {
        if (typeof record.due_at !== "string" || Number.isNaN(new Date(record.due_at).getTime())) {
          return { valid: false, error: "action_item: invalid due_at" };
        }
      }
      break;
    }
    case "opportunity": {
      if (!record.title || typeof record.title !== "string") {
        return { valid: false, error: "opportunity: missing title" };
      }
      if (!record.user_id || typeof record.user_id !== "string") {
        return { valid: false, error: "opportunity: missing user_id" };
      }
      if (record.deadline !== null && record.deadline !== undefined) {
        if (typeof record.deadline !== "string" || Number.isNaN(new Date(record.deadline).getTime())) {
          return { valid: false, error: "opportunity: invalid deadline" };
        }
      }
      if (record.source_url !== null && record.source_url !== undefined) {
        if (typeof record.source_url !== "string" || !/^https?:\/\/\S+$/i.test(record.source_url)) {
          return { valid: false, error: "opportunity: invalid source_url" };
        }
      }
      break;
    }
    case "achievement": {
      if (!record.title || typeof record.title !== "string") {
        return { valid: false, error: "achievement: missing title" };
      }
      if (!record.user_id || typeof record.user_id !== "string") {
        return { valid: false, error: "achievement: missing user_id" };
      }
      if (!record.achieved_at || typeof record.achieved_at !== "string") {
        return { valid: false, error: "achievement: missing achieved_at" };
      }
      if (Number.isNaN(new Date(record.achieved_at).getTime())) {
        return { valid: false, error: "achievement: invalid achieved_at" };
      }
      break;
    }
    default:
      return { valid: false, error: `unknown record kind: ${kind}` };
  }
  return { valid: true };
}

function normalizeDate(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function normalizeDateOnly(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value + "T00:00:00Z");
  if (Number.isNaN(parsed.getTime())) return null;
  return value;
}

export async function organizeMemory(
  userId: string,
  memoryId: string,
  analysis: AnalysisResult,
  timeZone?: string,
): Promise<OrganizationResult> {
  const supabase = await createServerSupabaseClient();
  const created: OrganizationRecord[] = [];
  const errors: string[] = [];
  const skipped: string[] = [];

  const planInput: PlanInput = toPlanInput(analysis, timeZone);

  const plan = planWorkspaceRecords(planInput);

  // Log organization start for recovery tracking.
  const logEntry = async (tableName: string, status: "pending" | "completed" | "failed", error?: string, attempt = 1, recordId?: string) => {
    await supabase.from("memory_organization_log").insert({
      memory_id: memoryId,
      user_id: userId,
      table_name: tableName,
      record_id: recordId,
      status,
      error,
      attempt,
    });
  };

  // Helper: check if records already exist for this memory+table (idempotency gate).
  async function alreadyOrganized(tableName: string): Promise<boolean> {
    const { data, error } = await supabase
      .from(tableName as any)
      .select("id")
      .eq("memory_id", memoryId)
      .eq("user_id", userId)
      .limit(1);
    if (error) {
      console.error(`[organize] idempotency check failed for ${tableName}:`, error.message);
      return false;
    }
    return (data?.length ?? 0) > 0;
  }

  // 1. Calendar events — only genuine scheduled events with future dates.
  if (!await alreadyOrganized("calendar_events")) {
    for (const ev of plan.calendarEvents) {
      const payload = {
        user_id: userId,
        memory_id: memoryId,
        title: ev.title.trim().slice(0, 160),
        description: planInput.summary ?? null,
        starts_at: ev.startsAt,
        ends_at: null,
        category: ev.category,
        all_day: ev.allDay,
        reminder_minutes: 60,
      };

      const validation = validateRecord("calendar_event", payload);
      if (!validation.valid) {
        errors.push(validation.error!);
        await logEntry("calendar_events", "failed", validation.error);
        continue;
      }

      const { data, error } = await supabase
        .from("calendar_events")
        .insert(payload)
        .select("id")
        .single();

      if (error || !data) {
        const msg = error?.message ?? "unknown insert error";
        errors.push(`calendar_event: ${msg}`);
        await logEntry("calendar_events", "failed", msg);
        continue;
      }

      created.push({ kind: "calendar_event", id: data.id });
      await logEntry("calendar_events", "completed", undefined, 1, data.id);
    }
  } else {
    skipped.push("calendar_events");
  }

  // 2. Action items from AI-detected action items and deadlines.
  if (!await alreadyOrganized("action_items")) {
    for (const item of plan.actionItems) {
      const payload = {
        user_id: userId,
        memory_id: memoryId,
        title: item.title.trim().slice(0, 160),
        description: planInput.summary ?? null,
        status: "Pending",
        priority: item.priority,
        category: item.category,
        due_at: normalizeDate(item.dueAt),
      };

      const validation = validateRecord("action_item", payload);
      if (!validation.valid) {
        errors.push(validation.error!);
        await logEntry("action_items", "failed", validation.error);
        continue;
      }

      const { data, error } = await supabase
        .from("action_items")
        .insert(payload)
        .select("id")
        .single();

      if (error || !data) {
        const msg = error?.message ?? "unknown insert error";
        errors.push(`action_item: ${msg}`);
        await logEntry("action_items", "failed", msg);
        continue;
      }

      created.push({ kind: "action_item", id: data.id });
      await logEntry("action_items", "completed", undefined, 1, data.id);
    }
  } else {
    skipped.push("action_items");
  }

  // 3. Opportunities.
  if (!await alreadyOrganized("opportunities")) {
    for (const opp of plan.opportunities) {
      const payload = {
        user_id: userId,
        memory_id: memoryId,
        title: opp.title.trim().slice(0, 180),
        organization: opp.organization ?? null,
        description: planInput.summary ?? null,
        source_url: opp.sourceUrl ?? null,
        category: opp.category,
        status: "Interested",
        priority: opp.priority,
        deadline: normalizeDate(opp.deadline),
        personal_notes: opp.personalNotes ?? null,
        is_favorite: opp.isFavorite,
      };

      const validation = validateRecord("opportunity", payload);
      if (!validation.valid) {
        errors.push(validation.error!);
        await logEntry("opportunities", "failed", validation.error);
        continue;
      }

      const { data, error } = await supabase
        .from("opportunities")
        .insert(payload)
        .select("id")
        .single();

      if (error || !data) {
        const msg = error?.message ?? "unknown insert error";
        errors.push(`opportunity: ${msg}`);
        await logEntry("opportunities", "failed", msg);
        continue;
      }

      created.push({ kind: "opportunity", id: data.id });
      await logEntry("opportunities", "completed", undefined, 1, data.id);
    }
  } else {
    skipped.push("opportunities");
  }

  // 4. Achievements.
  if (!await alreadyOrganized("achievements")) {
    for (const ach of plan.achievements) {
      const achievedAt = ach.achievedAt
        ? normalizeDateOnly(ach.achievedAt)
        : UNKNOWN_ACHIEVEMENT_DATE;

      const payload = {
        user_id: userId,
        memory_id: memoryId,
        title: ach.title.trim().slice(0, 180),
        description: planInput.summary ?? null,
        organization: ach.organization ?? null,
        achieved_at: achievedAt ?? UNKNOWN_ACHIEVEMENT_DATE,
        category: ach.category,
        attachment_url: null,
      };

      const validation = validateRecord("achievement", payload);
      if (!validation.valid) {
        errors.push(validation.error!);
        await logEntry("achievements", "failed", validation.error);
        continue;
      }

      const { data, error } = await supabase
        .from("achievements")
        .insert(payload)
        .select("id")
        .single();

      if (error || !data) {
        const msg = error?.message ?? "unknown insert error";
        errors.push(`achievement: ${msg}`);
        await logEntry("achievements", "failed", msg);
        continue;
      }

      created.push({ kind: "achievement", id: data.id });
      await logEntry("achievements", "completed", undefined, 1, data.id);
    }
  } else {
    skipped.push("achievements");
  }

  return { created, errors, skipped, memoryId };
}

export async function getOrganizationStatus(
  userId: string,
  memoryId: string,
): Promise<{ status: string; error?: string; attempt?: number } | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("memory_organization_log")
    .select("status, error, attempt, updated_at")
    .eq("memory_id", memoryId)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(1);

  if (error) return null;
  if (!data || data.length === 0) return null;

  return {
    status: data[0].status,
    error: data[0].error ?? undefined,
    attempt: data[0].attempt,
  };
}

export async function retryOrganization(
  userId: string,
  memoryId: string,
  analysis: AnalysisResult,
  timeZone?: string,
): Promise<OrganizationResult> {
  const supabase = await createServerSupabaseClient();

  // Mark previous failed attempts as superseded by incrementing attempt.
  const { data: prior } = await supabase
    .from("memory_organization_log")
    .select("id, table_name, attempt")
    .eq("memory_id", memoryId)
    .eq("user_id", userId)
    .eq("status", "failed");

  if (prior) {
    for (const row of prior) {
      await supabase
        .from("memory_organization_log")
        .update({ attempt: (row.attempt ?? 0) + 1 })
        .eq("id", row.id);
    }
  }

  return organizeMemory(userId, memoryId, analysis, timeZone);
}
