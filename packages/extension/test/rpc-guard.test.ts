import { describe, expect, it } from "vitest";
import { checkSender } from "../src/background/sw.ts";

const RID = "ext-id";

function sender(overrides: Partial<chrome.runtime.MessageSender>): chrome.runtime.MessageSender {
  return { id: RID, ...overrides } as chrome.runtime.MessageSender;
}

describe("checkSender", () => {
  it("rejects a sender with a different extension id", () => {
    const err = checkSender(sender({ id: "other" }), RID, false);
    expect(err?.code).toBe("FORBIDDEN_SENDER");
  });

  it("allows a non-popup request from the matching extension id", () => {
    expect(checkSender(sender({ tab: { id: 1 } as chrome.tabs.Tab }), RID, false)).toBeNull();
  });

  it("rejects a popup-only request that came from a content-script tab", () => {
    const err = checkSender(sender({ tab: { id: 1 } as chrome.tabs.Tab, url: "https://github.com/x" }), RID, true);
    expect(err?.code).toBe("FORBIDDEN_SENDER");
  });

  it("rejects a popup-only request whose url is not an extension page", () => {
    const err = checkSender(sender({ url: "https://evil.example/" }), RID, true);
    expect(err?.code).toBe("FORBIDDEN_SENDER");
  });

  it("allows a popup-only request from the extension popup page", () => {
    expect(checkSender(sender({ url: `chrome-extension://${RID}/src/popup/index.html` }), RID, true)).toBeNull();
  });
});
