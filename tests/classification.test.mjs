import test from "node:test";
import assert from "node:assert/strict";
import {
  planWorkspaceRecords,
  normalizeAnalysisResult,
} from "../lib/ai-analysis.js";

const baseInput = {
  title: "Test memory",
  category: "Other",
  summary: null,
  actionItems: [],
  deadlines: [],
  isImportant: false,
  sourceType: "text",
  sourceUrl: null,
  isOpportunity: false,
  opportunityOrganization: null,
  opportunityEligibility: null,
  opportunityUrl: null,
  isAchievement: false,
  achievementOrganization: null,
  achievedAt: null,
  achievementCategory: null,
  timeZone: "Asia/Kolkata",
  referenceNow: "2026-12-03T10:00:00Z",
};

test("planWorkspaceRecords creates no records for empty input", () => {
  const plan = planWorkspaceRecords(baseInput);
  assert.deepStrictEqual(plan.calendarEvents, []);
  assert.deepStrictEqual(plan.actionItems, []);
  assert.deepStrictEqual(plan.opportunities, []);
  assert.deepStrictEqual(plan.achievements, []);
  assert.deepStrictEqual(plan.intended, []);
});

test("planWorkspaceRecords creates calendar event from future confirmed deadline", () => {
  const input = {
    ...baseInput,
    deadlines: [
      {
        id: "d1",
        deadlineISO: "2026-12-10T14:00:00Z",
        date: "2026-12-10",
        time: "14:00",
        hasExplicitTime: true,
        eventName: "Team meeting",
        deadlineType: "event",
        isConfirmed: true,
      },
    ],
  };
  const plan = planWorkspaceRecords(input);
  assert.strictEqual(plan.calendarEvents.length, 1);
  assert.strictEqual(plan.calendarEvents[0].title, "Team meeting");
  assert.strictEqual(plan.calendarEvents[0].startsAt, "2026-12-10T14:00:00Z");
  assert.strictEqual(plan.calendarEvents[0].allDay, false);
  assert.ok(plan.intended.some((s) => s.includes("calendar_event")));
});

test("planWorkspaceRecords skips past deadlines for calendar events", () => {
  const input = {
    ...baseInput,
    deadlines: [
      {
        id: "d1",
        deadlineISO: "2020-01-01T14:00:00Z",
        date: "2020-01-01",
        time: "14:00",
        hasExplicitTime: true,
        eventName: "Old meeting",
        deadlineType: "event",
        isConfirmed: true,
      },
    ],
  };
  const plan = planWorkspaceRecords(input);
  assert.strictEqual(plan.calendarEvents.length, 0);
});

test("planWorkspaceRecords creates action items from AI-detected action items", () => {
  const input = {
    ...baseInput,
    actionItems: ["Review document", "Send email"],
  };
  const plan = planWorkspaceRecords(input);
  assert.strictEqual(plan.actionItems.length, 2);
  assert.strictEqual(plan.actionItems[0].title, "Review document");
  assert.strictEqual(plan.actionItems[1].title, "Send email");
  assert.strictEqual(plan.actionItems[0].priority, "Medium");
});

test("planWorkspaceRecords creates action item from confirmed task deadline", () => {
  const input = {
    ...baseInput,
    deadlines: [
      {
        id: "d1",
        deadlineISO: "2026-12-10T14:00:00Z",
        date: "2026-12-10",
        time: "14:00",
        hasExplicitTime: true,
        eventName: "Submit application",
        deadlineType: "other",
        isConfirmed: true,
      },
    ],
  };
  const plan = planWorkspaceRecords(input);
  assert.strictEqual(plan.actionItems.length, 1);
  assert.strictEqual(plan.actionItems[0].title, "Submit application");
});

test("planWorkspaceRecords creates opportunity from isOpportunity signal", () => {
  const input = {
    ...baseInput,
    isOpportunity: true,
    opportunityOrganization: "Google",
    opportunityEligibility: "Open",
    opportunityUrl: "https://example.com/apply",
  };
  const plan = planWorkspaceRecords(input);
  assert.strictEqual(plan.opportunities.length, 1);
  assert.strictEqual(plan.opportunities[0].title, "Test memory");
  assert.strictEqual(plan.opportunities[0].organization, "Google");
  assert.strictEqual(plan.opportunities[0].sourceUrl, "https://example.com/apply");
});

test("planWorkspaceRecords does not create opportunity when isOpportunity is false", () => {
  const plan = planWorkspaceRecords(baseInput);
  assert.strictEqual(plan.opportunities.length, 0);
});

test("planWorkspaceRecords creates achievement from isAchievement signal", () => {
  const input = {
    ...baseInput,
    isAchievement: true,
    achievementOrganization: "University",
    achievedAt: "2026-11-01",
    achievementCategory: "Award",
  };
  const plan = planWorkspaceRecords(input);
  assert.strictEqual(plan.achievements.length, 1);
  assert.strictEqual(plan.achievements[0].title, "Test memory");
  assert.strictEqual(plan.achievements[0].organization, "University");
  assert.strictEqual(plan.achievements[0].achievedAt, "2026-11-01");
  assert.strictEqual(plan.achievements[0].category, "Award");
});

test("planWorkspaceRecords deduplicates action items by title", () => {
  const input = {
    ...baseInput,
    actionItems: ["Task A", "Task A", "Task B"],
  };
  const plan = planWorkspaceRecords(input);
  assert.strictEqual(plan.actionItems.length, 2);
  assert.deepStrictEqual(
    plan.actionItems.map((a) => a.title),
    ["Task A", "Task B"]
  );
});

test("normalizeAnalysisResult falls back to defaults for invalid input", () => {
  const result = normalizeAnalysisResult({});
  assert.strictEqual(result.title, "Saved memory");
  assert.strictEqual(result.category, "Other");
  assert.strictEqual(result.summary, "");
  assert.deepStrictEqual(result.actionItems, []);
  assert.deepStrictEqual(result.deadlines, []);
  assert.strictEqual(result.isImportant, false);
  assert.strictEqual(result.isOpportunity, false);
  assert.strictEqual(result.isAchievement, false);
});

test("normalizeAnalysisResult clamps title to 180 chars", () => {
  const longTitle = "A".repeat(250);
  const result = normalizeAnalysisResult({ title: longTitle });
  assert.strictEqual(result.title.length, 180);
  assert.strictEqual(result.title, "A".repeat(180));
});

test("normalizeAnalysisResult uses Other for invalid category", () => {
  const result = normalizeAnalysisResult({ category: "NotARealCategory" });
  assert.strictEqual(result.category, "Other");
});
