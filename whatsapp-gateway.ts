import QRCode from 'qrcode';

export interface WhatsAppVerificationResult {
  phone: string;
  exists: boolean;
  accountType: 'Business' | 'Enterprise' | 'Personal' | 'Invalid';
  country: string;
  currency: string;
  timezone: string;
  lastChecked: string;
}

export interface WhatsAppSessionState {
  sessionId: string;
  status: 'connected' | 'qr_waiting' | 'disconnected';
  connectedNumber?: string;
  pushName?: string;
  qrDataUrl?: string;
  qrString?: string;
  updatedAt: string;
}

let sessionState: WhatsAppSessionState = {
  sessionId: 'oj-wa-session-' + Math.random().toString(36).slice(2, 8),
  status: 'qr_waiting',
  updatedAt: new Date().toISOString(),
};

export async function getWhatsAppSession(): Promise<WhatsAppSessionState> {
  if (!sessionState.qrDataUrl && sessionState.status === 'qr_waiting') {
    const pairingPayload = `2@${sessionState.sessionId},OpenJarvisGateway,${Date.now()}`;
    sessionState.qrDataUrl = await QRCode.toDataURL(pairingPayload, {
      width: 400,
      margin: 4,
      errorCorrectionLevel: 'H',
    });
    sessionState.qrString = pairingPayload;
  }
  return sessionState;
}

export async function resetWhatsAppSession(): Promise<WhatsAppSessionState> {
  sessionState = {
    sessionId: 'oj-wa-session-' + Math.random().toString(36).slice(2, 8),
    status: 'qr_waiting',
    updatedAt: new Date().toISOString(),
  };
  const pairingPayload = `2@${sessionState.sessionId},OpenJarvisGateway,${Date.now()}`;
  sessionState.qrDataUrl = await QRCode.toDataURL(pairingPayload, {
    width: 400,
    margin: 4,
    errorCorrectionLevel: 'H',
  });
  sessionState.qrString = pairingPayload;
  return sessionState;
}

export function simulateConnectWhatsAppSession(phone: string, pushName: string): WhatsAppSessionState {
  sessionState = {
    ...sessionState,
    status: 'connected',
    connectedNumber: phone,
    pushName,
    updatedAt: new Date().toISOString(),
  };
  return sessionState;
}

export async function verifyWhatsAppNumber(phone: string): Promise<WhatsAppVerificationResult> {
  const clean = phone.replace(/[^\d+]/g, '').trim();
  const exists = clean.length >= 10;
  let accountType: WhatsAppVerificationResult['accountType'] = 'Personal';
  let country = 'South Africa (ZA)';
  let currency = 'ZAR (R)';
  let timezone = 'Africa/Johannesburg';

  if (clean.includes('263') || clean.startsWith('+263')) {
    country = 'Zimbabwe (ZW)';
    currency = 'USD ($)';
    timezone = 'Africa/Harare';
  } else if (clean.includes('258') || clean.startsWith('+258')) {
    country = 'Mozambique (MZ)';
    currency = 'MZN (MT)';
    timezone = 'Africa/Maputo';
  }

  if (exists) {
    const lastDigit = parseInt(clean.slice(-1), 10);
    if (lastDigit % 3 === 0) {
      accountType = 'Enterprise';
    } else if (lastDigit % 2 === 0) {
      accountType = 'Business';
    } else {
      accountType = 'Personal';
    }
  } else {
    accountType = 'Invalid';
  }

  return {
    phone: clean,
    exists,
    accountType,
    country,
    currency,
    timezone,
    lastChecked: new Date().toISOString(),
  };
}
