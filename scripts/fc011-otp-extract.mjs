// Extract only from Mailpit's parsed message body fields. Mailpit's API
// defines Text and HTML as the message body strings; metadata (Date, ID,
// MessageID, recipient fields, etc.) must never be searched for numeric tokens.
export function extractOtpFromMailpitMessage(message) {
  const text = typeof message?.Text === 'string' ? message.Text : '';
  const html = typeof message?.HTML === 'string' ? message.HTML : '';
  const htmlText = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
  const body = [text, htmlText].filter(Boolean).join('\n');
  if (!body) return null;

  // Prefer a code explicitly associated with the email's OTP wording.
  const contextual = body.match(/(?:code|otp|token|verification code)\D{0,40}(\d{6}|\d{8})/i)
    ?? body.match(/(\d{6}|\d{8})\D{0,40}(?:is your|as your|verification)\s*(?:code|otp|token)/i);
  if (contextual) return contextual[1];

  // Some templates render the code alone on its own line. Accept that only
  // when there is exactly one standalone 6- or 8-digit candidate in the body.
  const candidates = [...body.matchAll(/(?:^|\n|\s)(\d{6}|\d{8})(?=$|\n|\s)/g)]
    .map(match => match[1]);
  return candidates.length === 1 ? candidates[0] : null;
}
