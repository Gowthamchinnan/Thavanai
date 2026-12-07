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

  return (
    <form action={formAction} className="mt-3 space-y-2.5 md:mt-5 md:space-y-4">
      <div className="space-y-1 md:space-y-1.5">
        <Label htmlFor="email" className="text-xs font-semibold text-[#163832] dark:text-[#DAF1DE]">
          Email address
        </Label>
        <div className="relative">
          <Mail
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4A6B5D] dark:text-[#8EB69B]"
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
            className="h-10 rounded-xl border border-transparent bg-[#EEF5F0] pl-10 text-sm text-[#051F20] placeholder:text-[#4A6B5D]/70 focus-visible:border-[#235347] focus-visible:ring-1 focus-visible:ring-[#235347] dark:bg-[#163832]/70 dark:text-[#DAF1DE] dark:placeholder:text-[#8EB69B]/70 dark:focus-visible:border-[#8EB69B] dark:focus-visible:ring-[#8EB69B] md:h-11"
          />
        </div>
      </div>
      <div className="space-y-1 md:space-y-1.5">
        <Label htmlFor="password" className="text-xs font-semibold text-[#163832] dark:text-[#DAF1DE]">
          Password
        </Label>
        <div className="relative">
          <Lock
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4A6B5D] dark:text-[#8EB69B]"
          />
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Enter your password"
            readOnly={pending}
            required
            className="h-10 rounded-xl border border-transparent bg-[#EEF5F0] pl-10 pr-10 text-sm text-[#051F20] placeholder:text-[#4A6B5D]/70 focus-visible:border-[#235347] focus-visible:ring-1 focus-visible:ring-[#235347] dark:bg-[#163832]/70 dark:text-[#DAF1DE] dark:placeholder:text-[#8EB69B]/70 dark:focus-visible:border-[#8EB69B] dark:focus-visible:ring-[#8EB69B] md:h-11"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex items-center px-3.5 text-[#4A6B5D] hover:text-[#051F20] focus-visible:outline-none dark:text-[#8EB69B] dark:hover:text-[#DAF1DE]"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>
      {state.error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        >
          {state.error}
        </div>
      ) : null}
      <div className="flex items-center justify-between pt-1 pb-2 text-xs text-[#4A6B5D] dark:text-[#8EB69B]">
        <label className="inline-flex cursor-pointer select-none items-center gap-2">
          <input
            type="checkbox"
            className="h-3.5 w-3.5 cursor-pointer rounded accent-[#235347]"
          />
          <span>Remember me</span>
        </label>
        <span className="inline-flex items-center gap-1 font-medium">
          <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-[#235347] dark:text-[#8EB69B]" />
          <span>Encrypted</span>
        </span>
      </div>
      <Button
        type="submit"
        className="h-11 w-full rounded-full bg-[#235347] font-semibold text-white shadow-md transition-all duration-200 hover:bg-[#163832] dark:border-0 dark:bg-[#235347] dark:text-[#DAF1DE] dark:hover:bg-[#163832]"
        disabled={pending}
      >
        {pending ? <RoyalInlineSpinner /> : <LogIn className="h-4 w-4" />}
        {pending ? "Signing in…" : "Login"}
      </Button>
    </form>
  );
}
