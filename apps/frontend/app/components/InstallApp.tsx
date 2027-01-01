"use client";
import React from "react";
import { Download, EllipsisVertical, MonitorDown, Share, Smartphone, SquarePlus } from "lucide-react";
import Modal from "./ui/Modal";
import { useToast } from "./ui/Toast";
import { installGuide, InstallGuide, useInstall, verifyAndroidInstall } from "../../lib/install";

const Key = ({ children }: { children: React.ReactNode }) => <bdi className="font-medium text-theme-primary">{children}</bdi>;
const Ic = ({ icon: I }: { icon: React.ElementType }) => <I className="inline w-4 h-4 mx-0.5 text-brand-600 dark:text-brand-400" />;

const STEPS: Record<InstallGuide, { title: string; steps: React.ReactNode[] }> = {
  ios: {
    title: "نصب روی آیفون و آیپد",
    steps: [
      <>دکمه اشتراک‌گذاری <Ic icon={Share} /> را در نوار سافاری بزنید.</>,
      <>گزینه <Key>Add to Home Screen</Key> <Ic icon={SquarePlus} /> را انتخاب کنید.</>,
      <>اگر گزینه <Key>Open as Web App</Key> بود، روشن بماند؛ بعد <Key>Add</Key> را بزنید.</>,
      <>از این به بعد برنامه را از آیکن صفحه اصلی گوشی باز کنید.</>,
    ],
  },
  "ios-other": {
    title: "نصب روی آیفون و آیپد",
    steps: [
      <>دکمه اشتراک‌گذاری <Ic icon={Share} /> را کنار نوار آدرس بزنید.</>,
      <>گزینه <Key>Add to Home Screen</Key> <Ic icon={SquarePlus} /> را انتخاب کنید و <Key>Add</Key> را بزنید.</>,
      <>اگر این گزینه نبود، همین آدرس را در سافاری باز کنید.</>,
    ],
  },
  "in-app": {
    title: "اول در مرورگر باز کنید",
    steps: [
      <>این صفحه داخل یک برنامه دیگر باز شده و از اینجا نصب نمی‌شود.</>,
      <>از منوی بالای صفحه، گزینه <Key>Open in browser</Key> (باز کردن در مرورگر) را بزنید.</>,
      <>در کروم یا سافاری دوباره «نصب برنامه» را بزنید.</>,
    ],
  },
  android: {
    title: "نصب روی اندروید",
    steps: [
      <>منوی مرورگر <Ic icon={EllipsisVertical} /> را باز کنید.</>,
      <><Key>Install app</Key> (نصب برنامه) یا <Key>Add to Home screen</Key> (افزودن به صفحه اصلی) را بزنید.</>,
      <>اگر پرسید، <Key>Install</Key> (نصب) را انتخاب کنید، نه <Key>Create shortcut</Key> (ایجاد میان‌بر). میان‌بر فقط یک نشانک با نشان کروم است.</>,
      <>اگر این گزینه نیست، شاید برنامه از قبل نصب است؛ آیکن «ارزش» را بین برنامه‌ها ببینید.</>,
    ],
  },
  insecure: {
    title: "از نشانی اصلی نصب کنید",
    steps: [
      <>این صفحه با نشانی ناامن (بدون https) باز شده و مرورگر از اینجا فقط میان‌بر می‌سازد.</>,
      <>سامانه را از <a href="https://sja.arzeshinstitute.ir" className="font-medium text-brand-700 dark:text-brand-400 underline"><bdi dir="ltr">https://sja.arzeshinstitute.ir</bdi></a> باز کنید.</>,
      <>آنجا دوباره «نصب برنامه» را بزنید.</>,
    ],
  },
  "shortcut-only": {
    title: "نصب کامل تأیید نشد",
    steps: [
      <>اگر آیکن «ارزش» نشان کروم دارد، فقط میان‌بر ساخته شده است. کروم برای نصب کامل باید به سرور گوگل وصل شود و معمولاً همین اتصال برقرار نشده است.</>,
      <>آیکن نشان‌دار را از صفحه اصلی حذف کنید.</>,
      <>کروم و <Key>Google Play services</Key> را به‌روز کنید و مطمئن شوید گوشی به سرویس‌های گوگل دسترسی دارد؛ شاید لازم باشد شبکه را عوض کنید.</>,
      <>این صفحه را در کروم تازه کنید و دوباره «نصب برنامه» را بزنید.</>,
    ],
  },
  "desktop-chromium": {
    title: "نصب روی رایانه",
    steps: [
      <>در انتهای نوار آدرس، آیکن نصب <Ic icon={MonitorDown} /> را بزنید.</>,
      <>یا از منوی مرورگر <Ic icon={EllipsisVertical} /> گزینه <Key>Install</Key> را انتخاب کنید.</>,
      <>اگر این گزینه نیست، شاید برنامه از قبل نصب است؛ آن را از منوی استارت باز کنید.</>,
    ],
  },
  "desktop-safari": {
    title: "نصب روی مک",
    steps: [<>از منوی <Key>File</Key> گزینه <Key>Add to Dock</Key> را بزنید.</>],
  },
  unsupported: {
    title: "این مرورگر نصب ندارد",
    steps: [<>همین آدرس را در کروم یا اج باز کنید و «نصب برنامه» را بزنید.</>],
  },
};

/** «نصب برنامه»: opens the browser's own install dialog, or shows the steps where the browser has none. */
export default function InstallApp({ className = "" }: { className?: string }) {
  const { installed, install } = useInstall();
  const toast = useToast();
  const [guide, setGuide] = React.useState<InstallGuide | null>(null);
  const [checking, setChecking] = React.useState(false);
  if (installed && !guide && !checking) return null;
  const g = guide ? STEPS[guide] : null;

  async function click() {
    const r = await install();
    if (r === "guide") setGuide(installGuide());
    else if (r === "accepted") {
      setChecking(true);
      const real = await verifyAndroidInstall();
      setChecking(false);
      if (real === false) setGuide("shortcut-only");
      else toast.success("برنامه نصب شد؛ آن را از آیکنش باز کنید");
    }
  }

  return (
    <>
      <button type="button" onClick={click} disabled={checking}
        className={`flex items-center gap-3 w-full rounded-2xl border border-theme bg-theme-card px-4 py-3 text-right transition-colors hover:border-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${className}`}>
        <span className="flex items-center justify-center w-10 h-10 rounded-xl bg-brand-500/15 text-brand-700 dark:text-brand-400 shrink-0"><Smartphone className="w-5 h-5" /></span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium text-theme-primary">{checking ? "در حال نصب…" : "نصب برنامه"}</span>
          <span className="block mt-0.5 text-xs text-theme-muted">{checking ? "ممکن است تا یک دقیقه طول بکشد" : "ورود ماندگار و اعلان پیام‌ها روی همین دستگاه"}</span>
        </span>
        <Download className="w-4 h-4 text-theme-muted shrink-0" />
      </button>
      <Modal open={!!g} onClose={() => setGuide(null)} title={g?.title ?? ""} size="sm" closeOnBackdrop
        footer={<button type="button" onClick={() => setGuide(null)} className="btn-theme-primary w-full justify-center text-sm">متوجه شدم</button>}>
        <ol className="space-y-3">
          {g?.steps.map((s, i) => (
            <li key={i} className="flex gap-3 text-sm leading-7 text-theme-secondary">
              <span className="flex items-center justify-center w-6 h-6 mt-0.5 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-400 text-xs shrink-0">{(i + 1).toLocaleString("fa-IR")}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      </Modal>
    </>
  );
}
