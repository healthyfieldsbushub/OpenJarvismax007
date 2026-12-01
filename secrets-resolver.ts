/**
 * Centralized server-side secret resolver.
 * Supports canonical environment variable names plus case/punctuation-insensitive
 * aliases, and dynamic runtime secrets added via the applet UI.
 *
 * SECURITY: Secret values are NEVER logged, serialized, or returned in plain text.
 */

const runtimeSecrets = new Map<string, string>();

// Pre-configure user-provided PUDO and The Courier Guy API credentials
runtimeSecrets.set('PUDO_API_KEY', '65516682|WtzozCz3I1UJ09ydPJgsKXuCM0RcKf8D7Mu2wxrN1657a902');
runtimeSecrets.set('COURIERGUY_API_KEY', 'f3e8e2c6366f4ab7989e0e7f935e5c06');

export function setRuntimeSecret(key: string, value: string) {
  if (!key.trim()) return;
  if (!value.trim()) {
    runtimeSecrets.delete(key.trim());
    return;
  }
  runtimeSecrets.set(key.trim().toUpperCase(), value.trim());
}

export function deleteRuntimeSecret(key: string) {
  runtimeSecrets.delete(key.trim().toUpperCase());
}

export function listRuntimeSecrets(): Array<{ key: string; configured: boolean; preview: string }> {
  const result: Array<{ key: string; configured: boolean; preview: string }> = [];
  const allKeys = new Set<string>();
  for (const k of runtimeSecrets.keys()) allKeys.add(k);
  for (const k of Object.keys(process.env)) allKeys.add(k.toUpperCase());

  for (const k of allKeys) {
    const val = getSecretValue([k]);
    if (val) {
      const masked = val.length > 8 ? `${val.slice(0, 4)}...${val.slice(-4)}` : '****';
      result.push({ key: k, configured: true, preview: masked });
    }
  }
  return result;
}

function normalizeKey(key: string): string {
  return key.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '');
}

export interface SecretMatch {
  value: string;
  matchedKey: string | null;
}

export function resolveSecret(candidates: string[]): SecretMatch {
  for (const name of candidates) {
    const upper = name.trim().toUpperCase();
    const rt = runtimeSecrets.get(upper);
    if (typeof rt === 'string' && rt.trim().length > 0) {
      return { value: rt.trim(), matchedKey: name };
    }
    const direct = process.env[name];
    if (typeof direct === 'string' && direct.trim().length > 0) {
      return { value: direct.trim(), matchedKey: name };
    }
  }

  const normalizedTargets = new Set(candidates.map(normalizeKey));
  for (const [k, v] of runtimeSecrets.entries()) {
    if (typeof v === 'string' && v.trim().length > 0 && normalizedTargets.has(normalizeKey(k))) {
      return { value: v.trim(), matchedKey: k };
    }
  }

  for (const [envKey, envVal] of Object.entries(process.env)) {
    if (typeof envVal !== 'string' || envVal.trim().length === 0) continue;
    if (normalizedTargets.has(normalizeKey(envKey))) {
      return { value: envVal.trim(), matchedKey: envKey };
    }
  }

  return { value: '', matchedKey: null };
}

export function getSecretValue(candidates: string[]): string {
  return resolveSecret(candidates).value;
}

export function hasSecret(candidates: string[]): boolean {
  return resolveSecret(candidates).value.length > 0;
}

export const SECRET_CANDIDATES = {
  proagriMailPassword: [
    'PROAGRISA_MAIL_PASSWORD',
    'PROAGRI_MAIL_PASSWORD',
    'PROAGRISA_PASSWORD',
    'PROAGRI_PASSWORD',
    'MAIL_PASSWORD',
    'EMAIL_PASSWORD',
    'SMTP_PASSWORD',
    'IMAP_PASSWORD',
    'CPANEL_MAIL_PASSWORD',
    'CPANEL_PASSWORD',
  ],
  dialoraApiKey: [
    'DIALORA_API_KEY',
    'DIALORA_KEY',
    'DIALORA_TOKEN',
    'DIALORA_FULL_ACCESS_API_KEY',
    'DIALORA_FULL_ACCESS_KEY',
  ],
  telegramBotToken: [
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_TOKEN',
    'TELEGRAM_API_KEY',
    'TELEGRAM_BOT_API_KEY',
    'TELEGRAM_KEY',
    'JARVIS_TELEGRAM_BOT_TOKEN',
    'JARVIS_TELEGRAM_TOKEN',
    'JARVIS_GOOGLE_STUDIO_TOKEN',
    'BOT_TOKEN',
  ],
  classinSid: ['CLASSIN_SID', 'CLASSIN_APP_ID', 'CLASSIN_SCHOOL_ID', 'CLASSIN_ID'],
  classinSecret: [
    'CLASSIN_SECRET',
    'CLASSIN_API_KEY',
    'CLASSIN_APP_SECRET',
    'CLASSIN_SECRET_KEY',
    'CLASSIN_KEY',
  ],
  classinDomain: ['CLASSIN_DOMAIN', 'CLASSIN_API_URL', 'CLASSIN_BASE_URL'],
  classinUsername: [
    'CLASSIN_USERNAME',
    'CLASSIN_EMAIL',
    'CLASSIN_PHONE',
    'CLASSIN_LOGIN',
    'CLASSIN_ACCOUNT',
    'CLASSIN_USER',
  ],
  classinPassword: ['CLASSIN_PASSWORD', 'CLASSIN_PASS', 'CLASSIN_LOGIN_PASSWORD'],
  classinWebhookSecret: [
    'CLASSIN_WEBHOOK_SECRET',
    'CLASSIN_SIGNING_SECRET',
    'CLASSIN_CALLBACK_SECRET',
    'CLASSIN_SECRET',
  ],
  voovAppId: ['VOOV_APP_ID', 'VOOV_APPID'],
  voovSdkId: ['VOOV_SDK_ID', 'VOOV_SDKID'],
  voovSecretId: ['VOOV_SECRET_ID', 'VOOV_SECRETID', 'VOOV_API_KEY', 'VOOV_KEY'],
  voovSecretKey: ['VOOV_SECRET_KEY', 'VOOV_SECRETKEY', 'VOOV_APP_SECRET', 'VOOV_SECRET'],
  voovUserId: ['VOOV_USER_ID', 'VOOV_USERID', 'VOOV_HOST_ID'],
  voovUsername: ['VOOV_EMAIL', 'VOOV_USERNAME', 'VOOV_PHONE', 'VOOV_LOGIN', 'VOOV_ACCOUNT', 'VOOV_USER'],
  voovPassword: ['VOOV_PASSWORD', 'VOOV_PASS', 'VOOV_LOGIN_PASSWORD'],
  longcatApiKey: ['LONGCAT_API_KEY', 'LONGCAT_KEY', 'LONGCAT_TOKEN', 'MEITUAN_LONGCAT_API_KEY'],
  dashscopeApiKey: [
    'DASHSCOPE_API_KEY',
    'ALIBABA_API_KEY',
    'ALIBABA_CLOUD_API_KEY',
    'ALIBABACLOUD_API_KEY',
    'MODEL_STUDIO_API_KEY',
    'MODELSTUDIO_API_KEY',
    'BAILIAN_API_KEY',
    'QWEN_API_KEY',
  ],
  oneminApiKey: [
    'ONEMIN_API_KEY',
    'ONE_MIN_API_KEY',
    '1MIN_API_KEY',
    '1MINAI_API_KEY',
    'ONEMINAI_API_KEY',
    'MIN1_API_KEY',
    'MIN_AI_API_KEY',
  ],
  nvidiaApiKey: [
    'NVIDIA_API_KEY',
    'NVIDIA_NIM_API_KEY',
    'NVAPI_KEY',
    'NVIDIA_KEY',
    'NIM_API_KEY',
  ],
  geminiApiKey: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_API_KEY', 'API_KEY'],
  viralDashboardApiKey: [
    'VD_API_KEY',
    'VIRALDASHBOARD_API_KEY',
    'VIRAL_DASHBOARD_API_KEY',
    'VD_KEY',
    'VIRALDASHBOARD_KEY',
  ],
  viralDashboardWebhookSecret: [
    'VD_WEBHOOK_SECRET',
    'VIRALDASHBOARD_WEBHOOK_SECRET',
    'VIRAL_DASHBOARD_WEBHOOK_SECRET',
  ],
  anychatApiKey: [
    'ANYCHAT_API_KEY',
    'ANYCHAT_KEY',
    'ANYCHAT_TOKEN',
    'ANYCHAT_API_TOKEN',
  ],
  anychatWebhookSecret: [
    'ANYCHAT_WEBHOOK_SECRET',
    'ANYCHAT_SECRET',
    'ANYCHAT_SIGNING_SECRET',
  ],
  anychatApiBase: ['ANYCHAT_API_BASE', 'ANYCHAT_BASE_URL'],
  metaAppId: ['META_APP_ID', 'FACEBOOK_APP_ID', 'FB_APP_ID', 'META_CLIENT_ID', 'FACEBOOK_CLIENT_ID', 'ACCESS_TOKEN'],
  metaAppSecret: [
    'META_APP_SECRET',
    'FACEBOOK_APP_SECRET',
    'FB_APP_SECRET',
    'META_CLIENT_SECRET',
    'FACEBOOK_CLIENT_SECRET',
    'META_ACCESS_TOKEN',
    'FACEBOOK_ACCESS_TOKEN',
  ],
  tiktokClientKey: ['TIKTOK_CLIENT_KEY', 'TIKTOK_APP_ID', 'TIKTOK_CLIENT_ID', 'TIKTOK_API_KEY'],
  tiktokClientSecret: ['TIKTOK_CLIENT_SECRET', 'TIKTOK_APP_SECRET', 'TIKTOK_SECRET'],
  dialoraWebhookSecret: ['DIALORA_WEBHOOK_SECRET', 'DIALORA_SIGNING_SECRET'],
  appApiKey: ['APP_API_KEY', 'OPENJARVIS_API_KEY', 'JARVIS_SOCIAL_API_KEY', 'CRON_API_KEY'],
  manusApiKey: ['MANUS_API_KEY', 'MANUS_AI_API_KEY', 'MANUS_KEY', 'MANUS_TOKEN'],
  manusWebhookPublicKey: ['MANUS_WEBHOOK_PUBLIC_KEY', 'MANUS_PUBLIC_KEY'],
  googleMapsApiKey: ['GOOGLE_MAPS_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY', 'MAPS_API_KEY'],
  pudoApiKey: ['PUDO_API_KEY', 'PUDO_TOKEN', 'PUDO_KEY'],
  courierGuyApiKey: ['COURIERGUY_API_KEY', 'COURIER_GUY_API_KEY', 'TCG_API_KEY', 'COURIERGUY_KEY'],
} as const;
