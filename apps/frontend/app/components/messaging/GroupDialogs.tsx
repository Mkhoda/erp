"use client";
import React from "react";
import { Check, Crown, LogOut, Pencil, Search, ShieldCheck, UserMinus, UserPlus, Users } from "lucide-react";
import Modal from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { useMessaging, type ChatMessage, type Conversation } from "../../../lib/messaging";
import { convTitle, isGroup, matchesConversation, personName, toFa } from "../../../lib/conversation";

export function ChatAvatar({ name, online, group, className = "w-10 h-10" }: { name: string; online?: boolean; group?: boolean; className?: string }) {
  return (
    <div className={`relative shrink-0 ${className}`}>
      <div className={`w-full h-full rounded-full flex items-center justify-center font-bold text-white text-sm bg-gradient-to-br ${group ? "from-brand-800 to-brand-950" : "from-brand-500 to-brand-700"}`}>
        {group ? <Users className="w-1/2 h-1/2" /> : name[0] ?? "؟"}
      </div>
      {online !== undefined && !group && (
        <span className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 ${online ? "bg-green-400" : "bg-slate-400"}`} />
      )}
    </div>
  );
}

const Tick = ({ on }: { on: boolean }) => (
  <span className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${on ? "bg-brand-600 border-brand-600" : "border-theme-strong"}`}>
    {on && <Check className="w-2.5 h-2.5 text-white" />}
  </span>
);

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="flex items-center gap-2 bg-theme-hover rounded-xl px-3 py-2">
      <Search className="w-3.5 h-3.5 text-theme-muted shrink-0" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="flex-1 min-w-0 bg-transparent text-theme-primary text-sm outline-none" />
    </div>
  );
}

const toggled = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

function PeoplePicker({ picked, onToggle, exclude }: { picked: Set<string>; onToggle: (id: string) => void; exclude?: Set<string> }) {
  const { users } = useMessaging();
  const [term, setTerm] = React.useState("");
  const rows = users.filter((u) => !exclude?.has(u.id) && (!term.trim() || personName(u).includes(term.trim()) || (u.department?.name ?? "").includes(term.trim())));
  return (
    <div className="space-y-2">
      <SearchBox value={term} onChange={setTerm} placeholder="جستجوی نام یا واحد" />
      <div className="max-h-64 overflow-y-auto -mx-2">
        {rows.length === 0 && <p className="text-center text-theme-muted text-xs py-6">کاربری یافت نشد</p>}
        {rows.map((u) => (
          <button key={u.id} type="button" role="checkbox" aria-checked={picked.has(u.id)} onClick={() => onToggle(u.id)}
            className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-theme-hover text-right">
            <Tick on={picked.has(u.id)} />
            <ChatAvatar name={personName(u)} className="w-8 h-8" />
            <span className="min-w-0">
              <span className="block text-sm text-theme-primary truncate">{personName(u)}</span>
              {u.department?.name && <span className="block text-[11px] text-theme-muted truncate">{u.department.name}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function CreateGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ctx = useMessaging();
  const toast = useToast();
  const [name, setName] = React.useState("");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) { setName(""); setPicked(new Set()); } }, [open]);
  const valid = name.trim().length >= 2 && picked.size > 0;

  const create = async () => {
    setBusy(true);
    try { await ctx.createGroup(name.trim(), [...picked]); onClose(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="گروه جدید" subtitle={picked.size ? `${toFa(picked.size)} عضو انتخاب شده` : "نام گروه و اعضا را انتخاب کنید"}
      footer={<>
        <button onClick={onClose} className="btn-theme-secondary">انصراف</button>
        <button onClick={create} disabled={!valid || busy} className="btn-theme-primary disabled:opacity-50">{busy ? "در حال ساخت…" : "ساخت گروه"}</button>
      </>}>
      <div className="space-y-4">
        <label className="block">
          <span className="block mb-1.5 text-sm font-medium text-theme-primary">نام گروه</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus className="input-theme" placeholder="مثلاً: واحد مالی" />
        </label>
        <PeoplePicker picked={picked} onToggle={(id) => setPicked((s) => toggled(s, id))} />
      </div>
    </Modal>
  );
}

export function GroupInfoDialog({ conv, myId, onClose }: { conv: Conversation | null; myId: string; onClose: () => void }) {
  const ctx = useMessaging();
  const toast = useToast();
  const [mode, setMode] = React.useState<"members" | "add" | "leave">("members");
  const [name, setName] = React.useState<string | null>(null); // non-null while renaming
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const convId = conv?.id;
  React.useEffect(() => { setMode("members"); setName(null); setPicked(new Set()); setRemoving(null); }, [convId]);

  if (!conv) return null;
  const role = conv.members.find((m) => m.userId === myId)?.role ?? "MEMBER";
  const canManage = role === "OWNER" || role === "ADMIN";
  const rank = { OWNER: 0, ADMIN: 1 } as Record<string, number>;
  const members = [...conv.members].sort((a, b) => (rank[a.role ?? ""] ?? 2) - (rank[b.role ?? ""] ?? 2) || personName(a.user).localeCompare(personName(b.user), "fa"));

  const run = async (fn: () => Promise<void>, done?: () => void) => {
    setBusy(true);
    try { await fn(); done?.(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const footer = mode === "add" ? (
    <>
      <button onClick={() => setMode("members")} className="btn-theme-secondary">بازگشت</button>
      <button disabled={!picked.size || busy} className="btn-theme-primary disabled:opacity-50"
        onClick={() => run(() => ctx.addGroupMembers(conv.id, [...picked]), () => { setPicked(new Set()); setMode("members"); })}>
        افزودن{picked.size ? ` ${toFa(picked.size)} نفر` : ""}
      </button>
    </>
  ) : mode === "leave" ? (
    <>
      <button onClick={() => setMode("members")} className="btn-theme-secondary">انصراف</button>
      <button disabled={busy} onClick={() => run(() => ctx.removeGroupMember(conv.id, myId), onClose)} className="btn-theme-danger disabled:opacity-50">ترک گروه</button>
    </>
  ) : (
    <>
      <button onClick={() => setMode("leave")} className="ml-auto flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400 hover:underline"><LogOut className="w-4 h-4" /> ترک گروه</button>
      {canManage && <button onClick={() => setMode("add")} className="btn-theme-primary"><UserPlus className="w-4 h-4" /> افزودن عضو</button>}
    </>
  );

  return (
    <Modal open onClose={onClose} title={mode === "add" ? "افزودن عضو" : "اطلاعات گروه"} subtitle={`${toFa(conv.members.length)} عضو`} footer={footer}>
      {mode === "add" ? (
        <PeoplePicker picked={picked} onToggle={(id) => setPicked((s) => toggled(s, id))} exclude={new Set(conv.members.map((m) => m.userId))} />
      ) : mode === "leave" ? (
        <p className="text-sm text-theme-secondary leading-7">
          از گروه «{convTitle(conv, myId)}» خارج می‌شوید و دیگر پیام‌های آن را نمی‌بینید.
          {role === "OWNER" && conv.members.length > 1 && " مالکیت گروه به مدیر یا قدیمی‌ترین عضو می‌رسد."}
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <ChatAvatar name="" group className="w-12 h-12" />
            {name === null ? (
              <>
                <span className="font-bold text-theme-primary truncate">{convTitle(conv, myId)}</span>
                {canManage && <button onClick={() => setName(conv.name ?? "")} aria-label="تغییر نام گروه" title="تغییر نام گروه" className="p-1.5 rounded-lg text-theme-muted hover:bg-theme-hover"><Pencil className="w-4 h-4" /></button>}
              </>
            ) : (
              <form className="flex flex-1 min-w-0 gap-2" onSubmit={(e) => { e.preventDefault(); run(() => ctx.renameGroup(conv.id, name.trim()), () => setName(null)); }}>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus aria-label="نام گروه" className="input-theme min-w-0" />
                <button disabled={busy || name.trim().length < 2} className="btn-theme-primary shrink-0 disabled:opacity-50">ذخیره</button>
              </form>
            )}
          </div>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {members.map((m) => {
              const mine = m.userId === myId;
              const removable = !mine && m.role !== "OWNER" && (role === "OWNER" || (role === "ADMIN" && m.role !== "ADMIN"));
              return (
                <li key={m.userId} className="flex items-center gap-3 py-2.5">
                  <ChatAvatar name={personName(m.user)} online={m.isOnline} className="w-9 h-9" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-theme-primary truncate">{personName(m.user)}{mine && " (شما)"}</div>
                    {m.role === "OWNER" && <div className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400"><Crown className="w-3 h-3" /> مالک</div>}
                    {m.role === "ADMIN" && <div className="flex items-center gap-1 text-[11px] text-brand-600 dark:text-brand-400"><ShieldCheck className="w-3 h-3" /> مدیر</div>}
                  </div>
                  {removing === m.userId ? (
                    <span className="flex items-center gap-2 text-xs">
                      <button disabled={busy} onClick={() => run(() => ctx.removeGroupMember(conv.id, m.userId), () => setRemoving(null))} className="px-2 py-1 rounded-lg bg-red-600 text-white">حذف شود</button>
                      <button onClick={() => setRemoving(null)} className="text-theme-muted">انصراف</button>
                    </span>
                  ) : (
                    <>
                      {role === "OWNER" && !mine && (
                        <button disabled={busy} onClick={() => run(() => ctx.setGroupRole(conv.id, m.userId, m.role === "ADMIN" ? "MEMBER" : "ADMIN"))}
                          className="px-2 py-1 rounded-lg text-xs text-theme-secondary hover:bg-theme-hover">{m.role === "ADMIN" ? "لغو مدیریت" : "مدیر شود"}</button>
                      )}
                      {removable && (
                        <button onClick={() => setRemoving(m.userId)} aria-label={`حذف ${personName(m.user)} از گروه`} title="حذف از گروه" className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10"><UserMinus className="w-4 h-4" /></button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Modal>
  );
}

/** Forwards one message to any number of chats, groups, or people there is no chat with yet. */
export function ForwardDialog({ message, myId, onClose }: { message: ChatMessage | null; myId: string; onClose: () => void }) {
  const ctx = useMessaging();
  const toast = useToast();
  const [term, setTerm] = React.useState("");
  const [picked, setPicked] = React.useState<Set<string>>(new Set()); // "c:<conversation>" or "u:<user>"
  const [busy, setBusy] = React.useState(false);
  const messageId = message?.id;
  React.useEffect(() => { setPicked(new Set()); setTerm(""); }, [messageId]);

  const known = new Set(ctx.conversations.filter((c) => !isGroup(c)).flatMap((c) => c.members.map((m) => m.userId)));
  const rows = [
    ...ctx.conversations.filter((c) => matchesConversation(c, myId, term)).map((c) => ({ key: `c:${c.id}`, name: convTitle(c, myId), group: isGroup(c), sub: isGroup(c) ? `${toFa(c.members.length)} عضو` : "" })),
    ...ctx.users.filter((u) => u.id !== myId && !known.has(u.id) && (!term.trim() || personName(u).includes(term.trim()))).map((u) => ({ key: `u:${u.id}`, name: personName(u), group: false, sub: u.department?.name ?? "" })),
  ];

  const send = async () => {
    if (!message) return;
    setBusy(true);
    try {
      const keys = [...picked];
      await ctx.forwardMessages([message.id], keys.filter((k) => k[0] === "c").map((k) => k.slice(2)), keys.filter((k) => k[0] === "u").map((k) => k.slice(2)));
      toast.success(`پیام به ${toFa(keys.length)} گفتگو فوروارد شد`);
      onClose();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={!!message} onClose={onClose} title="فوروارد پیام" subtitle={(message?.content || message?.attachments?.[0]?.name || "").slice(0, 80)} size="sm"
      footer={<>
        <button onClick={onClose} className="btn-theme-secondary">انصراف</button>
        <button onClick={send} disabled={!picked.size || busy} className="btn-theme-primary disabled:opacity-50">{busy ? "در حال ارسال…" : picked.size ? `فوروارد به ${toFa(picked.size)} گفتگو` : "فوروارد"}</button>
      </>}>
      <SearchBox value={term} onChange={setTerm} placeholder="جستجوی گفتگو یا کاربر" />
      <div className="mt-2 max-h-72 overflow-y-auto -mx-2">
        {rows.length === 0 && <p className="text-center text-theme-muted text-xs py-6">موردی یافت نشد</p>}
        {rows.map((r) => (
          <button key={r.key} type="button" role="checkbox" aria-checked={picked.has(r.key)} onClick={() => setPicked((s) => toggled(s, r.key))}
            className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-theme-hover text-right">
            <Tick on={picked.has(r.key)} />
            <ChatAvatar name={r.name} group={r.group} className="w-8 h-8" />
            <span className="min-w-0">
              <span className="block text-sm text-theme-primary truncate">{r.name}</span>
              {r.sub && <span className="block text-[11px] text-theme-muted truncate">{r.sub}</span>}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
