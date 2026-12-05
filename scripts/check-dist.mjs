import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const assetsDir = resolve(process.cwd(), 'dist', 'assets');

const FORBIDDEN_PATTERNS = [
  { label: 'hardcoded demo password', pattern: 'Clinic@2026' },
  { label: 'mock JWT prefix', pattern: 'mock_jwt_' },
  { label: 'hardcoded localhost backend', pattern: 'localhost:8000' },
  { label: 'hardcoded demo patient pat_001', pattern: 'pat_001' },
  { label: 'hardcoded demo patient_demo_001', pattern: 'patient_demo_001' },
  { label: 'hardcoded demo doctor doc_003', pattern: 'doc_003' },
  { label: 'MOCK_ constant identifier', pattern: 'MOCK_' },
  { label: 'dev role switch label', pattern: 'Switch to Doctor Role' },
  { label: 'gateway API key header in client', pattern: 'X-MedAssist-Key' },
];

function collectJsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

const files = collectJsFiles(assetsDir);
if (files.length === 0) {
  console.error('check-dist: no JS bundles found in dist/assets');
  process.exit(1);
}

const violations = [];
for (const file of files) {
  const content = readFileSync(file, 'utf8');
  for (const check of FORBIDDEN_PATTERNS) {
    if (content.includes(check.pattern)) {
      violations.push({ file, label: check.label, pattern: check.pattern });
    }
  }
}

if (violations.length > 0) {
  console.error('check-dist FAILED — forbidden tokens found in production bundle:');
  for (const v of violations) {
    console.error(`  - [${v.label}] "${v.pattern}" in ${v.file}`);
  }
  process.exit(1);
}

console.log(`check-dist OK: scanned ${files.length} JS bundle(s), 0 forbidden tokens found.`);
