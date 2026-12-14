export type History = Record<string, number[]>;
const week = 7 * 86400000;

export function visit(history: History, app: string, now: number): History {
  const visits = Object.hasOwn(history, app) ? history[app] : [];
  const updated = { ...history, [app]: [now, ...visits].slice(0, 64) };
  return Object.fromEntries(Object.entries(updated)
    .filter(([, times]) => times[0] > now - 3 * week)
    .sort((a, b) => b[1][0] - a[1][0]).slice(0, 128));
}

export function rank(clients: readonly {id: number; appId: string}[], stack: number[], history: History, now: number) {
  const byId = new Map(clients.map(c => [c.id, c.appId]));
  const groups = new Map<string, number[]>();
  for (const id of [...stack].reverse()) {
    if (!byId.has(id)) continue;
    const app = byId.get(id) || `window:${id}`;
    if (!groups.has(app)) groups.set(app, []);
    groups.get(app)!.push(id);
  }
  return Array.from(groups, ([app, ids]) => {
    const visits = Object.hasOwn(history, app) ? history[app] : [];
    const score = visits.reduce((sum, time) => sum + 2 ** ((time - now) / week), 0);
    return { app, ids, score };
  }).sort((a,b) => b.score - a.score);
}
