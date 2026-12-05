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

/**
 * Builds the responsive, branded HTML email template for invitations.
 */
function renderInviteHtml(opts: SendInviteEmailOptions): string {
  const safeName = opts.recipientName.trim() || opts.recipientEmail.split("@")[0];
  const accessPeriodText =
    opts.accessStart || opts.accessEnd
      ? `<div style="background-color: #f0f7ff; border-left: 4px solid #007aff; padding: 12px 16px; margin: 18px 0; border-radius: 4px; font-size: 13px; color: #1e3a8a;">
           <strong>فترة الوصول المسموحة / Access Period:</strong><br/>
           ${opts.accessStart ? `من / From: ${new Date(opts.accessStart).toLocaleString("ar-SA")}<br/>` : ""}
           ${opts.accessEnd ? `إلى / Until: ${new Date(opts.accessEnd).toLocaleString("ar-SA")}` : "مفتوح / Not set"}
         </div>`
      : "";

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>دعوة للانضمام إلى غرفة بيانات ${opts.projectName}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f5f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f4f5f7; padding: 40px 16px;">
    <tr>
      <td align="center">
        <!-- Main Card -->
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.06); border: 1px solid #e5e7eb;">
          
          <!-- Header Banner -->
          <tr>
            <td style="background-color: #007aff; padding: 32px 28px; text-align: center;">
              <h1 style="margin: 0; color: #ffffff; font-size: 22px; font-weight: 700; letter-spacing: -0.5px;">
                غرفة بيانات ${opts.projectName}
              </h1>
              <div style="color: rgba(255, 255, 255, 0.85); font-size: 13px; margin-top: 6px;">
                KLEEN VIRTUAL DATA ROOM • بوابة المستثمرين الآمنة
              </div>
            </td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding: 36px 32px; text-align: right; direction: rtl;">
              <h2 style="margin: 0 0 16px; font-size: 18px; color: #111827; font-weight: 600;">
                مرحباً ${safeName}،
              </h2>

              <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.6; color: #374151;">
                يسرّنا دعوتك للدخول إلى غرفة البيانات الافتراضية الخاصة بـ <strong>${opts.projectName}</strong> بصفتك عضواً في مجموعة <strong>${opts.groupName}</strong>.
              </p>

              <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #4b5563;">
                تتيح لك غرفة البيانات استعراض المستندات المالية، القانونية، والاستثمارية بشكل مشفر وبأعلى معايير الأمان والسرية.
              </p>

              ${accessPeriodText}

              <!-- CTA Button -->
              <div style="text-align: center; margin: 32px 0;">
                <a href="${opts.inviteUrl}" target="_blank" style="display: inline-block; background-color: #007aff; color: #ffffff; font-size: 15px; font-weight: 600; text-decoration: none; padding: 14px 36px; border-radius: 10px; box-shadow: 0 2px 8px rgba(0, 122, 255, 0.35);">
                  قبول الدعوة والدخول لغرفة البيانات ←
                </a>
              </div>

              <div style="margin-top: 24px; padding-top: 20px; border-top: 1px solid #f3f4f6; font-size: 12px; color: #6b7280; line-height: 1.6; text-align: right;">
                <p style="margin: 0 0 6px;">
                  إذا لم يعمل الزر أعلاه، يمكنك نسخ الرابط التالي ولصقه في المتصفح مباشرة:
                </p>
                <div style="background-color: #f9fafb; padding: 10px 14px; border-radius: 8px; word-break: break-all; direction: ltr; text-align: left; font-family: monospace; font-size: 12px; color: #007aff;">
                  ${opts.inviteUrl}
                </div>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #fafbfc; padding: 20px 32px; border-top: 1px solid #f0f1f3; text-align: center; font-size: 12px; color: #9ca3af;">
              <p style="margin: 0 0 4px;">
                هذه رسالة آلية سرية مرسلة من منصة <strong>Kleen Data Room</strong>.
              </p>
              <p style="margin: 0;">
                جميع المستندات والمعلومات المتداولة مشمولة باتفاقيات عدم الإفصاح (NDA) والسرية التجارية.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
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
      subject: `دعوة لدخول غرفة بيانات ${opts.projectName} | Invitation to ${opts.projectName} Data Room`,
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
