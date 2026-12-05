import { describe, expect, it } from "vitest";
import { firstNameOf, renderInviteHtml } from "../src/lib/email";

const base = {
  recipientEmail: "mohammed.rabeei@example.com",
  recipientName: "mohammed.rabeei",
  projectName: "Kleen Series A",
  groupName: "Investor Group",
  inviteUrl: "https://kleen-data-room.netlify.app/?invite=abc123",
};

describe("invite email", () => {
  it("uses the live project name and a friendly first name", () => {
    const html = renderInviteHtml(base);
    expect(html).toContain("You're invited to the Kleen Series A Data Room");
    expect(html).toContain("Dear Mohammed,");
    expect(html).toContain("INVESTOR INVITATION");
    expect(html).toContain("https://kleen-data-room.netlify.app/kleen-email-logo.png");
    expect(html).toContain("?invite=abc123");
  });
  it("escapes html in user-controlled values", () => {
    const html = renderInviteHtml({ ...base, projectName: '<script>alert(1)</script>' });
    expect(html).not.toContain("<script>alert(1)");
  });
  it("derives first names", () => {
    expect(firstNameOf("sara.al-harbi@x.com")).toBe("Sara");
    expect(firstNameOf("Khalid Al-Mansoor")).toBe("Khalid");
  });
});
