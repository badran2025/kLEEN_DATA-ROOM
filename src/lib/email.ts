import nodemailer from "nodemailer";

export interface SendInviteEmailOptions {
  recipientEmail: string;
  recipientName: string;
  projectName: string;
  groupName: string;
  inviteUrl: string;
  inviterName?: string;
  accessStart?: string | null;
  accessEnd?: string | null;
}

/**
 * Creates a nodemailer transporter from environment variables.
 * Supports:
 * - Gmail (by providing SMTP_USER and SMTP_PASS)
 * - Custom SMTP server (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE)
 */
export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
  });
}

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** "mohammed.rabeei" / "Mohammed Rabeei" -> "Mohammed" */
export function firstNameOf(nameOrEmail: string): string {
  const base = nameOrEmail.trim().split("@")[0].split(/[\s._-]+/)[0] || "there";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

const BRAND = "#0498CD";
const NAVY = "#0d2b3e";

/**
 * Builds the responsive, branded invitation email (English design).
 * The project name always comes from the live project settings.
 */
export function renderInviteHtml(opts: SendInviteEmailOptions): string {
  const name = esc(firstNameOf(opts.recipientName || opts.recipientEmail));
  const project = esc(opts.projectName);
  const group = esc(opts.groupName);
  const url = esc(opts.inviteUrl);
  let origin = "";
  try {
    origin = new URL(opts.inviteUrl).origin;
  } catch {
    /* ignore */
  }
  const label = /investor/i.test(opts.groupName) ? "INVESTOR INVITATION" : "DATA ROOM INVITATION";
  const fmt = (d: string) =>
    new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
  const accessPeriod =
    opts.accessStart || opts.accessEnd
      ? `<div style="background:#f1f8fc;border-left:4px solid ${BRAND};padding:12px 16px;margin:20px 0 0;border-radius:4px;font-size:13px;color:#33566b;line-height:1.6;">
           <strong>Access period</strong><br/>
           ${opts.accessStart ? `From: ${esc(fmt(opts.accessStart))}<br/>` : ""}
           ${opts.accessEnd ? `Until: ${esc(fmt(opts.accessEnd))} (Riyadh time)` : "No end date"}
         </div>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>You're invited to the ${project} Data Room</title>
</head>
<body style="margin:0;padding:0;background:#eaf2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${NAVY};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eaf2f7;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
        <tr>
          <td align="center" style="background:${BRAND};padding:28px 24px 22px;">
            <img src="${origin}/kleen-email-logo.png" alt="Kleen" width="210" style="display:block;border:0;max-width:210px;height:auto;margin:0 auto;">
            <div style="color:rgba(255,255,255,0.9);font-size:12px;letter-spacing:2px;margin-top:6px;">SECURE VIRTUAL DATA ROOM</div>
          </td>
        </tr>
        <tr>
          <td style="padding:38px 44px 34px;">
            <div style="color:${BRAND};font-size:13px;font-weight:700;letter-spacing:1px;margin-bottom:10px;">${label}</div>
            <h1 style="margin:0 0 22px;font-size:28px;line-height:1.25;color:${NAVY};font-weight:800;">You're invited to the ${project} Data Room</h1>
            <p style="margin:0 0 16px;font-size:17px;">Dear ${name},</p>
            <p style="margin:0 0 16px;font-size:17px;line-height:1.6;">Kleen has invited you to join its secure virtual data room as a member of the <strong>${group}</strong> group.</p>
            <p style="margin:0;font-size:15px;line-height:1.6;color:#4d6676;">The data room gives you encrypted access to Kleen's financial, legal and investment documents, protected by strict security and confidentiality standards.</p>
            ${accessPeriod}
            <div style="text-align:center;margin:34px 0 30px;">
              <a href="${url}" target="_blank" style="display:inline-block;background:${BRAND};color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;padding:15px 38px;border-radius:10px;">Accept Invitation &amp; Enter Data Room &rarr;</a>
            </div>
            <div style="background:#f1f8fc;border-left:4px solid ${BRAND};padding:14px 18px;font-size:13px;color:#4d6676;line-height:1.6;">
              If the button doesn't work, copy and paste this link into your browser:<br>
              <a href="${url}" style="color:${BRAND};word-break:break-all;">${url}</a>
            </div>
          </td>
        </tr>
        <tr>
          <td align="center" style="background:${NAVY};padding:26px 36px;font-size:12px;line-height:1.7;color:#c3d3dc;">
            This is an automated, confidential message sent by the <strong style="color:#ffffff;">Kleen Data Room</strong> platform. All documents and information shared are subject to the non-disclosure agreement (NDA) and must not be disclosed.
            <div style="margin-top:14px;color:#8aa3b1;">&copy; Kleen. All rights reserved.</div>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Sends the invitation email to a single participant.
 * If SMTP is not configured, logs a message and returns { ok: false, error: "SMTP_NOT_CONFIGURED" }.
 */
export async function sendParticipantInviteEmail(opts: SendInviteEmailOptions): Promise<{ ok: boolean; error?: string }> {
  try {
    const transporter = getTransporter();
    if (!transporter) {
      console.warn(
        `[Email] SMTP is not configured (SMTP_USER / SMTP_PASS missing). Invitation link generated for ${opts.recipientEmail}: ${opts.inviteUrl}`
      );
      return { ok: false, error: "SMTP_NOT_CONFIGURED" };
    }

    const fromAddress = process.env.SMTP_FROM || `"${opts.projectName} Data Room" <${process.env.SMTP_USER}>`;

    await transporter.sendMail({
      from: fromAddress,
      to: opts.recipientEmail,
      subject: `You're invited to the ${opts.projectName} Data Room`,
      html: renderInviteHtml(opts),
    });

    console.log(`[Email] Invitation email sent successfully to ${opts.recipientEmail}`);
    return { ok: true };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error(`[Email] Failed to send email to ${opts.recipientEmail}:`, errorMessage);
    return { ok: false, error: errorMessage };
  }
}

export async function sendOtpEmail(opts: {
  recipientEmail: string;
  recipientName: string;
  projectName: string;
  code: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const transporter = getTransporter();
    if (!transporter) return { ok: false, error: "SMTP_NOT_CONFIGURED" };
    const from = process.env.SMTP_FROM || `"${opts.projectName} Data Room" <${process.env.SMTP_USER}>`;
    await transporter.sendMail({
      from,
      to: opts.recipientEmail,
      subject: `رمز التحقق | Verification code: ${opts.code}`,
      html: `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:14px">
        <h2 style="margin:0 0 12px;color:#111827">${opts.projectName} Data Room</h2>
        <p style="color:#374151;font-size:14px">رمز التحقق الخاص بك / Your verification code:</p>
        <div style="font-size:32px;letter-spacing:8px;font-weight:700;color:#007aff;text-align:center;margin:18px 0">${opts.code}</div>
        <p style="color:#6b7280;font-size:12px">صالح لمدة 10 دقائق. لا تشاركه مع أحد. / Valid for 10 minutes. Never share it.</p>
      </div>`,
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[Email] Failed to send OTP:", msg);
    return { ok: false, error: msg };
  }
}
