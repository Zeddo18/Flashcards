// Extract only from Mailpit's parsed message body fields. Metadata is never
// searched for numeric tokens.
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

  // Eight digits are checked first, and strict digit boundaries prevent
  // truncating a 7-, 9-, or longer digit run into a valid-looking OTP.
  const codePattern = String.raw`(?<!\d)(\d{8}|\d{6})(?!\d)`;
  const contextual = body.match(new RegExp(String.raw`(?:code|otp|token|verification code)\D{0,40}` + codePattern + String.raw`, 'i'))
    ?? body.match(new RegExp(codePattern + String.raw`\D{0,40}(?:is your|as your|verification)\s*(?:code|otp|token)`, 'i'));
  if (contextual) return contextual[1];

  const standalonePattern = new RegExp(String.raw`(?:^|\n|\s)` + codePattern + String.raw`(?=$|\n|\s)`, 'g');
  const candidates = [...body.matchAll(standalonePattern)].map(match => match[1]);
  return candidates.length === 1 ? candidates[0] : null;
}
