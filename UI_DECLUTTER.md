ROLE: You are doing a PRESENTATION-ONLY UI declutter on GS Portal (Next.js 15 App Router, React 19, Tailwind v4, Radix UI). Read PROJECT_CONTEXT.md first.

HARD RULES
1. Zero DB/schema changes. Never touch prisma/**, src/lib/services/**, src/app/actions/**, src/lib/{money,dates,schedule,allocation,installments,vatti-engine,run-vati-engine,profit,fund-partners-calc,validation}.ts, src/lib/pdf/**, src/lib/excel.ts, src/app/api/**, src/app/(platform-admin)/** or any platform-admin component.
2. Never run `npm run build`, `next build`, `npm run dev`, e2e or integration tests. Verify ONLY with: npm run typecheck, npm run lint, npm run test:unit. Run all three after every batch and fix failures before continuing.
3. Do not change data flow: same props, same server actions, same form field names, same validation. Do not rename data-testid, aria-labels or ids. Before changing any visible text, grep tests/ for that string.
4. Respect feature flags exactly as they are: enableThavanai / enableMonthlyVatti / enableWeeklyRunVati, enableCapitalLedger (Fund & Partners), runVatiFlexibleDays, tamilHelperLabels, allowedRunVatiFrequencies. Hidden/collapsed UI must still honour them. Never show flag-gated content when its flag is OFF.
5. Mobile-first 360px-430px. No fixed widths > 340px, no horizontal overflow, tap targets min-h-11. Modals keep ONE close button: use existing DialogContent default x only. Never add a custom x. Footer uses Cancel / Done.
6. No new dependencies. For expandable sections use native <details>/<summary> styled with Tailwind (content stays mounted so react-hook-form keeps values). Auto-open an Advanced section if any field inside has a validation error.

DESIGN RULES
- Max 3 data points + 1 action per list row/card: Name, Main amount, Status badge. Move everything else (codes/references, address, alt mobile, created date, notes, frequency, interest type, formulas, audit info) into the detail page inside collapsed <details> groups.
- Status badge only for attention states (Overdue, Due today, Partially paid, Completed). No badge for neutral UPCOMING / plain ACTIVE. Show a category badge ONLY if more than one loan module is enabled for the tenant (use getActiveLoanCategoryPermissions or the existing equivalent already used by the UI).
- Never show raw enums or internal IDs on main cards (WEEKLY_RUN_VATI, FLAT_SIMPLE, REDUCING_BALANCE, reference, seq). Map to friendly labels through an existing label helper if one exists; otherwise add ONE small src/lib/ui-labels.ts.
- Typography: body text-sm (14px); inputs text-base (16px); key currency text-xl sm:text-2xl font-semibold with the existing .num class; secondary text-xs (12px) minimum. Remove every text-[9px], text-[10px], text-[11px], text-[0.6rem] and similar tiny sizes (find with: rg -n "text-\[(9|10|11)px\]|text-\[0\.[0-6]" src).
- Spacing: cards p-4, stacks gap-3, sections gap-6, page px-4. Remove nested cards; use spacing + one subtle divider.
- Copy: delete instructional paragraphs and duplicate labels. Page subtitle max 8 words and only if needed. Helper text only on error or on a genuinely confusing field. Empty state = one line + one button.

PAGES (locate each file with rg/glob first; report the paths you found)
A. src/app/globals.css + src/components/ui/* : only add/adjust typography/spacing utilities if needed; keep dialog.tsx single-close behaviour intact.
B. src/lib/i18n/tamil-labels.ts + src/components/shared/tamil-sub-label.tsx: every label max 2 words. Change netDisbursed -> "கையில் கொடுத்தது", dueToday -> "இன்று வசூல்". Keep all other keys unchanged. Tamil sub-label: text-xs, one line, rendered only when tamilHelperLabels is true, only for key nouns (loan type, balance, principal, interest, collected, overdue, due today, net disbursed), never for helper sentences or placeholders.
C. Dashboard (src/app/(app)/dashboard): top 4 cards only = Today's collection with progress bar (collected/expected), Total balance to collect, Overdue, Money in market. Category breakdown, 14-day chart, recent payments go under a collapsed "View details" <details>. Fund & Partners tiles only inside details and only when enableCapitalLedger is ON.
D. Customers list + Loans list + Collections (today/overdue/upcoming) rows/cards: Name + Main amount + Status badge, p-4 gap-3, ONE primary action (Collect for active loans, otherwise View). Existing queries/data untouched; only render less.
E. Customer detail + Loan detail: top summary block with 3-4 numbers; Schedule / Payment history / Loan terms / Notes & audit in collapsed <details>. With runVatiFlexibleDays ON keep the paid/pending days breakdown inside Schedule.
F. LoanForm (and LoanCreateDialog, customer-create-dialog.tsx, customer-form.tsx): default form shows 4-5 essentials per category. THAVANAI: customer, amount, deduction (show live net-in-hand), frequency, installment amount. MONTHLY_VATTI: customer, amount, rate, start date, collection day. WEEKLY_RUN_VATI: customer, amount, rate, frequency, start date. Everything else (installment count, first due, start/disbursement date, interest type, maturity, principal arrangement, unpaid-interest handling, notes, terms) goes into one "Advanced Options" <details>. Any field the validation REQUIRES without a default stays visible. With runVatiFlexibleDays ON the rate field and its per-day explanation stay next to the rate input (it changes the rate meaning), never inside Advanced. Sticky footer actions stay.
G. PaymentForm: essentials = Amount, Payment type (Vatti/Run Vatti only), Mode chips. Advanced Options = payment date, notes. Keep idempotency-key and submit-disable behaviour untouched.
H. PublicTrackingView (/track/[token]): top = balance, next due, status; schedule and history in collapsed <details>. Keep zero-PII guarantee; runVatiFlexibleDays and tamilHelperLabels behaviour unchanged.

PROCESS
Batch 1: A + B. Batch 2: C + D. Batch 3: E + H. Batch 4: F + G. Per batch: (1) read the files and list what you will remove/move, (2) edit, (3) run typecheck, lint, test:unit, (4) if a unit test asserts changed visible text, update only that expected text and say so.

DONE WHEN
- No text below 12px anywhere in src.
- No list row/card shows more than 3 data points + 1 action.
- Loan/Payment default forms show <= 5 inputs, rest under Advanced Options; submitting with Advanced closed behaves exactly as before.
- Each modal has exactly one x.
- typecheck, lint, test:unit all pass.
- Final report: files changed (one line each), anything you deliberately left, and any place where the spec conflicted with a flag or validation rule.