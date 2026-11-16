export type EndpointMode = 'mock' | 'real';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface EndpointDefinition {
  readonly id: string;
  readonly label: string;
  readonly owner: string;
  readonly mode: EndpointMode;
  readonly method: HttpMethod;
  readonly path: string;
  readonly successStatus: number;
  readonly customUrl?: string;
}

/**
 * Single source of truth for all endpoint routing in MedAssist AI.
 * Flipping any endpoint mode from 'mock' to 'real' here (or via the dev panel)
 * immediately redirects network calls to the gateway API URL.
 */
export const defaultEndpointsConfig: Record<string, EndpointDefinition> = {
  // ── Mazen: Appointments (M1–M6) ──
  M1: {
    id: 'M1',
    label: 'Parse booking intent',
    owner: 'Mazen',
    mode: 'mock',
    method: 'POST',
    path: '/api/appointments/parse-intent',
    successStatus: 200,
  },
  M2: {
    id: 'M2',
    label: 'List free slots',
    owner: 'Mazen',
    mode: 'mock',
    method: 'GET',
    path: '/api/appointments/slots',
    successStatus: 200,
  },
  M3: {
    id: 'M3',
    label: 'Create appointment',
    owner: 'Mazen',
    mode: 'mock',
    method: 'POST',
    path: '/api/appointments',
    successStatus: 201,
  },
  M4: {
    id: 'M4',
    label: 'List patient appointments',
    owner: 'Mazen',
    mode: 'mock',
    method: 'GET',
    path: '/api/appointments',
    successStatus: 200,
  },
  M5: {
    id: 'M5',
    label: 'Cancel appointment',
    owner: 'Mazen',
    mode: 'mock',
    method: 'DELETE',
    path: '/api/appointments/:id',
    successStatus: 200,
  },
  M6: {
    id: 'M6',
    label: 'Reschedule appointment',
    owner: 'Mazen',
    mode: 'mock',
    method: 'PUT',
    path: '/api/appointments/:id',
    successStatus: 200,
  },

  // ── Mazen: Reminders (M7–M10) ──
  M7: {
    id: 'M7',
    label: 'Get reminder preferences',
    owner: 'Mazen',
    mode: 'mock',
    method: 'GET',
    path: '/api/patients/:id/preferences',
    successStatus: 200,
  },
  M8: {
    id: 'M8',
    label: 'Update reminder preferences',
    owner: 'Mazen',
    mode: 'mock',
    method: 'PUT',
    path: '/api/patients/:id/preferences',
    successStatus: 200,
  },
  M9: {
    id: 'M9',
    label: 'List patient reminders',
    owner: 'Mazen',
    mode: 'mock',
    method: 'GET',
    path: '/api/reminders',
    successStatus: 200,
  },
  M10: {
    id: 'M10',
    label: 'Acknowledge/snooze reminder',
    owner: 'Mazen',
    mode: 'mock',
    method: 'POST',
    path: '/api/reminders/:id/ack',
    successStatus: 200,
  },

  // ── Mazen: Follow-ups (M11–M13) ──
  M11: {
    id: 'M11',
    label: 'Get follow-up check-in',
    owner: 'Mazen',
    mode: 'mock',
    method: 'GET',
    path: '/api/followups/:id',
    successStatus: 200,
  },
  M12: {
    id: 'M12',
    label: 'Submit follow-up answers',
    owner: 'Mazen',
    mode: 'mock',
    method: 'POST',
    path: '/api/followups/:id/reply',
    successStatus: 200,
  },
  M13: {
    id: 'M13',
    label: 'Doctor follow-ups dashboard',
    owner: 'Mazen',
    mode: 'mock',
    method: 'GET',
    path: '/api/doctor/followups',
    successStatus: 200,
  },

  // ── Nourhan: Knowledge Base (N1–N6) ──
  N1: {
    id: 'N1',
    label: 'Search knowledge base',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'POST',
    path: '/api/knowledge/search',
    successStatus: 200,
  },
  N2: {
    id: 'N2',
    label: 'Start processing document',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'POST',
    path: '/api/knowledge/documents',
    successStatus: 202,
  },
  N3: {
    id: 'N3',
    label: 'List knowledge documents',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'GET',
    path: '/api/knowledge/documents',
    successStatus: 200,
  },
  N4: {
    id: 'N4',
    label: 'Get single document status',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'GET',
    path: '/api/knowledge/documents/:id',
    successStatus: 200,
  },
  N5: {
    id: 'N5',
    label: 'Delete knowledge document',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'DELETE',
    path: '/api/knowledge/documents/:id',
    successStatus: 200,
  },
  N6: {
    id: 'N6',
    label: 'Re-ingest document',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'POST',
    path: '/api/knowledge/documents/:id/reingest',
    successStatus: 202,
  },

  // ── Nourhan: Education (N7–N10) ──
  N7: {
    id: 'N7',
    label: 'List educational content',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'GET',
    path: '/api/education',
    successStatus: 200,
  },
  N8: {
    id: 'N8',
    label: 'Get educational content item',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'GET',
    path: '/api/education/:id',
    successStatus: 200,
  },
  N9: {
    id: 'N9',
    label: 'Generate educational content',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'POST',
    path: '/api/education/generate',
    successStatus: 201,
  },
  N10: {
    id: 'N10',
    label: 'List pending review items',
    owner: 'Nourhan',
    mode: 'mock',
    method: 'GET',
    path: '/api/education/pending',
    successStatus: 200,
  },

  // ── Mahmoud: Patient Data, Summarization & Briefing (P1–P5) ──
  P1: {
    id: 'P1',
    label: 'Register patient',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'POST',
    path: '/api/patients',
    successStatus: 201,
  },
  P2: {
    id: 'P2',
    label: 'Get/list patient records',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'GET',
    path: '/api/patients/:id',
    successStatus: 200,
  },
  P3: {
    id: 'P3',
    label: 'Summarize patient file',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'POST',
    path: '/api/patients/:id/summary',
    successStatus: 201,
  },
  P4: {
    id: 'P4',
    label: 'Read-aloud medical record',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'POST',
    path: '/api/patients/:id/readaloud',
    successStatus: 200,
  },
  P5: {
    id: 'P5',
    label: 'Daily doctor briefing',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'GET',
    path: '/api/doctor/briefing',
    successStatus: 200,
  },

  // ── Shared Services (S1–S6) ──
  S1: {
    id: 'S1',
    label: 'Text to speech (TTS)',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'POST',
    path: '/api/tts',
    successStatus: 200,
  },
  S2: {
    id: 'S2',
    label: 'AI model completion (LLM)',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'POST',
    path: '/api/llm',
    successStatus: 200,
  },
  S3: {
    id: 'S3',
    label: 'Vector embeddings',
    owner: 'Mahmoud',
    mode: 'mock',
    method: 'POST',
    path: '/api/embed',
    successStatus: 200,
  },
  S4: {
    id: 'S4',
    label: 'Medical approval service',
    owner: 'Mahmoud/Karim',
    mode: 'mock',
    method: 'POST',
    path: '/api/approvals',
    successStatus: 200,
  },
  S5: {
    id: 'S5',
    label: 'Audit logging service',
    owner: 'Mahmoud/Karim',
    mode: 'mock',
    method: 'POST',
    path: '/api/audit',
    successStatus: 200,
  },
  S6: {
    id: 'S6',
    label: 'Speech to text transcription',
    owner: 'Beshoy',
    mode: 'mock',
    method: 'POST',
    path: '/api/transcribe',
    successStatus: 200,
  },
};

