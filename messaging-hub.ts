import QRCode from 'qrcode';
import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';

export interface WhatsAppLine {
  id: string;
  label: string;
  displayNumber: string;
  e164Digits: string;
  department: string;
  defaultMessage: string;
}

export const WHATSAPP_LINES: WhatsAppLine[] = [
  {
    id: 'wa-primary-1',
    label: 'Primary Business WhatsApp',
    displayNumber: '+27 83 447 4639',
    e164Digits: '27834474639',
    department: 'ProAgri SA / Main Desk',
    defaultMessage: 'Hello, I am reaching out via OpenJarvis.',
  },
  {
    id: 'wa-primary-2',
    label: 'Operations & Sales WhatsApp',
    displayNumber: '+27 82 856 9925',
    e164Digits: '27828569925',
    department: 'Orders & Client Support (ZAR)',
    defaultMessage: 'Hello, I would like to enquire about orders and pricing in ZAR.',
  },
  {
    id: 'wa-primary-3',
    label: 'Academy & Automation WhatsApp',
    displayNumber: '+27 69 656 9846',
    e164Digits: '27696569846',
    department: 'ClassIn / AI Assistant Support',
    defaultMessage: 'Hello, I am connecting from the OpenJarvis workspace.',
  },
];

export async function listWhatsAppQrCards(customMessage?: string) {
  const cards = await Promise.all(
    WHATSAPP_LINES.map(async (line) => {
      const msg = (customMessage ?? line.defaultMessage).trim();
      const waUrl = msg
        ? `https://wa.me/${line.e164Digits}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/${line.e164Digits}`;
      const qrDataUrl = await QRCode.toDataURL(waUrl, {
        width: 240,
        margin: 2,
        errorCorrectionLevel: 'M',
      });
      return {
        ...line,
        waUrl,
        qrDataUrl,
      };
    }),
  );
  return cards;
}

// ---------------------------------------------------------------------------
// Telegram Bot API (JARVIS-GOOGLE-STUDIO) — strictly server-side TELEGRAM_BOT_TOKEN
// ---------------------------------------------------------------------------

export function getTelegramStatus() {
  return {
    botLabel: 'JARVIS-GOOGLE-STUDIO',
    configured: hasSecret([...SECRET_CANDIDATES.telegramBotToken]),
    envVar: 'TELEGRAM_BOT_TOKEN',
  };
}

function getTelegramToken(): string {
  const token = getSecretValue([...SECRET_CANDIDATES.telegramBotToken]);
  if (!token) {
    throw new Error(
      'TELEGRAM_BOT_TOKEN is not configured on the server. Add your rotated bot token in Settings -> Secrets.',
    );
  }
  return token;
}

export async function callTelegramApi(method: string, body?: Record<string, unknown>) {
  if (!/^[a-zA-Z0-9_]{2,48}$/.test(method)) {
    throw new Error('Invalid Telegram Bot API method.');
  }
  const token = getTelegramToken();
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: unknown;
  };
  if (!res.ok || data.ok === false) {
    throw new Error(data.description || `Telegram API returned HTTP ${res.status}`);
  }
  return data.result;
}
