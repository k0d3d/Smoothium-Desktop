import test from "node:test";
import assert from "node:assert/strict";
import { groupNotifications, isUnsavedCopyNotice, noticeGroupKey } from "./notificationGroups.ts";

function makeNotice(overrides = {}) {
  return {
    id: 1,
    at: 1000,
    urgency: 1,
    title: "Hello",
    body: "World",
    app: "Slack",
    desktop: "slack",
    ...overrides,
  };
}

test("isUnsavedCopyNotice filters unsaved Image copied notifications but keeps saved screenshots", () => {
  assert.equal(isUnsavedCopyNotice({ title: "Image copied", body: "400 × 362", app: "" }), true);
  assert.equal(isUnsavedCopyNotice({ title: "Image copied", body: "", app: "Smoothium" }), true);
  assert.equal(isUnsavedCopyNotice({ title: "Image copied", body: "/home/u/Pictures/shot.png", app: "" }), false);
  assert.equal(isUnsavedCopyNotice({ title: "Screenshot saved", body: "/home/u/Pictures/shot.png", app: "" }), false);
  assert.equal(isUnsavedCopyNotice({ title: "Window Session", body: "Saved 4 windows", app: "" }), false);
});

test("groupNotifications stacks notifications from the same app with newest on top", () => {
  const s1 = makeNotice({ id: 1, at: 100, app: "Slack", desktop: "slack", title: "#general", body: "hi" });
  const t1 = makeNotice({ id: 2, at: 200, app: "Telegram", desktop: "org.telegram.desktop", title: "Alex", body: "yo" });
  const s2 = makeNotice({ id: 3, at: 300, app: "Slack", desktop: "slack", title: "#dev", body: "deploying" });
  const s3 = makeNotice({ id: 4, at: 250, app: "Slack", desktop: "slack", title: "#random", body: "lol" });

  const groups = groupNotifications([s1, t1, s2, s3]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, "Slack");
  assert.equal(groups[0].count, 3);
  assert.deepEqual(groups[0].items.map(n => n.id), [3, 4, 1]);
  assert.equal(groups[0].latest.id, 3);
  assert.equal(groups[1].label, "Telegram");
  assert.equal(groups[1].count, 1);
});

test("system Smoothium notices group by similar title without merging unrelated topics", () => {
  const a = makeNotice({ id: 1, at: 100, app: "", desktop: "", title: "Screenshot saved", body: "/tmp/1.png" });
  const b = makeNotice({ id: 2, at: 200, app: "", desktop: "", title: "Window Session", body: "Saved" });
  const c = makeNotice({ id: 3, at: 300, app: "Smoothium", desktop: "", title: "Screenshot saved", body: "/tmp/2.png" });

  assert.equal(noticeGroupKey(a), noticeGroupKey(c));
  assert.notEqual(noticeGroupKey(a), noticeGroupKey(b));
  const groups = groupNotifications([a, b, c]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].latest.id, 3);
  assert.equal(groups[1].count, 1);
  assert.equal(groups[1].latest.title, "Window Session");
});
