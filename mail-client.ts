import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

export interface CorporateMailAccount {
  id: string;
  email: string;
  label: string;
  department: string;
  imapHost: string;
  imapPort: number;
  pop3Port: number;
  smtpHost: string;
  smtpPort: number;
  caldavUrl: string;
  carddavUrl: string;
  sslRequired: boolean;
}

const MAIL_HOST = 'mail.proagrisa.co.za';
const IMAP_PORT = 993;
const POP3_PORT = 995;
const SMTP_PORT = 465;
const DAV_BASE = 'https://mail.proagrisa.co.za:2080';

const ACCOUNT_SEEDS: Array<{ email: string; label: string; department: string }> = [
  { email: 'admin@proagrisa.co.za', label: 'Admin', department: 'Administration' },
  { email: 'max@proagrisa.co.za', label: 'Max', department: 'Executive' },
  { email: 'info@proagrisa.co.za', label: 'General Info', department: 'General' },
  { email: 'orders@proagrisa.co.za', label: 'Orders', department: 'Sales & Orders' },
  { email: 'payments@proagrisa.co.za', label: 'Payments', department: 'Finance (ZAR)' },
  { email: 'creditrequest@proagrisa.co.za', label: 'Credit Requests', department: 'Finance (ZAR)' },
  { email: 'debt.recover@proagrisa.co.za', label: 'Debt Recovery', department: 'Finance (ZAR)' },
  { email: 'dragon.export@proagrisa.co.za', label: 'Dragon Export', department: 'Exports' },
  { email: 'dfsa.africa@proagrisa.co.za', label: 'DFSA Africa', department: 'Dragon Fruit SA' },
  { email: 'dragonfruitafrica.company@proagrisa.co.za', label: 'Dragon Fruit Africa', department: 'Brand Portal' },
  { email: 'wonderfuldragonfruitnamibia@proagrisa.co.za', label: 'Wonderful Dragon Fruit Namibia', department: 'Regional' },
  { email: 'wonderfuldragonfruitmalawi@proagrisa.co.za', label: 'Wonderful Dragon Fruit Malawi', department: 'Regional' },
  { email: 'businessospro.company@proagrisa.co.za', label: 'BusinessOS Pro', department: 'Brand Portal' },
  { email: 'aetheraimusic.company@proagrisa.co.za', label: 'Aether AI Music', department: 'Brand Portal' },
  { email: 'african-heritage-marketplace.company@proagrisa.co.za', label: 'African Heritage Marketplace', department: 'Marketplace' },
  { email: 'yoursalezone.com@proagrisa.co.za', label: 'YourSaleZone', department: 'Marketplace' },
];

export const CORPORATE_MAIL_ACCOUNTS: CorporateMailAccount[] = ACCOUNT_SEEDS.map((seed) => ({
  id: seed.email.toLowerCase(),
  email: seed.email.toLowerCase(),
  label: seed.label,
  department: seed.department,
  imapHost: MAIL_HOST,
  imapPort: IMAP_PORT,
  pop3Port: POP3_PORT,
  smtpHost: MAIL_HOST,
  smtpPort: SMTP_PORT,
  caldavUrl: `${DAV_BASE}/calendars/${encodeURIComponent(seed.email.toLowerCase())}/calendar`,
  carddavUrl: `${DAV_BASE}/addressbooks/${encodeURIComponent(seed.email.toLowerCase())}/addressbook`,
  sslRequired: true,
}));

const ACCOUNT_MAP = new Map<string, CorporateMailAccount>(
  CORPORATE_MAIL_ACCOUNTS.map((acc) => [acc.email, acc]),
);

export function getRegisteredMailAccount(email: string): CorporateMailAccount | undefined {
  return ACCOUNT_MAP.get(email.trim().toLowerCase());
}

export function listPublicMailAccounts() {
  return {
    serverPasswordConfigured: hasSecret([...SECRET_CANDIDATES.proagriMailPassword]),
    serverConfig: {
      imapHost: MAIL_HOST,
      imapPort: IMAP_PORT,
      pop3Port: POP3_PORT,
      smtpHost: MAIL_HOST,
      smtpPort: SMTP_PORT,
      davServer: DAV_BASE,
      security: 'SSL/TLS',
    },
    accounts: CORPORATE_MAIL_ACCOUNTS,
  };
}

function resolvePassword(sessionPassword?: string): string {
  const fromSession = typeof sessionPassword === 'string' ? sessionPassword : '';
  const fromEnv = getSecretValue([...SECRET_CANDIDATES.proagriMailPassword]);
  const resolved = fromSession || fromEnv;
  if (!resolved) {
    throw new Error(
      'Mailbox password is not configured. Set PROAGRISA_MAIL_PASSWORD in Settings -> Secrets or enter it for your active session.',
    );
  }
  return resolved;
}

export async function fetchImapInbox(email: string, sessionPassword?: string, limit = 15) {
  const account = getRegisteredMailAccount(email);
  if (!account) {
    throw new Error('Mailbox is not in the configured ProAgri SA account directory.');
  }
  const password = resolvePassword(sessionPassword);

  const client = new ImapFlow({
    host: account.imapHost,
    port: account.imapPort,
    secure: true,
    auth: {
      user: account.email,
      pass: password,
    },
    logger: false,
    connectionTimeout: 12000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const messages: Array<{
    uid: number;
    subject: string;
    from: string;
    date: string;
    seen: boolean;
  }> = [];

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const total = client.mailbox && typeof client.mailbox === 'object' ? client.mailbox.exists || 0 : 0;
      if (total > 0) {
        const start = Math.max(1, total - Math.min(Math.max(limit, 1), 30) + 1);
        for await (const msg of client.fetch(`${start}:${total}`, {
          envelope: true,
          flags: true,
          uid: true,
        })) {
          const fromEntry = msg.envelope?.from?.[0];
          const fromStr = fromEntry
            ? fromEntry.name
              ? `${fromEntry.name} <${fromEntry.address || ''}>`
              : fromEntry.address || 'Unknown'
            : 'Unknown';
          messages.push({
            uid: msg.uid,
            subject: msg.envelope?.subject || '(No Subject)',
            from: fromStr,
            date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : '',
            seen: Boolean(msg.flags?.has('\\Seen')),
          });
        }
      }
    } finally {
      lock.release();
    }
    await client.logout().catch(() => {});
  } catch (err: unknown) {
    try {
      client.close();
    } catch {
      // ignore close errors
    }
    const msg = err instanceof Error ? err.message : 'IMAP connection failed';
    throw new Error(`Unable to read INBOX for ${account.email}: ${msg}`);
  }

  messages.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return { email: account.email, totalFetched: messages.length, messages };
}

export async function sendSmtpMail(params: {
  fromEmail: string;
  to: string;
  subject: string;
  text: string;
  sessionPassword?: string;
}) {
  const account = getRegisteredMailAccount(params.fromEmail);
  if (!account) {
    throw new Error('Sender address is not in the configured ProAgri SA account directory.');
  }
  const to = params.to.trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new Error('Please enter a valid recipient email address.');
  }
  const subject = params.subject.trim();
  const text = params.text.trim();
  if (!subject || !text) {
    throw new Error('Subject and message body are required.');
  }

  const password = resolvePassword(params.sessionPassword);

  const transporter = nodemailer.createTransport({
    host: account.smtpHost,
    port: account.smtpPort,
    secure: true,
    auth: {
      user: account.email,
      pass: password,
    },
    connectionTimeout: 12000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const info = await transporter.sendMail({
    from: `${account.label} <${account.email}>`,
    to,
    subject,
    text,
  });

  return {
    sent: true,
    from: account.email,
    to,
    messageId: info.messageId,
  };
}

function makeBasicAuthHeader(username: string, password: string): string {
  return 'Basic ' + Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
}

export async function fetchCalDavEvents(email: string, sessionPassword?: string) {
  const account = getRegisteredMailAccount(email);
  if (!account) {
    throw new Error('Account is not in the configured ProAgri SA account directory.');
  }
  const password = resolvePassword(sessionPassword);

  const reportBody = `<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT"/>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`;

  const res = await fetch(account.caldavUrl, {
    method: 'REPORT',
    headers: {
      Authorization: makeBasicAuthHeader(account.email, password),
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    },
    body: reportBody,
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`CalDAV server responded with HTTP ${res.status} for ${account.email}`);
  }

  const xml = await res.text();
  const events: Array<{ summary: string; dtstart: string; dtend: string; location: string }> = [];
  const veventRegex = /BEGIN:VEVENT([\s\S]*?)END:VEVENT/g;
  let match: RegExpExecArray | null;
  while ((match = veventRegex.exec(xml)) !== null && events.length < 30) {
    const block = match[1];
    const getField = (name: string) => {
      const m = block.match(new RegExp(`^${name}[^:]*:(.*)$`, 'm'));
      return m ? m[1].trim() : '';
    };
    events.push({
      summary: getField('SUMMARY') || 'Untitled Event',
      dtstart: getField('DTSTART'),
      dtend: getField('DTEND'),
      location: getField('LOCATION'),
    });
  }

  return { email: account.email, caldavUrl: account.caldavUrl, events };
}

export async function fetchCardDavContacts(email: string, sessionPassword?: string) {
  const account = getRegisteredMailAccount(email);
  if (!account) {
    throw new Error('Account is not in the configured ProAgri SA account directory.');
  }
  const password = resolvePassword(sessionPassword);

  const reportBody = `<?xml version="1.0" encoding="utf-8" ?>
<C:addressbook-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop>
    <D:getetag/>
    <C:address-data/>
  </D:prop>
</C:addressbook-query>`;

  const res = await fetch(account.carddavUrl, {
    method: 'REPORT',
    headers: {
      Authorization: makeBasicAuthHeader(account.email, password),
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    },
    body: reportBody,
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`CardDAV server responded with HTTP ${res.status} for ${account.email}`);
  }

  const xml = await res.text();
  const contacts: Array<{ fullName: string; email: string; phone: string }> = [];
  const vcardRegex = /BEGIN:VCARD([\s\S]*?)END:VCARD/g;
  let match: RegExpExecArray | null;
  while ((match = vcardRegex.exec(xml)) !== null && contacts.length < 50) {
    const block = match[1];
    const getField = (name: string) => {
      const m = block.match(new RegExp(`^${name}[^:]*:(.*)$`, 'm'));
      return m ? m[1].trim() : '';
    };
    contacts.push({
      fullName: getField('FN') || 'Unnamed Contact',
      email: getField('EMAIL'),
      phone: getField('TEL'),
    });
  }

  return { email: account.email, carddavUrl: account.carddavUrl, contacts };
}
