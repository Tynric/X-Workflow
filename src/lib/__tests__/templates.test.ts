import { describe, expect, it } from "vitest";
import { defaultSectionsForAudience } from "@/lib/templates";

describe("english default sections", () => {
  it("uses English claim headings for an English article and keeps the Chinese template", () => {
    const english = defaultSectionsForAudience("tool-review", "en");
    const chinese = defaultSectionsForAudience("tool-review", "zh-CN");
    expect(english.map((section) => section.heading).join(" ")).not.toContain("痛点");
    expect(english[0].heading).toBe("The job this tool actually takes");
    expect(chinese[0].heading).toContain("它到底解决了什么痛点");
  });
});