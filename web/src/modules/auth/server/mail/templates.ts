const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function layout(heading: string, body: string, action?: { label: string; url: string }) {
  const button = action
    ? `<p><a href="${escape(action.url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#2F5BEA;color:#fff;text-decoration:none">${escape(action.label)}</a></p><p style="color:#5B6472;font-size:13px">Or open this link: ${escape(action.url)}</p>`
    : "";
  return `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;color:#14171C"><h2>${escape(heading)}</h2><p>${escape(body)}</p>${button}<p style="color:#5B6472;font-size:13px">If you did not expect this email, you can ignore it.</p></div>`;
}

export function verificationEmail(name: string, url: string) {
  const body = `Hi ${name}, confirm your email address to finish creating your Sarvix Core account. The link expires in 1 hour.`;
  return {
    subject: "Confirm your Sarvix Core email",
    text: `${body}\n\n${url}`,
    html: layout("Confirm your email", body, { label: "Confirm email", url }),
  };
}

export function resetPasswordEmail(name: string, url: string) {
  const body = `Hi ${name}, we received a request to reset your Sarvix Core password. The link expires in 1 hour and can be used once.`;
  return {
    subject: "Reset your Sarvix Core password",
    text: `${body}\n\n${url}`,
    html: layout("Reset your password", body, { label: "Choose a new password", url }),
  };
}

export function passwordChangedEmail(name: string) {
  const body = `Hi ${name}, the password for your Sarvix Core account was just changed. If this was not you, reset your password now and sign out of other devices.`;
  return {
    subject: "Your Sarvix Core password was changed",
    text: body,
    html: layout("Password changed", body),
  };
}
