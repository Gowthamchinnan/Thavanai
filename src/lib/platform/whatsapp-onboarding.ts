export type WhatsAppOnboardingLanguage = "ta" | "en";

export interface OnboardingEnabledFeatures {
  thavanai?: boolean;
  vatti?: boolean;
  runVati?: boolean;
  fundPartners?: boolean;
}

export interface WhatsAppOnboardingInput {
  brandName?: string;
  clientName: string;
  phone?: string | null;
  loginUrl: string;
  userId: string;
  password: string;
  enabledFeatures?: OnboardingEnabledFeatures;
  language?: WhatsAppOnboardingLanguage;
}

/**
 * Normalizes a phone number into digits for `https://wa.me/<digits>`.
 * Automatically prepends `91` for 10-digit Indian numbers (or 11 digits starting with `0`).
 * Returns `null` when no valid dialable digits are present so callers fall back to `https://wa.me/?text=...`.
 */
export function normalizeWhatsAppOnboardingPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  if (digits.length >= 7 && digits.length <= 15) return digits;
  return null;
}

function resolveEnabledFeatureFlags(features?: OnboardingEnabledFeatures) {
  return {
    thavanai: features?.thavanai ?? true,
    vattiOrRunVati: (features?.vatti ?? true) || (features?.runVati ?? false),
    fundPartners: Boolean(features?.fundPartners),
  };
}

/**
 * Builds the bilingual ("ta" | "en") onboarding WhatsApp message branded for GS Portal.
 * Dynamically includes only enabled feature bullets without technical jargon.
 */
export function buildWhatsAppOnboardingMessage(input: WhatsAppOnboardingInput): string {
  const brandName = input.brandName?.trim() || "GS Portal";
  const clientName = input.clientName.trim() || "Customer";
  const language: WhatsAppOnboardingLanguage = input.language ?? "ta";
  const flags = resolveEnabledFeatureFlags(input.enabledFeatures);

  if (language === "en") {
    const featureBullets: string[] = [];
    if (flags.thavanai) {
      featureBullets.push(
        "• *Thavanai (Weekly Installments):* Loan schedule, upfront deduction & automatic balance tracking",
      );
    }
    if (flags.vattiOrRunVati) {
      featureBullets.push(
        "• *Vatti (Monthly & Daily Interest):* Interest calculation, partial payments & live pending balance",
      );
    }
    if (flags.fundPartners) {
      featureBullets.push("• *Fund & Partners:* Partner capital & realized profit sharing");
    }
    featureBullets.push(
      "• *Dashboard & Tracking:* Today's due list, collections, net profit & borrower tracking link",
    );

    return [
      `Welcome *${clientName}* 🙏`,
      `Your *${brandName}* account is ready!`,
      "",
      "Use the details below to log in on your mobile or computer:",
      "",
      `🔗 *Login Link:* ${input.loginUrl}`,
      `👤 *User ID:* ${input.userId}`,
      `🔑 *Password:* ${input.password}`,
      "",
      "✅ *What’s Ready in Your Account:*",
      ...featureBullets,
      "",
      "📌 *Quick Steps to Start:*",
      "1. Log in and add a borrower under *Customers*.",
      "2. Click *Create Loan* right away to record a Thavanai or Vatti loan.",
      "3. Use *Record Payment* whenever you collect money — balances update automatically.",
      "4. Share the *Tracking Link* from the loan page so your borrower can check their own balance anytime.",
      "",
      "🔒 *Security Tip:* Please change your password in *Settings* after your first login.",
    ].join("\n");
  }

  const tamilBullets: string[] = [];
  if (flags.thavanai) {
    tamilBullets.push("• *தவணை (Thavanai):* வாரத் தவணை கடன் & பாக்கி கணக்கு");
  }
  if (flags.vattiOrRunVati) {
    tamilBullets.push("• *வட்டி (Vatti):* மாத வட்டி & நாள் வட்டி கணக்கீடு");
  }
  if (flags.fundPartners) {
    tamilBullets.push("• *பார்ட்னர் கணக்கு (Fund & Partners):* முதலீடு & லாபப் பங்கீடு");
  }
  tamilBullets.push("• *டேஷ்போர்டு & ட்ராக்கிங்:* இன்றைய வசூல், நிகர லாபம் & வாடிக்கையாளர் Tracking Link");

  return [
    `வணக்கம் *${clientName}* 🙏`,
    `*${brandName}*-க்கு உங்களை வரவேற்கிறோம்!`,
    "",
    "உங்கள் கணக்கு (Account) தயாராகிவிட்டது. கீழே உள்ள விவரங்களை வைத்து மொபைல் மற்றும் கம்ப்யூட்டரில் Login செய்து கொள்ளலாம்:",
    "",
    `🔗 *Login Link:* ${input.loginUrl}`,
    `👤 *User ID:* ${input.userId}`,
    `🔑 *Password:* ${input.password}`,
    "",
    "✅ *உங்கள் கணக்கில் உள்ள வசதிகள்:*",
    ...tamilBullets,
    "",
    "📌 *எப்படி பயன்படுத்துவது?*",
    "1. Login செய்து *Customers*-ல் வாடிக்கையாளரைச் சேர்க்கவும்.",
    "2. உடனே *Create Loan* கொடுத்து தவணை அல்லது வட்டி கடனைப் பதிவு செய்யவும்.",
    "3. பணம் வசூலாகும் போது *Record Payment* கொடுத்தால் கணக்கு தானாக Update ஆகும்.",
    "4. கடன் பக்கத்தில் உள்ள *Tracking Link*-ஐ வாடிக்கையாளருக்கு அனுப்பினால் அவர்களே பாக்கியைப் பார்த்துக் கொள்ளலாம்.",
    "",
    "🔒 *பாதுகாப்பு குறிப்பு:* முதல் முறை Login செய்ததும் Settings-ல் உங்கள் Password-ஐ மாற்றிக் கொள்ளவும்.",
  ].join("\n");
}

/**
 * Generates a `https://wa.me/...` share URL with URL-encoded bilingual onboarding message.
 */
export function buildWhatsAppOnboardingUrl(input: WhatsAppOnboardingInput): string {
  const message = buildWhatsAppOnboardingMessage(input);
  const digits = normalizeWhatsAppOnboardingPhone(input.phone);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
