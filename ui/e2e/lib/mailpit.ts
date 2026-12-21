import { EVENTUALLY_TIMEOUT_MS, MAILPIT_AUTH, MAILPIT_URL } from './config';
import { eventually } from './wait';

export interface MailpitMessage {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

async function mailpit<T>(urlPath: string): Promise<T> {
  const response = await fetch(`${MAILPIT_URL}/api/v1${urlPath}`, {
    headers: { Authorization: `Basic ${Buffer.from(MAILPIT_AUTH).toString('base64')}` }
  });
  if (!response.ok) {
    throw new Error(`Mailpit ${urlPath}: HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

/** Waits for the email with this subject sent to `to`, and returns it with its body. */
export async function waitForEmail(to: string, subject: string, timeoutMs: number = EVENTUALLY_TIMEOUT_MS): Promise<MailpitMessage> {
  return eventually(async () => {
    const search = await mailpit<{ messages: { ID: string; Subject: string }[] }>(`/search?query=${encodeURIComponent(`to:${to}`)}`);
    const summary = search.messages.find((message) => message.Subject === subject);
    if (!summary) {
      throw new Error(`No "${subject}" email to ${to} in Mailpit (${MAILPIT_URL})`);
    }
    return mailpit<MailpitMessage>(`/message/${summary.ID}`);
  }, timeoutMs);
}

/** The first link in an email's text that contains `part` (such as `/reset-password/`). */
export function linkIn(message: MailpitMessage, part: string): string {
  const link = `${message.Text}\n${message.HTML}`.match(/https?:\/\/[^\s"'<>]+/g)?.find((candidate) => candidate.includes(part));
  if (!link) {
    throw new Error(`No link with "${part}" in the email "${message.Subject}"`);
  }
  return link;
}
