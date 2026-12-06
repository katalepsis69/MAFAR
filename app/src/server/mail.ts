export interface MailResult {
  sent: boolean;
  skipped?: boolean;
  error?: string;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

function maskEmail(email: string): string {
  return email.replace(/^(.).*(@.*)$/, "$1***$2");
}

/**
 * Send a transactional status email via Brevo HTTP API v3 (port 443).
 * Skips cleanly when BREVO_API_KEY or BREVO_SENDER_EMAIL is unset so local
 * development and offline deployments never fail an intake or transition.
 */
export async function sendBrevoEmail(input: {
  toEmail: string;
  toName: string;
  subject: string;
  heading: string;
  lines: string[];
  reqCode: string;
  trackUrl?: string | null;
}): Promise<MailResult> {
  const apiKey = process.env.BREVO_API_KEY?.trim() ?? "";
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim() ?? "";
  const senderName = process.env.BREVO_SENDER_NAME?.trim() || "MAFAR Document Tracking";

  if (!apiKey || !senderEmail) {
    return { sent: false, skipped: true };
  }

  const bodyLines = input.lines
    .map((line) => `<p style="margin: 0 0 12px 0;">${escapeHtml(line)}</p>`)
    .join("");
  const trackSection = input.trackUrl
    ? `<p style="margin: 16px 0 0 0;"><a href="${escapeHtml(input.trackUrl)}" style="color: #1d4e73; font-weight: 600;">Track request status online</a></p>`
    : "";

  const htmlContent = `
<div style="font-family: system-ui, -apple-system, sans-serif; max-width: 560px; margin: 0 auto; color: #18181b; line-height: 1.5;">
  <div style="background-color: #1d4e73; color: #ffffff; padding: 16px 20px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase;">MAFAR Document Management</p>
    <h2 style="margin: 4px 0 0 0; font-size: 18px;">${escapeHtml(input.heading)}</h2>
  </div>
  <div style="border: 1px solid #e4e4e7; border-top: 0; padding: 20px; background: #ffffff;">
    <p style="margin: 0 0 12px 0;">Dear <strong>${escapeHtml(input.toName)}</strong>,</p>
    ${bodyLines}
    <div style="margin: 16px 0; padding: 12px 16px; background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 6px;">
      <p style="margin: 0; font-size: 12px; color: #52525b;">Tracking Code</p>
      <p style="margin: 4px 0 0 0; font-family: ui-monospace, Consolas, monospace; font-size: 18px; font-weight: 700;">${escapeHtml(input.reqCode)}</p>
    </div>
    ${trackSection}
  </div>
</div>`.trim();

  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: input.toEmail, name: input.toName }],
        subject: input.subject,
        htmlContent,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`[mail] Brevo HTTP ${res.status} to ${maskEmail(input.toEmail)}: ${detail.slice(0, 200)}`);
      return { sent: false, error: `HTTP ${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.error(
      `[mail] Brevo request failed for ${maskEmail(input.toEmail)}:`,
      err instanceof Error ? err.message : String(err),
    );
    return { sent: false, error: err instanceof Error ? err.message : "network error" };
  }
}
