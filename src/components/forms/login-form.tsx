"use client";

import * as React from "react";
import { useActionState } from "react";
import { Eye, EyeOff, Lock, LogIn, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoyalInlineSpinner } from "@/components/shared/royal-loader";
import { loginAction, type LoginState } from "@/app/actions/auth";

const initialState: LoginState = {};

export function LoginForm() {
  const [state, formAction, pending] = useActionState(loginAction, initialState);
  const [email, setEmail] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [shaking, setShaking] = React.useState(false);

  React.useEffect(() => {
    if (!state.error) return;
    setShaking(true);
    const timer = setTimeout(() => setShaking(false), 500);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <form
      action={formAction}
      className={`mt-3 space-y-2.5 md:mt-5 md:space-y-4 [transform-style:preserve-3d] ${shaking ? "login-shake" : ""}`}
    >
      <div className="space-y-1 md:space-y-1.5">
        <Label htmlFor="email" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Email address
        </Label>
        <div className="relative">
          <Mail
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400"
          />
          <Input
            id="email"
            name="email"
            type="text"
            inputMode="email"
            autoComplete="username"
            placeholder="Enter your email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            readOnly={pending}
            required
            className="h-10 rounded-full border border-slate-300/70 bg-white/80 pl-10 text-sm text-slate-900 transition-colors placeholder:text-slate-500 focus:border-[#0B3B36] focus:ring-2 focus:ring-[#0B3B36]/20 focus-visible:border-[#0B3B36] focus-visible:ring-2 focus-visible:ring-[#0B3B36]/20 focus-visible:ring-offset-0 dark:border-slate-700/80 dark:bg-[#070B14]/65 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-[#10B981] dark:focus:ring-[#10B981]/25 dark:focus-visible:border-[#10B981] dark:focus-visible:ring-[#10B981]/25 md:h-11"
          />
        </div>
      </div>
      <div className="space-y-1 md:space-y-1.5">
        <Label htmlFor="password" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Password
        </Label>
        <div className="relative">
          <Lock
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400"
          />
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Enter your password"
            readOnly={pending}
            required
            className="h-10 rounded-full border border-slate-300/70 bg-white/80 pl-10 pr-10 text-sm text-slate-900 transition-colors placeholder:text-slate-500 focus:border-[#0B3B36] focus:ring-2 focus:ring-[#0B3B36]/20 focus-visible:border-[#0B3B36] focus-visible:ring-2 focus-visible:ring-[#0B3B36]/20 focus-visible:ring-offset-0 dark:border-slate-700/80 dark:bg-[#070B14]/65 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-[#10B981] dark:focus:ring-[#10B981]/25 dark:focus-visible:border-[#10B981] dark:focus-visible:ring-[#10B981]/25 md:h-11"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-500 transition-colors hover:text-slate-900 focus-visible:outline-none dark:text-slate-400 dark:hover:text-slate-100"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>
      {state.error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
        >
          {state.error}
        </div>
      ) : null}
      <div className="flex items-center justify-between pt-1 pb-2 text-xs text-slate-600 dark:text-slate-300">
        <label className="inline-flex cursor-pointer select-none items-center gap-2">
          <input
            type="checkbox"
            className="h-3.5 w-3.5 cursor-pointer rounded accent-[#0B3B36] dark:accent-[#10B981]"
          />
          <span>Remember me</span>
        </label>
        <span className="inline-flex items-center gap-1 font-medium">
          <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-[#0B3B36] dark:text-[#10B981]" />
          <span>Encrypted</span>
        </span>
      </div>
      <Button
        type="submit"
        className="h-11 w-full rounded-full bg-[#0B3B36] font-semibold text-white shadow-md shadow-[#0B3B36]/25 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#082B27] active:scale-[0.98] motion-reduce:hover:translate-y-0 dark:border-0 dark:bg-[#10B981] dark:text-[#04211D] dark:shadow-[#10B981]/25 dark:hover:bg-[#059669] [transform:translateZ(16px)]"
        disabled={pending}
      >
        {pending ? <RoyalInlineSpinner /> : <LogIn className="h-4 w-4" />}
        {pending ? "Signing in…" : "Login"}
      </Button>
    </form>
  );
}
