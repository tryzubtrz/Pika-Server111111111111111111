/**
 * PikaDrop email templates — dark-branded, inline-styled HTML emails.
 * Email clients only support inline styles, so everything is self-contained.
 */

const PRIMARY = "#f59e0b"; // amber — matches default PikaDrop theme

/** Wraps content in the shared dark PikaDrop email shell. */
function shell(appName: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${appName}</title>
</head>
<body style="margin:0;padding:0;background:#0a0a0a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;min-height:100vh;">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">

          <!-- Logo / brand header -->
          <tr>
            <td align="center" style="padding-bottom:28px;">
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);border-radius:20px;padding:16px 28px;text-align:center;">
                    <span style="font-size:28px;font-weight:900;letter-spacing:-1px;color:${PRIMARY};">${appName}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Card -->
          <tr>
            <td style="background:#131313;border:1px solid rgba(255,255,255,0.08);border-radius:24px;padding:36px 32px;">
              ${body}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding-top:24px;">
              <p style="margin:0;font-size:11px;color:#555;letter-spacing:0.5px;">
                This email was sent by ${appName}. If you did not request this, you can safely ignore it.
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
 * Verification-code email.
 * Shows the 6-digit code large and prominent.
 */
export function verificationCodeEmail(opts: {
  appName: string;
  code: string;
  expiresMinutes?: number;
}): string {
  const { appName, code, expiresMinutes = 10 } = opts;

  const body = `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:800;color:#f5f5f5;letter-spacing:-0.5px;">
      Verify your email
    </h1>
    <p style="margin:0 0 28px;font-size:14px;color:#888;line-height:1.6;">
      Enter the code below to complete your ${appName} registration.
      It expires in <strong style="color:#ccc;">${expiresMinutes} minutes</strong>.
    </p>

    <!-- Big code block -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
      <tr>
        <td align="center" style="background:#0d0d0d;border:1px solid rgba(245,158,11,0.3);border-radius:16px;padding:28px 16px;">
          <span style="font-size:52px;font-weight:900;letter-spacing:12px;color:${PRIMARY};font-family:'Courier New',Courier,monospace;">
            ${code}
          </span>
        </td>
      </tr>
    </table>

    <p style="margin:0;font-size:12px;color:#555;line-height:1.6;">
      Do not share this code with anyone. ${appName} will never ask for your code.
    </p>
  `;

  return shell(appName, body);
}

/**
 * Email-change verification code email.
 * Sent to the *new* address; same style as the registration code.
 */
export function emailChangeEmail(opts: {
  appName: string;
  code: string;
  newEmail: string;
  expiresMinutes?: number;
}): string {
  const { appName, code, newEmail, expiresMinutes = 10 } = opts;

  const body = `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:800;color:#f5f5f5;letter-spacing:-0.5px;">
      Confirm your new email
    </h1>
    <p style="margin:0 0 28px;font-size:14px;color:#888;line-height:1.6;">
      You requested to change your ${appName} email address to
      <strong style="color:#ccc;">${newEmail}</strong>.
      Enter the code below to confirm. It expires in
      <strong style="color:#ccc;">${expiresMinutes} minutes</strong>.
      Your old address remains active until you confirm.
    </p>

    <!-- Big code block -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
      <tr>
        <td align="center" style="background:#0d0d0d;border:1px solid rgba(245,158,11,0.3);border-radius:16px;padding:28px 16px;">
          <span style="font-size:52px;font-weight:900;letter-spacing:12px;color:${PRIMARY};font-family:'Courier New',Courier,monospace;">
            ${code}
          </span>
        </td>
      </tr>
    </table>

    <p style="margin:0;font-size:12px;color:#555;line-height:1.6;">
      If you did not request this change, you can safely ignore this email — your current address will stay unchanged.
    </p>
  `;

  return shell(appName, body);
}

/**
 * Password-reset email.
 * Shows a clear CTA button linking to the reset URL.
 */
export function passwordResetEmail(opts: {
  appName: string;
  resetUrl: string;
  expiresHours?: number;
}): string {
  const { appName, resetUrl, expiresHours = 1 } = opts;

  const body = `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:800;color:#f5f5f5;letter-spacing:-0.5px;">
      Reset your password
    </h1>
    <p style="margin:0 0 28px;font-size:14px;color:#888;line-height:1.6;">
      We received a request to reset your ${appName} password.
      Click the button below — the link expires in <strong style="color:#ccc;">${expiresHours} hour</strong>.
    </p>

    <!-- CTA button -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
      <tr>
        <td align="center">
          <a href="${resetUrl}" style="display:inline-block;background:${PRIMARY};color:#000;font-weight:800;font-size:15px;text-decoration:none;border-radius:12px;padding:14px 32px;letter-spacing:0.2px;">
            Reset Password
          </a>
        </td>
      </tr>
    </table>

    <!-- Fallback URL -->
    <p style="margin:0 0 8px;font-size:12px;color:#555;">
      Button not working? Copy and paste this URL into your browser:
    </p>
    <p style="margin:0;font-size:11px;color:#666;word-break:break-all;font-family:'Courier New',Courier,monospace;">
      ${resetUrl}
    </p>
  `;

  return shell(appName, body);
}
