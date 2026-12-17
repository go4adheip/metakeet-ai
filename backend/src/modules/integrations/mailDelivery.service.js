import { decryptTokenPayload } from "./oauth.service.js";

/**
 * Sends a user-approved follow-up email via authenticated Gmail API or
 * Microsoft Graph Outlook API. Never sends without a verified OAuth token.
 */
export async function sendEmailViaProvider({
  provider,
  encryptedToken,
  recipients,
  subject,
  body,
}) {
  const tokenData = decryptTokenPayload(encryptedToken);
  if (!tokenData?.access_token) {
    throw new Error(`No valid OAuth access token stored for ${provider}.`);
  }

  if (provider === "Outlook") {
    const res = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          subject,
          body: { contentType: "Text", content: body },
          toRecipients: recipients.map((address) => ({
            emailAddress: { address },
          })),
        },
        saveToSentItems: true,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Microsoft Graph sendMail failed (${res.status}): ${errText}`);
    }
    return { provider: "Outlook", delivered: true };
  }

  if (provider === "Gmail") {
    const rawMime = [
      `To: ${recipients.join(", ")}`,
      `Subject: ${subject}`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      body,
    ].join("\r\n");

    const rawEncoded = Buffer.from(rawMime, "utf8").toString("base64url");
    const res = await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw: rawEncoded }),
      }
    );
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gmail API send failed (${res.status}): ${errText}`);
    }
    return { provider: "Gmail", delivered: true };
  }

  throw new Error(`Unsupported mail provider: ${provider}`);
}
