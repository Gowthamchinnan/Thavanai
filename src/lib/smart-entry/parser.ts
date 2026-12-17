import { addDaysISO } from "@/lib/dates";

export type SmartEntryKind =
  | "COLLECTION"
  | "INTEREST"
  | "PARTIAL"
  | "SETTLEMENT"
  | "MISSED"
  | "BALANCE_CHECK";

export type SmartEntryMode = "CASH" | "UPI" | "BANK_TRANSFER" | "OTHER";

export type SmartEntryCategoryHint = "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";

export interface ParsedSmartEntry {
  kind: SmartEntryKind;
  rawText: string;
  customerQuery: string | null;
  amount: string | null;
  dateISO: string;
  dateHint: "today" | "yesterday" | "tomorrow" | null;
  mode: SmartEntryMode | null;
  categoryHint: SmartEntryCategoryHint | null;
  note: string;
}

export interface SmartParseResult {
  entries: ParsedSmartEntry[];
  isBatch: boolean;
}

// --- Tamil numeral words (the ones a lender actually speaks) -----------------
const TAMIL_NUMBERS: Record<string, number> = {
  ஒரு: 1, ஒன்று: 1, ஒன்னு: 1,
  இரண்டு: 2, ரெண்டு: 2, இரு: 2,
  மூன்று: 3, மூணு: 3,
  நான்கு: 4, நாலு: 4,
  ஐந்து: 5, அஞ்சு: 5,
  ஆறு: 6,
  ஏழு: 7, எழு: 7,
  எட்டு: 8,
  ஒன்பது: 9,
  பத்து: 10,
  நூறு: 100,
  இருநூறு: 200,
  முந்நூறு: 300,
  நானூறு: 400,
  ஐந்நூறு: 500,
  அறுநூறு: 600,
  எழுநூறு: 700,
  ஏழுநூறு: 700,
  எண்ணூறு: 800,
  தொள்ளாயிரம்: 900,
  ஆயிரம்: 1000,
  ஆயிரத்து: 1000,
};

const DATE_PATTERNS: { hint: NonNullable<ParsedSmartEntry["dateHint"]>; re: RegExp }[] = [
  { hint: "yesterday", re: /நேத்து|நேற்று|nethu|netru|yesterday/ },
  { hint: "tomorrow", re: /நாளைக்கு|நாளை|naaliku|naalaiku|tomorrow/ },
  { hint: "today", re: /இன்னைக்கு|இன்று|iniku|innaiku|inniku|today/ },
];

const MODE_PATTERNS: { mode: SmartEntryMode; re: RegExp }[] = [
  { mode: "UPI", re: /gpay|g pay|google pay|phonepe|phone pe|paytm|upi|online/ },
  { mode: "BANK_TRANSFER", re: /bank|வங்கி/ },
  { mode: "CASH", re: /cash|ரொக்கம்|ரொக்கமா|கையில|kaiyila|rokkam/ },
];

const CATEGORY_PATTERNS: { hint: SmartEntryCategoryHint; re: RegExp }[] = [
  { hint: "WEEKLY_RUN_VATI", re: /run ?vati|run ?vatti|நாள் வட்டி/ },
  { hint: "MONTHLY_VATTI", re: /vatti|vati|வட்டி|interest/ },
  { hint: "THAVANAI", re: /thavanai|தவணை|installment|instalment/ },
];

const MISSED_RE = /tharala|தரல|varala|வரல|kudukkala|கொடுக்கல|not paid|no payment|missed|skip/;
const SETTLEMENT_RE = /full|settle|முடிச்ச|mudich|close pann/;
const PARTIAL_RE = /matum|மட்டும்|only|partial|half|konjam|கொஞ்சம்/;
const INTEREST_RE = /vatti|vati|வட்டி|interest/;
const ENQUIRY_RE = /balance|பாக்கி|எவ்வளவு|evlo|evvalavu|how much|pending/;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[?!.;:"'“”‘’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parses spoken Tamil money words: எழுநூறு → 700, ஆயிரம் → 1000, ரெண்டு ஆயிரம் → 2000. */
export function parseTamilAmount(text: string): number | null {
  let total = 0;
  let pendingUnit = 0;
  let found = false;

  for (const token of text.split(/\s+/)) {
    const value = TAMIL_NUMBERS[token];
    if (value === undefined) continue;
    found = true;
    if (token === "ஆயிரம்" || token === "ஆயிரத்து") {
      total += (pendingUnit || 1) * 1000;
      pendingUnit = 0;
      continue;
    }
    if (value >= 100) {
      total += value;
      pendingUnit = 0;
      continue;
    }
    pendingUnit += value;
  }

  total += pendingUnit;
  return found && total > 0 ? total : null;
}

function extractAmount(text: string): number | null {
  const arabic = [...text.matchAll(/(?:₹|rs\.?|ரூபாய்|ரூ|rupees?)?\s*(\d{1,9}(?:,\d{2,3})*(?:\.\d{1,2})?)/g)]
    .map((match) => Number(match[1]!.replace(/,/g, "")))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (arabic.length) return Math.max(...arabic);
  return parseTamilAmount(text);
}

function detectDateHint(text: string): ParsedSmartEntry["dateHint"] {
  for (const { hint, re } of DATE_PATTERNS) {
    if (re.test(text)) return hint;
  }
  return null;
}

function detectMode(text: string): SmartEntryMode | null {
  for (const { mode, re } of MODE_PATTERNS) {
    if (re.test(text)) return mode;
  }
  return null;
}

function detectCategory(text: string): SmartEntryCategoryHint | null {
  for (const { hint, re } of CATEGORY_PATTERNS) {
    if (re.test(text)) return hint;
  }
  return null;
}

function detectKind(text: string, amount: number | null): SmartEntryKind {
  if (amount === null && (ENQUIRY_RE.test(text) || /(enna|என்ன)\s*$/.test(text))) return "BALANCE_CHECK";
  if (MISSED_RE.test(text)) return "MISSED";
  if (amount === null && /நாளைக்கு|naaliku|tomorrow/.test(text)) return "MISSED";
  if (SETTLEMENT_RE.test(text)) return "SETTLEMENT";
  if (INTEREST_RE.test(text)) return PARTIAL_RE.test(text) ? "PARTIAL" : "INTEREST";
  if (PARTIAL_RE.test(text)) return "PARTIAL";
  return "COLLECTION";
}

const NAME_STOP_WORDS = new Set<string>([
  ...Object.keys(TAMIL_NUMBERS),
  "iniku", "innaiku", "inniku", "today", "nethu", "netru", "yesterday", "naaliku", "naalaiku", "tomorrow",
  "இன்னைக்கு", "இன்று", "நேத்து", "நேற்று", "நாளைக்கு", "நாளை",
  "thavanai", "தவணை", "vatti", "vati", "வட்டி", "interest", "loan", "கடன்", "kadam", "installment", "instalment",
  "paid", "pay", "kuduthan", "kuduthutan", "kuduthar", "கொடுத்தான்", "கொடுத்துட்டான்", "குடுத்தான்",
  "pannitan", "பண்ணிட்டான்", "பண்ணான்",
  "matum", "மட்டும்", "only", "partial", "half", "konjam", "கொஞ்சம்",
  "full", "settle", "settled", "amount", "முடிச்சிட்டான்", "முடிச்சான்", "mudichitan",
  "tharala", "தரல", "varala", "வரல", "kudukkala", "கொடுக்கல", "missed", "skip", "not",
  "balance", "பாக்கி", "evlo", "evvalavu", "எவ்வளவு", "enna", "என்ன", "how", "much", "pending",
  "cash", "ரொக்கம்", "கையில", "kaiyila", "gpay", "upi", "online", "bank", "வங்கி", "phonepe", "paytm", "google",
  "iruku", "இருக்கு", "rupees", "rupee", "ரூபாய்", "ரூ", "rs", "and", "மற்றும்",
]);

const NAME_STOP_PREFIXES = ["கொடுத்த", "kuduth", "பண்ண", "pann", "முடிச்ச", "mudich"];

function extractCustomerQuery(text: string): string | null {
  const tokens = text
    .replace(/\d[\d,.]*/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1)
    .filter((token) => !NAME_STOP_WORDS.has(token))
    .filter((token) => !NAME_STOP_PREFIXES.some((prefix) => token.startsWith(prefix)));

  if (!tokens.length) return null;
  return tokens.slice(0, 3).join(" ");
}

function parseSingle(text: string, rawText: string, todayISO: string): ParsedSmartEntry {
  const amount = extractAmount(text);
  const dateHint = detectDateHint(text);
  const mode = detectMode(text);
  const categoryHint = detectCategory(text);
  const kind = detectKind(text, amount);
  const customerQuery = extractCustomerQuery(text);

  const notes: string[] = [];
  if (kind === "MISSED") {
    notes.push(
      dateHint === "tomorrow"
        ? "No payment recorded - follow up tomorrow."
        : "No payment recorded - follow up with the customer.",
    );
  }
  if (kind === "SETTLEMENT") notes.push("Confirm the full remaining balance before saving.");
  if (kind === "BALANCE_CHECK") notes.push("Read-only summary - nothing will be saved.");

  return {
    kind,
    rawText,
    customerQuery,
    amount: amount === null ? null : amount.toFixed(2),
    dateISO: dateHint === "yesterday" ? addDaysISO(todayISO, -1) : todayISO,
    dateHint,
    mode,
    categoryHint,
    note: notes.join(" "),
  };
}

function splitBatch(text: string): string[] {
  const parts = text
    .split(/,(?!\d)|மற்றும்|\band\b/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return [text];
  const withAmount = parts.filter((part) => extractAmount(part) !== null);
  return withAmount.length >= 2 ? parts : [text];
}

export function parseSmartEntry(rawText: string, todayISO: string): SmartParseResult {
  const text = normalize(rawText);
  if (!text) {
    return {
      entries: [parseSingle("", rawText, todayISO)],
      isBatch: false,
    };
  }
  const parts = splitBatch(text);
  return {
    entries: parts.map((part) => parseSingle(part, rawText, todayISO)),
    isBatch: parts.length > 1,
  };
}

// --- Fuzzy customer matching ------------------------------------------------
function cleanName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\u0B80-\u0BFF\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  let previous = Array.from({ length: cols }, (_, index) => index);
  for (let i = 1; i < rows; i += 1) {
    const current = [i];
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost);
    }
    previous = current;
  }
  return previous[cols - 1]!;
}

/** 0 = no match, 1 = exact. Tolerant of prefixes and small typos. */
export function scoreCustomerMatch(query: string, fullName: string): number {
  const q = cleanName(query);
  const n = cleanName(fullName);
  if (!q || !n) return 0;
  if (n === q) return 1;
  if (n.includes(q)) return 0.9;

  const nTokens = n.split(" ");
  let best = 0;
  for (const qToken of q.split(" ")) {
    for (const nToken of nTokens) {
      if (nToken === qToken) best = Math.max(best, 0.85);
      else if (nToken.startsWith(qToken) || qToken.startsWith(nToken)) best = Math.max(best, 0.7);
      else if (levenshtein(qToken, nToken) <= Math.max(1, Math.floor(nToken.length / 4))) best = Math.max(best, 0.5);
    }
  }
  return best;
}
