"use client";
import BrandLogo from "../BrandLogo";
import React from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, Lock, Moon, Phone, ShieldCheck, Sun } from "lucide-react";
import { digitsOnly, isValidPhone, latinDigits, normalizeTo98 } from "../../../lib/phone";
import { clientKind, isInstalledApp, storeToken } from "../../../lib/session";
import { isPhone } from "../../../lib/phone-ui";
import InstallApp from "../InstallApp";
import { useToast } from "../ui/Toast";
import { SYSTEM_MODULES } from "./ThreeScene";

const ThreeScene = dynamic(() => import("./ThreeScene"), { ssr: false });

type Mode = "login" | "code" | "forgot"; // code = second step of a sign-in from outside the organisation's network
type LabelPos = { key: string; x: number; y: number; z: number; visible: boolean };

function formatPhone(raw: string) {
  const digits = digitsOnly(raw);
  if (digits.startsWith("0") && digits.length <= 11) {
    return digits.replace(/^(0)(\d{0,3})(\d{0,3})(\d{0,4})/, (_, p1, p2, p3, p4) => {
      let r = p1;
      if (p2) r += " " + p2;
      if (p3) r += " " + p3;
      if (p4) r += " " + p4;
      return r.trim();
    });
  }
  return digits.slice(0, 11);
}

/** Only same-site relative paths — blocks `//evil.com` and `/\evil.com` open redirects. */
function safeRedirect(v: string | null) {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.includes("\\") ? v : "/dashboard";
}

export default function AuthScreen({ initialMode = "login" }: { initialMode?: Mode }) {
  const toast = useToast();
  const API = process.env.NEXT_PUBLIC_API_URL || "/api";

  const [mode, setMode] = React.useState<Mode>(initialMode);
  const [theme, setTheme] = React.useState<"light" | "dark">("light");
  const [ready, setReady] = React.useState(false);

  // login
  const [phone, setPhone] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [rememberMe, setRememberMe] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [challenge, setChallenge] = React.useState<{ id: string; phoneHint: string } | null>(null);
  const [longSession, setLongSession] = React.useState(false); // phones and the installed app always stay signed in

  // forgot
  const [otp, setOtp] = React.useState(["", "", "", "", "", ""]);
  const [newPassword, setNewPassword] = React.useState("");
  const [step, setStep] = React.useState<"phone" | "otp">("phone");
  const [phoneError, setPhoneError] = React.useState("");
  const [expiresAt, setExpiresAt] = React.useState<number | null>(null);
  const [now, setNow] = React.useState(Date.now());
  const inputRefs = React.useRef<(HTMLInputElement | null)[]>([]);

  // scene
  const [labels, setLabels] = React.useState<LabelPos[]>([]);
  const [active, setActive] = React.useState<string | null>(null);

  const validPhone = isValidPhone(phone);
  const otpValue = otp.join("");
  const remainingSec = expiresAt ? Math.ceil(Math.max(0, expiresAt - now) / 1000) : 0;
  const canResend = expiresAt ? now >= expiresAt : true;

  React.useEffect(() => {
    document.title = "ورود | ارزش ERP";
    const saved = localStorage.getItem("theme") as "light" | "dark" | null;
    if (saved) {
      setTheme(saved);
      document.documentElement.classList.toggle("dark", saved === "dark" || ((saved as string) === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches));
    }
    const token = localStorage.getItem("token");
    if (!token) { setReady(true); return; }
    // Validate before redirecting — stale/revoked tokens would otherwise loop
    fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        // The cookie can be gone while the token is still good (Safari drops script cookies after a week)
        if (r.ok) { storeToken(token); window.location.replace(safeRedirect(new URLSearchParams(window.location.search).get("redirect"))); return; }
        // Only a refusal ends the sign-in: during a deploy the server answers 5xx for a moment
        if (r.status === 401 || r.status === 403) {
          localStorage.removeItem("token");
          document.cookie = "token=; path=/; max-age=0";
        }
        setReady(true);
      })
      .catch(() => setReady(true));
  }, []);

  React.useEffect(() => {
    if (mode === "login") return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [mode]);

  React.useEffect(() => { setLongSession(isInstalledApp() || isPhone()); }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    setPhoneError("");
    setStep("phone");
    setChallenge(null);
    setOtp(["", "", "", "", "", ""]);
    window.history.replaceState(null, "", m === "forgot" ? "/?mode=forgot" : "/");
  };

  function enter(token: string) {
    storeToken(token);
    window.location.href = safeRedirect(new URLSearchParams(window.location.search).get("redirect"));
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const phoneDigits = normalizeTo98(phone);
      if (!/^98\d{10}$/.test(phoneDigits)) throw new Error("شماره موبایل نامعتبر است");
      const res = await fetch(`${API}/auth/login-phone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phoneDigits, password, rememberMe, client: clientKind() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "نام کاربری یا رمز عبور اشتباه است");
      }
      const data = await res.json();
      if (data.otpRequired) {
        setChallenge({ id: data.challengeId, phoneHint: data.phoneHint });
        setExpiresAt(new Date(data.expiresAt).getTime());
        setNow(Date.now());
        setOtp(["", "", "", "", "", ""]);
        setMode("code");
        setTimeout(() => inputRefs.current[0]?.focus(), 300);
        return;
      }
      if (!data.access_token) throw new Error("پاسخ نامعتبر از سرور — لطفاً دوباره تلاش کنید");
      enter(data.access_token);
    } catch (err: any) {
      const msg = err.message || "نام کاربری یا رمز عبور اشتباه است";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  async function submitCode(code: string) {
    if (loading || !challenge || code.length < 6) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/auth/login-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: challenge.id, otp: code, client: clientKind() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) throw new Error(data.message || "کد تأیید پذیرفته نشد");
      enter(data.access_token);
    } catch (e: any) {
      setError(e.message || "خطا در ورود");
      setOtp(["", "", "", "", "", ""]);
      setLoading(false);
      inputRefs.current[0]?.focus();
    }
  }

  async function resendCode() {
    if (loading || !challenge) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/auth/login-otp/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: challenge.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "ارسال کد ناموفق بود");
      setExpiresAt(new Date(data.expiresAt).getTime());
      setNow(Date.now());
      toast.success("کد تازه در بله فرستاده شد");
    } catch (e: any) {
      setError(e.message || "خطا در ارسال کد");
    } finally {
      setLoading(false);
    }
  }

  async function sendOtp() {
    if (loading) return;
    setLoading(true);
    setPhoneError("");
    try {
      const res = await fetch(`${API}/auth/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalizeTo98(phone), purpose: "forgot" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 404) throw new Error("کاربری با این شماره در سامانه یافت نشد");
        if (res.status === 403) throw new Error("درخواست بیش از حد مجاز — کمی صبر کنید");
        throw new Error(data.message || "ارسال کد ناموفق بود");
      }
      setExpiresAt(data.expiresAt ? new Date(data.expiresAt).getTime() : Date.now() + 60_000);
      setStep("otp");
      setOtp(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    } catch (e: any) {
      const msg = e.message || "خطا در ارسال کد";
      if (step === "phone") setPhoneError(msg); else toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  function handleOtpChange(i: number, value: string) {
    const digits = digitsOnly(value);
    if (digits.length === 6) { fillOtp(digits); return; } // the keyboard filled the whole code in one box
    const digit = digits.slice(-1);
    const next = [...otp];
    next[i] = digit;
    setOtp(next);
    if (mode === "code" && next.every(Boolean)) submitCode(next.join(""));
    if (digit && i < 5) inputRefs.current[i + 1]?.focus();
  }
  function handleOtpKeyDown(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      if (otp[i]) { const next = [...otp]; next[i] = ""; setOtp(next); }
      else if (i > 0) inputRefs.current[i - 1]?.focus();
    } else if (e.key === "ArrowLeft" && i < 5) inputRefs.current[i + 1]?.focus();
    else if (e.key === "ArrowRight" && i > 0) inputRefs.current[i - 1]?.focus();
  }
  function handleOtpPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    fillOtp(latinDigits(e.clipboardData.getData("text")).replace(/\D/g, "").slice(0, 6));
  }
  function fillOtp(text: string) {
    if (!text) return;
    const next = Array(6).fill("");
    for (let i = 0; i < text.length; i++) next[i] = text[i];
    setOtp(next);
    inputRefs.current[Math.min(text.length, 5)]?.focus();
    if (mode === "code" && text.length === 6) submitCode(text);
  }

  async function submitNewPassword(e: React.FormEvent) {
    e.preventDefault();
    if (otpValue.length < 6) { toast.error("کد ۶ رقمی را کامل وارد کنید"); return; }
    if (newPassword.length < 6) { toast.error("رمز عبور باید حداقل ۶ کاراکتر باشد"); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalizeTo98(phone), otp: otpValue, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) throw new Error("کد تایید نادرست یا منقضی شده است");
        throw new Error(data.message || "خطا در تغییر رمز");
      }
      toast.success("رمز عبور با موفقیت تغییر کرد");
      setPassword("");
      setNewPassword("");
      switchMode("login");
    } catch (e: any) {
      toast.error(e.message || "خطا در تغییر رمز");
    } finally {
      setLoading(false);
    }
  }

  if (!ready) return <div className="min-h-screen bg-[#111616]" />;

  const otpBoxes = (
    <div className="flex justify-center gap-2 mb-3" dir="ltr" onPaste={handleOtpPaste}>
      {otp.map((d, i) => (
        <input key={i} ref={(el) => { inputRefs.current[i] = el; }} type="text" inputMode="numeric" maxLength={i === 0 ? 6 : 1} value={d} dir="ltr" autoComplete={i === 0 ? "one-time-code" : "off"} aria-label={`رقم ${i + 1}`}
          onChange={(e) => handleOtpChange(i, e.target.value)} onKeyDown={(e) => handleOtpKeyDown(i, e)}
          className="bg-theme-primary border border-theme focus:border-brand-500 rounded-xl outline-none focus:ring-2 focus:ring-brand-200 w-11 h-12 font-semibold text-theme-primary text-lg text-center transition-all" />
      ))}
    </div>
  );
  const timeLeft = canResend ? "کد منقضی شد" : `انقضا: ${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, "0")}`;

  const labelFor = (k: string) => labels.find((l) => l.key === k);

  return (
    <div className="flex lg:flex-row flex-col min-h-screen" dir="rtl">
      {/* ============ Right: forms ============ */}
      <section className="relative z-10 flex flex-col justify-center items-center bg-gradient-theme-light px-5 py-8 sm:py-10 lg:w-[460px] xl:w-[520px] lg:min-h-screen shrink-0">
        <button
          onClick={toggleTheme}
          className="top-4 left-4 absolute bg-theme-card hover:bg-theme-hover p-2.5 border border-theme rounded-xl text-theme-secondary transition-all"
          aria-label="تغییر تم"
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <div className="space-y-7 w-full max-w-sm">
          <motion.div initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="text-center">
            <div className="flex justify-center mb-5"><BrandLogo variant="vertical" className="h-36 sm:h-40" /></div>
            <h1 className="font-bold text-theme-primary text-2xl">{mode === "login" ? "خوش آمدید" : mode === "code" ? "تأیید ورود" : "بازیابی رمز عبور"}</h1>
            <p className="mt-1 text-theme-muted text-sm">
              {mode === "login" ? "با شماره موبایل وارد شوید" : mode === "code" ? "از بیرون شبکه سازمان وارد می‌شوید؛ کد فرستاده‌شده در بله را وارد کنید" : step === "phone" ? "شماره خود را وارد کنید تا کد تایید برایتان ارسال شود" : "کد ارسال شده را وارد کنید"}
            </p>
          </motion.div>

          <div className="w-full">
            <AnimatePresence mode="wait" initial={false}>
              {mode === "login" ? (
                <motion.form key="login" onSubmit={handleLogin} className="space-y-5" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}>
                  <div>
                    <label htmlFor="phone" className="block mb-1.5 font-medium text-theme-primary text-sm">شماره موبایل</label>
                    <div className="relative">
                      <Phone className="top-1/2 right-3 absolute w-4 h-4 text-theme-muted -translate-y-1/2" />
                      <input id="phone" type="tel" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} required
                        className={`input-theme pr-10 text-right ${phone && !validPhone ? "border-red-400 focus:border-red-500" : ""}`} placeholder="0912 345 6789" autoComplete="tel" />
                    </div>
                    {phone && !validPhone && <p className="mt-1 text-red-500 text-xs">شماره موبایل معتبر نیست</p>}
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <label htmlFor="password" className="font-medium text-theme-primary text-sm">رمز عبور</label>
                      <button type="button" onClick={() => switchMode("forgot")} className="text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 text-xs transition-colors">فراموشی رمز؟</button>
                    </div>
                    <div className="relative">
                      <Lock className="top-1/2 right-3 absolute w-4 h-4 text-theme-muted -translate-y-1/2" />
                      <input id="password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required
                        className="input-theme pr-10 pl-10" placeholder="رمز عبور" autoComplete="current-password" />
                      <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label="نمایش رمز" className="top-1/2 left-3 absolute text-theme-muted hover:text-theme-secondary -translate-y-1/2 transition-colors">
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {!longSession && <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="rounded w-4 h-4 accent-brand-600" />
                    <span className="text-theme-secondary text-sm">مرا به خاطر بسپار</span>
                  </label>}

                  {error && (
                    <div role="alert" className="flex items-center gap-2 bg-red-50 dark:bg-red-950/40 p-3 border border-red-200 dark:border-red-800 rounded-xl">
                      <div className="flex-shrink-0 bg-red-500 rounded-full w-1.5 h-1.5" />
                      <p className="text-red-700 dark:text-red-300 text-sm">{error}</p>
                    </div>
                  )}

                  <button type="submit" disabled={loading || !phone || !validPhone || !password} className="btn-theme-primary justify-center disabled:opacity-50 disabled:transform-none py-3 w-full text-sm disabled:cursor-not-allowed">
                    {loading ? (<span className="flex justify-center items-center gap-2"><span className="border-2 border-white/40 border-t-white rounded-full w-4 h-4 animate-spin" />در حال ورود...</span>) : "ورود به سیستم"}
                  </button>
                </motion.form>
              ) : mode === "code" ? (
                <motion.form key="code" onSubmit={(e) => { e.preventDefault(); submitCode(otpValue); }} className="space-y-5" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}>
                  <p className="text-center text-sm text-theme-muted">کد به بله شماره <bdi dir="ltr" className="font-medium text-theme-primary">{challenge?.phoneHint}</bdi> فرستاده شد</p>
                  <div>
                    {otpBoxes}
                    <div className="flex justify-between items-center">
                      <span className="text-theme-muted text-xs">{timeLeft}</span>
                      <button type="button" onClick={resendCode} disabled={!canResend || loading} className="disabled:opacity-40 font-medium text-brand-600 hover:text-brand-500 text-xs transition-colors disabled:cursor-not-allowed">ارسال دوباره کد</button>
                    </div>
                  </div>
                  {error && (
                    <div role="alert" className="flex items-center gap-2 bg-red-50 dark:bg-red-950/40 p-3 border border-red-200 dark:border-red-800 rounded-xl">
                      <div className="flex-shrink-0 bg-red-500 rounded-full w-1.5 h-1.5" />
                      <p className="text-red-700 dark:text-red-300 text-sm">{error}</p>
                    </div>
                  )}
                  <button type="submit" disabled={loading || otpValue.length < 6} className="btn-theme-primary justify-center disabled:opacity-50 disabled:transform-none py-3 w-full text-sm disabled:cursor-not-allowed">
                    {loading ? "در حال ورود..." : "تأیید و ورود"}
                  </button>
                  <button type="button" onClick={() => switchMode("login")} className="flex justify-center items-center gap-1 w-full text-brand-600 hover:text-brand-500 dark:text-brand-400 text-sm"><ArrowRight className="w-4 h-4" />بازگشت به ورود</button>
                </motion.form>
              ) : step === "phone" ? (
                <motion.div key="forgot-phone" className="space-y-5" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}>
                  <div>
                    <label className="block mb-1.5 font-medium text-theme-primary text-sm">شماره موبایل</label>
                    <div className="relative">
                      <Phone className="top-1/2 right-3 absolute w-4 h-4 text-theme-muted -translate-y-1/2" />
                      <input value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} inputMode="tel" dir="ltr" className={`input-theme pr-10 text-right ${phone && !validPhone ? "border-red-400" : ""}`} placeholder="0912 345 6789"
                        onKeyDown={(e) => { if (e.key === "Enter" && validPhone) sendOtp(); }} />
                    </div>
                    {phone && !validPhone && <p className="mt-1 text-red-500 text-xs">شماره موبایل معتبر نیست</p>}
                  </div>
                  <button onClick={sendOtp} disabled={loading || !phone || !validPhone} className="btn-theme-primary justify-center disabled:opacity-50 disabled:transform-none py-3 w-full text-sm disabled:cursor-not-allowed">
                    {loading ? "ارسال کد..." : "ارسال کد تایید"}
                  </button>
                  {phoneError && <div role="alert" className="bg-red-50 dark:bg-red-950/40 px-4 py-3 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-300 text-sm">{phoneError}</div>}
                  <button type="button" onClick={() => switchMode("login")} className="flex justify-center items-center gap-1 w-full text-brand-600 hover:text-brand-500 dark:text-brand-400 text-sm"><ArrowRight className="w-4 h-4" />بازگشت به ورود</button>
                </motion.div>
              ) : (
                <motion.form key="forgot-otp" onSubmit={submitNewPassword} className="space-y-5" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-theme-muted">کد به <bdi dir="ltr" className="font-medium text-theme-primary">{phone}</bdi> ارسال شد</span>
                    <button type="button" onClick={() => { setStep("phone"); setPhoneError(""); }} className="text-brand-600 hover:text-brand-500 text-xs">تغییر شماره</button>
                  </div>
                  <div>
                    <label className="block mb-3 font-medium text-theme-primary text-sm">کد تایید ۶ رقمی</label>
                    {otpBoxes}
                    <div className="flex justify-between items-center">
                      <span className="text-theme-muted text-xs">{timeLeft}</span>
                      <button type="button" onClick={sendOtp} disabled={!canResend || loading} className="disabled:opacity-40 font-medium text-brand-600 hover:text-brand-500 text-xs transition-colors disabled:cursor-not-allowed">{loading ? "در حال ارسال..." : "ارسال مجدد کد"}</button>
                    </div>
                  </div>
                  <div>
                    <label className="block mb-1.5 font-medium text-theme-primary text-sm">رمز عبور جدید</label>
                    <div className="relative">
                      <Lock className="top-1/2 right-3 absolute w-4 h-4 text-theme-muted -translate-y-1/2" />
                      <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} type="password" className="input-theme pr-10" placeholder="حداقل ۶ کاراکتر" autoComplete="new-password" />
                    </div>
                  </div>
                  <button type="submit" disabled={loading || otpValue.length < 6 || newPassword.length < 6} className="bg-green-600 hover:bg-green-700 disabled:opacity-50 py-3 rounded-xl w-full font-medium text-white text-sm transition-all disabled:cursor-not-allowed">
                    {loading ? "در حال ثبت..." : "تایید و تغییر رمز"}
                  </button>
                  <button type="button" onClick={() => switchMode("login")} className="flex justify-center items-center gap-1 w-full text-brand-600 hover:text-brand-500 dark:text-brand-400 text-sm"><ArrowRight className="w-4 h-4" />بازگشت به ورود</button>
                </motion.form>
              )}
            </AnimatePresence>
          </div>

          {mode === "login" && <InstallApp />}

          <p className="flex justify-center items-center gap-1.5 text-theme-muted text-xs text-center">
            <ShieldCheck className="w-3.5 h-3.5" />
            ارتباط شما رمزنگاری‌شده است · با ورود، <a href="/terms" className="text-brand-600 dark:text-brand-400">شرایط و قوانین</a> را می‌پذیرید
          </p>
        </div>
      </section>

      {/* ============ Left: three.js illustration ============ */}
      <section className="relative flex-1 order-first lg:order-none bg-[#111616] min-h-[260px] sm:min-h-[340px] lg:min-h-screen overflow-hidden text-white">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(95,163,18,0.26),transparent_60%),radial-gradient(ellipse_at_80%_10%,rgba(155,224,32,0.14),transparent_45%)]" />
        <ThreeScene className="absolute inset-0" activeKey={active} onLabels={setLabels} />

        {/* floating module labels (projected from the 3D nodes) */}
        <div className="hidden sm:block absolute inset-0 pointer-events-none">
          {SYSTEM_MODULES.map((m) => {
            const p = labelFor(m.key);
            if (!p || !p.visible) return null;
            const isActive = active === m.key;
            return (
              <div key={m.key} className="top-0 left-0 absolute will-change-transform" style={{ transform: `translate3d(${p.x}px, ${p.y}px, 0)` }}>
                <div className={`-translate-x-1/2 translate-y-3 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition-all ${isActive ? "scale-110 border-white/50 bg-white/20 text-white" : "border-white/10 bg-white/5 text-white/80"}`}
                  style={{ opacity: Math.max(0.35, 1 - (p.z - 0.85) * 6), boxShadow: isActive ? `0 0 18px ${m.color}` : undefined }}>
                  <span className="inline-block ml-1.5 rounded-full w-1.5 h-1.5 align-middle" style={{ background: m.color }} />
                  {m.label}
                </div>
              </div>
            );
          })}
        </div>

        {/* headline */}
        <div className="top-6 right-6 left-6 lg:top-10 lg:right-10 absolute pointer-events-none">
          <p className="text-brand-200/70 text-xs tracking-widest">ARZESH · ERP</p>
          <h2 className="mt-1 lg:mt-2 font-bold text-lg sm:text-2xl lg:text-4xl leading-tight">سامانه یکپارچه مدیریت سازمان</h2>
          <p className="hidden sm:block mt-2 max-w-md text-white/60 text-xs lg:text-sm leading-6">همه فرایندهای سازمان — از حضور و غیاب تا حسابداری و هوش مصنوعی — در یک مرکز فرمان.</p>
        </div>

        {/* capability chips */}
        <div className="hidden lg:flex right-10 bottom-8 left-10 absolute flex-wrap gap-2">
          {SYSTEM_MODULES.map((m) => (
            <button key={m.key} type="button" onMouseEnter={() => setActive(m.key)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(m.key)} onBlur={() => setActive(null)}
              className={`group flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs backdrop-blur-md transition-all ${active === m.key ? "border-white/40 bg-white/15" : "border-white/10 bg-white/5 hover:bg-white/10"}`}>
              <span className="rounded-full w-2 h-2" style={{ background: m.color, boxShadow: `0 0 8px ${m.color}` }} />
              <span className="font-medium">{m.label}</span>
              <span className="hidden xl:inline text-white/45">{m.hint}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
