// Extract only from Mailpit's parsed message body fields. Metadata is never searched.
export function extractOtpFromMailpitMessage(message) {
  const text = typeof message?.Text === 'string' ? message.Text : '';
  const html = typeof message?.HTML === 'string' ? message.HTML : '';
  const htmlText = html
    .replace(/<style[^>]*>[^]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[^]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#([0-9]+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
  const body = [text, htmlText].filter(Boolean).join(' ');
  if (!body) return null;

  // Match an explicitly labelled OTP, with exact digit-run boundaries.
  const labelled = body.match(/(?:code|otp|token|verification code)[^0-9]{0,40}([0-9]{8}|[0-9]{6})(?![0-9])/i)
    ?? body.match(/(?<![0-9])([0-9]{8}|[0-9]{6})[^0-9]{0,40}(?:is your|as your|verification)[^a-z]*(?:code|otp|token)/i);
  if (labelled) return labelled[1];

  // Otherwise accept exactly one 6- or 8-digit run in the body.
  const runs = body.match(/[0-9]+/g) ?? [];
  const candidates = runs.filter(run => run.length === 6 || run.length === 8);
  return candidates.length === 1 ? candidates[0] : null;
}
