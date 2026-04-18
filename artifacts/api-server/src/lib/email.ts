import { AgentMailClient } from "agentmail";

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

const FROM_NAME = "Family Cart OS";
const INBOX_USERNAME = "familycart-invites";

let clientPromise: Promise<{
  client: AgentMailClient;
  inboxId: string;
} | null> | null = null;

export function buildDeepJoinLink(
  inviteCode: string,
  memberName?: string,
): string {
  const params = new URLSearchParams({ code: inviteCode });
  if (memberName && memberName.trim()) params.set("name", memberName.trim());
  return `familycart://join?${params.toString()}`;
}

function getPublicBaseUrl(): string | null {
  const explicit = process.env["PUBLIC_APP_URL"]?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const replitDomains = process.env["REPLIT_DOMAINS"]?.trim();
  if (replitDomains) {
    const first = replitDomains.split(",")[0]?.trim();
    if (first) return `https://${first}`;
  }
  const dev = process.env["REPLIT_DEV_DOMAIN"]?.trim();
  if (dev) return `https://${dev}`;
  return null;
}

export function buildWebJoinLink(
  inviteCode: string,
  memberName?: string,
): string {
  const base = getPublicBaseUrl();
  const params = new URLSearchParams({ code: inviteCode });
  if (memberName && memberName.trim()) params.set("name", memberName.trim());
  // When no public URL is configured, fall back to the deep link directly so
  // the email still works on devices that have the app installed.
  if (!base) return buildDeepJoinLink(inviteCode, memberName);
  return `${base}/api/invite?${params.toString()}`;
}

function buildBody(input: InviteEmailInput) {
  const subject = `${input.inviterName} invited you to ${input.householdName}`;
  const webLink = buildWebJoinLink(input.inviteCode, input.toName);
  const deepLink = buildDeepJoinLink(input.inviteCode, input.toName);
  const text = [
    `Hi${input.toName ? ` ${input.toName}` : ""},`,
    "",
    `${input.inviterName} just set up "${input.householdName}" in Family Cart OS and added you as a member.`,
    "",
    `Tap this link to open the app and join with one tap${
      input.toName ? ` as ${input.toName}` : ""
    }:`,
    "",
    `    ${webLink}`,
    "",
    `If you already have the app installed, you can also open it directly:`,
    "",
    `    ${deepLink}`,
    "",
    `If the link doesn't open, open the app, choose "Join household", and enter this invite code:`,
    "",
    `    ${input.inviteCode}`,
    "",
    `Use the name "${input.toName ?? "the name your inviter added for you"}" so the app can match you to the right profile.`,
    "",
    "— Family Cart OS",
  ].join("\n");
  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2937;font-size:15px;line-height:1.5">
      <p>Hi${input.toName ? ` ${escapeHtml(input.toName)}` : ""},</p>
      <p><strong>${escapeHtml(input.inviterName)}</strong> just set up
      <strong>${escapeHtml(input.householdName)}</strong> in Family Cart OS and added you as a member.</p>
      <p>
        <a href="${escapeHtml(webLink)}"
           style="display:inline-block;background:#1e3a2a;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:999px">
          Tap to join${input.toName ? ` as ${escapeHtml(input.toName)}` : ""}
        </a>
      </p>
      <p style="color:#6b7280;font-size:13px">
        The link will open the app and prefill your invite code${
          input.toName ? ` and name` : ""
        }. If you don't have the app yet, the page will show you how to install it.
      </p>
      <p style="color:#6b7280;font-size:13px">Or enter this invite code manually after opening <em>Join household</em> in the app:</p>
      <p style="font-size:22px;letter-spacing:2px;font-weight:700;background:#f3f4f6;padding:12px 16px;border-radius:8px;display:inline-block">
        ${escapeHtml(input.inviteCode)}
      </p>
      <p style="color:#6b7280;font-size:13px">Use the name <strong>${escapeHtml(
        input.toName ?? "the one your inviter added for you",
      )}</strong> so the app can match you to the right profile.</p>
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

async function ensureClient(): Promise<{
  client: AgentMailClient;
  inboxId: string;
} | null> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const apiKey = process.env["AGENTMAIL_API_KEY"]?.trim();
      if (!apiKey) return null;
      const client = new AgentMailClient({ apiKey });

      const configuredInboxId = process.env["AGENTMAIL_INBOX_ID"]?.trim();
      if (configuredInboxId) {
        // Validate the configured inbox is real and usable so we fail fast
        // at startup instead of per-invite at send time.
        try {
          await client.inboxes.get(configuredInboxId);
          return { client, inboxId: configuredInboxId };
        } catch (err) {
          logger.error(
            { err, configuredInboxId },
            "agentmail_inbox_id_invalid (AGENTMAIL_INBOX_ID does not resolve; falling back to discovery)",
          );
        }
      }

      // No (valid) stored inbox — list existing ones and reuse, otherwise create.
      let inboxId: string | null = null;
      let listFailed = false;
      try {
        const list = await client.inboxes.list();
        const items = (list as { inboxes?: { inboxId: string; email: string }[] })
          .inboxes;
        const preferred = items?.find((i) =>
          i.email?.toLowerCase().startsWith(`${INBOX_USERNAME}@`),
        );
        if (preferred) {
          inboxId = preferred.inboxId;
        } else if (items && items.length > 0) {
          // Reuse the first available inbox so the account's per-plan inbox
          // quota doesn't block invite delivery.
          inboxId = items[0]!.inboxId;
        }
      } catch (err) {
        listFailed = true;
        logger.warn({ err }, "agentmail_list_inboxes_failed");
      }

      if (!inboxId) {
        // Even when list() failed transiently, still try to create — the
        // create call may succeed and unblock invite delivery.
        try {
          const created = await client.inboxes.create({
            username: INBOX_USERNAME,
            displayName: FROM_NAME,
          });
          inboxId = created.inboxId;
        } catch (err) {
          if (listFailed) {
            throw new Error(
              "agentmail_no_inbox_available: could not list or create an inbox",
            );
          }
          throw err;
        }
      }

      logger.info(
        { inboxId },
        "agentmail_inbox_ready — set AGENTMAIL_INBOX_ID env var to this value to skip discovery on future restarts",
      );
      return { client, inboxId };
    })().catch((err) => {
      // Reset so a future call can retry, but log the failure now.
      logger.error({ err }, "agentmail_init_failed");
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

export async function verifyEmailConfigAtStartup(): Promise<void> {
  const apiKey = process.env["AGENTMAIL_API_KEY"]?.trim();
  if (!apiKey) {
    logger.error(
      "AGENTMAIL_API_KEY is not set — invite emails will fail until it is configured.",
    );
    return;
  }
  try {
    const ready = await ensureClient();
    if (ready) {
      logger.info(
        { inboxId: ready.inboxId },
        "agentmail_configured",
      );
    }
  } catch (err) {
    logger.error({ err }, "agentmail_startup_check_failed");
  }
}

export async function sendInviteEmail(input: InviteEmailInput): Promise<void> {
  const ready = await ensureClient().catch(() => null);
  if (!ready) {
    logger.warn(
      { to: input.to, householdName: input.householdName },
      "invite_email_not_configured",
    );
    throw new EmailNotConfiguredError();
  }

  const { subject, text, html } = buildBody(input);
  const toAddress = input.toName
    ? `${input.toName} <${input.to}>`
    : input.to;

  await ready.client.inboxes.messages.send(ready.inboxId, {
    to: [toAddress],
    subject,
    text,
    html,
  });

  logger.info(
    {
      to: input.to,
      householdName: input.householdName,
      inboxId: ready.inboxId,
    },
    "invite_email_sent",
  );
}
