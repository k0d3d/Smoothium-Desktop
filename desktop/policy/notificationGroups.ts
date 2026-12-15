import type { Notice } from "../system/notifications.js";

export interface NoticeGroup<T extends Notice = Notice> {
  key: string;
  label: string;
  latest: T;
  items: T[];
  count: number;
}

function norm(value?: string): string {
  return (value ?? "").trim().toLowerCase().replace(/\.desktop$/, "");
}

/**
 * Unsaved clipboard-copy screenshot confirmations ("Image copied", "Text copied")
 * are transient feedback and should not clutter the persistent notification list.
 */
export function isUnsavedCopyNotice(notice: Pick<Notice, "title" | "body" | "app">): boolean {
  const title = norm(notice.title);
  if (title !== "image copied" && title !== "screenshot copied") return false;
  const body = (notice.body ?? "").trim();
  // Keep if it explicitly references a saved file path.
  if (body.startsWith("/") || /\.(png|jpe?g|webp|gif)\b/i.test(body)) return false;
  return true;
}

/** Canonical grouping key: same third-party app groups together; Smoothium system notices group by title. */
export function noticeGroupKey(notice: Pick<Notice, "app" | "desktop" | "title">): string {
  const desktop = norm(notice.desktop);
  const app = norm(notice.app);
  if (desktop && desktop !== "smoothium") return `app:${desktop}`;
  if (app && app !== "smoothium") return `app:${app}`;
  const title = norm(notice.title) || "notice";
  return `system:${title}`;
}

/**
 * Group notifications from the same app (or similar Smoothium system notifications)
 * into stacks ordered by most recent arrival.
 */
export function groupNotifications<T extends Notice>(items: readonly T[]): NoticeGroup<T>[] {
  const ordered = [...items].sort((a, b) => b.at - a.at || b.id - a.id);
  const groups = new Map<string, NoticeGroup<T>>();
  for (const item of ordered) {
    const key = noticeGroupKey(item);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
      existing.count = existing.items.length;
    } else {
      groups.set(key, {
        key,
        label: item.app || "Smoothium",
        latest: item,
        items: [item],
        count: 1,
      });
    }
  }
  return [...groups.values()];
}
