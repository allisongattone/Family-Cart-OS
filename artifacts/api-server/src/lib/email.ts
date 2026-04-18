import { logger } from "./logger";

export type InviteEmailInput = {
  to: string;
  toName?: string;
  householdName: string;
  inviterName: string;
  inviteCode: string;
};

export class EmailNotConfiguredError extends Error {
  code = "email_not_configured";
  constructor() {
    super("email_not_configured");
  }
}

function emailFrom(): { email: string; name: string } | null {
  const email = process.env.EMAIL_FROM?.trim();
  if (!email) return null;
  const name = process.env.EMAIL_FROM_NAME?.trim() || "Family Cart OS";
  return { email, name };
}

function buildBody(input: InviteEmailInput) {
  const subject = `${input.inviterName} invited you to ${input.householdName}`;
  const text = [
    `Hi${input.toName ? ` ${input.toName}` : ""},`,
    "",
    `${input.inviterName} just set up "${input.householdName}" in Family Cart OS and added you as a member.`,
    "",
    `To join, open the app, choose "Join household", and enter this invite code:`,
    "",
    `    ${input.inviteCode}`,
    "",
    "Use the same name your inviter added for you so the app can match you to the right profile.",
    "",
    "— Family Cart OS",
  ].join("\n");
  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2937;font-size:15px;line-height:1.5">
      <p>Hi${input.toName ? ` ${escapeHtml(input.toName)}` : ""},</p>
      <p><strong>${escapeHtml(input.inviterName)}</strong> just set up
      <strong>${escapeHtml(input.householdName)}</strong> in Family Cart OS and added you as a member.</p>
      <p>To join, open the app, choose <em>Join household</em>, and enter this invite code:</p>
      <p style="font-size:22px;letter-spacing:2px;font-weight:700;background:#f3f4f6;padding:12px 16px;border-radius:8px;display:inline-block">
        ${escapeHtml(input.inviteCode)}
      </p>
      <p style="color:#6b7280;font-size:13px">Use the same name your inviter added for you so the app can match you to the right profile.</p>
      <p style="color:#6b7280;font-size:13px">— Family Cart OS</p>
    </div>`;
  return { subject, text, html };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendViaSendGrid(
  apiKey: string,
  from: { email: string; name: string },
  input: InviteEmailInput,
): Promise<void> {
  const { subject, text, html } = buildBody(input);
  const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [
        {
          to: [
            input.toName
              ? { email: input.to, name: input.toName }
              : { email: input.to },
          ],
          subject,
        },
      ],
      from: { email: from.email, name: from.name },
      content: [
        { type: "text/plain", value: text },
        { type: "text/html", value: html },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`sendgrid_${res.status}: ${body.slice(0, 200)}`);
  }
}

async function sendViaResend(
  apiKey: string,
  from: { email: string; name: string },
  input: InviteEmailInput,
): Promise<void> {
  const { subject, text, html } = buildBody(input);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: `${from.name} <${from.email}>`,
      to: [input.to],
      subject,
      text,
      html,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`resend_${res.status}: ${body.slice(0, 200)}`);
  }
}

export async function sendInviteEmail(input: InviteEmailInput): Promise<void> {
  const from = emailFrom();
  const sendgridKey = process.env.SENDGRID_API_KEY?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();

  if (!from || (!sendgridKey && !resendKey)) {
    logger.warn(
      {
        to: input.to,
        householdName: input.householdName,
      },
      "invite_email_not_configured",
    );
    throw new EmailNotConfiguredError();
  }

  if (sendgridKey) {
    await sendViaSendGrid(sendgridKey, from, input);
  } else if (resendKey) {
    await sendViaResend(resendKey, from, input);
  }

  logger.info(
    {
      to: input.to,
      householdName: input.householdName,
    },
    "invite_email_sent",
  );
}
