// How a conversation is named and previewed, shared by the messaging page, the chat widget and the dialogs.
import type { ChatMessage, Conversation } from "./messaging";

export const personName = (u?: { firstName?: string; lastName?: string } | null) =>
  `${u?.firstName || ""} ${u?.lastName || ""}`.trim() || "کاربر";

export const isGroup = (c: Conversation) => c.type === "GROUP";

/** The other person of a direct chat; undefined for a group. */
export const otherMember = (c: Conversation, myId: string | null) =>
  isGroup(c) ? undefined : c.members?.find((m) => m.userId !== myId) ?? c.members?.[0];

export const convTitle = (c: Conversation, myId: string | null) =>
  isGroup(c) ? c.name || "گروه" : personName(otherMember(c, myId)?.user);

export const matchesConversation = (c: Conversation, myId: string | null, term: string) =>
  !term.trim() || convTitle(c, myId).includes(term.trim());

export const toFa = (n: number) => n.toLocaleString("fa-IR");

export const forwardedFrom = (m: ChatMessage) => m.metadata?.forwardedFrom?.name;

/** One line for the list: in a group it starts with the writer. */
export function lastLine(c: Conversation, myId: string | null) {
  const m = c.messages?.[0];
  if (!m) return "";
  if (m.isDeleted) return "پیام حذف شد";
  const text = m.content || m.attachments?.[0]?.name || "";
  if (!isGroup(c) || m.type === "SYSTEM") return text;
  return `${m.senderId === myId ? "شما" : m.sender?.firstName || personName(m.sender)}: ${text}`;
}
