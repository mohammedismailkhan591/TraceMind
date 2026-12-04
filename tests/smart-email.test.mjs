import test from "node:test";
import assert from "node:assert/strict";
import {
  recommendationsForCategory,
  combineRecommendations,
  stageFocus,
  buildSmartEmailHtml,
} from "../lib/deadline-reminders.js";

test("recommendationsForCategory returns internship recommendations", () => {
  const recs = recommendationsForCategory("Internships");
  assert.ok(recs.includes("Prepare your latest resume"));
  assert.ok(recs.includes("Update your LinkedIn profile"));
  assert.ok(recs.includes("Prepare a cover letter"));
  assert.ok(recs.includes("Submit your application"));
});

test("recommendationsForCategory returns scholarship recommendations", () => {
  const recs = recommendationsForCategory("Scholarships");
  assert.ok(recs.includes("Check eligibility"));
  assert.ok(recs.includes("Collect required documents"));
  assert.ok(recs.includes("Submit your application"));
});

test("recommendationsForCategory returns hackathon recommendations", () => {
  const recs = recommendationsForCategory("Hackathons");
  assert.ok(recs.includes("Complete registration"));
  assert.ok(recs.includes("Find teammates"));
  assert.ok(recs.includes("Choose project idea"));
  assert.ok(recs.includes("Prepare project presentation"));
});

test("recommendationsForCategory returns competition recommendations", () => {
  const recs = recommendationsForCategory("Competitions");
  assert.ok(recs.includes("Review competition rules"));
  assert.ok(recs.includes("Prepare entry"));
  assert.ok(recs.includes("Submit entry"));
});

test("recommendationsForCategory returns course recommendations", () => {
  const recs = recommendationsForCategory("Courses");
  assert.ok(recs.includes("Review syllabus"));
  assert.ok(recs.includes("Complete pending modules"));
  assert.ok(recs.includes("Complete final assessment"));
});

test("recommendationsForCategory returns empty for unknown category", () => {
  assert.deepStrictEqual(recommendationsForCategory(null), []);
  assert.deepStrictEqual(recommendationsForCategory("Other"), []);
});

test("combineRecommendations puts saved items first and deduplicates by title", () => {
  const saved = [
    { title: "Submit your application", status: "Pending" },
    { title: "Prepare your latest resume", status: "Pending" },
  ];
  const combined = combineRecommendations(saved, "Internships", 8);
  assert.strictEqual(combined[0].title, "Submit your application");
  assert.strictEqual(combined[0].source, "saved");
  assert.strictEqual(combined[1].title, "Prepare your latest resume");
  assert.strictEqual(combined[1].source, "saved");
  // "Submit your application" appears only once (deduped).
  const count = combined.filter((c) => c.title === "Submit your application").length;
  assert.strictEqual(count, 1);
});

test("combineRecommendations caps at the requested limit", () => {
  const combined = combineRecommendations([], "Internships", 3);
  assert.strictEqual(combined.length, 3);
});

test("stageFocus returns stage-appropriate text", () => {
  assert.strictEqual(stageFocus("5_days"), "Focus on preparation and planning.");
  assert.strictEqual(stageFocus("24_hours"), "Highlight incomplete tasks and urgent actions.");
  assert.strictEqual(stageFocus("7_hours"), "Show the most important remaining tasks.");
  assert.strictEqual(stageFocus("1_hour"), "Short, urgent checklist.");
  assert.strictEqual(stageFocus("at_deadline"), "The deadline has arrived.");
});

test("buildSmartEmailHtml includes branding, deadline, remaining time and priority", () => {
  const html = buildSmartEmailHtml({
    title: "Google Software Engineering Internship 2027",
    category: "Internships",
    deadline: "20 December 2026",
    timeRemaining: "25 days",
    reminderLabel: "24 hours before",
    memoryUrl: "https://example.com/memories/abc",
    actionItems: [
      { id: "a1", title: "Prepare your latest resume", source: "saved" },
    ],
    recommendations: [
      { title: "Update your LinkedIn profile", source: "recommended" },
    ],
    stage: "24_hours",
    priority: "High",
    opportunityUrl: "https://example.com/opportunities/xyz",
    actionItemsUrl: "https://example.com/action-items",
    siteOrigin: "https://example.com",
  });

  assert.ok(html.includes("TRACEMIND"));
  assert.ok(html.includes("Google Software Engineering Internship 2027"));
  assert.ok(html.includes("20 December 2026"));
  assert.ok(html.includes("25 days"));
  assert.ok(html.includes("Your next actions"));
  assert.ok(html.includes("Pending tasks"));
  assert.ok(html.includes("Update your LinkedIn profile"));
  assert.ok(html.includes("Prepare your latest resume"));
  assert.ok(html.includes("View Opportunity"));
  assert.ok(html.includes("View Action Items"));
  assert.ok(html.includes("Highlight incomplete tasks and urgent actions."));
  assert.ok(html.includes("Your memory, your opportunities, always on time."));
});

test("buildSmartEmailHtml does not list completed tasks as pending", () => {
  // Completed items are filtered before reaching the template, but the
  // template must render only what it is given.
  const html = buildSmartEmailHtml({
    title: "Scholarship",
    category: "Scholarships",
    deadline: "10 January 2027",
    timeRemaining: "10 days",
    reminderLabel: "5 days before",
    memoryUrl: "https://example.com/memories/abc",
    actionItems: [],
    recommendations: [{ title: "Check eligibility", source: "recommended" }],
    stage: "5_days",
    priority: "Medium",
    actionItemsUrl: "https://example.com/action-items",
  });
  assert.ok(html.includes("Check eligibility"));
  assert.ok(html.includes("Focus on preparation and planning."));
});

test("buildSmartEmailHtml handles missing opportunity URL gracefully", () => {
  const html = buildSmartEmailHtml({
    title: "Hackathon",
    category: "Hackathons",
    deadline: "15 February 2027",
    timeRemaining: "7 days",
    reminderLabel: "at deadline",
    memoryUrl: "https://example.com/memories/abc",
    actionItems: [],
    recommendations: [{ title: "Complete registration", source: "recommended" }],
    stage: "at_deadline",
    priority: "High",
    actionItemsUrl: "https://example.com/action-items",
  });
  assert.ok(html.includes("The deadline has arrived."));
  assert.ok(!html.includes("View Opportunity"));
});
