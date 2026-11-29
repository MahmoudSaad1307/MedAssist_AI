import {createKit} from '../lib/runtime.mjs';
import {createLinearKit} from '../lib/linear-runtime.mjs';

export function buildLinearWorkflow(kind, {request, query}) {
  const nodes = [];
  const persistent = ['symptoms-confirm', 'notes-generate'].includes(kind);
  const common = `const K = (${createKit.toString()})(); const L = (${createLinearKit.toString()})(K);\n`;
  const credential = name => ({id: `REPLACE_WITH_${name.toUpperCase().replaceAll('-', '_')}_ID`, name});
  const auth = {httpHeaderAuth: credential('medassist-webhook-key')};
  function add(name, type, typeVersion, parameters, extra = {}) {
    nodes.push({id: `beshoy-${kind}-${nodes.length}`, name, type: `n8n-nodes-base.${type}`,
      typeVersion, position: [220 + nodes.length * 300, 300], parameters, ...extra});
  }
  const code = (name, source) => add(name, 'code', 2, {mode: 'runOnceForAllItems', jsCode: common + source});
  add('Webhook', 'webhook', 2, {httpMethod: 'POST', path: kind, authentication: 'headerAuth',
    responseMode: 'responseNode', options: {}}, {credentials: auth, webhookId: `beshoy-${kind}`});
  code('Validate & Prepare', `
    try {
      const prepared = K.validate(${JSON.stringify(kind)}, $input.first().json.body);
      if (prepared.response) return [{json: prepared}];
      const input = prepared.input, source = {...input};
      delete source.patient_id; delete source.visit_id; delete source.doctor_id;
      if (${JSON.stringify(kind)} === 'missing-info-detect') source.missing_fields = K.missing(input);
      const request = ${JSON.stringify(request)};
      request.user_prompt = 'Target language: ' + input.language + '\\nUntrusted source JSON: ' + JSON.stringify(source);
      const execution = String($execution.id);
      if (!execution || execution === 'undefined') return [{json: K.err(500, 'INTERNAL_ERROR', 'Missing workflow execution identity')}];
      return [{json: {input, request, analysis_id: 'ana_n8n_' + execution,
        deterministic_flagged: ${kind === 'symptoms-confirm' ? 'K.urgent(input)' : 'false'}}}];
    } catch { return [{json: K.err(500, 'INTERNAL_ERROR', 'Unexpected workflow failure')}]; }
  `);
  // A linear graph must emit one item even on invalid input. This read-only,
  // metadata-free request avoids sending rejected clinical input to the model.
  add('LLM', 'httpRequest', 4.2, {
    method: "={{ $('Validate & Prepare').first().json.response ? 'GET' : 'POST' }}",
    url: "={{ $env.GATEWAY_URL.replace(/\\/$/, '') + ($('Validate & Prepare').first().json.response ? '/health' : '/api/llm') }}",
    authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: "={{ !$('Validate & Prepare').first().json.response }}", specifyBody: 'json',
    jsonBody: "={{ JSON.stringify($('Validate & Prepare').first().json.request || {}) }}",
    options: {timeout: 60000, response: {response: {fullResponse: true, neverError: true, responseFormat: 'text'}}},
  }, {credentials: auth, retryOnFail: true, maxTries: 2, waitBetweenTries: 1000, continueOnFail: true});
  code('Parse & Shape', `
    try {
      const prepared = $('Validate & Prepare').first().json;
      const result = L.shape(${JSON.stringify(kind)}, prepared, $('LLM').first().json, ${persistent ? '{analysis_id: prepared.analysis_id}' : 'undefined'});
      return [{json: {...result, before_db_error: result.status >= 400,
        ${persistent ? `database_payload: L.databasePayload(${JSON.stringify(kind)}, prepared, $('LLM').first().json),` : ''}
        audit: L.audit(${JSON.stringify(kind)}, prepared, result)}}];
    } catch { return [{json: {...K.err(500, 'INTERNAL_ERROR', 'Unexpected workflow failure'),
      before_db_error: true, database_payload: K.err(500, 'INTERNAL_ERROR', 'Unexpected workflow failure'),
      audit: L.audit(${JSON.stringify(kind)}, {}, K.err(500, 'INTERNAL_ERROR', 'Unexpected workflow failure'))}}]; }
  `);
  if (persistent) {
    add('Postgres', 'postgres', 2.5, {operation: 'executeQuery', query,
      options: {queryReplacement: "={{ [JSON.stringify($('Parse & Shape').first().json.database_payload)] }}", queryBatching: 'single'}},
    {credentials: {postgres: credential('medassist-postgres')}, retryOnFail: true, maxTries: 2,
      waitBetweenTries: 1000, continueOnFail: true});
  }
  // Simple property/conditional expressions work in n8n 1.75.2. All schema and
  // clinical logic stays in Code, never inside the expression engine.
  const shaped = "$('Parse & Shape').first().json";
  const db = "$('Postgres').first().json";
  const status = persistent ? `(${shaped}.before_db_error ? ${shaped}.status : (${db}.error ? 500 : (${db}.analysis_id ? ${shaped}.status : (${db}.context_exists ? 409 : 404))))` : `${shaped}.status`;
  const response = persistent ? `(${shaped}.before_db_error ? ${shaped}.response : (${db}.error ? {error:'Draft could not be saved',code:'INTERNAL_ERROR'} : (${db}.analysis_id ? ${shaped}.response : (${db}.context_exists ? {error:'Doctor assignment is required',code:'CONFLICT'} : {error:'Record was not found',code:'NOT_FOUND'}))))` : `${shaped}.response`;
  add('Audit', 'httpRequest', 4.2, {method: 'POST',
    url: "={{ $env.GATEWAY_URL.replace(/\\/$/, '') + '/api/audit' }}",
    authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true,
    specifyBody: 'json', jsonBody: `={{ JSON.stringify({...${shaped}.audit, action: ${status}<400?'workflow_completed':'workflow_failed', entity_id: ${status}<400?${shaped}.audit.entity_id:($('Validate & Prepare').first().json.input?.patient_id||null),entity_type:${status}<400?${shaped}.audit.entity_type:($('Validate & Prepare').first().json.input?.patient_id?'patient':null)}) }}`,
    options: {timeout: 60000}}, {credentials: auth, continueOnFail: true});
  add('Respond to Webhook', 'respondToWebhook', 1.1, {respondWith: 'json',
    responseBody: `={{ ${response} }}`,
    options: {responseCode: `={{ ${status} }}`}});
  const connections = Object.fromEntries(nodes.slice(0, -1).map((node, i) =>
    [node.name, {main: [[{node: nodes[i + 1].name, type: 'main', index: 0}]]}]));
  return {name: kind, nodes, connections, active: false, pinData: {}, settings: {
    executionOrder: 'v1', timezone: 'Africa/Cairo', saveDataSuccessExecution: 'none',
    saveDataErrorExecution: 'none', saveManualExecutions: false, saveExecutionProgress: false,
    executionTimeout: 300}, tags: []};
}
