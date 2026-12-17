import { describe, expect, it } from "vitest";
import {
  parseSmartEntry,
  parseTamilAmount,
  scoreCustomerMatch,
} from "@/lib/smart-entry/parser";

const TODAY = "2026-12-17";

function first(text: string) {
  return parseSmartEntry(text, TODAY).entries[0]!;
}

describe("smart entry parser - collections", () => {
  it("parses Tamil Thavanai collection", () => {
    const entry = first("சிவபிரபு இன்னைக்கு தவணை 700 கொடுத்துட்டான்");
    expect(entry.kind).toBe("COLLECTION");
    expect(entry.customerQuery).toBe("சிவபிரபு");
    expect(entry.amount).toBe("700.00");
    expect(entry.dateISO).toBe(TODAY);
    expect(entry.categoryHint).toBe("THAVANAI");
  });

  it("parses Tanglish Thavanai collection", () => {
    const entry = first("Sivaprabhu iniku thavanai 700 kuduthutan");
    expect(entry.kind).toBe("COLLECTION");
    expect(entry.customerQuery).toBe("sivaprabhu");
    expect(entry.amount).toBe("700.00");
    expect(entry.categoryHint).toBe("THAVANAI");
  });

  it("parses short English collection", () => {
    const entry = first("Siva 700 paid");
    expect(entry.kind).toBe("COLLECTION");
    expect(entry.customerQuery).toBe("siva");
    expect(entry.amount).toBe("700.00");
  });
});

describe("smart entry parser - vatti interest", () => {
  it("detects interest payment and GPay mode", () => {
    const entry = first("Ramesh vatti 1500 kuduthutan GPay");
    expect(entry.kind).toBe("INTEREST");
    expect(entry.amount).toBe("1500.00");
    expect(entry.mode).toBe("UPI");
    expect(entry.categoryHint).toBe("MONTHLY_VATTI");
    expect(entry.customerQuery).toBe("ramesh");
  });

  it("parses Tamil vatti interest", () => {
    const entry = first("ரமேஷ் வட்டி 1500");
    expect(entry.kind).toBe("INTEREST");
    expect(entry.customerQuery).toBe("ரமேஷ்");
    expect(entry.amount).toBe("1500.00");
  });
});

describe("smart entry parser - partial, settlement, missed", () => {
  it("parses a partial payment", () => {
    const entry = first("Karthik 500 matum kuduthan balance iruku");
    expect(entry.kind).toBe("PARTIAL");
    expect(entry.amount).toBe("500.00");
    expect(entry.customerQuery).toBe("karthik");
  });

  it("parses Tamil partial payment", () => {
    const entry = first("கார்த்திக் 500 மட்டும்");
    expect(entry.kind).toBe("PARTIAL");
    expect(entry.amount).toBe("500.00");
    expect(entry.customerQuery).toBe("கார்த்திக்");
  });

  it("parses full settlement", () => {
    const entry = first("Mani full amount settle pannitan");
    expect(entry.kind).toBe("SETTLEMENT");
    expect(entry.customerQuery).toBe("mani");
  });

  it("parses Tamil settlement with amount", () => {
    const entry = first("மணி முடிச்சிட்டான் 2000");
    expect(entry.kind).toBe("SETTLEMENT");
    expect(entry.amount).toBe("2000.00");
    expect(entry.customerQuery).toBe("மணி");
  });

  it("marks not-paid without inventing an amount", () => {
    const entry = first("Suresh iniku tharala");
    expect(entry.kind).toBe("MISSED");
    expect(entry.amount).toBeNull();
    expect(entry.customerQuery).toBe("suresh");
  });

  it("parses Tamil missed collection", () => {
    const entry = first("சுரேஷ் இன்னைக்கு வரல");
    expect(entry.kind).toBe("MISSED");
    expect(entry.customerQuery).toBe("சுரேஷ்");
  });

  it("treats a bare tomorrow as a follow-up, not a payment", () => {
    const entry = first("Suresh tomorrow");
    expect(entry.kind).toBe("MISSED");
    expect(entry.dateHint).toBe("tomorrow");
    expect(entry.amount).toBeNull();
  });
});

describe("smart entry parser - dates and modes", () => {
  it("dates a yesterday payment to the previous day", () => {
    const entry = first("Arun nethu 500 kuduthutan");
    expect(entry.dateHint).toBe("yesterday");
    expect(entry.dateISO).toBe("2026-12-16");
    expect(entry.amount).toBe("500.00");
  });

  it("parses Tamil yesterday", () => {
    const entry = first("நேத்து அருண் 500");
    expect(entry.dateHint).toBe("yesterday");
    expect(entry.dateISO).toBe("2026-12-16");
  });

  it("detects cash, bank and UPI modes", () => {
    expect(first("Ramesh 500 cash kuduthutan").mode).toBe("CASH");
    expect(first("Ramesh 500 ரொக்கம்").mode).toBe("CASH");
    expect(first("Ramesh 500 bank").mode).toBe("BANK_TRANSFER");
    expect(first("Ramesh 500 PhonePe").mode).toBe("UPI");
  });
});

describe("smart entry parser - balance enquiry", () => {
  it("parses English balance enquiry", () => {
    const entry = first("Sivaprabhu balance enna?");
    expect(entry.kind).toBe("BALANCE_CHECK");
    expect(entry.customerQuery).toBe("sivaprabhu");
  });

  it("parses Tamil pending enquiry", () => {
    const entry = first("சிவபிரபு பாக்கி எவ்வளவு?");
    expect(entry.kind).toBe("BALANCE_CHECK");
    expect(entry.customerQuery).toBe("சிவபிரபு");
  });
});

describe("smart entry parser - batch and edge cases", () => {
  it("splits two entries in one sentence", () => {
    const result = parseSmartEntry("Siva 500, Kumar 300", TODAY);
    expect(result.isBatch).toBe(true);
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]!.customerQuery).toBe("siva");
    expect(result.entries[0]!.amount).toBe("500.00");
    expect(result.entries[1]!.customerQuery).toBe("kumar");
    expect(result.entries[1]!.amount).toBe("300.00");
  });

  it("leaves the amount empty when it was not spoken", () => {
    const entry = first("Siva paid");
    expect(entry.amount).toBeNull();
  });

  it("handles empty input", () => {
    const result = parseSmartEntry("   ", TODAY);
    expect(result.entries[0]!.customerQuery).toBeNull();
    expect(result.entries[0]!.amount).toBeNull();
  });
});

describe("Tamil numerals", () => {
  it("parses Tamil money words", () => {
    expect(parseTamilAmount("எழுநூறு")).toBe(700);
    expect(parseTamilAmount("ஆயிரம்")).toBe(1000);
    expect(parseTamilAmount("ரெண்டு ஆயிரம்")).toBe(2000);
    expect(parseTamilAmount("ஆயிரத்து ஐந்நூறு")).toBe(1500);
    expect(parseTamilAmount("வணக்கம்")).toBeNull();
  });

  it("uses Tamil numerals when no digits were spoken", () => {
    const entry = first("சிவபிரபு எழுநூறு கொடுத்தான்");
    expect(entry.amount).toBe("700.00");
  });
});

describe("fuzzy customer matching", () => {
  it("scores exact, prefix and typo matches", () => {
    expect(scoreCustomerMatch("Sivaprabhu", "Sivaprabhu")).toBe(1);
    expect(scoreCustomerMatch("siva", "Sivaprabhu")).toBeGreaterThan(0.6);
    expect(scoreCustomerMatch("karthik", "Karthick")).toBeGreaterThan(0.4);
    expect(scoreCustomerMatch("ramesh", "Sivaprabhu")).toBe(0);
  });
});
