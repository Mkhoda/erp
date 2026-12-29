"use client";
import React from "react";
import { io, Socket } from "socket.io-client";
import { kickToLogin } from "./session";
import { fetchRetry } from "./fetch-retry";
import { mergeNewestPage } from "./message-history";
import { answerPushChecks, closeNotification, refreshAppBadge } from "./push";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

// Derive the socket URL from the API URL (strip /api suffix)
function getSocketUrl() {
  if (API.startsWith("http")) return API.replace(/\/api\/?$/, "");
  if (typeof window !== "undefined") return window.location.origin;
  return "http://localhost:3001";
}

function authHeader() {
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : "";
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

async function api(path: string, method: string, body?: unknown) {
  const r = await fetch(`${API}/messaging/${path}`, { method, headers: authHeader(), body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  const data = await r?.json().catch(() => null);
  if (!r?.ok) {
    const m = Array.isArray(data?.message) ? data.message.join("، ") : data?.message;
    throw new Error(typeof m === "string" && /[\u0600-\u06FF]/.test(m) ? m : "ارتباط با سرور برقرار نشد؛ دوباره تلاش کنید");
  }
  return data;
}

export type ChatUser = {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  role?: string;
  department?: { id: string; name: string };
  isOnline?: boolean;
};

export type ChatAttachment = {
  id: string;
  type: string;
  url: string;
  name: string;
  size: number;
  mimeType?: string;
  width?: number;
  height?: number;
  duration?: number;
};

export type ChatReaction = {
  messageId: string;
  userId: string;
  emoji: string;
  user: { id: string; firstName: string; lastName: string };
};

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  sender: { id: string; firstName: string; lastName: string };
  type: string;
  content?: string;
  isEdited: boolean;
  editedAt?: string;
  isDeleted: boolean;
  deletedForAll: boolean;
  replyToId?: string;
  replyTo?: ChatMessage;
  metadata?: { forwardedFrom?: { id: string; name: string } } | null;
  attachments: ChatAttachment[];
  reactions: ChatReaction[];
  readBy: { userId: string; readAt: string }[];
  createdAt: string;
};

export type Conversation = {
  id: string;
  type: string;
  name?: string;
  members: Array<{
    id: string;
    userId: string;
    user: ChatUser;
    role?: string; // OWNER | ADMIN | MEMBER, only meaningful in a group
    isOnline?: boolean;
    lastReadAt?: string;
  }>;
  messages: ChatMessage[];
  unreadCount: number;
  updatedAt: string;
};

type MessagingState = {
  conversations: Conversation[];
  activeConvId: string | null;
  messages: Record<string, ChatMessage[]>;
  presence: Record<string, "ONLINE" | "OFFLINE">;
  typing: Record<string, string[]>;
  unreadTotal: number;
  isConnected: boolean;
  isWidgetOpen: boolean;
  users: ChatUser[];
  onlineCount: number;
  loadingMore: Record<string, boolean>;
  hasMore: Record<string, boolean>;
  history: Record<string, "loading" | "error" | "ready">; // state of each conversation's newest page
  notifUnreadCount: number;
};

type MessagingActions = {
  refreshNotifCount: () => void;
  openConversation: (userId: string) => Promise<void>;
  setActiveConv: (convId: string | null) => void;
  sendMessage: (convId: string, content: string, type?: string, replyToId?: string) => void;
  sendTyping: (convId: string, isTyping: boolean) => void;
  uploadFile: (convId: string, file: File, onProgress?: (pct: number) => void) => Promise<void>;
  markRead: (convId: string) => void;
  deleteMessage: (messageId: string, forAll?: boolean) => void;
  editMessage: (messageId: string, content: string) => void;
  toggleReaction: (messageId: string, emoji: string) => void;
  loadMoreMessages: (convId: string) => Promise<void>;
  reloadHistory: (convId: string) => Promise<void>;
  // Each of these throws an Error with the server's own message when it is refused.
  createGroup: (name: string, userIds: string[]) => Promise<void>;
  renameGroup: (convId: string, name: string) => Promise<void>;
  addGroupMembers: (convId: string, userIds: string[]) => Promise<void>;
  removeGroupMember: (convId: string, userId: string) => Promise<void>;
  setGroupRole: (convId: string, userId: string, role: "ADMIN" | "MEMBER") => Promise<void>;
  forwardMessages: (messageIds: string[], convIds: string[], userIds?: string[]) => Promise<void>;
  toggleWidget: () => void;
  openWidget: (convId?: string) => void;
  closeWidget: () => void;
  refreshConversations: () => Promise<void>;
  refreshUsers: () => Promise<void>;
};

type MessagingContextValue = MessagingState & MessagingActions;

const MessagingContext = React.createContext<MessagingContextValue | null>(null);

export function useMessaging() {
  const ctx = React.useContext(MessagingContext);
  if (!ctx) throw new Error("useMessaging must be used within MessagingProvider");
  return ctx;
}

export function useMessagingOptional() {
  return React.useContext(MessagingContext);
}

export function MessagingProvider({ children }: { children: React.ReactNode }) {
  const socketRef = React.useRef<Socket | null>(null);
  const myIdRef = React.useRef<string>("");
  const [state, setState] = React.useState<MessagingState>({
    conversations: [],
    activeConvId: null,
    messages: {},
    presence: {},
    typing: {},
    unreadTotal: 0,
    isConnected: false,
    isWidgetOpen: false,
    users: [],
    onlineCount: 0,
    loadingMore: {},
    hasMore: {},
    history: {},
    notifUnreadCount: 0,
  });

  const stateRef = React.useRef(state);
  stateRef.current = state;

  const patch = (partial: Partial<MessagingState>) =>
    setState((s) => ({ ...s, ...partial }));

  // ── Fetch helpers ──────────────────────────────────────────────

  const fetchNotifCount = React.useCallback(async () => {
    try {
      const r = await fetch(`${API}/notifications/unread-count`, { headers: authHeader() });
      if (!r.ok) return;
      const { count } = await r.json();
      patch({ notifUnreadCount: count });
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchConversations = React.useCallback(async () => {
    try {
      const r = await fetchRetry(`${API}/messaging/conversations`, { headers: authHeader() });
      if (!r.ok) return;
      const convs: Conversation[] = await r.json();
      const total = convs.reduce((sum, c) => sum + c.unreadCount, 0);
      patch({ conversations: convs, unreadTotal: total });
    } catch {}
  }, []);

  const fetchUsers = React.useCallback(async () => {
    try {
      const r = await fetch(`${API}/messaging/users`, { headers: authHeader() });
      if (!r.ok) return;
      patch({ users: await r.json() });
    } catch {}
  }, []);

  // Conversations whose newest page was really fetched. `messages[id]` existing proves nothing: a live message or
  // read receipt creates that entry before the conversation was ever opened.
  const loadedRef = React.useRef(new Set<string>());
  const loadingRef = React.useRef(new Set<string>());

  const loadHistory = React.useCallback(async (convId: string, force = false) => {
    if (loadingRef.current.has(convId) || (!force && loadedRef.current.has(convId))) return;
    loadingRef.current.add(convId);
    setState((s) => ({ ...s, history: { ...s.history, [convId]: "loading" } }));
    try {
      const r = await fetchRetry(`${API}/messaging/conversations/${convId}/messages`, { headers: authHeader() });
      if (!r.ok) throw new Error(String(r.status));
      const page: ChatMessage[] = await r.json();
      loadedRef.current.add(convId);
      setState((s) => {
        const m = mergeNewestPage(s.messages[convId] ?? [], page, 30, s.hasMore[convId]);
        return {
          ...s,
          messages: { ...s.messages, [convId]: m.messages },
          hasMore: { ...s.hasMore, [convId]: m.hasMore },
          history: { ...s.history, [convId]: "ready" },
        };
      });
    } catch {
      setState((s) => ({ ...s, history: { ...s.history, [convId]: "error" } }));
    } finally {
      loadingRef.current.delete(convId);
    }
  }, []);

  // Older messages, before `cursor`.
  const fetchOlder = React.useCallback(async (convId: string, cursor: string) => {
    try {
      const url = `${API}/messaging/conversations/${convId}/messages?cursor=${cursor}`;
      const r = await fetch(url, { headers: authHeader() });
      if (!r.ok) {
        // Reset the flag too, or older messages stay blocked for this conversation until reload.
        setState((s) => ({ ...s, loadingMore: { ...s.loadingMore, [convId]: false } }));
        return;
      }
      const msgs: ChatMessage[] = await r.json();
      setState((s) => {
        const existing = s.messages[convId] ?? [];
        const known = new Set(existing.map((m) => m.id));
        const merged = [...existing, ...msgs.filter((m) => !known.has(m.id))];
        return {
          ...s,
          messages: { ...s.messages, [convId]: merged },
          hasMore: { ...s.hasMore, [convId]: msgs.length === 30 },
          loadingMore: { ...s.loadingMore, [convId]: false },
        };
      });
    } catch {
      setState((s) => ({ ...s, loadingMore: { ...s.loadingMore, [convId]: false } }));
    }
  }, []);

  // ── Initial data load (independent of socket) ────────────────

  React.useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    try {
      myIdRef.current = JSON.parse(atob(token.split(".")[1])).sub || "";
    } catch {}
    fetchConversations();
    fetchUsers();
    fetchNotifCount();
  }, [fetchConversations, fetchUsers, fetchNotifCount]);

  // Read by socket handlers, which can't see the latest state directly.
  const activeConvRef = React.useRef<string | null>(null);
  React.useEffect(() => { activeConvRef.current = state.activeConvId; }, [state.activeConvId]);
  const widgetOpenRef = React.useRef(false);
  React.useEffect(() => { widgetOpenRef.current = state.isWidgetOpen; }, [state.isWidgetOpen]);
  // The active conversation stays selected after its window is closed, so it only counts as read while shown.
  const isReading = React.useCallback((convId: string) =>
    !document.hidden && activeConvRef.current === convId
    && (widgetOpenRef.current || window.location.pathname.startsWith("/dashboard/messaging")), []);
  React.useEffect(() => answerPushChecks(isReading), [isReading]);

  // App icon number: follows what is read here, and catches up when the app is opened again.
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const update = () => { clearTimeout(t); t = setTimeout(() => refreshAppBadge().catch(() => undefined), 1500); };
    const onShow = () => { if (!document.hidden) update(); };
    update();
    document.addEventListener("visibilitychange", onShow);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", onShow); };
  }, [state.unreadTotal, state.notifUnreadCount]);

  // ── Socket setup ───────────────────────────────────────────────

  React.useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;

    const socket = io(getSocketUrl(), {
      auth: { token },
      transports: ["polling", "websocket"],
      reconnection: true,
      reconnectionDelay: 5000,
      reconnectionDelayMax: 30_000,
      randomizationFactor: 0.3,
      reconnectionAttempts: Infinity,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      patch({ isConnected: true });
      // Whatever was sent while disconnected never reached this tab: fetch again on (re)open, the open one now.
      loadedRef.current.clear();
      if (activeConvRef.current) loadHistory(activeConvRef.current);
      fetchConversations();
      fetchUsers();
      fetchNotifCount();
    });

    socket.on("notification:new", (data: { unreadCount: number }) => {
      patch({ notifUnreadCount: data.unreadCount });
    });

    // Re-broadcast published announcements as a DOM event so the banner /
    // popup / notification-card components can react without their own socket.
    socket.on("announcement:new", (data: unknown) => {
      window.dispatchEvent(new CustomEvent("announcement:new", { detail: data }));
    });

    socket.on("disconnect", () => patch({ isConnected: false }));
    // The server rejects the socket (and disconnects it) when the session was revoked; without a
    // redirect the socket never reconnects and live updates silently stop.
    socket.on("error", (e: { message?: string } | string) => {
      const msg = typeof e === "string" ? e : e?.message;
      if (msg === "Unauthorized") kickToLogin();
    });

    socket.on("connected", (data: { userId: string; onlineCount: number; onlineUserIds?: string[] }) => {
      const presencePatch: Record<string, "ONLINE" | "OFFLINE"> = {};
      (data.onlineUserIds ?? []).forEach((id) => { presencePatch[id] = "ONLINE"; });
      setState((s) => ({
        ...s,
        onlineCount: data.onlineCount,
        presence: { ...s.presence, ...presencePatch },
        users: s.users.map((u) => ({ ...u, isOnline: presencePatch[u.id] === "ONLINE" || s.presence[u.id] === "ONLINE" })),
        conversations: s.conversations.map((c) => ({
          ...c,
          members: c.members.map((m) => ({ ...m, isOnline: presencePatch[m.userId] === "ONLINE" || s.presence[m.userId] === "ONLINE" })),
        })),
      }));
    });

    socket.on("message:new", (msg: ChatMessage) => {
      // Browser notification when window is hidden and message is from someone else
      if (
        msg.senderId !== myIdRef.current &&
        msg.type !== "SYSTEM" &&
        typeof document !== "undefined" &&
        (document.hidden || !document.hasFocus())
      ) {
        // Phones: Notification is missing in iOS Safari and its constructor throws on Android. Neither may stop
        // the message below from being added; there the server push shows the notification.
        if (typeof Notification === "undefined") { /* nothing to show it with */ }
        else if (Notification.permission === "granted") {
          try {
            // Same tag as the server push, so the browser shows one notification, not two.
            new Notification(
              `${msg.sender.firstName} ${msg.sender.lastName}`.trim() || "پیام جدید",
              { body: msg.content ?? "فایل ضمیمه", icon: "/favicon.ico", tag: `chat-${msg.conversationId}` },
            );
          } catch { /* Android: shown by the service worker */ }
        } else if (Notification.permission === "default") {
          Notification.requestPermission().catch(() => {});
        }
      }
      // First message of a chat or group somebody else just started
      if (!stateRef.current.conversations.some((c) => c.id === msg.conversationId)) fetchConversations();
      // In-app popup (with sound) unless the reader is already looking at this conversation.
      if (msg.senderId !== myIdRef.current && msg.type !== "SYSTEM") {
        if (!isReading(msg.conversationId)) {
          const writer = `${msg.sender?.firstName ?? ""} ${msg.sender?.lastName ?? ""}`.trim() || "پیام جدید";
          const conv = stateRef.current.conversations.find((c) => c.id === msg.conversationId);
          const who = conv?.type === "GROUP" ? `${writer} در ${conv.name || "گروه"}` : writer;
          window.dispatchEvent(new CustomEvent("erp:incoming", {
            detail: { title: who, body: msg.type && msg.type !== "TEXT" ? "فایل/رسانه ارسال کرد" : String(msg.content ?? ""), url: "/dashboard/messaging", conversationId: msg.conversationId },
          }));
        }
      }
      setState((s) => {
        const existing = s.messages[msg.conversationId] ?? [];
        if (existing.some((m) => m.id === msg.id)) return s;
        // Remove optimistic placeholder when the real message echoes back from server
        const base =
          msg.senderId === myIdRef.current
            ? existing.filter((m) => !m.id.startsWith("_opt_"))
            : existing;
        const updatedConvs = s.conversations
          .map((c) => {
            if (c.id !== msg.conversationId) return c;
            const isActive = s.activeConvId === c.id && s.isWidgetOpen;
            return {
              ...c,
              messages: [msg],
              // Your own messages (the server echoes them back) never count as unread.
              unreadCount: isActive ? 0 : msg.senderId === myIdRef.current ? c.unreadCount : c.unreadCount + 1,
              updatedAt: msg.createdAt,
            };
          })
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        const total = updatedConvs.reduce((sum, c) => sum + c.unreadCount, 0);
        return {
          ...s,
          messages: { ...s.messages, [msg.conversationId]: [msg, ...base] },
          conversations: updatedConvs,
          unreadTotal: total,
        };
      });
    });

    // A group changed (name, members, roles), or this person was removed from one.
    socket.on("conversation:updated", () => fetchConversations());
    socket.on("conversation:removed", ({ conversationId }: { conversationId: string }) => {
      loadedRef.current.delete(conversationId);
      setState((s) => {
        const conversations = s.conversations.filter((c) => c.id !== conversationId);
        const messages = { ...s.messages };
        delete messages[conversationId];
        return { ...s, conversations, messages, activeConvId: s.activeConvId === conversationId ? null : s.activeConvId, unreadTotal: conversations.reduce((n, c) => n + c.unreadCount, 0) };
      });
    });

    socket.on("message:edited", (msg: ChatMessage) => {
      setState((s) => ({
        ...s,
        messages: {
          ...s.messages,
          [msg.conversationId]: (s.messages[msg.conversationId] ?? []).map((m) =>
            m.id === msg.id ? msg : m,
          ),
        },
      }));
    });

    socket.on("message:deleted", (data: { messageId: string; conversationId: string; forAll: boolean }) => {
      setState((s) => ({
        ...s,
        messages: {
          ...s.messages,
          [data.conversationId]: (s.messages[data.conversationId] ?? []).map((m) =>
            m.id === data.messageId ? { ...m, isDeleted: true, deletedForAll: data.forAll } : m,
          ),
        },
      }));
    });

    socket.on("typing:start", (data: { userId: string; conversationId: string }) => {
      setState((s) => {
        const current = s.typing[data.conversationId] ?? [];
        if (current.includes(data.userId)) return s;
        return { ...s, typing: { ...s.typing, [data.conversationId]: [...current, data.userId] } };
      });
    });

    socket.on("typing:stop", (data: { userId: string; conversationId: string }) => {
      setState((s) => ({
        ...s,
        typing: {
          ...s.typing,
          [data.conversationId]: (s.typing[data.conversationId] ?? []).filter((id) => id !== data.userId),
        },
      }));
    });

    socket.on("read:update", (data: { conversationId: string; userId: string }) => {
      setState((s) => ({
        ...s,
        conversations: s.conversations.map((c) =>
          c.id === data.conversationId
            ? { ...c, members: c.members.map((m) => m.userId === data.userId ? { ...m, lastReadAt: new Date().toISOString() } : m) }
            : c,
        ),
        // Mark all my messages in this conversation as read by the reader
        messages: {
          ...s.messages,
          [data.conversationId]: (s.messages[data.conversationId] ?? []).map((msg) => {
            if (msg.senderId !== myIdRef.current) return msg;
            if (msg.readBy.some((r) => r.userId === data.userId)) return msg;
            return { ...msg, readBy: [...msg.readBy, { userId: data.userId, readAt: new Date().toISOString() }] };
          }),
        },
      }));
    });

    socket.on("reaction:update", (data: { messageId: string; conversationId: string; userId: string; emoji: string; added: boolean }) => {
      setState((s) => ({
        ...s,
        messages: {
          ...s.messages,
          [data.conversationId]: (s.messages[data.conversationId] ?? []).map((m) => {
            if (m.id !== data.messageId) return m;
            const reactions = data.added
              ? [...m.reactions, { messageId: data.messageId, userId: data.userId, emoji: data.emoji, user: { id: data.userId, firstName: "", lastName: "" } }]
              : m.reactions.filter((r) => !(r.userId === data.userId && r.emoji === data.emoji));
            return { ...m, reactions };
          }),
        },
      }));
    });

    socket.on("presence:update", (data: { userId: string; status: "ONLINE" | "OFFLINE" }) => {
      setState((s) => ({
        ...s,
        presence: { ...s.presence, [data.userId]: data.status },
        conversations: s.conversations.map((c) => ({
          ...c,
          members: c.members.map((m) =>
            m.userId === data.userId ? { ...m, isOnline: data.status === "ONLINE" } : m,
          ),
        })),
        users: s.users.map((u) => u.id === data.userId ? { ...u, isOnline: data.status === "ONLINE" } : u),
      }));
    });

    // Heartbeat every 30s
    const hb = setInterval(() => socket.emit("presence:heartbeat"), 30_000);

    return () => {
      clearInterval(hb);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [fetchConversations, fetchUsers, fetchNotifCount, loadHistory, isReading]);

  // ── Actions ────────────────────────────────────────────────────

  const openConversation = React.useCallback(async (userId: string) => {
    try {
      const r = await fetch(`${API}/messaging/conversations`, {
        method: "POST",
        headers: authHeader(),
        body: JSON.stringify({ userId }),
      });
      if (!r.ok) return;
      const conv: Conversation = await r.json();
      setState((s) => {
        const exists = s.conversations.some((c) => c.id === conv.id);
        return {
          ...s,
          conversations: exists ? s.conversations : [conv, ...s.conversations],
          activeConvId: conv.id,
          isWidgetOpen: true,
        };
      });
      await loadHistory(conv.id);
    } catch {}
  }, [loadHistory]);

  const setActiveConv = React.useCallback((convId: string | null) => {
    setState((s) => ({ ...s, activeConvId: convId }));
    if (convId) loadHistory(convId);
  }, [loadHistory]);

  const sendTyping = React.useCallback((convId: string, isTyping: boolean) => {
    socketRef.current?.emit(isTyping ? "typing:start" : "typing:stop", { conversationId: convId });
  }, []);

  const sendMessage = React.useCallback(async (convId: string, content: string, type = "TEXT", replyToId?: string) => {
    const isMsg = ["TEXT", "IMAGE", "VIDEO", "AUDIO", "DOCUMENT"].includes(type);
    if (!isMsg || !content.trim()) return;

    // Optimistic: show the message immediately before server confirms
    const tempId = `_opt_${Date.now()}`;
    const optimistic: ChatMessage = {
      id: tempId,
      conversationId: convId,
      senderId: myIdRef.current,
      sender: { id: myIdRef.current, firstName: "", lastName: "" },
      type,
      content,
      isEdited: false,
      isDeleted: false,
      deletedForAll: false,
      replyToId,
      attachments: [],
      reactions: [],
      readBy: [],
      createdAt: new Date().toISOString(),
    };
    setState((s) => ({
      ...s,
      messages: { ...s.messages, [convId]: [optimistic, ...(s.messages[convId] ?? [])] },
    }));

    if (socketRef.current?.connected) {
      // Server will echo back message:new which removes the optimistic entry
      socketRef.current.emit("message:send", { conversationId: convId, content, type, replyToId });
    } else {
      // REST fallback: replace optimistic entry with real message on response
      try {
        const r = await fetch(`${API}/messaging/conversations/${convId}/messages`, {
          method: "POST",
          headers: authHeader(),
          body: JSON.stringify({ content, type, replyToId }),
        });
        if (r.ok) {
          const msg: ChatMessage = await r.json();
          setState((s) => {
            const existing = (s.messages[convId] ?? []).filter((m) => m.id !== tempId);
            return {
              ...s,
              messages: { ...s.messages, [convId]: [msg, ...existing] },
              conversations: s.conversations.map((c) =>
                c.id === convId ? { ...c, messages: [msg], updatedAt: msg.createdAt } : c,
              ),
            };
          });
        } else {
          setState((s) => ({
            ...s,
            messages: { ...s.messages, [convId]: (s.messages[convId] ?? []).filter((m) => m.id !== tempId) },
          }));
        }
      } catch {
        setState((s) => ({
          ...s,
          messages: { ...s.messages, [convId]: (s.messages[convId] ?? []).filter((m) => m.id !== tempId) },
        }));
      }
    }
  }, []);

  const uploadFile = React.useCallback(async (convId: string, file: File, onProgress?: (pct: number) => void) => {
    const fd = new FormData();
    fd.append("file", file);
    const token = localStorage.getItem("token") || "";
    // XHR (not fetch) so the browser can report how much of the body has been sent.
    const { status, body } = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API}/messaging/conversations/${convId}/upload`);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText });
      xhr.onerror = () => reject(new Error("خطا در ارتباط با سرور"));
      xhr.onabort = () => reject(new Error("آپلود لغو شد"));
      xhr.send(fd);
    });
    if (status < 200 || status >= 300) {
      // Show the server's own Persian reason (e.g. the admin-set size limit).
      let detail = "";
      try { const j = JSON.parse(body); detail = typeof j?.message === "string" ? j.message : Array.isArray(j?.message) ? j.message.join("، ") : ""; } catch {}
      throw new Error(detail && /[\u0600-\u06FF]/.test(detail) ? detail : `آپلود فایل ناموفق بود (کد ${status})`);
    }
    if (onProgress) onProgress(100);
    const msg: ChatMessage = JSON.parse(body);
    // The gateway also broadcasts this same message over the socket (message:new),
    // which usually arrives around the same time — skip if it's already in state
    // (same dedup-by-id the message:new handler itself does) so it isn't rendered twice.
    setState((s) => {
      const existing = s.messages[convId] ?? [];
      if (existing.some((m) => m.id === msg.id)) return s;
      return {
        ...s,
        messages: { ...s.messages, [convId]: [msg, ...existing] },
        conversations: s.conversations.map((c) =>
          c.id === convId ? { ...c, messages: [msg], updatedAt: msg.createdAt } : c,
        ),
      };
    });
  }, []);

  const markRead = React.useCallback((convId: string) => {
    closeNotification(`chat-${convId}`).catch(() => undefined);
    if (socketRef.current?.connected) {
      socketRef.current.emit("message:read", { conversationId: convId });
    } else {
      // REST fallback so the DB is actually updated when socket is offline
      fetch(`${API}/messaging/conversations/${convId}/read`, {
        method: "POST",
        headers: authHeader(),
      }).catch(() => {});
    }
    setState((s) => ({
      ...s,
      conversations: s.conversations.map((c) =>
        c.id === convId ? { ...c, unreadCount: 0 } : c,
      ),
      unreadTotal: Math.max(0, s.unreadTotal - (s.conversations.find((c) => c.id === convId)?.unreadCount ?? 0)),
    }));
  }, []);

  const deleteMessage = React.useCallback((messageId: string, forAll = false) => {
    socketRef.current?.emit("message:delete", { messageId, forAll });
  }, []);

  const editMessage = React.useCallback((messageId: string, content: string) => {
    socketRef.current?.emit("message:edit", { messageId, content });
  }, []);

  const toggleReaction = React.useCallback((messageId: string, emoji: string) => {
    socketRef.current?.emit("reaction:toggle", { messageId, emoji });
  }, []);

  const loadMoreMessages = React.useCallback(async (convId: string) => {
    if (stateRef.current.loadingMore[convId] || !stateRef.current.hasMore[convId]) return;
    const msgs = stateRef.current.messages[convId] ?? [];
    const oldest = msgs[msgs.length - 1];
    if (!oldest) return;
    setState((s) => ({ ...s, loadingMore: { ...s.loadingMore, [convId]: true } }));
    await fetchOlder(convId, oldest.createdAt);
  }, [fetchOlder]);

  const reloadHistory = React.useCallback((convId: string) => loadHistory(convId, true), [loadHistory]);

  const createGroup = React.useCallback(async (name: string, userIds: string[]) => {
    const { id } = await api("groups", "POST", { name, userIds });
    await fetchConversations();
    setActiveConv(id);
  }, [fetchConversations, setActiveConv]);

  const renameGroup = React.useCallback(async (convId: string, name: string) => {
    await api(`groups/${convId}`, "PATCH", { name });
    await fetchConversations();
  }, [fetchConversations]);

  const addGroupMembers = React.useCallback(async (convId: string, userIds: string[]) => {
    await api(`groups/${convId}/members`, "POST", { userIds });
    await fetchConversations();
  }, [fetchConversations]);

  const removeGroupMember = React.useCallback(async (convId: string, userId: string) => {
    await api(`groups/${convId}/members/${userId}`, "DELETE");
    if (userId === myIdRef.current) setState((s) => ({ ...s, activeConvId: s.activeConvId === convId ? null : s.activeConvId }));
    await fetchConversations();
  }, [fetchConversations]);

  const setGroupRole = React.useCallback(async (convId: string, userId: string, role: "ADMIN" | "MEMBER") => {
    await api(`groups/${convId}/members/${userId}`, "PATCH", { role });
    await fetchConversations();
  }, [fetchConversations]);

  const forwardMessages = React.useCallback(async (messageIds: string[], convIds: string[], userIds: string[] = []) => {
    const created = await Promise.all(userIds.map((userId) => api("conversations", "POST", { userId })));
    await api("forward", "POST", { messageIds, conversationIds: [...convIds, ...created.map((c) => c.id)] });
    await fetchConversations();
  }, [fetchConversations]);

  const toggleWidget = React.useCallback(() => {
    // Request notification permission on first interaction with the widget
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
    setState((s) => ({ ...s, isWidgetOpen: !s.isWidgetOpen }));
  }, []);

  const openWidget = React.useCallback((convId?: string) => {
    setState((s) => ({
      ...s,
      isWidgetOpen: true,
      activeConvId: convId ?? s.activeConvId,
    }));
    if (convId) loadHistory(convId);
  }, [loadHistory]);

  const closeWidget = React.useCallback(() => {
    setState((s) => ({ ...s, isWidgetOpen: false }));
  }, []);

  const refreshConversations = fetchConversations;
  const refreshUsers = fetchUsers;

  const value: MessagingContextValue = {
    ...state,
    refreshNotifCount: fetchNotifCount,
    openConversation,
    setActiveConv,
    sendMessage,
    sendTyping,
    uploadFile,
    markRead,
    deleteMessage,
    editMessage,
    toggleReaction,
    loadMoreMessages,
    reloadHistory,
    createGroup,
    renameGroup,
    addGroupMembers,
    removeGroupMember,
    setGroupRole,
    forwardMessages,
    toggleWidget,
    openWidget,
    closeWidget,
    refreshConversations,
    refreshUsers,
  };

  return <MessagingContext.Provider value={value}>{children}</MessagingContext.Provider>;
}
