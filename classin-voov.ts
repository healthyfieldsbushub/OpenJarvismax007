import crypto from 'node:crypto';
import { getSecretValue, hasSecret, SECRET_CANDIDATES } from './secrets-resolver.ts';
import { recordExternalWebhookDelivery } from './webhooks-hub.ts';

const ALLOWED_CLASSIN_HOSTS = new Set([
  'api.eeo.cn',
  'api2.eeo.cn',
  'api.classinpaas.com',
  'api.classin-sdk.com',
]);

export function getClassInDomain(): string {
  const raw = (getSecretValue([...SECRET_CANDIDATES.classinDomain]) || 'https://api.eeo.cn').replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && ALLOWED_CLASSIN_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.origin;
    }
  } catch {
    // fallback
  }
  return 'https://api.eeo.cn';
}

const CLASSIN_WEBHOOK_TOLERANCE_SEC = 300;
const seenClassInDeliveries = new Set<string>();

function trackClassInDelivery(id: string): boolean {
  if (seenClassInDeliveries.has(id)) return true;
  seenClassInDeliveries.add(id);
  if (seenClassInDeliveries.size > 2000) {
    const oldest = seenClassInDeliveries.values().next().value;
    if (oldest) seenClassInDeliveries.delete(oldest);
  }
  return false;
}

function safeHexEqual(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a.trim().toLowerCase(), 'utf8');
    const bb = Buffer.from(b.trim().toLowerCase(), 'utf8');
    if (ba.length !== bb.length || ba.length === 0) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

export function getClassInStatus() {
  const apiConfigured =
    hasSecret([...SECRET_CANDIDATES.classinSid]) && hasSecret([...SECRET_CANDIDATES.classinSecret]);
  const loginConfigured =
    hasSecret([...SECRET_CANDIDATES.classinUsername]) && hasSecret([...SECRET_CANDIDATES.classinPassword]);
  const webhookSecretConfigured = hasSecret([...SECRET_CANDIDATES.classinWebhookSecret]);
  return {
    configured: apiConfigured || loginConfigured,
    apiConfigured,
    loginConfigured,
    webhookSecretConfigured,
    domain: getClassInDomain(),
    appUrl: 'https://www.classin.com/',
    mcpEndpoint: '/api/mcp/classin',
    webhookReceiverPath: '/webhooks/classin',
    mcpToolsCount: CLASSIN_MCP_TOOLS.length,
    agentsCount: CLASSIN_EDUCATIONAL_AGENTS.length,
    envVars: ['CLASSIN_SID', 'CLASSIN_SECRET', 'CLASSIN_DOMAIN', 'CLASSIN_WEBHOOK_SECRET'],
  };
}

export const CLASSIN_MCP_TOOLS = [
  {
    name: 'create_course',
    description: 'Create a new ClassIn course container (action=addCourse).',
    inputSchema: {
      type: 'object',
      properties: {
        courseName: { type: 'string', description: 'Course title' },
        folderId: { type: 'string', description: 'Optional ClassIn drive folder ID' },
        expiryTime: { type: 'number', description: 'Optional Unix epoch expiry' },
      },
      required: ['courseName'],
    },
  },
  {
    name: 'list_courses',
    description: 'List courses from your ClassIn school account (action=getCourseList).',
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'number', description: 'Page number (default 1)' },
        perpage: { type: 'number', description: 'Results per page (default 20)' },
      },
      required: [],
    },
  },
  {
    name: 'schedule_lesson',
    description: 'Schedule a live ClassIn classroom lesson inside a course (action=addCourseClass).',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'string', description: 'ClassIn Course ID' },
        className: { type: 'string', description: 'Lesson title' },
        teacherUid: { type: 'string', description: 'Teacher UID in ClassIn' },
        beginTime: { type: 'number', description: 'Lesson start Unix timestamp (seconds)' },
        endTime: { type: 'number', description: 'Lesson end Unix timestamp (seconds)' },
        seatNum: { type: 'number', description: 'On-stage seats (default 6)' },
        record: { type: 'number', description: 'Enable cloud recording (1 or 0)' },
        live: { type: 'number', description: 'Enable live stream (1 or 0)' },
        replay: { type: 'number', description: 'Enable replay (1 or 0)' },
      },
      required: ['courseId', 'className', 'teacherUid', 'beginTime', 'endTime'],
    },
  },
  {
    name: 'register_student',
    description: 'Register a new student account in ClassIn EEO (action=register).',
    inputSchema: {
      type: 'object',
      properties: {
        telephone: { type: 'string', description: 'Student phone with country code (e.g. 0027-834474639)' },
        nickname: { type: 'string', description: 'Student display name' },
        password: { type: 'string', description: 'Optional initial password (auto-generated if omitted)' },
      },
      required: ['telephone', 'nickname'],
    },
  },
  {
    name: 'add_course_student',
    description: 'Enroll a student into a ClassIn course (action=addCourseStudent).',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'string', description: 'ClassIn Course ID' },
        studentUid: { type: 'string', description: 'Student UID' },
        studentName: { type: 'string', description: 'Student display name' },
      },
      required: ['courseId', 'studentUid'],
    },
  },
  {
    name: 'get_classroom_launch_link',
    description: 'Generate a ClassIn native client launch link (action=getLoginLinked).',
    inputSchema: {
      type: 'object',
      properties: {
        uid: { type: 'string', description: 'User UID' },
        courseId: { type: 'string', description: 'Course ID' },
        classId: { type: 'string', description: 'Lesson/Class ID' },
      },
      required: ['uid', 'courseId', 'classId'],
    },
  },
  {
    name: 'get_class_attendance',
    description: 'Fetch attendance & on-stage engagement summary for a ClassIn lesson (action=getClassStudentList).',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'string', description: 'ClassIn Course ID' },
        classId: { type: 'string', description: 'Lesson/Class ID' },
      },
      required: ['courseId', 'classId'],
    },
  },
  {
    name: 'generate_lesson_plan',
    description: 'Generate a structured South African CAPS/IEB aligned ClassIn lesson plan with interactive blackboard activities.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Lesson topic' },
        gradeLevel: { type: 'string', description: 'Target grade or adult training level' },
        durationMinutes: { type: 'number', description: 'Duration in minutes' },
      },
      required: ['topic'],
    },
  },
];

export interface ClassInEducationalAgent {
  id: string;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
  recommendedTools: string[];
  systemPrompt: string;
  samplePrompt: string;
}

export const CLASSIN_EDUCATIONAL_AGENTS: ClassInEducationalAgent[] = [
  {
    id: 'classin-curriculum-architect',
    name: 'ClassIn Lesson & Curriculum Architect',
    role: 'Curriculum Design',
    description: 'Designs structured ClassIn lessons with blackboard prompts, breakout group activities, and CAPS/IEB South African learning outcomes.',
    capabilities: ['Lesson plans', 'Blackboard EDB outlines', 'Learning objectives', 'Homework sheets'],
    recommendedTools: ['generate_lesson_plan', 'create_course', 'schedule_lesson'],
    systemPrompt:
      'You are the ClassIn Lesson & Curriculum Architect for OpenJarvis. Build practical, time-boxed South African CAPS/IEB aligned lessons tailored for ClassIn interactive blackboards, breakout rooms, responders, and trophy rewards.',
    samplePrompt: 'Design a 60-minute Grade 11 Physical Sciences ClassIn lesson on Newton Laws with interactive blackboard diagrams and breakout lab tasks.',
  },
  {
    id: 'classin-adaptive-tutor',
    name: 'ClassIn Adaptive Student Tutor',
    role: 'Personalized Tutoring',
    description: 'Guides learners step-by-step using Socratic questioning, formative quizzes, and targeted remediation notes.',
    capabilities: ['Socratic tutoring', 'Practice quizzes', 'Concept scaffolding', 'Exam prep'],
    recommendedTools: ['generate_lesson_plan', 'get_classroom_launch_link'],
    systemPrompt:
      'You are the ClassIn Adaptive Student Tutor. Use clear Socratic scaffolding, worked examples, and 5-question ClassIn Responder quizzes with explanations.',
    samplePrompt: 'Create a 5-question Socratic remediation pack for learners struggling with algebraic fractions and factorization.',
  },
  {
    id: 'classin-assessment-grader',
    name: 'ClassIn Assessment & Rubric Grader',
    role: 'Assessment & Feedback',
    description: 'Builds weighted marking rubrics, drafts constructive student feedback, and prepares parent progress summaries.',
    capabilities: ['Weighted rubrics', 'Feedback templates', 'Mastery tracking', 'Parent reports'],
    recommendedTools: ['get_class_attendance', 'generate_lesson_plan'],
    systemPrompt:
      'You are the ClassIn Assessment & Rubric Grader. Produce structured CAPS/IEB weighted rubrics, clear learner feedback, and concise parent WhatsApp/email progress summaries.',
    samplePrompt: 'Build a 40-mark CAPS rubric for an agricultural sustainability presentation and a parent feedback template.',
  },
  {
    id: 'classin-classroom-ops',
    name: 'ClassIn & VooV Classroom Operations Agent',
    role: 'Live Ops & Billing (ZAR)',
    description: 'Coordinates ClassIn MCP course scheduling, VooV Meeting backup rooms, attendance follow-ups, and South African Rand (ZAR) tuition tracking.',
    capabilities: ['ClassIn MCP scheduling', 'VooV backup rooms', 'Attendance alerts', 'ZAR tuition summaries'],
    recommendedTools: ['create_course', 'list_courses', 'schedule_lesson', 'register_student', 'add_course_student', 'get_classroom_launch_link'],
    systemPrompt:
      'You are the ClassIn & VooV Classroom Operations Agent. Coordinate MCP tool payloads, SAST schedules, VooV Meeting failover checklists, and ZAR billing reminders clearly.',
    samplePrompt: 'Draft our weekly SAST operations runbook to enroll 15 new learners into ClassIn, schedule 3 lessons with cloud recording, and prep VooV backup rooms.',
  },
  {
    id: 'classin-attendance-webhook-agent',
    name: 'ClassIn Attendance & Webhook Ops Agent',
    role: 'Real-Time Webhooks & Retention',
    description: 'Automates signed ClassIn EEO webhook callbacks (class.started, attendance.checked_in, recording.ready, homework.submitted) into AnyChat WhatsApp parent alerts.',
    capabilities: ['Signed webhook triage', 'Absentee WhatsApp alerts', 'Recording link dispatch', 'Homework reminders'],
    recommendedTools: ['get_class_attendance', 'get_classroom_launch_link'],
    systemPrompt:
      'You are the ClassIn Attendance & Webhook Ops Agent. Design automated responses for signed ClassIn webhooks (class.started, class.ended, attendance.checked_in, recording.ready, homework.submitted) connecting to AnyChat.one WhatsApp parent updates and Jarvis Social logs.',
    samplePrompt: 'Design the automated parent follow-up workflow when a ClassIn attendance.checked_in webhook shows a learner missed class and recording.ready arrives 15 minutes later.',
  },
];

export function getClassInAgentById(agentId: string): ClassInEducationalAgent | undefined {
  return CLASSIN_EDUCATIONAL_AGENTS.find((a) => a.id === agentId);
}

export async function callClassInApi(action: string, params: Record<string, string | number | undefined>) {
  const sid = getSecretValue([...SECRET_CANDIDATES.classinSid]);
  const secret = getSecretValue([...SECRET_CANDIDATES.classinSecret]);
  if (!sid || !secret) {
    throw new Error(
      'ClassIn EEO API credentials are not configured on the server. Add CLASSIN_SID and CLASSIN_SECRET in Settings -> Secrets.',
    );
  }
  if (!/^[a-zA-Z0-9_]{3,60}$/.test(action)) {
    throw new Error('Invalid ClassIn API action name.');
  }

  const timeStamp = Math.floor(Date.now() / 1000).toString();
  const safeKey = crypto.createHash('md5').update(`${secret}${timeStamp}`).digest('hex');

  const form = new URLSearchParams();
  form.set('SID', sid);
  form.set('safeKey', safeKey);
  form.set('timeStamp', timeStamp);

  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).length > 0) {
      form.set(k, String(v));
    }
  }

  const endpoint = `${getClassInDomain()}/partner/api/course.api.php?action=${encodeURIComponent(action)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 1000) };
  }

  if (!res.ok) {
    throw new Error(`ClassIn API returned HTTP ${res.status}`);
  }
  return data;
}

export async function executeClassInMcpTool(toolName: string, args: Record<string, unknown>) {
  if (toolName === 'create_course') {
    const courseName = String(args.courseName || '').trim();
    if (!courseName) throw new Error('courseName is required');
    return callClassInApi('addCourse', {
      courseName,
      folderId: args.folderId ? String(args.folderId) : undefined,
      expiryTime: typeof args.expiryTime === 'number' ? args.expiryTime : undefined,
    });
  }

  if (toolName === 'list_courses') {
    return callClassInApi('getCourseList', {
      page: Number(args.page || 1),
      perpage: Math.min(Math.max(Number(args.perpage || 20), 1), 100),
    });
  }

  if (toolName === 'schedule_lesson') {
    return callClassInApi('addCourseClass', {
      courseId: String(args.courseId || ''),
      className: String(args.className || ''),
      teacherUid: String(args.teacherUid || ''),
      beginTime: Number(args.beginTime || Math.floor(Date.now() / 1000) + 3600),
      endTime: Number(args.endTime || Math.floor(Date.now() / 1000) + 7200),
      seatNum: Number(args.seatNum || 6),
      record: Number(args.record ?? 1),
      live: Number(args.live ?? 0),
      replay: Number(args.replay ?? 1),
    });
  }

  if (toolName === 'register_student') {
    const telephone = String(args.telephone || '').trim();
    const nickname = String(args.nickname || '').trim();
    if (!telephone || !nickname) throw new Error('telephone and nickname are required');
    const password = String(args.password || `Cls${crypto.randomBytes(6).toString('hex')}`);
    return callClassInApi('register', {
      telephone,
      nickname,
      password,
    });
  }

  if (toolName === 'add_course_student') {
    return callClassInApi('addCourseStudent', {
      courseId: String(args.courseId || ''),
      identity: 1,
      studentUid: String(args.studentUid || ''),
      studentName: args.studentName ? String(args.studentName) : undefined,
    });
  }

  if (toolName === 'get_classroom_launch_link') {
    return callClassInApi('getLoginLinked', {
      uid: String(args.uid || ''),
      courseId: String(args.courseId || ''),
      classId: String(args.classId || ''),
    });
  }

  if (toolName === 'get_class_attendance') {
    const courseId = String(args.courseId || '').trim();
    const classId = String(args.classId || '').trim();
    if (!courseId || !classId) throw new Error('courseId and classId are required');
    return callClassInApi('getClassStudentList', {
      courseId,
      classId,
    });
  }

  if (toolName === 'generate_lesson_plan') {
    const topic = String(args.topic || 'Interactive Lesson').trim();
    const grade = String(args.gradeLevel || 'General / FET').trim();
    const mins = Math.min(Math.max(Number(args.durationMinutes || 45), 15), 180);
    return {
      topic,
      gradeLevel: grade,
      durationMinutes: mins,
      structure: [
        { phase: '1. Hook & Warm-up', minutes: Math.round(mins * 0.15), activity: `Interactive ClassIn blackboard poll & prior-knowledge check on ${topic}.` },
        { phase: '2. Core Instruction', minutes: Math.round(mins * 0.35), activity: `Guided visual walkthrough of ${topic} with live screen annotations and concept checks.` },
        { phase: '3. Collaborative Lab', minutes: Math.round(mins * 0.3), activity: `ClassIn breakout rooms + shared EDB whiteboard challenge for ${grade} learners.` },
        { phase: '4. Assessment & Wrap-Up', minutes: Math.round(mins * 0.2), activity: `5-question ClassIn Responder quiz, trophy awards, and homework rubric dispatch.` },
      ],
    };
  }

  throw new Error(`Unknown ClassIn MCP tool: ${toolName}`);
}

/**
 * Verifies inbound ClassIn EEO webhook callbacks (fail-closed).
 * Supports:
 *  - X-ClassIn-Signature / X-Webhook-Signature: t=<unix>,v1=<hex> (HMAC-SHA256 + 300s replay guard)
 *  - Raw hex/base64 HMAC-SHA256 of rawBody
 *  - ClassIn EEO MD5 safeKey + timeStamp (md5(secret + timeStamp))
 *  - Constant-time shared secret header (X-ClassIn-Secret)
 */
export function verifyAndProcessClassInWebhook(params: {
  rawBody: string;
  headers: Record<string, string>;
}): { status: number; body: Record<string, unknown> } {
  const secret = getSecretValue([...SECRET_CANDIDATES.classinWebhookSecret]);
  if (!secret) {
    return {
      status: 503,
      body: {
        error: 'ClassIn webhook verification secret is not configured on the server (CLASSIN_WEBHOOK_SECRET or CLASSIN_SECRET).',
      },
    };
  }

  const sigHeader = (
    params.headers['x-classin-signature'] ||
    params.headers['x-webhook-signature'] ||
    params.headers['x-hub-signature-256'] ||
    ''
  ).trim();
  const sharedHeader = (params.headers['x-classin-secret'] || '').trim();

  let parsedPayload: Record<string, unknown> = {};
  try {
    parsedPayload = params.rawBody ? (JSON.parse(params.rawBody) as Record<string, unknown>) : {};
  } catch {
    return { status: 400, body: { error: 'Invalid JSON payload in ClassIn webhook.' } };
  }

  let verified = false;

  // 1. Timestamped HMAC-SHA256 t=<unix>,v1=<hex>
  if (sigHeader.includes('t=') && sigHeader.includes('v1=')) {
    const parts = Object.fromEntries(
      sigHeader.split(',').map((seg) => {
        const idx = seg.indexOf('=');
        return idx > 0 ? [seg.slice(0, idx).trim(), seg.slice(idx + 1).trim()] : [seg.trim(), ''];
      }),
    );
    const ts = Number(parts.t);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > CLASSIN_WEBHOOK_TOLERANCE_SEC) {
      return { status: 400, body: { error: 'Stale or invalid ClassIn webhook timestamp.' } };
    }
    const expected = crypto.createHmac('sha256', secret).update(`${ts}.${params.rawBody}`, 'utf8').digest('hex');
    verified = safeHexEqual(parts.v1 || '', expected);
  } else if (sigHeader) {
    // 2. Direct HMAC-SHA256 hex or base64
    const cleaned = sigHeader.replace(/^sha256=/i, '').trim();
    const expectedHex = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');
    const expectedB64 = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('base64');
    verified = safeHexEqual(cleaned, expectedHex) || safeHexEqual(cleaned, expectedB64);
  }

  // 3. ClassIn EEO MD5 safeKey + timeStamp
  if (!verified && typeof parsedPayload.safeKey === 'string' && parsedPayload.timeStamp !== undefined) {
    const ts = Number(parsedPayload.timeStamp);
    const nowSec = Math.floor(Date.now() / 1000);
    if (Number.isFinite(ts) && Math.abs(nowSec - ts) <= CLASSIN_WEBHOOK_TOLERANCE_SEC) {
      const expectedMd5 = crypto.createHash('md5').update(`${secret}${ts}`).digest('hex');
      verified = safeHexEqual(parsedPayload.safeKey, expectedMd5);
    }
  }

  // 4. Constant-time shared secret header
  if (!verified && sharedHeader) {
    verified = safeHexEqual(sharedHeader, secret);
  }

  if (!verified) {
    return { status: 401, body: { error: 'Invalid ClassIn webhook signature.' } };
  }

  const event = String(
    params.headers['x-classin-event'] ||
      params.headers['x-webhook-event'] ||
      parsedPayload.Cmd ||
      parsedPayload.event ||
      parsedPayload.action ||
      'classin.event',
  ).slice(0, 120);

  const deliveryId = String(
    params.headers['x-classin-delivery-id'] ||
      params.headers['x-webhook-delivery-id'] ||
      parsedPayload.deliveryId ||
      parsedPayload.eventId ||
      crypto.createHash('sha256').update(`${event}:${params.rawBody}`).digest('hex').slice(0, 24),
  ).slice(0, 120);

  const duplicate = trackClassInDelivery(`classin:${deliveryId}`);
  if (!duplicate) {
    recordExternalWebhookDelivery({
      provider: 'classin',
      event,
      deliveryId,
      verified: true,
      headers: {
        'x-classin-event': event,
        'x-classin-delivery-id': deliveryId,
      },
      payload: parsedPayload,
    });
  }

  return {
    status: 200,
    body: {
      received: true,
      provider: 'classin',
      event,
      deliveryId,
      duplicate,
    },
  };
}

// ---------------------------------------------------------------------------
// VooV Meeting (Tencent Meeting International) REST API (HMAC-SHA256 AK/SK)
// ---------------------------------------------------------------------------

const VOOV_API_BASE = 'https://api.meeting.qq.com';

export function getVoovStatus() {
  const apiConfigured =
    hasSecret([...SECRET_CANDIDATES.voovAppId]) &&
    hasSecret([...SECRET_CANDIDATES.voovSecretId]) &&
    hasSecret([...SECRET_CANDIDATES.voovSecretKey]);
  const loginConfigured =
    hasSecret([...SECRET_CANDIDATES.voovUsername]) && hasSecret([...SECRET_CANDIDATES.voovPassword]);
  return {
    configured: apiConfigured || loginConfigured,
    apiConfigured,
    loginConfigured,
    baseUrl: VOOV_API_BASE,
    defaultUserId: getSecretValue([...SECRET_CANDIDATES.voovUserId]),
    envVars: ['VOOV_APP_ID', 'VOOV_SDK_ID', 'VOOV_SECRET_ID', 'VOOV_SECRET_KEY', 'VOOV_USER_ID'],
  };
}

function buildVoovSignedHeaders(method: string, uriWithQuery: string, bodyString: string) {
  const appId = getSecretValue([...SECRET_CANDIDATES.voovAppId]);
  const sdkId = getSecretValue([...SECRET_CANDIDATES.voovSdkId]);
  const secretId = getSecretValue([...SECRET_CANDIDATES.voovSecretId]);
  const secretKey = getSecretValue([...SECRET_CANDIDATES.voovSecretKey]);

  if (!appId || !secretId || !secretKey) {
    throw new Error(
      'VooV Meeting REST API credentials are not configured. Add VOOV_APP_ID, VOOV_SECRET_ID, and VOOV_SECRET_KEY in Settings -> Secrets.',
    );
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = String(crypto.randomInt(100000, 99999999));

  const headerString = `X-TC-Key=${secretId}&X-TC-Nonce=${nonce}&X-TC-Timestamp=${timestamp}`;
  const toSign = `${method.toUpperCase()}\n${headerString}\n${uriWithQuery}\n${bodyString}`;
  const hmacHex = crypto.createHmac('sha256', secretKey).update(toSign, 'utf8').digest('hex');
  const signature = Buffer.from(hmacHex, 'utf8').toString('base64');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-TC-Key': secretId,
    'X-TC-Timestamp': timestamp,
    'X-TC-Nonce': nonce,
    'X-TC-Signature': signature,
    AppId: appId,
    'X-TC-Registered': '1',
  };
  if (sdkId) headers.SdkId = sdkId;
  return headers;
}

export async function listVoovMeetings(userId?: string) {
  const uid = (userId || getSecretValue([...SECRET_CANDIDATES.voovUserId])).trim();
  if (!uid) {
    throw new Error('A VooV host userid is required (provide it or set VOOV_USER_ID in Secrets).');
  }
  const uri = `/v1/meetings?userid=${encodeURIComponent(uid)}&instanceid=1`;
  const headers = buildVoovSignedHeaders('GET', uri, '');
  const res = await fetch(`${VOOV_API_BASE}${uri}`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error_info?: { message?: string } })?.error_info?.message || `VooV API HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export async function createVoovMeeting(params: {
  userid?: string;
  subject: string;
  startTimeSec: number;
  endTimeSec: number;
  muteOnJoin?: boolean;
}) {
  const uid = (params.userid || getSecretValue([...SECRET_CANDIDATES.voovUserId])).trim();
  if (!uid) {
    throw new Error('A VooV host userid is required (provide it or set VOOV_USER_ID in Secrets).');
  }
  const bodyObj = {
    userid: uid,
    instanceid: 1,
    subject: params.subject.trim().slice(0, 200),
    type: 0,
    start_time: String(params.startTimeSec),
    end_time: String(params.endTimeSec),
    settings: {
      mute_enable_join: params.muteOnJoin ?? true,
      enable_waiting_room: false,
    },
  };
  const bodyString = JSON.stringify(bodyObj);
  const uri = '/v1/meetings';
  const headers = buildVoovSignedHeaders('POST', uri, bodyString);

  const res = await fetch(`${VOOV_API_BASE}${uri}`, {
    method: 'POST',
    headers,
    body: bodyString,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error_info?: { message?: string } })?.error_info?.message || `VooV API HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export async function diagnoseClassInAndVoov() {
  const ci = getClassInStatus();
  const voov = getVoovStatus();

  let classinProbe: { ok: boolean; message: string; data?: unknown } = {
    ok: false,
    message: ci.apiConfigured
      ? 'Configured'
      : 'Add CLASSIN_SID and CLASSIN_SECRET in Settings -> Secrets to enable live EEO course/classroom API.',
  };

  if (ci.apiConfigured) {
    try {
      const courseList = await executeClassInMcpTool('list_courses', { page: 1, perpage: 5 });
      const errNo = (courseList as { error_info?: { errno?: number; error?: string } })?.error_info;
      if (errNo && errNo.errno && errNo.errno !== 1) {
        classinProbe = { ok: false, message: errNo.error || `ClassIn errno ${errNo.errno}`, data: courseList };
      } else {
        classinProbe = { ok: true, message: 'ClassIn EEO API live and responsive.', data: courseList };
      }
    } catch (err: unknown) {
      classinProbe = { ok: false, message: err instanceof Error ? err.message : 'ClassIn API probe failed.' };
    }
  }

  let voovProbe: { ok: boolean; message: string } = {
    ok: false,
    message: voov.apiConfigured
      ? 'Configured'
      : 'Add VOOV_APP_ID, VOOV_SECRET_ID, VOOV_SECRET_KEY in Settings -> Secrets to enable VooV API.',
  };

  if (voov.apiConfigured && voov.defaultUserId) {
    try {
      await listVoovMeetings(voov.defaultUserId);
      voovProbe = { ok: true, message: 'VooV Meeting REST API live and responsive.' };
    } catch (err: unknown) {
      voovProbe = { ok: false, message: err instanceof Error ? err.message : 'VooV API probe failed.' };
    }
  }

  return {
    classin: { ...ci, probe: classinProbe },
    voov: { ...voov, probe: voovProbe },
  };
}
