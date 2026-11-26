// Additional pure helpers for branch-free workflows; shared runtime/STT stay intact.
export function createLinearKit(K) {
  function assess(kind, prepared, http) {
    if (prepared.response) return prepared;
    try {
      // n8n HTTP Request 4.2 returns text in `data`, JSON in `body`.
      let body = http.body ?? http.data ?? http;
      if (typeof body === 'string') body = JSON.parse(body);
      if (typeof body.output === 'string') {
        // Repair serialization only. Never evaluate code or infer clinical facts.
        const serialized = body.output.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        body = {...body, output: JSON.parse(serialized)};
      }
      return K.assess(kind, prepared.input, {...http, body}, 1);
    } catch {
      return K.assess(kind, prepared.input, {...http, body: {}}, 1);
    }
  }
  function databasePayload(kind, prepared, http) {
    const result = assess(kind, prepared, http);
    return {kind, ...result, input: prepared.input ?? null,
      analysis_id: prepared.analysis_id, prompt_version: prepared.request?.prompt_version ?? null};
  }
  function shape(kind, prepared, http, db) {
    const result = assess(kind, prepared, http);
    if (result.response) return {status: result.status, response: result.response};
    if (db !== undefined) {
      if (db.error) return K.err(500, 'INTERNAL_ERROR', 'Draft could not be saved');
      if (!db.analysis_id) return K.err(db.context_exists ? 409 : 404,
        db.context_exists ? 'CONFLICT' : 'NOT_FOUND',
        db.context_exists ? 'Doctor assignment is required' : 'Record was not found');
    }
    return K.success(kind, prepared.input, result.output, db);
  }
  function audit(kind, prepared, result) {
    const input = prepared.input ?? {};
    return {actor: input.doctor_id || input.patient_id || 'workflow',
      action: result.status < 400 ? 'workflow_completed' : 'workflow_failed',
      workflow_id: kind,
      entity_type: result.response.analysis_id ? (kind === 'notes-generate' ? 'clinical_note' : 'symptom_report') : (input.patient_id ? 'patient' : null),
      entity_id: result.response.analysis_id || input.patient_id || null,
      model: null, prompt_version: prepared.request?.prompt_version ?? null};
  }
  return {assess, databasePayload, shape, audit};
}
