import { describe, expect, it } from "vitest";
import { cleanForSpeech, speechChunks } from "./speech";

describe("cleanForSpeech", () => {
  it("drops markdown and list numbers", () => {
    expect(cleanForSpeech("Here are **three** trains:\n\n1. 12618 Mangala\n2. 22656 Ernakulam")).toBe(
      "Here are three trains:. 12618 Mangala. 22656 Ernakulam",
    );
  });

  it("speaks money, codes and railway terms naturally", () => {
    expect(cleanForSpeech("Total ₹2,290 from Delhi (NZM) to Kochi (ERS)")).toBe("Total 2,290 rupees from Delhi to Kochi");
    expect(cleanForSpeech("Rs 3,800 for 10 kg")).toBe("3,800 rupees for 10 kg");
    expect(cleanForSpeech("SL is AVAILABLE 4, 3A is RAC 4, 2A is WL 28")).toBe(
      "sleeper is 4 available, third AC is R A C 4, second AC is waitlist 28",
    );
    expect(cleanForSpeech("arrives 04:30 (+2 days)")).toBe("arrives 04:30, 2 days later");
    expect(cleanForSpeech("arrives 08:05 (+1)")).toBe("arrives 08:05, next day");
  });

  it("never leaves a space before punctuation", () => {
    expect(cleanForSpeech("Which point would you like – Majestic, or Silk Board?")).toBe("Which point would you like, Majestic, or Silk Board?");
  });

  it("leaves ordinary sentences alone", () => {
    expect(cleanForSpeech("Shall I take you to payment?")).toBe("Shall I take you to payment?");
  });
});

describe("speechChunks", () => {
  it("splits into sentences and caps long ones", () => {
    const long = "word ".repeat(80).trim() + ".";
    const chunks = speechChunks(`Hello there. ${long} Bye!`);
    expect(chunks[0]).toBe("Hello there.");
    expect(chunks.at(-1)).toBe("Bye!");
    expect(chunks.every((c) => c.length <= 180)).toBe(true);
  });
});
