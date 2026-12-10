import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type MoneyInput = string | number | Decimal | { toString(): string };

export const MAX_AMOUNT = new Decimal("99999999999.99");

export function D(value: MoneyInput): Decimal {
  if (value instanceof Decimal) return value;
  return new Decimal(value.toString());
}

/**
 * Lenient Decimal parser for boundary inputs that may be blank, null, `NaN`, or
 * otherwise invalid (form fields, legacy control JSON, partially hydrated rows).
 * Invalid values resolve to `0` instead of throwing `DecimalError`, so previews
 * and re-basing maths never crash on a half-typed value.
 */
export function safeD(value: MoneyInput | null | undefined): Decimal {
  if (value === null || value === undefined) return new Decimal(0);
  if (value instanceof Decimal) return value.isFinite() ? value : new Decimal(0);
  try {
    const parsed = new Decimal(typeof value === "string" ? value.trim() || "0" : value.toString());
    return parsed.isFinite() ? parsed : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

export function money(value: MoneyInput): string {
  return D(value).toFixed(2);
}

export function sumMoney(values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, value) => acc.plus(D(value)), new Decimal(0));
}

export function isPositive(value: MoneyInput): boolean {
  return D(value).gt(0);
}

export function isValidMoneyInput(value: string): boolean {
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(value.trim())) return false;
  const d = D(value);
  return d.gt(0) && d.lte(MAX_AMOUNT);
}

export function formatINR(value: MoneyInput, options?: { decimals?: boolean }): string {
  const decimals = options?.decimals ?? true;
  const d = D(value);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
  }).format(d.toNumber());
}

export function formatNumberIN(value: MoneyInput, decimals = 2): string {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(D(value).toNumber());
}

export function formatAmountPlain(value: MoneyInput, decimals = 2): string {
  return D(value).toFixed(decimals);
}

export function toNumberForChart(value: MoneyInput): number {
  return Number(D(value).toFixed(2));
}

export function percent(part: MoneyInput, total: MoneyInput): number {
  const t = D(total);
  if (t.lte(0)) return 0;
  return Number(D(part).div(t).times(100).toFixed(1));
}

/**
 * Formats an applicable installment or due amount as a clean numeric placeholder
 * (e.g. "1500.00" -> "1500", "1250.50" -> "1250.50"). Returns "" if zero/invalid.
 */
export function formatInstallmentPlaceholder(value?: MoneyInput | null): string {
  if (value === null || value === undefined || value === "") return "";
  try {
    const d = D(value);
    if (!d.isFinite() || d.lte(0)) return "";
    const fixed = d.toFixed(2);
    return fixed.endsWith(".00") ? fixed.slice(0, -3) : fixed;
  } catch {
    return "";
  }
}

/**
 * Sanitizes a user-edited or pasted currency string into a clean numeric value
 * (digits + optional decimal point with up to 2 decimal places, max 11 integer digits).
 */
export function sanitizeIndianCurrencyRaw(value: string): string {
  const filtered = value.replace(/[^0-9.]/g, "");
  if (!filtered) return "";

  const dotIdx = filtered.indexOf(".");
  if (dotIdx === -1) {
    return filtered.replace(/^0+(?=\d)/, "").slice(0, 11);
  }

  const intPartRaw = filtered.slice(0, dotIdx).replace(/^0+(?=\d)/, "").slice(0, 11);
  const intPart = intPartRaw === "" ? "0" : intPartRaw;
  const decPart = filtered.slice(dotIdx + 1).replace(/\./g, "").slice(0, 2);
  return `${intPart}.${decPart}`;
}

/**
 * Formats a numeric string for live display inside an Indian currency input (₹1,00,000),
 * preserving trailing decimal separators and fractional digits while typing.
 */
export function formatIndianCurrencyDisplay(value?: string | null): string {
  if (!value) return "";
  const clean = sanitizeIndianCurrencyRaw(value);
  if (!clean) return "";

  const dotIdx = clean.indexOf(".");
  const intPart = dotIdx === -1 ? clean : clean.slice(0, dotIdx);
  const decSuffix = dotIdx === -1 ? "" : clean.slice(dotIdx);
  const formattedInt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Number(intPart || "0"));
  return `₹${formattedInt}${decSuffix}`;
}
