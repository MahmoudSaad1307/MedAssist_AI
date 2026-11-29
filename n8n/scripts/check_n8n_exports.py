#!/usr/bin/env python3
"""Static checks for generated n8n exports; no n8n runtime is invoked."""
import json
import re
import sys
from collections import deque
from pathlib import Path

RESPOND = 'n8n-nodes-base.respondToWebhook'
WEBHOOK = 'n8n-nodes-base.webhook'
POSTGRES = 'n8n-nodes-base.postgres'
HTTP = 'n8n-nodes-base.httpRequest'
CODE = 'n8n-nodes-base.code'
ROOT = Path(__file__).resolve().parents[1]


def reachable(start, connections):
    seen = set()
    queue = deque([start])
    while queue:
        current = queue.popleft()
        if current in seen:
            continue
        seen.add(current)
        for group in connections.get(current, {}).get('main', []):
            for edge in group:
                queue.append(edge.get('node'))
    return seen


def ancestors(target, connections):
    reverse = {}
    for source, outputs in connections.items():
        for group in outputs.get('main', []):
            for edge in group:
                reverse.setdefault(edge.get('node'), set()).add(source)
    found = set()
    queue = deque([target])
    while queue:
        current = queue.popleft()
        for parent in reverse.get(current, set()):
            if parent not in found:
                found.add(parent)
                queue.append(parent)
    return found


def reaches_respond(start, by_name, connections, seen=None):
    seen = set() if seen is None else seen
    if start in seen:
        return False
    seen.add(start)
    node = by_name.get(start)
    if node and node.get('type') == RESPOND:
        return True
    outputs = connections.get(start, {}).get('main', [])
    if not outputs or any(not group for group in outputs):
        return False
    return all(reaches_respond(edge.get('node'), by_name, connections, seen.copy())
               for group in outputs for edge in group)


def has_header_key(node):
    params = node.get('parameters', {})
    headers = params.get('headerParameters', {}).get('parameters', [])
    return any(str(h.get('name', '')).lower() == 'x-medassist-key' for h in headers)


def check(path):
    errors = []
    data = json.loads(path.read_text(encoding='utf-8'))
    nodes = data.get('nodes', [])
    con = data.get('connections', {})
    if not nodes:
        return ['empty workflow'], {}
    by_name = {n.get('name'): n for n in nodes}
    if len(by_name) != len(nodes):
        errors.append('node names must be unique')
    settings = data.get('settings', {})
    if settings.get('saveDataSuccessExecution') != 'none':
        errors.append('saveDataSuccessExecution must be none')
    if settings.get('saveDataErrorExecution') != 'none':
        errors.append('saveDataErrorExecution must be none')
    types = {}
    for node in nodes:
        typ = node.get('type')
        types[typ] = types.get(typ, 0) + 1
        params = node.get('parameters', {})
        if not isinstance(node.get('typeVersion'), (int, float)):
            errors.append(f"{node.get('name')}: missing typeVersion")
        serialized = json.dumps(node, ensure_ascii=False)
        if re.search(r'(?i)https?://(?!\{\{)|bearer\s+[a-z0-9._-]{12,}|(?:api[_-]?key|password)\s*[:=]\s*[\'\"][^\'\"]+', serialized):
            errors.append(f"{node.get('name')}: hard-coded URL/key/secret")
        if typ == WEBHOOK:
            if params.get('httpMethod') != 'POST' or params.get('authentication') != 'headerAuth':
                errors.append(f"{node.get('name')}: webhook must use POST + Header Auth")
            if node.get('credentials', {}).get('httpHeaderAuth', {}).get('name') != 'medassist-webhook-key':
                errors.append(f"{node.get('name')}: wrong webhook credential")
            if not str(params.get('path', '')).startswith('proposed-'):
                errors.append(f"{node.get('name')}: path must remain provisional")
            if not reaches_respond(node.get('name'), by_name, con):
                errors.append(f"{node.get('name')}: webhook path does not reach Respond to Webhook")
        if typ == POSTGRES:
            if node.get('credentials', {}).get('postgres', {}).get('name') != 'medassist-postgres':
                errors.append(f"{node.get('name')}: wrong Postgres credential")
            if not params.get('options', {}).get('queryReplacement'):
                errors.append(f"{node.get('name')}: parameterized queryReplacement is required")
            query = str(params.get('query', ''))
            if re.search(r'\$json[^\n]*\+|\$node[^\n]*\+', query):
                errors.append(f"{node.get('name')}: possible SQL concatenation of request values")
        if typ == HTTP:
            url = str(params.get('url', ''))
            if '/api/audit' in url:
                audit_body = str(params.get('jsonBody', ''))
                required_audit_keys = ('actor', 'action', 'workflow_id', 'entity_type', 'entity_id', 'model', 'prompt_version')
                audit_properties = set(re.findall(r'(?<![.$\w])([A-Za-z_][A-Za-z0-9_]*)\s*:', audit_body))
                missing_audit = sorted(set(required_audit_keys) - audit_properties)
                extra_audit = sorted(audit_properties - set(required_audit_keys))
                if missing_audit or extra_audit:
                    errors.append(f"{node.get('name')}: audit body must contain exactly the seven contract keys (missing={missing_audit}, extra={extra_audit})")
                forbidden_audit = ('patient_id', 'value_number', 'value_text', 'source_excerpt', 'test_name', 'text_en', 'text_ar')
                leaked = [key for key in forbidden_audit if re.search(rf'\b{key}\s*:', audit_body)]
                if leaked:
                    errors.append(f"{node.get('name')}: audit body contains non-ID/clinical fields {leaked}")
            if not (url.startswith('={{ $env.') or url.startswith('={{ $node[') or url.startswith('={{ $json.')):
                errors.append(f"{node.get('name')}: URL must be env or request sourced")
            if any(host in url.lower() for host in ('openai.com', 'anthropic.com', 'generativelanguage.googleapis.com')):
                errors.append(f"{node.get('name')}: direct AI provider URL forbidden")
            # Any body-derived download that sends the shared key must have an upstream
            # logic-service document-origin validation node on every route to the request.
            if ('$json' in url or '$node[' in url) and has_header_key(node):
                parents = ancestors(node.get('name'), con)
                validated = any(
                    by_name.get(parent, {}).get('type') == HTTP
                    and '/validate/document-input' in str(by_name[parent].get('parameters', {}).get('url', ''))
                    and 'LOGIC_URL' in str(by_name[parent].get('parameters', {}).get('url', ''))
                    for parent in parents
                )
                if not validated:
                    errors.append(f"{node.get('name')}: body-derived URL sends X-MedAssist-Key without upstream origin validation")
        if typ in (POSTGRES, HTTP):
            if node.get('onError') != 'continueErrorOutput':
                errors.append(f"{node.get('name')}: On Error must be Continue (using error output)")
            outs = con.get(node.get('name'), {}).get('main', [])
            if len(outs) < 2 or not outs[1] or not all(reaches_respond(edge.get('node'), by_name, con) for edge in outs[1]):
                errors.append(f"{node.get('name')}: error output is not connected to Respond")
        if typ == CODE:
            code = str(params.get('jsCode', params.get('pythonCode', '')))
            if params.get('language') == 'python' or 'pythonCode' in params:
                errors.append(f"{node.get('name')}: Pyodide Python Code node forbidden")
            meaningful = [line for line in code.splitlines() if line.strip() and not line.strip().startswith('//')]
            if len(meaningful) > 5:
                errors.append(f"{node.get('name')}: Code node exceeds tiny reshaping limit")
    webhooks = [n for n in nodes if n.get('type') == WEBHOOK]
    if not any(n.get('type') == POSTGRES for n in nodes):
        errors.append('workflow has no Postgres node')
    if not any(n.get('type') == HTTP and 'GATEWAY_URL' in str(n.get('parameters', {}).get('url', '')) for n in nodes):
        errors.append('workflow has no HTTP Request to GATEWAY_URL')
    if not any(n.get('type') == HTTP and 'LOGIC_URL' in str(n.get('parameters', {}).get('url', '')) for n in nodes):
        errors.append('workflow has no HTTP Request to LOGIC_URL')
    stats = {}
    for webhook in webhooks:
        names = reachable(webhook['name'], con)
        endpoint = webhook['parameters']['path']
        if endpoint in stats:
            errors.append(f'duplicate webhook path within workflow: {endpoint}')
        stats[endpoint] = {
            'nodes': len(names),
            'types': {typ: sum(1 for name in names if by_name.get(name, {}).get('type') == typ) for typ in types},
        }
    # Workflow SQL must never collide with Person 1's documents / observations relations.
    for node in nodes:
        if node.get('type') == POSTGRES:
            query = str(node.get('parameters', {}).get('query', ''))
            if re.search(r'\b(?:FROM|JOIN|INTO|UPDATE|TABLE|REFERENCES)\s+documents\b', query, re.IGNORECASE):
                errors.append(f"{node.get('name')}: use medical_documents, not Person 1's documents table")
            if re.search(r'\bvalidated_observations\b', query):
                errors.append(f"{node.get('name')}: use lab_validated_observations view")
    stats['_types'] = types
    return errors, stats


def referenced_paths():
    refs = set()
    smoke = ROOT / 'scripts' / 'e2e_smoke.py'
    if smoke.exists():
        refs.update(re.findall(r"['\"](proposed-[a-z0-9-]+)['\"]", smoke.read_text(encoding='utf-8')))
    for collection in (ROOT / 'workflows').glob('*.postman_collection.json'):
        data = json.loads(collection.read_text(encoding='utf-8'))
        def visit(items):
            for item in items:
                request = item.get('request', {})
                raw = request.get('url', {}).get('raw', '')
                refs.update(re.findall(r'(proposed-[a-z0-9-]+)', raw))
                visit(item.get('item', []))
        visit(data.get('item', []))
    return refs


def main():
    # Always inspect every generated export, even when a caller supplies one path.
    paths = sorted((ROOT / 'workflows').glob('*.json'))
    paths.extend(Path(p) for p in sys.argv[1:] if Path(p).resolve() not in {x.resolve() for x in paths})
    paths = [p for p in paths if p.name.endswith('.json') and '.postman_collection.' not in p.name]
    if not paths:
        print('Usage: python n8n/scripts/check_n8n_exports.py <workflow.json> [...]', file=sys.stderr)
        return 2
    failed = False
    all_paths = {}
    for path in paths:
        try:
            errors, stats = check(path)
        except Exception as exc:
            print(f'FAIL {path}: {type(exc).__name__}: {exc}')
            failed = True
            continue
        print(f"{path.name}: nodes={sum(stats.get('_types', {}).values())} types={stats.get('_types', {})}")
        for endpoint, details in stats.items():
            if endpoint == '_types':
                continue
            print(f"  entry {endpoint}: nodes={details['nodes']}")
            if endpoint in all_paths:
                errors.append(f"duplicate webhook path across exports: {endpoint} (also in {all_paths[endpoint]})")
            else:
                all_paths[endpoint] = path.name
        if errors:
            failed = True
            print(f'FAIL {path}: {len(errors)} issue(s)')
            for error in errors:
                print('  - ' + error)
        else:
            print(f'PASS {path}: Postgres + GATEWAY_URL + LOGIC_URL present; integration error outputs connected; origin validation enforced; no Pyodide or hard-coded secrets')
    for sql_path in [ROOT / 'schema.sql', ROOT / 'seed.sql', *sorted((ROOT / 'workflows').glob('*.sql'))]:
        sql = sql_path.read_text(encoding='utf-8')
        if re.search(r'\b(?:CREATE\s+TABLE|FROM|JOIN|INTO|UPDATE|REFERENCES)\s+documents\b', sql, re.IGNORECASE):
            print(f'FAIL {sql_path.name}: stale reference to Person 1 documents table')
            failed = True
        if re.search(r'\bvalidated_observations\b', sql):
            print(f'FAIL {sql_path.name}: stale validated_observations view name')
            failed = True
    refs = referenced_paths()
    missing = sorted(refs - set(all_paths))
    if missing:
        failed = True
        print('FAIL referenced webhook paths missing from exports: ' + ', '.join(missing))
    else:
        print(f'PASS referenced webhook paths: {len(refs)} smoke/Postman paths are defined and unique')
    return 1 if failed else 0


if __name__ == '__main__':
    raise SystemExit(main())
