import "server-only";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends an email.
 * - With RESEND_API_KEY set: sends through Resend.
 * - Without it, outside production: prints the message to the server log so
 *   links can be followed during development and tests (dev mailer).
 * - Without it, in production: fails, so tokens never end up in logs.
 */
export async function sendMail(message: MailMessage): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (apiKey) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.MAIL_FROM ?? "Sarvix Core <no-reply@example.com>",
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });
    if (!response.ok) {
      throw new Error(`Email provider rejected the message (${response.status})`);
    }
    return;
  }

  if (process.env.APP_ENV === "production") {
    throw new Error("Email is not configured: set RESEND_API_KEY and MAIL_FROM.");
  }

  devOutbox.push({ ...message, sentAt: new Date() });
  if (devOutbox.length > 50) devOutbox.shift();
  console.info(`[dev-mailer] To: ${message.to}\n[dev-mailer] Subject: ${message.subject}\n${message.text}\n`);
}

/** Recent messages from the dev mailer; used by tests. Always empty in production. */
export const devOutbox: Array<MailMessage & { sentAt: Date }> = [];
