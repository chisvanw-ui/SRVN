export type PreferredMailClient = 'GMAIL' | 'OUTLOOK' | 'MAILTO';

export interface PersonalEmailPrefs {
  senderName: string;
  senderEmail: string;
  ccDefault: string;
  preferredClient: PreferredMailClient;
  signature: string;
}

const KEY_PREFIX = 'sunrise_personal_email_prefs_v1:';

export function getDefaultPersonalEmailPrefs(user: {
  name: string;
  email: string;
  phone?: string;
  title?: string;
}): PersonalEmailPrefs {
  const signatureLines = [
    user.name,
    user.title ? user.title : undefined,
    user.phone ? `Tel: ${user.phone}` : undefined,
    user.email ? `Email: ${user.email}` : undefined,
  ].filter(Boolean);

  return {
    senderName: user.name,
    senderEmail: user.email,
    ccDefault: '',
    preferredClient: 'GMAIL',
    signature: signatureLines.join('\n'),
  };
}

export function loadPersonalEmailPrefs(
  userId: string,
  fallbackUser: { name: string; email: string; phone?: string; title?: string }
): PersonalEmailPrefs {
  const defaults = getDefaultPersonalEmailPrefs(fallbackUser);
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${userId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersonalEmailPrefs>;
    const client =
      parsed.preferredClient === 'GMAIL' ||
      parsed.preferredClient === 'OUTLOOK' ||
      parsed.preferredClient === 'MAILTO'
        ? parsed.preferredClient
        : defaults.preferredClient;
    return {
      senderName: typeof parsed.senderName === 'string' && parsed.senderName.trim() ? parsed.senderName : defaults.senderName,
      senderEmail: typeof parsed.senderEmail === 'string' ? parsed.senderEmail : defaults.senderEmail,
      ccDefault: typeof parsed.ccDefault === 'string' ? parsed.ccDefault : '',
      preferredClient: client,
      signature: typeof parsed.signature === 'string' ? parsed.signature : defaults.signature,
    };
  } catch {
    return defaults;
  }
}

export function savePersonalEmailPrefs(userId: string, prefs: PersonalEmailPrefs): void {
  try {
    localStorage.setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function buildMailtoUrl(to: string, cc: string, subject: string, body: string): string {
  const params = new URLSearchParams();
  if (cc.trim()) params.set('cc', cc.trim());
  if (subject.trim()) params.set('subject', subject.trim());
  if (body.trim()) params.set('body', body.trim());
  return `mailto:${encodeURIComponent(to.trim())}?${params.toString()}`;
}

export function buildGmailUrl(to: string, cc: string, subject: string, body: string): string {
  const params = new URLSearchParams({ view: 'cm', fs: '1' });
  if (to.trim()) params.set('to', to.trim());
  if (cc.trim()) params.set('cc', cc.trim());
  if (subject.trim()) params.set('su', subject.trim());
  if (body.trim()) params.set('body', body.trim());
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function buildOutlookUrl(to: string, cc: string, subject: string, body: string): string {
  const params = new URLSearchParams({ path: '/mail/action/compose' });
  if (to.trim()) params.set('to', to.trim());
  if (cc.trim()) params.set('cc', cc.trim());
  if (subject.trim()) params.set('subject', subject.trim());
  if (body.trim()) params.set('body', body.trim());
  return `https://outlook.office.com/mail/deeplink/compose?${params.toString()}`;
}

export function appendSignature(body: string, signature: string): string {
  const sig = signature.trim();
  if (!sig) return body;
  if (body.includes(sig)) return body;
  return `${body.trimEnd()}\n\n--\n${sig}`;
}
