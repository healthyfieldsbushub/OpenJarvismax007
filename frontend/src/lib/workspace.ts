// Direct client-side Google Workspace REST API helpers using the in-memory OAuth access token.

async function workspaceFetch<T>(
  accessToken: string,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const nestedError = data.error as { message?: string; status?: string } | string | undefined;
    const message =
      (typeof nestedError === 'object' && nestedError?.message) ||
      (typeof nestedError === 'string' && nestedError) ||
      `Google API error (HTTP ${res.status})`;
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return data as T;
}

// 1. Gmail
export async function listGmailMessages(token: string, maxResults = 12) {
  const list = await workspaceFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`,
  );
  const items = list.messages || [];
  const detailed = await Promise.all(
    items.slice(0, maxResults).map(async (m) => {
      const msg = await workspaceFetch<{
        id: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      }>(
        token,
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
      );
      const header = (name: string) =>
        msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        id: msg.id,
        subject: header('Subject') || '(No Subject)',
        from: header('From') || 'Unknown',
        date: header('Date'),
        snippet: msg.snippet || '',
      };
    }),
  );
  return detailed;
}

export async function sendGmailMessage(token: string, to: string, subject: string, body: string) {
  const rawMessage = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');
  const encoded = btoa(unescape(encodeURIComponent(rawMessage)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return workspaceFetch(token, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: encoded }),
  });
}

// 2. Google Calendar
export async function listCalendarEvents(token: string) {
  const timeMin = encodeURIComponent(new Date().toISOString());
  const data = await workspaceFetch<{
    items?: Array<{
      id: string;
      summary?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      location?: string;
      htmlLink?: string;
    }>;
  }>(
    token,
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=15&orderBy=startTime&singleEvents=true&timeMin=${timeMin}`,
  );
  return data.items || [];
}

export async function createCalendarEvent(
  token: string,
  summary: string,
  startIso: string,
  endIso: string,
  description?: string,
) {
  return workspaceFetch(token, 'https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    body: JSON.stringify({
      summary,
      description: description || '',
      start: { dateTime: startIso },
      end: { dateTime: endIso },
    }),
  });
}

export async function deleteCalendarEvent(token: string, eventId: string) {
  return workspaceFetch(
    token,
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE' },
  );
}

// 3. Google Drive
export async function listDriveFiles(token: string, queryText = '') {
  const qParts = ['trashed = false'];
  if (queryText.trim()) {
    const escaped = queryText.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const q = encodeURIComponent(qParts.join(' and '));
  const data = await workspaceFetch<{
    files?: Array<{ id: string; name: string; mimeType: string; modifiedTime?: string; webViewLink?: string }>;
  }>(
    token,
    `https://www.googleapis.com/drive/v3/files?pageSize=20&fields=files(id,name,mimeType,modifiedTime,webViewLink)&q=${q}`,
  );
  return data.files || [];
}

export async function trashDriveFile(token: string, fileId: string) {
  return workspaceFetch(
    token,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ trashed: true }),
    },
  );
}

// 4. Google Sheets
export async function listSpreadsheets(token: string) {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
  const data = await workspaceFetch<{
    files?: Array<{ id: string; name: string; modifiedTime?: string; webViewLink?: string }>;
  }>(
    token,
    `https://www.googleapis.com/drive/v3/files?pageSize=15&fields=files(id,name,modifiedTime,webViewLink)&q=${q}`,
  );
  return data.files || [];
}

export async function createSpreadsheet(token: string, title: string) {
  return workspaceFetch<{ spreadsheetId: string; spreadsheetUrl: string }>(
    token,
    'https://sheets.googleapis.com/v4/spreadsheets',
    {
      method: 'POST',
      body: JSON.stringify({ properties: { title } }),
    },
  );
}

export async function readSheetValues(token: string, spreadsheetId: string, range = 'A1:F15') {
  const data = await workspaceFetch<{ values?: string[][] }>(
    token,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
  );
  return data.values || [];
}

// 5. Google Docs
export async function listGoogleDocs(token: string) {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.document' and trashed=false");
  const data = await workspaceFetch<{
    files?: Array<{ id: string; name: string; modifiedTime?: string; webViewLink?: string }>;
  }>(
    token,
    `https://www.googleapis.com/drive/v3/files?pageSize=15&fields=files(id,name,modifiedTime,webViewLink)&q=${q}`,
  );
  return data.files || [];
}

export async function createGoogleDoc(token: string, title: string) {
  return workspaceFetch<{ documentId: string; title: string }>(
    token,
    'https://docs.googleapis.com/v1/documents',
    {
      method: 'POST',
      body: JSON.stringify({ title }),
    },
  );
}

// 6. Google Slides
export async function listGoogleSlides(token: string) {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.presentation' and trashed=false");
  const data = await workspaceFetch<{
    files?: Array<{ id: string; name: string; modifiedTime?: string; webViewLink?: string }>;
  }>(
    token,
    `https://www.googleapis.com/drive/v3/files?pageSize=15&fields=files(id,name,modifiedTime,webViewLink)&q=${q}`,
  );
  return data.files || [];
}

// 7. Google Classroom
export async function listClassroomCourses(token: string) {
  const data = await workspaceFetch<{
    courses?: Array<{ id: string; name: string; section?: string; courseState?: string; alternateLink?: string }>;
  }>(token, 'https://classroom.googleapis.com/v1/courses?pageSize=20');
  return data.courses || [];
}

// 8. Google Tasks
export async function listGoogleTasks(token: string) {
  const data = await workspaceFetch<{
    items?: Array<{ id: string; title: string; status: string; due?: string; notes?: string }>;
  }>(token, 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks?maxResults=25');
  return data.items || [];
}

export async function createGoogleTask(token: string, title: string, notes?: string) {
  return workspaceFetch(token, 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks', {
    method: 'POST',
    body: JSON.stringify({ title, notes: notes || '' }),
  });
}

export async function deleteGoogleTask(token: string, taskId: string) {
  return workspaceFetch(
    token,
    `https://tasks.googleapis.com/tasks/v1/lists/@default/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' },
  );
}

// 9. Google Contacts (People API)
export async function listGoogleContacts(token: string) {
  const data = await workspaceFetch<{
    connections?: Array<{
      resourceName: string;
      names?: Array<{ displayName?: string }>;
      emailAddresses?: Array<{ value?: string }>;
      phoneNumbers?: Array<{ value?: string }>;
    }>;
  }>(
    token,
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers&pageSize=25',
  );
  return (data.connections || []).map((c) => ({
    resourceName: c.resourceName,
    name: c.names?.[0]?.displayName || 'Unnamed Contact',
    email: c.emailAddresses?.[0]?.value || '',
    phone: c.phoneNumbers?.[0]?.value || '',
  }));
}

export async function createGoogleContact(
  token: string,
  givenName: string,
  email: string,
  phone?: string,
) {
  return workspaceFetch(token, 'https://people.googleapis.com/v1/people:createContact', {
    method: 'POST',
    body: JSON.stringify({
      names: [{ givenName }],
      emailAddresses: email ? [{ value: email }] : [],
      phoneNumbers: phone ? [{ value: phone }] : [],
    }),
  });
}

// 10. Google Meet
export async function createMeetSpace(token: string) {
  return workspaceFetch<{ name: string; meetingUri: string; meetingCode: string }>(
    token,
    'https://meet.googleapis.com/v2/spaces',
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
}

// 11. Google Chat
export async function listChatSpaces(token: string) {
  const data = await workspaceFetch<{
    spaces?: Array<{ name: string; displayName?: string; spaceType?: string }>;
  }>(token, 'https://chat.googleapis.com/v1/spaces?pageSize=20');
  return data.spaces || [];
}

export async function sendChatMessage(token: string, spaceName: string, text: string) {
  return workspaceFetch(token, `https://chat.googleapis.com/v1/${spaceName}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}
