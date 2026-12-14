import { describe, expect, it } from "vitest";
import {
  buildWhatsAppOnboardingMessage,
  buildWhatsAppOnboardingUrl,
  normalizeWhatsAppOnboardingPhone,
} from "@/lib/platform/whatsapp-onboarding";

describe("GS Portal Bilingual WhatsApp Onboarding Utility", () => {
  const baseInput = {
    clientName: "Sri Murugan Finance",
    phone: "9876543210",
    loginUrl: "https://portal.example.com/login",
    userId: "owner@murugan.in",
    password: "TempPass#2026",
  };

  it("renders Tamil template by default with GS Portal branding and credentials", () => {
    const msg = buildWhatsAppOnboardingMessage(baseInput);

    expect(msg).toContain("வணக்கம் *Sri Murugan Finance* 🙏");
    expect(msg).toContain("*GS Portal*-க்கு உங்களை வரவேற்கிறோம்!");
    expect(msg).toContain("🔗 *Login Link:* https://portal.example.com/login");
    expect(msg).toContain("👤 *User ID:* owner@murugan.in");
    expect(msg).toContain("🔑 *Password:* TempPass#2026");
    expect(msg).toContain("• *டேஷ்போர்டு & ட்ராக்கிங்:* இன்றைய வசூல், நிகர லாபம் & வாடிக்கையாளர் Tracking Link");
    expect(msg).toContain("🔒 *பாதுகாப்பு குறிப்பு:*");
  });

  it("renders English template with GS Portal header and credentials", () => {
    const msg = buildWhatsAppOnboardingMessage({ ...baseInput, language: "en" });

    expect(msg).toContain("Welcome *Sri Murugan Finance* 🙏");
    expect(msg).toContain("Your *GS Portal* account is ready!");
    expect(msg).toContain("🔗 *Login Link:* https://portal.example.com/login");
    expect(msg).toContain("👤 *User ID:* owner@murugan.in");
    expect(msg).toContain("🔑 *Password:* TempPass#2026");
    expect(msg).toContain("• *Dashboard & Tracking:* Today's due list, collections, net profit & borrower tracking link");
    expect(msg).toContain("🔒 *Security Tip:*");
  });

  it("filters feature bullets dynamically (e.g. Thavanai + Vatti only excludes Fund & Partners)", () => {
    const tamilThavanaiVatti = buildWhatsAppOnboardingMessage({
      ...baseInput,
      language: "ta",
      enabledFeatures: { thavanai: true, vatti: true, runVati: false, fundPartners: false },
    });
    expect(tamilThavanaiVatti).toContain("• *தவணை (Thavanai):*");
    expect(tamilThavanaiVatti).toContain("• *வட்டி (Vatti):*");
    expect(tamilThavanaiVatti).not.toContain("Fund & Partners");
    expect(tamilThavanaiVatti).toContain("டேஷ்போர்டு & ட்ராக்கிங்");

    const englishThavanaiVatti = buildWhatsAppOnboardingMessage({
      ...baseInput,
      language: "en",
      enabledFeatures: { thavanai: true, vatti: true, runVati: false, fundPartners: false },
    });
    expect(englishThavanaiVatti).toContain("• *Thavanai (Weekly Installments):*");
    expect(englishThavanaiVatti).toContain("• *Vatti (Monthly & Daily Interest):*");
    expect(englishThavanaiVatti).not.toContain("• *Fund & Partners:*");

    const withFundPartners = buildWhatsAppOnboardingMessage({
      ...baseInput,
      language: "en",
      enabledFeatures: { thavanai: false, vatti: false, runVati: true, fundPartners: true },
    });
    expect(withFundPartners).not.toContain("• *Thavanai (Weekly Installments):*");
    expect(withFundPartners).toContain("• *Vatti (Monthly & Daily Interest):*");
    expect(withFundPartners).toContain("• *Fund & Partners:*");
  });

  it("normalizes 10-digit Indian phone numbers with 91 and falls back cleanly when omitted", () => {
    expect(normalizeWhatsAppOnboardingPhone("9876543210")).toBe("919876543210");
    expect(normalizeWhatsAppOnboardingPhone("09876543210")).toBe("919876543210");
    expect(normalizeWhatsAppOnboardingPhone("+91 98765 43210")).toBe("919876543210");
    expect(normalizeWhatsAppOnboardingPhone("")).toBeNull();
    expect(normalizeWhatsAppOnboardingPhone(null)).toBeNull();

    const urlWithPhone = buildWhatsAppOnboardingUrl(baseInput);
    expect(urlWithPhone.startsWith("https://wa.me/919876543210?text=")).toBe(true);
    expect(decodeURIComponent(urlWithPhone.split("?text=")[1])).toContain("GS Portal");

    const urlWithoutPhone = buildWhatsAppOnboardingUrl({ ...baseInput, phone: "" });
    expect(urlWithoutPhone.startsWith("https://wa.me/?text=")).toBe(true);
  });

  it("contains zero technical jargon in both Tamil and English templates", () => {
    const taMsg = buildWhatsAppOnboardingMessage({
      ...baseInput,
      language: "ta",
      enabledFeatures: { thavanai: true, vatti: true, runVati: true, fundPartners: true },
    });
    const enMsg = buildWhatsAppOnboardingMessage({
      ...baseInput,
      language: "en",
      enabledFeatures: { thavanai: true, vatti: true, runVati: true, fundPartners: true },
    });

    for (const msg of [taMsg, enMsg]) {
      expect(msg.toLowerCase()).not.toContain("modules");
      expect(msg.toLowerCase()).not.toContain("database");
      expect(msg.toLowerCase()).not.toContain("schema");
      expect(msg.toLowerCase()).not.toContain("prisma");
    }
  });
});
