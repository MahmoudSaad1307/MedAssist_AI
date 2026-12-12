import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { medicalRecordsHttpApi } from './medical-records.http';
import { mapGatewayDocument, mapGatewayDocumentList } from './medical-records.gateway';

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Shape returned by gateway/routes/documents.py (F1/F2/F3), including the storage fields the UI must never see.
const gatewayRecord = {
  document_id: 'docm_abc123',
  patient_id: 'pat_001',
  file_name: 'cbc.pdf',
  category: 'clinical-history',
  mime_type: 'application/pdf',
  file_size_bytes: 2048,
  object_path: 'documents/pat_001/docm_abc123/cbc.pdf',
  storage_url: 'https://storage.example/public/cbc.pdf',
  file_url: 'https://gateway.example/api/files/docm_abc123',
  status: 'needs-review',
  uploaded_by: 'doc_003',
  uploaded_at: '2026-11-21T10:00:00+02:00',
};

const expectedDocument = {
  document_id: 'docm_abc123',
  patient_id: 'pat_001',
  file_name: 'cbc.pdf',
  size_bytes: 2048,
  category: 'clinical_history',
  status: 'needs_review',
  uploaded_at: '2026-11-21T10:00:00+02:00',
  page_count: null,
  error_message: null,
};

describe('gateway document mapping', () => {
  it('maps hyphenated gateway values and drops every storage field', () => {
    expect(mapGatewayDocument(gatewayRecord)).toEqual(expectedDocument);
  });

  it('treats a timestamp without an offset as UTC instead of rejecting it', () => {
    const mapped = mapGatewayDocument({ ...gatewayRecord, uploaded_at: '2026-11-21T08:00:00' });
    expect(mapped.uploaded_at).toBe('2026-11-21T08:00:00Z');
  });

  it('rejects unknown categories and statuses with a non-PHI error', () => {
    expect(() => mapGatewayDocument({ ...gatewayRecord, category: 'weird' })).toThrow(
      'The server returned an unexpected document record.'
    );
    expect(() => mapGatewayDocument({ ...gatewayRecord, status: 'archived' })).toThrow(
      'The server returned an unexpected document record.'
    );
  });

  it('sorts newest first and pages on the client', () => {
    const body = {
      items: [
        { ...gatewayRecord, document_id: 'docm_old', uploaded_at: '2026-01-01T00:00:00+00:00' },
        { ...gatewayRecord, document_id: 'docm_new', uploaded_at: '2026-03-01T00:00:00+00:00' },
        { ...gatewayRecord, document_id: 'docm_mid', uploaded_at: '2026-02-01T00:00:00+00:00' },
      ],
      total: 3,
    };
    const first = mapGatewayDocumentList(body, { page: 1, page_size: 2 });
    expect(first.total).toBe(3);
    expect(first.items.map((item) => item.document_id)).toEqual(['docm_new', 'docm_mid']);
    const second = mapGatewayDocumentList(body, { page: 2, page_size: 2 });
    expect(second.items.map((item) => item.document_id)).toEqual(['docm_old']);
  });

  it('rejects a list that is not in the gateway shape', () => {
    expect(() => mapGatewayDocumentList({ documents: [] }, {})).toThrow(
      'The server returned an unexpected document list.'
    );
  });
});

describe('medical records HTTP adapter (F2, F3)', () => {
  it('lists documents, converts filters to the gateway spelling and exposes no storage fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [gatewayRecord], total: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await medicalRecordsHttpApi.listDocuments({
      patient_id: 'pat_001',
      category: 'clinical_history',
      status: 'needs_review',
    });

    expect(result.total).toBe(1);
    expect(result.items[0]).toEqual(expectedDocument);
    const requested = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(requested.pathname.endsWith('/api/documents')).toBe(true);
    expect(requested.searchParams.get('patient_id')).toBe('pat_001');
    expect(requested.searchParams.get('category')).toBe('clinical-history');
    expect(requested.searchParams.get('status')).toBe('needs-review');
  });

  it('gets one document and keeps the gateway error code on failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(gatewayRecord)));
    await expect(medicalRecordsHttpApi.getDocument('docm_abc123')).resolves.toEqual(expectedDocument);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: "Document 'x' not found", code: 'DOCUMENT_NOT_FOUND' }, 404))
    );
    await expect(medicalRecordsHttpApi.getDocument('x')).rejects.toMatchObject({
      status: 404,
      code: 'DOCUMENT_NOT_FOUND',
    });
  });

  it('fails closed with 503 when the gateway is unreachable, so the runner cannot fall back to mock data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(medicalRecordsHttpApi.listDocuments({ patient_id: 'pat_001' })).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects a document record that does not match the contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ items: [{ ...gatewayRecord, category: 'weird' }], total: 1 }))
    );
    await expect(medicalRecordsHttpApi.listDocuments({})).rejects.toMatchObject({ status: 502 });
  });

  it('passes page_count and the fixed failure message through', () => {
    const failed = mapGatewayDocument({
      ...gatewayRecord,
      status: 'failed',
      page_count: 2,
      error_message: 'No lab values could be read from this document.',
    });
    expect(failed.status).toBe('failed');
    expect(failed.page_count).toBe(2);
    expect(failed.error_message).toBe('No lab values could be read from this document.');
  });
});

const gatewayExtraction = {
  result_id: 'lab_abc',
  document_id: 'docm_abc123',
  patient_id: 'pat_001',
  test_name: 'Hemoglobin',
  canonical_test_key: 'hemoglobin',
  report_date: '2026-11-06',
  extracted: { value_text: '13.8', value_number: 13.8, unit: 'g/dL' },
  reference_range: { low: 12, high: 16, text: '12.0 - 16.0' },
  source_page: 1,
  source_excerpt: 'Hemoglobin 13.8 g/dL; reference 12.0 - 16.0',
  confidence: 0.9,
  is_uncertain: false,
  review: {
    status: 'pending',
    verified: null,
    flag_reason: null,
    acknowledged_uncertain: false,
    reviewed_by: null,
    reviewed_at: null,
  },
  version: 1,
};

describe('medical records HTTP adapter (F4, F5, F8)', () => {
  it('reads extractions and validates the strict wire shape', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [gatewayExtraction], total: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    const items = await medicalRecordsHttpApi.getDocumentExtractions('docm_abc123');
    expect(items).toHaveLength(1);
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).pathname.endsWith('/api/documents/docm_abc123/extractions')).toBe(true);
  });

  it('rejects an extraction with an unexpected field without echoing its content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ items: [{ ...gatewayExtraction, surprise: 'Hemoglobin 13.8' }], total: 1 }))
    );
    const error = await medicalRecordsHttpApi.getDocumentExtractions('docm_abc123').catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 502 });
    expect(String((error as Error).message)).not.toContain('13.8');
  });

  it('posts a review to the document of the loaded result and maps the response', async () => {
    const verified = {
      ...gatewayExtraction,
      review: {
        status: 'verified',
        verified: { value_number: 13.8, unit: 'g/dL', low: 12, high: 16 },
        flag_reason: null,
        acknowledged_uncertain: false,
        reviewed_by: 'doc_003',
        reviewed_at: '2026-11-21T12:00:00+02:00',
      },
      version: 2,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ items: [gatewayExtraction], total: 1 }))
      .mockResolvedValueOnce(jsonResponse(verified));
    vi.stubGlobal('fetch', fetchMock);
    await medicalRecordsHttpApi.getDocumentExtractions('docm_abc123');

    const submission = {
      patient_id: 'pat_001',
      result_id: 'lab_abc',
      expected_version: 1,
      decision: 'verify' as const,
      edit: null,
      flag_reason: null,
      acknowledge_uncertain: false,
    };
    const result = await medicalRecordsHttpApi.submitReview(submission);
    expect(result.review.status).toBe('verified');
    expect(result.version).toBe(2);
    const call = fetchMock.mock.calls[1];
    expect(new URL(String(call?.[0])).pathname.endsWith('/api/labs/docm_abc123/review')).toBe(true);
    expect(JSON.parse(String((call?.[1] as RequestInit).body))).toEqual(submission);
  });

  it('refuses to review a result whose document was never loaded', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      medicalRecordsHttpApi.submitReview({
        patient_id: 'pat_001',
        result_id: 'lab_never_loaded',
        expected_version: 1,
        decision: 'verify',
        edit: null,
        flag_reason: null,
        acknowledge_uncertain: false,
      })
    ).rejects.toMatchObject({ status: 409 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the gateway error code on a version conflict', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(jsonResponse({ items: [gatewayExtraction], total: 1 }))
        .mockResolvedValueOnce(jsonResponse({ error: 'This result was changed by someone else.', code: 'VERSION_CONFLICT' }, 409))
    );
    await medicalRecordsHttpApi.getDocumentExtractions('docm_abc123');
    await expect(
      medicalRecordsHttpApi.submitReview({
        patient_id: 'pat_001',
        result_id: 'lab_abc',
        expected_version: 1,
        decision: 'verify',
        edit: null,
        flag_reason: null,
        acknowledge_uncertain: false,
      })
    ).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
  });

  it('fails closed with 503 when the gateway is unreachable during review or retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(medicalRecordsHttpApi.retryDocument('docm_abc123')).rejects.toMatchObject({ status: 503 });
    await expect(medicalRecordsHttpApi.getDocumentExtractions('docm_abc123')).rejects.toMatchObject({ status: 503 });
  });

  it('retries a failed document through F4 and maps the record', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ...gatewayRecord, status: 'processing' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await medicalRecordsHttpApi.retryDocument('docm_abc123');
    expect(result.status).toBe('processing');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname.endsWith('/api/documents/docm_abc123/analyze')).toBe(true);
    expect((init as RequestInit).method).toBe('POST');
  });
});

const gatewayObservation = {
  observation_id: 'obs_lab_abc',
  patient_id: 'pat_001',
  document_id: 'docm_abc123',
  result_id: 'lab_abc',
  canonical_test_key: 'hemoglobin',
  test_name: 'Hemoglobin',
  value_number: 13.8,
  unit: 'g/dL',
  low: 12,
  high: 16,
  observed_on: '2026-11-06',
  range_status: 'within_range',
};

describe('medical records HTTP adapter (F7 trends, F9 validated observations)', () => {
  it('reads validated observations', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [gatewayObservation], total: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await medicalRecordsHttpApi.getValidatedObservations('pat_001');
    expect(result.total).toBe(1);
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).pathname.endsWith('/api/patients/pat_001/lab-observations')).toBe(true);
  });

  it('asks for one test and returns its series', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ canonical_test_key: 'hemoglobin', items: [gatewayObservation], total: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await medicalRecordsHttpApi.getTrend('pat_001', 'hemoglobin');
    expect(result.items).toHaveLength(1);
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.pathname.endsWith('/api/patients/pat_001/lab-trends')).toBe(true);
    expect(url.searchParams.get('test')).toBe('hemoglobin');
  });

  it('rejects a trend for a different test than the one requested', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ canonical_test_key: 'glucose', items: [], total: 0 }))
    );
    await expect(medicalRecordsHttpApi.getTrend('pat_001', 'hemoglobin')).rejects.toMatchObject({ status: 502 });
  });

  it('rejects observations with an unexpected field instead of displaying them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ items: [{ ...gatewayObservation, review_status: 'pending' }], total: 1 }))
    );
    await expect(medicalRecordsHttpApi.getValidatedObservations('pat_001')).rejects.toMatchObject({ status: 502 });
  });

  it('keeps the UNIT_MISMATCH code so the page can refuse to chart mixed units', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ error: 'This test was recorded in different units, so it cannot be shown as one trend.', code: 'UNIT_MISMATCH' }, 409)
      )
    );
    await expect(medicalRecordsHttpApi.getTrend('pat_001', 'hemoglobin')).rejects.toMatchObject({
      status: 409,
      code: 'UNIT_MISMATCH',
    });
  });
});

const gatewayExplanation = {
  explanation_id: 'lexp_abc123',
  patient_id: 'pat_001',
  document_id: 'docm_abc123',
  language: 'en',
  text: 'Your hemoglobin is within the reference range. Your doctor will discuss the results.',
  sources: [
    {
      document_id: 'who_anemia',
      title: 'Anaemia guideline',
      organization: 'WHO',
      year: 2011,
      page: null,
      topic: 'hemoglobin',
      url: null,
    },
  ],
  review_status: 'pending',
  reviewed_by: null,
  reviewed_at: null,
};

describe('medical records HTTP adapter (F6 explanations)', () => {
  it('reads an explanation for one document and language', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(gatewayExplanation));
    vi.stubGlobal('fetch', fetchMock);
    const result = await medicalRecordsHttpApi.getExplanation('pat_001', 'docm_abc123', 'ar');
    expect(result?.explanation_id).toBe('lexp_abc123');
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.pathname.endsWith('/api/labs/docm_abc123/explanation')).toBe(true);
    expect(url.searchParams.get('patient_id')).toBe('pat_001');
    expect(url.searchParams.get('language')).toBe('ar');
  });

  it('defaults the language to English and returns null when no explanation exists yet', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(null));
    vi.stubGlobal('fetch', fetchMock);
    await expect(medicalRecordsHttpApi.getExplanation('pat_001', 'docm_abc123')).resolves.toBeNull();
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams.get('language')).toBe('en');
  });

  it('keeps CONTENT_NOT_APPROVED so a patient is told the doctor has not approved yet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: 'This explanation has not been approved by a doctor yet.', code: 'CONTENT_NOT_APPROVED' }, 403))
    );
    await expect(medicalRecordsHttpApi.getExplanation('pat_001', 'docm_abc123')).rejects.toMatchObject({
      status: 403,
      code: 'CONTENT_NOT_APPROVED',
    });
  });

  it('refuses an explanation without sources or with unknown fields, without echoing its text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ...gatewayExplanation, sources: [] })));
    const noSources = await medicalRecordsHttpApi.getExplanation('pat_001', 'docm_abc123').catch((caught: unknown) => caught);
    expect(noSources).toMatchObject({ status: 502 });
    expect(String((noSources as Error).message)).not.toContain('hemoglobin');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ...gatewayExplanation, surprise: true })));
    await expect(medicalRecordsHttpApi.getExplanation('pat_001', 'docm_abc123')).rejects.toMatchObject({ status: 502 });
  });

  it('generates a draft with a long timeout and posts only patient and language in the body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(gatewayExplanation));
    vi.stubGlobal('fetch', fetchMock);
    const result = await medicalRecordsHttpApi.generateExplanation({
      patient_id: 'pat_001',
      document_id: 'docm_abc123',
      language: 'en',
    });
    expect(result.review_status).toBe('pending');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname.endsWith('/api/labs/docm_abc123/explain')).toBe(true);
    expect((init as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ patient_id: 'pat_001', language: 'en' });
  });

  it('keeps the gateway error codes for generation failures', async () => {
    for (const [status, code] of [[503, 'KNOWLEDGE_UNAVAILABLE'], [422, 'NO_SOURCES_FOUND'], [409, 'NO_VALIDATED_RESULTS']] as const) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'x', code }, status)));
      await expect(
        medicalRecordsHttpApi.generateExplanation({ patient_id: 'pat_001', document_id: 'docm_abc123', language: 'en' })
      ).rejects.toMatchObject({ status, code });
    }
  });

  it('fails closed with 503 when the gateway is unreachable, so no mock explanation can appear', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(medicalRecordsHttpApi.getExplanation('pat_001', 'docm_abc123')).rejects.toMatchObject({ status: 503 });
    await expect(
      medicalRecordsHttpApi.generateExplanation({ patient_id: 'pat_001', document_id: 'docm_abc123', language: 'en' })
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      medicalRecordsHttpApi.decideExplanation({ explanation_id: 'lexp_abc123', decision: 'approve', reason: null })
    ).rejects.toMatchObject({ status: 503 });
  });

  it('posts a doctor decision to the explanation and maps the response', async () => {
    const approved = { ...gatewayExplanation, review_status: 'approved', reviewed_by: 'doc_003', reviewed_at: '2026-12-05T12:00:00+02:00' };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ explanation: approved }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await medicalRecordsHttpApi.decideExplanation({
      explanation_id: 'lexp_abc123',
      decision: 'approve',
      reason: null,
    });
    expect(result.explanation.review_status).toBe('approved');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname.endsWith('/api/lab-explanations/lexp_abc123/decision')).toBe(true);
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ decision: 'approve', reason: null });
  });

  it('rejects an invalid decision request before sending anything', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      medicalRecordsHttpApi.decideExplanation({ explanation_id: '', decision: 'approve', reason: null })
    ).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

type ProgressHandler = (event: { lengthComputable: boolean; loaded: number; total: number }) => void;

class FakeXhr {
  static last: FakeXhr | null = null;
  static onSend: ((instance: FakeXhr) => void) | null = null;
  upload: { onprogress: ProgressHandler | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  statusText = '';
  responseText = '';
  timeout = 0;
  withCredentials = false;
  method = '';
  url = '';
  body: unknown = null;
  headers: Record<string, string> = {};
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(key: string, value: string) {
    this.headers[key] = value;
  }
  send(body: unknown) {
    this.body = body;
    FakeXhr.last = this;
    FakeXhr.onSend?.(this);
  }
  abort() {
    this.onabort?.();
  }
}

async function startUpload(extra: { on_progress?: (progress: number) => void; signal?: AbortSignal } = {}) {
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/api/uploads/init')) {
      return jsonResponse(
        {
          document_id: 'docm_abc123',
          object_path: 'documents/pat_001/docm_abc123/cbc.pdf',
          storage_backend: 'local',
          upload_url: 'http://localhost:8000/api/uploads/direct/documents/pat_001/docm_abc123/cbc.pdf',
          headers: { 'Content-Type': 'application/pdf' },
        },
        201
      );
    }
    if (String(url).endsWith('/api/uploads/complete')) {
      return jsonResponse(gatewayRecord, 200);
    }
    throw new Error(`Unexpected fetch url=${url} body=${String(init?.body)}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  let captured: FakeXhr | undefined;
  FakeXhr.onSend = (instance) => {
    captured = instance;
  };
  FakeXhr.last = null;

  const promise = medicalRecordsHttpApi.uploadDocument({
    file: new File(['%PDF-1.4'], 'cbc.pdf', { type: 'application/pdf' }),
    patient_id: 'pat_001',
    category: 'clinical_history',
    ...extra,
  });

  await waitFor(() => {
    if (!captured) throw new Error('Waiting for FakeXhr.send()');
  });
  return { promise, xhr: captured!, fetchMock };
}

describe('medical records HTTP adapter (F1 upload)', () => {
  it('runs direct signed upload with gateway spelling, reports progress and maps the response', async () => {
    const progress: number[] = [];
    const { promise, xhr, fetchMock } = await startUpload({ on_progress: (value) => progress.push(value) });

    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
    xhr.status = 200;
    xhr.responseText = JSON.stringify({ status: 'uploaded' });
    xhr.onload?.();

    await expect(promise).resolves.toEqual(expectedDocument);
    expect(progress).toEqual([2, 47.5, 100]);
    expect(xhr.method).toBe('PUT');
    expect(xhr.url.endsWith('/api/uploads/direct/documents/pat_001/docm_abc123/cbc.pdf')).toBe(true);
    expect(xhr.body).toBeInstanceOf(File);

    const initCall = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/api/uploads/init'));
    const initPayload = JSON.parse(String(initCall?.[1]?.body));
    expect(initPayload).toMatchObject({
      patient_id: 'pat_001',
      file_name: 'cbc.pdf',
      content_type: 'application/pdf',
      category: 'clinical-history',
    });
  });

  it('keeps the gateway error code when the upload is rejected', async () => {
    const { promise, xhr } = await startUpload();
    xhr.status = 400;
    xhr.responseText = JSON.stringify({ error: 'File exceeds maximum 20 MB limit', code: 'INVALID_INPUT' });
    xhr.onload?.();
    await expect(promise).rejects.toMatchObject({ status: 400, code: 'INVALID_INPUT' });
  });

  it('fails closed with 503 on a network error instead of faking a successful upload', async () => {
    const { promise, xhr } = await startUpload();
    xhr.onerror?.();
    await expect(promise).rejects.toMatchObject({ status: 503 });
  });

  it('rejects with an AbortError when the user cancels', async () => {
    const controller = new AbortController();
    const { promise } = await startUpload({ signal: controller.signal });
    controller.abort();
    const error = await promise.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe('AbortError');
  });
});
