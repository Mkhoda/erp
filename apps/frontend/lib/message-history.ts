type Msg = { id: string; createdAt: string };

/**
 * Puts the newest page of a conversation (newest first) together with what is already in state: messages that
 * arrived live or are still being sent stay on top, and older pages stay when they connect to this page.
 */
export function mergeNewestPage<T extends Msg>(existing: T[], page: T[], pageSize: number, hadMore: boolean | undefined): { messages: T[]; hasMore: boolean } {
  const inPage = new Set(page.map((m) => m.id));
  const newest = page.length ? new Date(page[0].createdAt).getTime() : -Infinity;
  const live = existing.filter((m) => !inPage.has(m.id) && (m.id.startsWith("_opt_") || new Date(m.createdAt).getTime() > newest));
  const joint = page.length ? existing.findIndex((m) => m.id === page[page.length - 1].id) : -1;
  const older = joint >= 0 ? existing.slice(joint + 1).filter((m) => !inPage.has(m.id)) : [];
  return { messages: [...live, ...page, ...older], hasMore: older.length ? !!hadMore : page.length === pageSize };
}
