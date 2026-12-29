"use client";
import { hoverTime, enablePush, PUSH_FAILED_HINT, pushSupported } from "../../../lib/push";
import React from "react";
import Link from "next/link";
import {
  Search, Send, Paperclip, ArrowRight, Check, CheckCheck,
  Trash2, Pencil, X, Users, MessageSquare, UsersRound, Info, Copy, Forward, Reply,
  Smile, Download, Shield, Play, Music, ExternalLink,
  AlertCircle, RefreshCw, BellRing,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useMessaging, type Conversation, type ChatMessage } from "../../../lib/messaging";
import { useToast } from "../../components/ui/Toast";
import MediaViewer from "../../components/messaging/MediaViewer";
import HistoryStatus from "../../components/messaging/HistoryStatus";
import { ChatAvatar, CreateGroupDialog, ForwardDialog, GroupInfoDialog } from "../../components/messaging/GroupDialogs";
import { convTitle, forwardedFrom, isGroup, lastLine, matchesConversation, otherMember, personName as fullName, toFa } from "../../../lib/conversation";
import { isPhone, useBackToClose, useImmersive, useQuickAction } from "../../../lib/phone-ui";

// ── Error Boundary ────────────────────────────────────────────────────────
class MsgErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: any) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(e: Error) { return { error: e.message }; }
  componentDidCatch(e: Error) { console.error("[Messaging render error]", e); }
  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center justify-center gap-4 p-8 text-center h-full">
          <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/30 flex items-center justify-center">
            <AlertCircle className="w-5 h-5 text-red-500" />
          </div>
          <div>
            <p className="font-semibold text-theme-primary mb-1">خطا در نمایش گفتگو</p>
            <p className="text-xs text-theme-muted mb-4">مشکلی در بارگذاری این قسمت پیش آمد.</p>
            <button
              onClick={() => this.setState({ error: null })}
              className="flex items-center gap-2 px-4 py-2 bg-brand-600 text-white text-sm rounded-xl hover:bg-brand-700 mx-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تلاش مجدد
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const EMOJI_LIST = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🎉", "🔥"];

function timeStr(iso: string) {
  return new Date(iso).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
}

function dateLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "امروز";
  if (d.toDateString() === yesterday.toDateString()) return "دیروز";
  return d.toLocaleDateString("fa-IR");
}

function relTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "همین الان";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} دقیقه پیش`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} ساعت پیش`;
  return new Date(iso).toLocaleDateString("fa-IR");
}

// ── Date separator ────────────────────────────────────────────────

function DateSep({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 my-3">
      <div className="flex-1 border-t border-theme" />
      <span className="text-xs text-theme-muted px-2">{label}</span>
      <div className="flex-1 border-t border-theme" />
    </div>
  );
}

// ── Message Bubble ────────────────────────────────────────────────

function MessageBubble({
  msg,
  isMe,
  showSender,
  onReply,
  onDelete,
  onEdit,
  onReact,
  onForward,
  onView,
}: {
  msg: ChatMessage;
  isMe: boolean;
  showSender: boolean;
  onReply: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onReact: (emoji: string) => void;
  onForward: () => void;
  onView: (url: string, type: "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT", name: string) => void;
}) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [showEmoji, setShowEmoji] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setMenuOpen(false); setShowEmoji(false); } };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const reactionMap = (msg.reactions ?? []).reduce(
    (acc, r) => ({ ...acc, [r.emoji]: (acc[r.emoji] ?? 0) + 1 }),
    {} as Record<string, number>,
  );

  return (
    <div ref={ref} className={`flex ${isMe ? "flex-row" : "flex-row-reverse"} items-end gap-2 group`}>
      {!isMe && (
        <div className="w-7 h-7 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 flex items-center justify-center font-bold text-white text-xs shrink-0 mb-1">
          {fullName(msg.sender)[0]}
        </div>
      )}

      <div className="max-w-[80%] md:max-w-[65%] relative">
        {showSender && <div className="mb-0.5 px-1 text-[11px] font-medium text-brand-700 dark:text-brand-300">{fullName(msg.sender)}</div>}
        {/* Reply quote */}
        {msg.replyTo && !msg.replyTo.isDeleted && (
          <div className="text-xs px-3 py-1.5 rounded-t-xl bg-theme-hover border-r-2 border-brand-500 mb-0.5 text-theme-muted">
            <span className="font-medium text-theme-primary">{fullName(msg.replyTo.sender)}: </span>
            {msg.replyTo.content?.slice(0, 60)}
          </div>
        )}

        <div
          onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) setMenuOpen((v) => !v); }}
          className={`relative px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
            isMe
              ? "bg-gradient-to-br from-brand-600 to-brand-800 text-white rounded-br-md"
              : "bg-theme-card border border-theme text-theme-primary rounded-bl-md"
          } ${msg.isDeleted ? "opacity-50" : ""}`}
        >
          {!msg.isDeleted && forwardedFrom(msg) && (
            <div className={`flex items-center gap-1 mb-1 text-[11px] ${isMe ? "text-brand-100" : "text-theme-muted"}`}><Forward className="w-3 h-3 -scale-x-100" /> فوروارد از {forwardedFrom(msg)}</div>
          )}
          {msg.isDeleted ? (
            <span className="italic text-sm opacity-70">پیام حذف شد</span>
          ) : (msg.attachments ?? []).length > 0 ? (
            <div className="space-y-1">
              {(msg.attachments ?? []).map((att) => (
                <div key={att.id}>
                  {att.type === "IMAGE" ? (
                    <button
                      onClick={() => onView(att.url, "IMAGE", att.name)}
                      className="block w-full text-left"
                    >
                      <img
                        src={att.url}
                        alt={att.name}
                        className="max-w-full max-h-48 rounded-xl object-cover cursor-zoom-in hover:opacity-90 transition-opacity"
                      />
                    </button>
                  ) : att.type === "VIDEO" ? (
                    <button
                      onClick={() => onView(att.url, "VIDEO", att.name)}
                      className="relative block w-full group cursor-pointer"
                    >
                      <video src={att.url} className="max-w-full max-h-48 rounded-xl pointer-events-none" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 rounded-xl group-hover:bg-black/40 transition-colors">
                        <Play className="w-10 h-10 text-white drop-shadow" />
                      </div>
                    </button>
                  ) : att.type === "AUDIO" ? (
                    <button
                      onClick={() => onView(att.url, "AUDIO", att.name)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl w-full ${isMe ? "bg-white/10 hover:bg-white/20" : "bg-theme-hover hover:bg-theme-card"} transition-colors`}
                    >
                      <Music className="w-4 h-4 shrink-0 opacity-60" />
                      <span className="text-xs truncate flex-1">{att.name}</span>
                    </button>
                  ) : (
                    <div className={`flex items-center gap-2 px-3 py-2 rounded-xl ${isMe ? "bg-white/10" : "bg-theme-hover"}`}>
                      <Paperclip className="w-4 h-4 shrink-0 opacity-60" />
                      <span className="text-xs truncate flex-1">{att.name}</span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={() => onView(att.url, "DOCUMENT", att.name)}
                          className={`p-1 rounded opacity-60 hover:opacity-100 transition-opacity ${isMe ? "hover:bg-white/10" : "hover:bg-theme-card"}`}
                          title="مشاهده"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <a
                          href={att.url}
                          download={att.name}
                          onClick={(e) => e.stopPropagation()}
                          className={`p-1 rounded opacity-60 hover:opacity-100 transition-opacity ${isMe ? "hover:bg-white/10" : "hover:bg-theme-card"}`}
                          title="دانلود"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {msg.content && <p className="text-sm mt-1">{msg.content}</p>}
            </div>
          ) : (
            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
          )}

          {/* Meta: time + edited + read */}
          <div className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${isMe ? "text-brand-200" : "text-theme-muted"}`}>
            {msg.isEdited && <span>ویرایش‌شده ·</span>}
            <span title={hoverTime(msg.createdAt)}>{timeStr(msg.createdAt)}</span>
            {isMe && ((msg.readBy ?? []).length > 0 ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />)}
          </div>
        </div>

        {/* Reactions */}
        {Object.keys(reactionMap).length > 0 && (
          <div className={`flex flex-wrap gap-1 mt-1 ${isMe ? "justify-start" : "justify-end"}`}>
            {Object.entries(reactionMap).map(([emoji, count]) => (
              <button
                key={emoji}
                onClick={() => onReact(emoji)}
                className="text-xs bg-theme-hover hover:bg-theme-card border border-theme rounded-full px-2 py-0.5 transition-colors"
              >
                {emoji} {count}
              </button>
            ))}
          </div>
        )}

        {/* Emoji picker (hover) */}
        <AnimatePresence>
          {showEmoji && (
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className={`absolute ${isMe ? "right-0" : "left-0"} -top-10 flex gap-1 bg-theme-card border border-theme rounded-full px-2 py-1 shadow-lg z-10`}
            >
              {EMOJI_LIST.map((e) => (
                <button key={e} onClick={() => { onReact(e); setShowEmoji(false); }} className="text-base hover:scale-125 transition-transform">
                  {e}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Actions: beside the message on hover, or under it after a tap (phones have no hover) */}
        {!msg.isDeleted && !msg.id.startsWith("_opt_") && (
          <div className={menuOpen
            ? "flex w-fit items-center gap-1 mt-1 px-1 rounded-xl border border-theme bg-theme-primary shadow-theme"
            : `absolute top-0 ${isMe ? "left-0 -translate-x-full pr-2" : "right-0 translate-x-full pl-2"} hidden md:group-hover:flex items-center gap-1`}>
            {([
              ["واکنش", Smile, () => setShowEmoji((v) => !v)],
              ["پاسخ", Reply, onReply],
              ["فوروارد", Forward, onForward],
              ...(msg.content ? [["کپی متن", Copy, () => navigator.clipboard?.writeText(msg.content ?? "")]] : []),
              ...(isMe && msg.type === "TEXT" && !forwardedFrom(msg) ? [["ویرایش", Pencil, onEdit]] : []),
              ...(isMe ? [["حذف", Trash2, onDelete]] : []),
            ] as [string, React.ElementType, () => void][]).map(([label, Icon, act]) => (
              <button key={label} onClick={() => { act(); if (label !== "واکنش") setMenuOpen(false); }} title={label} aria-label={label}
                className={`rounded-lg transition-colors ${menuOpen ? "p-2" : "p-1"} ${label === "حذف" ? "text-red-500 hover:bg-red-500/10" : "text-theme-muted hover:bg-theme-hover hover:text-theme-primary"}`}>
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────

export default function MessagingPage() {
  const ctx = useMessaging();
  const toast = useToast();
  // Browser notification permission for this device; "unsupported" hides the button entirely.
  const [pushPerm, setPushPerm] = React.useState<"unsupported" | NotificationPermission>("unsupported");
  React.useEffect(() => { setPushPerm(pushSupported() ? Notification.permission : "unsupported"); }, []);
  const askPush = async () => {
    const r = await enablePush();
    setPushPerm(pushSupported() ? Notification.permission : "unsupported");
    if (r === "granted") toast.success("اعلان‌های مرورگر فعال شد");
    else if (r === "failed") toast.error(PUSH_FAILED_HINT);
    else if (r === "denied") toast.error("اجازه داده نشد؛ از آیکن قفل کنار آدرس مرورگر فعالش کنید");
  };
  const [myId, setMyId] = React.useState<string | null>(null);
  const [myRole, setMyRole] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [userSearch, setUserSearch] = React.useState("");
  const [tab, setTab] = React.useState<"chats" | "users">("chats");
  const [input, setInput] = React.useState("");
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editInput, setEditInput] = React.useState("");
  const [replyTo, setReplyTo] = React.useState<ChatMessage | null>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [uploadProgress, setUploadProgress] = React.useState<number | null>(null);
  const [mediaView, setMediaView] = React.useState<{ url: string; type: "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT"; name: string } | null>(null);
  const [forwardMsg, setForwardMsg] = React.useState<ChatMessage | null>(null);
  const [newGroup, setNewGroup] = React.useState(false);
  const [groupInfo, setGroupInfo] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  React.useEffect(() => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const payload = JSON.parse(atob(token.split(".")[1]));
      setMyId(payload.sub);
      setMyRole(payload.role);
    } catch {}
  }, []);

  const { conversations, activeConvId, messages, typing, presence, isConnected, users, loadingMore, hasMore, refreshConversations, refreshUsers } = ctx;

  async function handleRefresh() {
    setRefreshing(true);
    try { await Promise.all([refreshConversations(), refreshUsers()]); } finally {
      setTimeout(() => setRefreshing(false), 600);
    }
  }

  const activeConv = conversations.find((c) => c.id === activeConvId) ?? null;
  const activeMessages = activeConvId ? (messages[activeConvId] ?? []) : [];
  const activeTyping = activeConvId ? (typing[activeConvId] ?? []).filter((id) => id !== myId) : [];

  // Phone: an open conversation takes the whole screen, and "back" returns to the list
  useImmersive(!!activeConv);
  const closeConv = useBackToClose(!!activeConv, () => ctx.setActiveConv(null));
  // Leaving the page forgets the open conversation, so the "پیام" tab always starts at the list on phones
  const { setActiveConv } = ctx;
  React.useEffect(() => () => { if (isPhone()) setActiveConv(null); }, [setActiveConv]);
  useQuickAction("message", () => { ctx.setActiveConv(null); setTab("users"); });

  // Open conversation + fetch messages
  const openConv = React.useCallback(async (convId: string) => {
    ctx.setActiveConv(convId);
    ctx.markRead(convId);
  }, [ctx]);

  // The list is newest-first in state: index 0 is the newest message, the last one the oldest.
  const newestId = activeMessages[0]?.id;
  const oldestId = activeMessages[activeMessages.length - 1]?.id;
  // Height of the list before older messages were requested, to keep the view in place afterwards.
  const heightBeforeOlderRef = React.useRef<number | null>(null);

  // Scroll to bottom only when a new message arrives at the bottom, not when older ones are prepended.
  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [newestId]);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && heightBeforeOlderRef.current !== null) {
      el.scrollTop = el.scrollHeight - heightBeforeOlderRef.current;
      heightBeforeOlderRef.current = null;
    }
  }, [oldestId]);

  // Infinite scroll: near the top (touch devices rarely land on exactly 0)
  const handleScroll = React.useCallback(() => {
    if (!scrollRef.current || !activeConvId) return;
    if (scrollRef.current.scrollTop <= 40 && hasMore[activeConvId] && !loadingMore[activeConvId]) {
      heightBeforeOlderRef.current = scrollRef.current.scrollHeight;
      ctx.loadMoreMessages(activeConvId);
    }
  }, [activeConvId, hasMore, loadingMore, ctx]);

  function send() {
    if (!activeConvId) return;
    const content = input.trim();
    if (!content) return;
    ctx.sendMessage(activeConvId, content, "TEXT", replyTo?.id);
    setInput("");
    setReplyTo(null);
  }

  function saveEdit() {
    if (!editingId || !editInput.trim()) return;
    ctx.editMessage(editingId, editInput.trim());
    setEditingId(null);
    setEditInput("");
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    if (!activeConvId) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadProgress(0);
    try {
      await ctx.uploadFile(activeConvId, file, (pct) => setUploadProgress(pct));
    } catch (err: any) {
      toast.error(err?.message || "آپلود فایل ناموفق بود");
    } finally {
      setUploadProgress(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  // Group messages by date
  const sorted = [...activeMessages].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const grouped: Array<{ date: string; msgs: ChatMessage[] }> = [];
  sorted.forEach((msg) => {
    const d = dateLabel(msg.createdAt);
    const last = grouped[grouped.length - 1];
    if (!last || last.date !== d) grouped.push({ date: d, msgs: [msg] });
    else last.msgs.push(msg);
  });

  const filteredConvs = conversations.filter((c) => matchesConversation(c, myId, search));

  const filteredUsers = users
    .filter((u) =>
      !userSearch ||
      fullName(u).includes(userSearch) ||
      (u.department?.name ?? "").includes(userSearch),
    )
    .slice()
    .sort((a, b) => (b.isOnline ? 1 : 0) - (a.isOnline ? 1 : 0));

  return (
    <>
    <div className="m-fill flex md:h-[calc(100vh-var(--header-h,64px)-2rem)] overflow-hidden rounded-2xl border border-theme shadow-sm" dir="rtl">
      {/* ── Left panel: conversations + users (full width on phones until one is opened) ── */}
      <div className={`${activeConv ? "hidden md:flex" : "flex"} w-full md:w-72 lg:w-80 flex-col border-l border-theme bg-theme-card shrink-0`}>
        {/* Header */}
        <div className="px-4 py-3 border-b border-theme flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-theme-primary text-sm max-md:hidden">پیام‌رسانی</h2>
            <span className="md:hidden text-xs text-theme-muted">{isConnected ? "متصل" : "در حال اتصال…"}</span>
            <span
              title={isConnected ? "متصل" : "قطع — در حال اتصال مجدد..."}
              className={`w-2 h-2 rounded-full flex-shrink-0 ${isConnected ? "bg-green-400" : "bg-red-400 animate-pulse"}`}
            />
          </div>
          <div className="flex items-center gap-1">
            {pushPerm !== "unsupported" && pushPerm !== "granted" && (
              <button
                onClick={askPush}
                title={pushPerm === "denied" ? "اعلان‌ها در مرورگر بسته است؛ از آیکن قفل آدرس‌بار فعالش کنید" : "دریافت اعلان پیام‌ها روی این دستگاه"}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold ${pushPerm === "denied" ? "bg-theme-hover text-theme-secondary" : "btn-theme-primary"}`}
              >
                <BellRing className="w-3.5 h-3.5" />
                فعال‌سازی اعلان
              </button>
            )}
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              title="بارگذاری مجدد گفتگوها"
              className="p-1.5 rounded-lg hover:bg-theme-hover text-theme-muted hover:text-theme-primary transition-colors disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            {myRole === "ADMIN" && (
              <Link href="/dashboard/messaging/admin" className="p-1.5 rounded-lg hover:bg-theme-hover text-theme-muted hover:text-theme-primary transition-colors" title="تنظیمات مدیر">
                <Shield className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-theme">
          {(["chats", "users"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2.5 text-xs font-medium transition-colors ${
                tab === t ? "text-brand-600 border-b-2 border-brand-600" : "text-theme-muted hover:text-theme-secondary"
              }`}
            >
              {t === "chats" ? (
                <span className="flex items-center justify-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" />گفتگوها</span>
              ) : (
                <span className="flex items-center justify-center gap-1.5"><Users className="w-3.5 h-3.5" />کاربران</span>
              )}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-theme">
          <div className="flex flex-1 min-w-0 items-center gap-2 bg-theme-hover rounded-xl px-3 py-2">
            <Search className="w-3.5 h-3.5 text-theme-muted shrink-0" />
            <input
              value={tab === "chats" ? search : userSearch}
              onChange={(e) => tab === "chats" ? setSearch(e.target.value) : setUserSearch(e.target.value)}
              placeholder="جستجو..."
              className="flex-1 min-w-0 bg-transparent text-theme-primary text-xs outline-none placeholder-theme-muted"
            />
          </div>
          <button onClick={() => setNewGroup(true)} className="flex items-center gap-1.5 shrink-0 whitespace-nowrap rounded-xl bg-brand-600 hover:bg-brand-700 px-3 py-2 text-white text-xs font-medium transition-colors">
            <UsersRound className="w-3.5 h-3.5" /> گروه جدید
          </button>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto py-1">
          {tab === "chats" && (
            <>
              {filteredConvs.length === 0 && (
                <div className="text-center text-theme-muted text-xs py-10">
                  {search ? "گفتگویی یافت نشد" : "هنوز گفتگویی ندارید"}
                </div>
              )}
              {filteredConvs.map((conv) => {
                const group = isGroup(conv);
                const last = conv.messages?.[0];
                const isActive = activeConvId === conv.id;
                return (
                  <button
                    key={conv.id}
                    onClick={() => openConv(conv.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 transition-colors text-right ${
                      isActive ? "bg-brand-50 dark:bg-brand-950/30" : "hover:bg-theme-hover"
                    }`}
                  >
                    <ChatAvatar name={convTitle(conv, myId)} online={otherMember(conv, myId)?.isOnline} group={group} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-medium text-theme-primary text-xs truncate">
                          {convTitle(conv, myId)}
                        </span>
                        {last && <span className="text-theme-muted text-[10px] shrink-0">{relTime(last.createdAt)}</span>}
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-0.5">
                        <span className="text-theme-muted text-[11px] truncate">
                          {lastLine(conv, myId)}
                        </span>
                        {conv.unreadCount > 0 && (
                          <span className="bg-brand-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center shrink-0">
                            {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </>
          )}

          {tab === "users" && (
            <>
              {filteredUsers.length === 0 && (
                <div className="text-center text-theme-muted text-xs py-10">
                  {userSearch ? "کاربری یافت نشد" : "در حال بارگذاری..."}
                </div>
              )}
              {filteredUsers.map((u) => (
                <button
                  key={u.id}
                  onClick={() => { ctx.openConversation(u.id); setTab("chats"); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-theme-hover transition-colors text-right"
                >
                  <ChatAvatar name={fullName(u)} online={u.isOnline} />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-theme-primary text-xs truncate">{fullName(u)}</div>
                    <div className="text-theme-muted text-[11px] truncate">
                      {u.department?.name ?? u.role ?? ""}
                    </div>
                  </div>
                  {u.isOnline && <span className="text-[10px] text-green-500 shrink-0">آنلاین</span>}
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {/* ── Right panel: active conversation ─────────────────────── */}
      <div className={`${activeConv ? "flex" : "hidden md:flex"} flex-1 flex-col bg-theme-base min-w-0`}>
      <MsgErrorBoundary>
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center text-theme-muted gap-4">
            <MessageSquare className="w-16 h-16 opacity-20" />
            <div className="text-center">
              <p className="font-medium text-theme-secondary">یک گفتگو انتخاب کنید</p>
              <p className="text-sm mt-1 opacity-70">یا با کاربری جدید گفتگو شروع کنید</p>
            </div>
          </div>
        ) : (
          <>
            {/* Chat header */}
            <div className="px-4 py-3 border-b border-theme bg-theme-card flex items-center gap-3">
              <button onClick={closeConv} aria-label="بازگشت به لیست گفتگوها"
                className="md:hidden -mr-1 p-1.5 rounded-lg text-theme-muted hover:bg-theme-hover shrink-0">
                <ArrowRight className="w-5 h-5" />
              </button>
              {(() => {
                const group = isGroup(activeConv);
                const title = convTitle(activeConv, myId);
                const other = otherMember(activeConv, myId);
                const writer = group && activeTyping.length ? activeConv.members.find((m) => m.userId === activeTyping[0])?.user?.firstName : "";
                const head = (
                  <>
                    <ChatAvatar name={title} online={other?.isOnline} group={group} />
                    <span className="flex-1 min-w-0 text-right">
                      <span className="block font-semibold text-theme-primary text-sm truncate">{title}</span>
                      <span className="block text-xs text-theme-muted">
                        {activeTyping.length > 0 ? `${writer ? writer + " " : ""}در حال تایپ...` : group ? `${toFa(activeConv.members.length)} عضو` : other?.isOnline ? "آنلاین" : "آفلاین"}
                      </span>
                    </span>
                  </>
                );
                return group ? (
                  <button onClick={() => setGroupInfo(true)} title="اطلاعات گروه" className="flex flex-1 min-w-0 items-center gap-3 rounded-xl hover:bg-theme-hover -my-1 px-2 py-1">
                    {head}<Info className="w-4 h-4 text-theme-muted shrink-0" />
                  </button>
                ) : head;
              })()}
            </div>

            {/* Messages */}
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto px-4 py-4 space-y-2"
            >
              <HistoryStatus convId={activeConv.id} />
              {loadingMore[activeConvId!] && (
                <div className="flex justify-center py-2">
                  <div className="w-5 h-5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                </div>
              )}

              {grouped.map(({ date, msgs }) => (
                <React.Fragment key={date}>
                  <DateSep label={date} />
                  {msgs.map((msg) => {
                    const isMe = msg.senderId === myId;
                    if (msg.type === "SYSTEM") return (
                      <p key={msg.id} className="mx-auto w-fit max-w-[85%] rounded-full bg-theme-hover px-3 py-1 text-center text-[11px] text-theme-muted" title={hoverTime(msg.createdAt)}>{msg.content}</p>
                    );
                    return (
                      <MessageBubble
                        key={msg.id}
                        msg={msg}
                        isMe={isMe}
                        showSender={isGroup(activeConv) && !isMe}
                        onReply={() => setReplyTo(msg)}
                        onDelete={() => ctx.deleteMessage(msg.id, true)}
                        onEdit={() => { setEditingId(msg.id); setEditInput(msg.content ?? ""); }}
                        onReact={(emoji) => ctx.toggleReaction(msg.id, emoji)}
                        onForward={() => { setForwardMsg(msg); }}
                        onView={(url, type, name) => setMediaView({ url, type, name })}
                      />
                    );
                  })}
                </React.Fragment>
              ))}

              {/* Typing indicator — always the other person, so it must mirror
                  MessageBubble's !isMe layout (flex-row-reverse), not the default. */}
              {activeTyping.length > 0 && (
                <div className="flex flex-row-reverse items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 flex items-center justify-center font-bold text-white text-xs shrink-0">
                    {activeConv.members.find((m) => m.userId === activeTyping[0])?.user?.firstName?.[0] ?? "؟"}
                  </div>
                  <div className="bg-theme-card border border-theme rounded-2xl rounded-bl-md px-4 py-2.5 flex gap-1 items-center">
                    {[0, 150, 300].map((d) => (
                      <span key={d} className="w-2 h-2 bg-theme-muted rounded-full animate-bounce" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Reply bar */}
            <AnimatePresence>
              {replyTo && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                >
                  <div className="mx-4 mb-2 px-4 py-2 bg-theme-hover rounded-xl flex items-center justify-between gap-3">
                    <div className="text-xs text-theme-muted truncate">
                      <span className="font-semibold text-theme-primary">{fullName(replyTo.sender)}: </span>
                      {replyTo.content?.slice(0, 60)}
                    </div>
                    <button onClick={() => setReplyTo(null)} className="text-theme-muted hover:text-theme-primary shrink-0">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Edit bar */}
            <AnimatePresence>
              {editingId && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                >
                  <div className="mx-4 mb-2 flex items-center gap-2">
                    <input
                      value={editInput}
                      onChange={(e) => setEditInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") { setEditingId(null); setEditInput(""); } }}
                      className="flex-1 input-theme text-sm"
                      placeholder="ویرایش پیام..."
                      autoFocus
                      dir="auto"
                    />
                    <button onClick={saveEdit} className="px-3 py-1.5 bg-brand-600 text-white text-xs rounded-lg hover:bg-brand-700">ذخیره</button>
                    <button onClick={() => { setEditingId(null); setEditInput(""); }} className="px-3 py-1.5 bg-theme-hover text-theme-secondary text-xs rounded-lg hover:bg-theme-card">لغو</button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Input */}
            <div className="px-4 pb-4 pt-2 flex items-center gap-2">
              <button
                onClick={() => fileRef.current?.click()}
                className="p-2.5 rounded-xl hover:bg-theme-hover text-theme-muted hover:text-theme-secondary transition-colors shrink-0"
                title="آپلود فایل"
              >
                {uploadProgress !== null ? (
                  <span className="text-[10px] font-bold text-brand-500 tabular-nums w-8 text-center" dir="ltr">
                    {uploadProgress}%
                  </span>
                ) : (
                  <Paperclip className="w-4 h-4" />
                )}
              </button>
              {uploadProgress !== null && (
                <div className="flex-1 min-w-[60px] max-w-[160px] h-1.5 rounded-full bg-theme-hover overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadProgress} aria-label="پیشرفت آپلود">
                  <div className="h-full bg-brand-500 transition-[width] duration-150" style={{ width: `${uploadProgress}%` }} />
                </div>
              )}
              <input ref={fileRef} type="file" className="hidden" onChange={handleFile} />
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                placeholder="پیام خود را بنویسید..."
                className="flex-1 input-theme text-sm"
                dir="auto"
              />
              <button
                onClick={send}
                disabled={!input.trim()}
                className="p-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </MsgErrorBoundary>
      </div>
    </div>

      {/* Media Viewer overlay */}
      <AnimatePresence>
        {mediaView && (
          <MediaViewer
            url={mediaView.url}
            type={mediaView.type}
            name={mediaView.name}
            onClose={() => setMediaView(null)}
          />
        )}
      </AnimatePresence>

      <ForwardDialog message={forwardMsg} myId={myId ?? ""} onClose={() => setForwardMsg(null)} />
      <CreateGroupDialog open={newGroup} onClose={() => { setNewGroup(false); setTab("chats"); }} />
      <GroupInfoDialog conv={groupInfo && activeConv && isGroup(activeConv) ? activeConv : null} myId={myId ?? ""} onClose={() => setGroupInfo(false)} />
    </>
  );
}
