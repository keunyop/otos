export const codeMinutes = 5;

export function verificationEmail(code: string, type: string) {
  const instruction =
    type === "change-email"
      ? "Enter this code in OKOS to connect your email address."
      : type === "forget-password"
        ? "Enter this code in OKOS to reset your password."
        : "Enter this code in OKOS to verify your email and sign in.";
  const expiry = `This code expires in ${codeMinutes} minutes.`;
  const safety =
    "Never share this code. If you didn't request it, you can ignore this email.";
  return {
    subject: "Your OKOS verification code",
    text: [instruction, code, expiry, safety].join("\n\n"),
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f8f9f5;color:#152923;font:16px/1.5 Arial,sans-serif">
    <div style="max-width:440px;margin:0 auto;padding:32px 20px">
      <div style="font-size:20px;font-weight:bold;color:#146048">OKOS</div>
      <h1 style="margin:20px 0 8px;font-size:24px">Your verification code</h1>
      <p style="margin:0">${instruction}</p>
      <div dir="ltr" style="margin:20px 0 12px;padding:16px 0;background:#e1efe5;border-radius:10px;text-align:center;font:bold 32px/1.3 monospace;letter-spacing:5px">${code}</div>
      <p style="margin:0;text-align:center;font-weight:bold">${expiry}</p>
      <p style="border-top:1px solid #d7dfd6;margin:24px 0 0;padding-top:16px;font-size:14px;color:#54665e">${safety}</p>
    </div>
  </body>
</html>`,
  };
}
