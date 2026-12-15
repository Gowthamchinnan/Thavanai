# GS Portal UI Declutter MASTER (presentation-only)
Read UI_DECLUTTER.md and PROJECT_CONTEXT.md first. Execute ONLY the phase I name, then stop and report.

## GLOBAL RULES (every phase)
- Presentation only. Never touch prisma/**, src/app/actions/**, src/app/api/**, calculation engines (money, schedule, allocation, vatti-engine, run-vati-engine, profit, fund-partners-calc, validation), handlers, state, idempotency, auth, flags logic. Zero schema changes.
- Service exceptions: ONLY (1) singleActiveLoanId on CustomerListRow (already done) and (2) activeLoanSummaries (Phase 1, only after my approval). Anything else needing a service change: STOP and report.
- Verify ONLY with npm run typecheck, npm run lint, npm run test:unit. Never run build, dev, e2e or integration tests. Search with PowerShell Select-String (-LiteralPath for [id]/[token] paths); rg is not installed. No new dependencies.
- Respect flags: enableThavanai/MonthlyVatti/WeeklyRunVati, enableCapitalLedger, runVatiFlexibleDays, tamilHelperLabels (TamilSubLabel only with show={tamilHelperLabels}, key nouns only, max 2 words; verb keys confirmCollect/sendReminder/shareReceipt/undoPayment never via TamilSubLabel), allowedRunVatiFrequencies.
- 360px-430px mobile-first. Exactly one x per modal (DialogContent default; never add custom x). Inputs text-base, secondary text min text-xs, no text-[9/10/11px]. Cards p-4, stacks gap-3, no nested cards, tap targets min-h-11 (sticky chips min-h-10). Primary actions size="lg" (do not change button.tsx or card.tsx defaults).
- Lists: max 3 data points + 1 primary action. Status badge only for attention states. Category badge only when more than one loan module is enabled. No raw enums/IDs/references on main cards.
- Collapsible groups = native <details> with min-h-11 <summary> and .details-chevron (copy markup from src/components/dashboard/dashboard-view.tsx). Content must stay mounted. Compact rows below sm, grid from sm (2-column cells are ~126px at 360px, a value like ₹12,34,567.00 at text-xl overflows).
- Do not mechanically swap tiny text to text-xs: delete, move into <details>, or bump only if it fits at 360px.
- Keep e2e-dependent items: Loan No: in loan header, exact "Total repayment amount" visible, Pay accessible name "Pay", "Receipt" link in payments table, receipt page heading, voided banner text.
- Report format: per file removed/moved/kept; tiny-text before -> after; data still reachable; flag/state/handler dependencies; the three checks' results.
- For Phases 1-4: STEP 1 = plan only (no edits), wait for my "go"; STEP 2 = edit.

## ALREADY DONE: Batches 1, 2a, 2b, 2c, 3a, 3b, dismissible payment toast.

## PHASE 1: Customers list cards (3 states, never sum balances)
STEP 1 report: inspect listCustomers and the customers page. (a) which per-loan fields exist where `outstanding` is computed (category, frequency, nominalAmount, remaining balance, id) and whether outstanding is a sum of per-loan values already computed there; (b) whether that per-loan balance equals the loan detail page "Remaining balance" for Thavanai, Monthly Vatti and Run Vatti (incl. pending interest). If they differ, or per-loan balance is not already computed per loan, STOP and tell me. (c) propose the minimal mapping: add activeLoanSummaries: { id, category, frequency, nominalAmount, balance }[] to CustomerListRow from values already computed (same serialization as outstanding); leave outstanding, totalLoans, activeLoans, singleActiveLoanId byte-identical; no new queries or formulas.
STEP 2 UI (after go): label helper (presentation only, plus small unit test): THAVANAI+DAILY/WEEKLY/MONTHLY -> "Daily/Weekly/Monthly Thavanai"; MONTHLY_VATTI -> "Monthly Vatti"; WEEKLY_RUN_VATI+DAILY/WEEKLY/MONTHLY -> "Daily/Weekly/Monthly Run Vatti".
Mobile card, not a link: header = 40px initial avatar (first grapheme via Intl.Segmenter/Array.from) | name (bold, truncate) + phone as tel: link, no separate phone button | right block by state. Archived chip inline only when archived. Hide ".00" when no paise; no money arithmetic in components.
- A, exactly 1 active loan: right = "Loan ₹30,000" (text-xs muted) above "Bal ₹27,200" (text-xl font-semibold). Bottom row right-aligned: Collect (size="lg", link /loans/{id}?pay=1) + WhatsApp icon + Eye icon (min-h-11 min-w-11, aria-label). Bottom-left: one category pill only when >1 loan module enabled (getActiveLoanCategoryPermissions).
- B, 2+ active loans: right = pill "N Active Loans", NO combined total. Below a subtle divider one compact line per active loan (label left, "₹30,000 -> Bal ₹18,000" right, may wrap), max 3 lines then "+N more". Bottom row: Collect + WhatsApp + Eye. Collect opens a small client picker Dialog (default single x), title "Collect from which loan?", one Link per loan (min-h-11) to /loans/{id}?pay=1 showing label and Bal.
- C, no active loans: right = flex-col items-end: muted pill "No Active Loans" above an Eye icon button. No amount, no Collect, no bottom row.
WhatsApp via existing whatsapp.ts helper (bare chat, hidden if no valid mobile). Desktop table: Balance cell same 3 states as text (single "Bal ₹x", multiple "N Active Loans", none "-"); keep Mobile column; Actions = View. Search/filters/pagination/testids untouched.

## PHASE 2: LoanForm and loan-create flow
Files: loan-form.tsx, LoanCreateDialog, customer-create-dialog.tsx, customer-form.tsx. Default form shows 4-5 essentials per category; everything else in ONE "Advanced Options" <details>.
- THAVANAI: customer, amount, deduction, frequency, installment amount. MONTHLY_VATTI: customer, amount, rate %, start date, collection day. WEEKLY_RUN_VATI: customer, amount, rate, frequency, start date.
- Advanced: installment count, first due, start/disbursement date, interest type, maturity, principal arrangement, unpaid-interest handling, deduction (vatti), notes, terms (per category).
- Advanced stays mounted (details, not conditional render). It auto-opens when any field inside has a validation error (react-hook-form errors), user can still toggle.
- Any field the validation requires with no default stays visible. Field names, defaults, validation, submit payload byte-identical.
- runVatiFlexibleDays ON: the rate field and its "daily rate" explanation stay next to the rate input, never in Advanced. allowedRunVatiFrequencies respected. Category choices only for enabled modules.
- Show a "net in hand" line only if the form already computes it via money.ts; add no new arithmetic.
- Keep "Create first loan immediately" flow, sticky footer, Indian currency input, single x, text-base inputs, Tamil sub-labels only for key nouns.

## PHASE 3: PaymentForm
File: payment-form.tsx (+ payment-dialog.tsx only if needed). Essentials: Amount, Payment type (Vatti/Run Vatti only; chips, same default as today), Mode chips (CASH default). "Advanced Options" <details> (mounted, auto-open on error): payment date, notes.
Untouched: idempotency key creation (per dialog open), submit-disable logic, recordPaymentAction payload, allocation/overpayment validation, FULL_SETTLEMENT computed amounts, the post-payment toast. With runVatiFlexibleDays ON keep the paid/pending days breakdown beside the amount. One x. Do not rewrite server error text.

## PHASE 4: Remaining tenant-side sweep
Files: fund-partners-dashboard.tsx (only when enableCapitalLedger, keep gating and all calc untouched: top 3-4 KPIs visible, partner rows = name + net capital + status, ledger and monthly split in <details>), entry-management-client.tsx, entry-edit-dialogs.tsx (single x per dialog, confirm flows unchanged), reports/page.tsx, report-form.tsx, settings/page.tsx, login/page.tsx. Then run: Get-ChildItem src -Recurse -Include *.ts,*.tsx | Select-String -Pattern "text-\[(9|10|11)px\]|text-\[0\.[0-6]" and list every remaining hit outside platform-admin; fix those too.

## PHASE 5: Polish, docs, audit (no plan step needed)
- Loans table: remove the "-" shown in the Status cell for plain ACTIVE (leave empty).
- Consistency pass: card p-4, no nested cards, button sizes, no raw enums on main cards.
- Update PROJECT_CONTEXT.md: tamilHelperLabels default is true in Demo; add a short "UI conventions" section (12px minimum, native <details> pattern, 3-data-points rule, Advanced Options pattern, single x); document CustomerListRow.singleActiveLoanId / activeLoanSummaries as presentation-only read fields.
- Final report: tenant-side tiny-text count (target 0), platform-admin count deliberately left, every service exception, every place a spec conflicted with a flag/validation rule, all three checks green.