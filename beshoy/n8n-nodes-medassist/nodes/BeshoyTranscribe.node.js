'use strict';
class BeshoyTranscribe {
 constructor(){this.description={displayName:'MedAssist Transcribe',name:'beshoyTranscribe',group:['transform'],version:1,description:'Cloud Whisper transcription with in-memory audio cleanup',defaults:{name:'Transcribe in memory'},inputs:['main'],outputs:['main'],credentials:[{name:'openAiApi',required:true}],properties:[{displayName:'Trusted Audio Base URL',name:'audioBaseUrl',type:'string',default:'',required:true,description:'HTTPS origin and path prefix ending in /'}]};}
 async execute(){const helpers=this.helpers; const K = (function createKit() {
  const marker = 'not available in the provided record';
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = (v, max = 12000) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  const id = (v, prefix) => typeof v === 'string' && new RegExp(`^${prefix}_[A-Za-z0-9_-]{1,100}$`).test(v);
  const nullable = v => v === null || text(v, 2000);
  const keys = (v, names) => object(v) && Object.keys(v).length === names.length && names.every(k => Object.hasOwn(v, k));
  const symptomKeys = ['symptom', 'duration', 'severity', 'pattern'];
  const symptom = s => keys(s, symptomKeys) && text(s.symptom, 2000) && symptomKeys.slice(1).every(k => nullable(s[k]));
  const symptoms = v => Array.isArray(v) && v.length <= 50 && v.every(symptom);
  const strings = v => Array.isArray(v) && v.length <= 20 && v.every(s => text(s, 1000));
  const err = (status, code, error) => ({status, response: {error, code}});
  const norm = s => String(s).normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670]/g, '').replace(/\s+/g, ' ').trim();
  const labels = {
    en: {onset:'When did the symptoms begin?',duration:'How long do the symptoms last?',severity:'How severe are the symptoms?',medications:'What medicines are you currently taking, if any?',allergies:'Do you have any known allergies?'},
    ar: {onset:'متى بدأت الأعراض؟',duration:'كم تستمر الأعراض؟',severity:'ما شدة الأعراض؟',medications:'ما الأدوية التي تتناولها حاليًا، إن وجدت؟',allergies:'هل لديك أي حساسية معروفة؟'},
  };
  function validate(kind, b) {
    if (!object(b) || !['ar','en'].includes(b.language)) return err(400,'INVALID_INPUT','Invalid request input');
    const allowed = {
      transcribe:['audio_url','language'],
      'symptoms-extract':['patient_id','visit_id','text','language'],
      'symptoms-confirm':['patient_id','visit_id','confirmed_symptoms','raw_text','language'],
      'notes-generate':['doctor_id','patient_id','visit_id','rough_notes','language'],
      'missing-info-detect':['patient_id','visit_id','symptoms','notes_text','language'],
    }[kind];
    if (!allowed || Object.keys(b).some(k => !allowed.includes(k))) return err(400,'INVALID_INPUT','Invalid request input');
    if (kind === 'transcribe') {
      // Actual URL parsing and exact origin/path allowlist check also run in STT.
      if (!text(b.audio_url,4096) || !/^https:\/\/[^\s]+$/i.test(b.audio_url)) return err(400,'INVALID_INPUT','Invalid audio URL');
      return {input:{audio_url:b.audio_url,language:b.language}};
    }
    if (!id(b.patient_id,'pat') || (b.visit_id != null && !id(b.visit_id,'visit'))) return err(400,'INVALID_INPUT','Invalid request input');
    if (kind === 'symptoms-extract' && !text(b.text)) return err(400,'INVALID_INPUT','Invalid request input');
    if (kind === 'symptoms-confirm' && (!symptoms(b.confirmed_symptoms) || !b.confirmed_symptoms.length || !text(b.raw_text))) return err(400,'INVALID_INPUT','Invalid request input');
    if (kind === 'notes-generate' && (!id(b.doctor_id,'doc') || !id(b.visit_id,'visit') || !text(b.rough_notes))) return err(400,'INVALID_INPUT','Invalid request input');
    if (kind === 'missing-info-detect' && (
      (b.symptoms !== undefined && !symptoms(b.symptoms)) ||
      (b.notes_text !== undefined && (typeof b.notes_text !== 'string' || b.notes_text.length > 12000)) ||
      (!(b.symptoms?.length) && !text(b.notes_text))
    )) return err(400,'INVALID_INPUT','Invalid request input');
    return {input:{...b,visit_id:b.visit_id ?? null}};
  }
  function missing(input) {
    const s = input.symptoms || input.confirmed_symptoms || [];
    const t = norm(input.notes_text || input.text || input.raw_text || '');
    // A field name alone is insufficient; require a value or an explicit negative.
    const present = {
      onset: /(?:started|began|onset)\s*[:=]?\s+\S+|(?:بدأت|بدا|بداية|منذ)\s+\S+/i.test(t),
      duration:s.some(x=>text(x.duration)) || /\b\d+\s*(?:days?|hours?|weeks?|months?|minutes?)\b|(?:لمدة|تستمر|يستمر)\s+\S+|\d+\s*(?:يوم|أيام|ايام|ساعة|ساعات|أسبوع|اسبوع)/i.test(t),
      severity:s.some(x=>text(x.severity)) || /\b(?:mild|moderate|severe|\d{1,2}\s*\/\s*10)\b|خفيف|متوسط|شديد/.test(t),
      medications: /(?:current medications|medications|medicines)\s*[:=]\s*\S+|(?:taking|takes)\s+\S+|no (?:current )?(?:medications|medicines)|(?:الأدوية|الادوية)\s*[:=]\s*\S+|(?:أتناول|اتناول|يتناول)\s+\S+|لا (?:أتناول|اتناول|يتناول) (?:أي |اي )?أدوية/.test(t),
      allergies: /(?:allergies|allergy)\s*[:=]\s*\S+|no (?:known )?allergies|allergic to\s+\S+|حساسية\s*[:=]\s*\S+|(?:لا توجد|لا يوجد|بدون) حساسية|حساسية (?:من|تجاه)\s+\S+/.test(t),
    };
    return Object.keys(present).filter(k=>!present[k]);
  }
  function urgent(input) {
    const s = norm([input.raw_text,...input.confirmed_symptoms.map(x=>x.symptom)].join(' '));
    return ["chest pain","can't breathe",'cannot breathe','shortness of breath','ألم في الصدر','الم في الصدر','ضيق في التنفس','نهجان'].some(x=>s.includes(norm(x)));
  }
  function validOutput(kind, v) {
    if (kind === 'symptoms-extract') return keys(v,['symptoms','missing_information','questions','requires_clinician_review']) && symptoms(v.symptoms) && strings(v.missing_information) && strings(v.questions) && v.requires_clinician_review === true;
    if (kind === 'notes-generate') return keys(v,['complaint','history','vitals','assessment','plan']) && Object.values(v).every(s=>text(s));
    if (kind === 'missing-info-detect') return keys(v,['missing_fields','questions','is_complete']) && strings(v.missing_fields) && v.missing_fields.every(k=>Object.hasOwn(labels.en,k)) && strings(v.questions) && typeof v.is_complete === 'boolean';
    return keys(v,['flagged']) && typeof v.flagged === 'boolean';
  }
  function fallback(kind,input) {
    if (kind === 'symptoms-extract') return {symptoms:[],missing_information:missing(input),questions:missing(input).map(k=>labels[input.language][k]),requires_clinician_review:true};
    if (kind === 'notes-generate') return Object.fromEntries(['complaint','history','vitals','assessment','plan'].map(k=>[k,marker]));
    if (kind === 'missing-info-detect') { const m=missing(input); return {missing_fields:m,questions:m.map(k=>labels[input.language][k]),is_complete:m.length===0}; }
    // Fail conservatively: uncertainty must never clear a deterministic flag.
    return {flagged:true};
  }
  function finalOutput(kind,input,v) {
    if (!validOutput(kind,v)) v=fallback(kind,input);
    if (kind === 'notes-generate') {
      // Extractive provenance: even a schema-valid invented assessment/plan is removed.
      const source=norm(input.rough_notes);
      return Object.fromEntries(Object.entries(v).map(([k,s])=>[k,s===marker||source.includes(norm(s))?s:marker]));
    }
    if (kind === 'symptoms-extract') {
      const source=norm(input.text);
      return {...v,symptoms:v.symptoms.filter(s=>source.includes(norm(s.symptom))).map(s=>Object.fromEntries(Object.entries(s).map(([k,t])=>[k,t===null||source.includes(norm(t))?t:null])))};
    }
    if (kind === 'missing-info-detect') {
      // Deterministic fields are authoritative; an AI cannot mark absent context complete.
      const m=missing(input);
      const same = v.missing_fields.length===m.length && m.every((k,i)=>v.missing_fields[i]===k) && v.questions.length===m.length;
      return {missing_fields:m,questions:same?v.questions:m.map(k=>labels[input.language][k]),is_complete:m.length===0};
    }
    return {flagged:urgent(input)||v.flagged};
  }
  function assess(kind, input, http, attempt) {
    const status=Number(http.statusCode || (http.error ? 503 : 200));
    let body=http.body ?? http;
    if (typeof body==='string') {try{body=JSON.parse(body);}catch{body={};}}
    if (status===200 && validOutput(kind,body.output)) return {output:finalOutput(kind,input,body.output),model:typeof body.model==='string'?body.model:null,retry:false};
    if ((status===200||status===502) && attempt===0) return {retry:true};
    if (status===200||status===502) return {output:finalOutput(kind,input,fallback(kind,input)),model:null,retry:false,fallback:true};
    if (kind==='symptoms-confirm') return {output:{flagged:true},model:null,retry:false,fallback:true};
    return err(503,'AI_UNAVAILABLE','AI service is unavailable');
  }
  function success(kind,input,output,db) {
    if (kind==='symptoms-extract') return {status:200,response:{patient_id:input.patient_id,visit_id:input.visit_id,...output}};
    if (kind==='missing-info-detect') return {status:200,response:output};
    if (kind==='notes-generate') return {status:201,response:{analysis_id:db.analysis_id,visit_id:input.visit_id,draft_note:output,review_status:'pending'}};
    return {status:201,response:{analysis_id:db.analysis_id,status:'draft',flagged:output.flagged,confirmation_message:input.language==='ar'?'تم حفظ تقريرك كمسودة. سيراجعه الطبيب.':'Your report was saved as a draft. Your doctor will review it.'}};
  }
  return {marker,validate,missing,urgent,validOutput,fallback,finalOutput,assess,success,err};
})();
 const result=await (async function(){// Embedded in a credential-aware n8n custom node by the export builder.
// Never returns audio/binary execution data. The test harness runs this source.
const input = this.getInputData()[0].json.input;
let audio = null, multipart = null, stream = null;
const chunks = [];
let phase = 'download';
try {
  const {URL} = require('url');
  const {randomUUID} = require('crypto');
  let url;
  try { url = new URL(input.audio_url); }
  catch { return [{json:K.err(400,'INVALID_INPUT','Invalid audio URL')}]; }
  const base = new URL(this.getNodeParameter('audioBaseUrl',0));
  if (base.protocol !== 'https:' || !base.pathname.endsWith('/') ||
      url.protocol !== 'https:' || url.username || url.password || url.hash ||
      url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
    return [{json:K.err(400,'INVALID_INPUT','Invalid audio URL')}];
  }
  // No redirects, auth headers or gateway credentials are forwarded to audio URLs.
  const download = await helpers.httpRequest({method:'GET',url:url.href,
    returnFullResponse:true,ignoreHttpStatusErrors:true,disableFollowRedirect:true,
    timeout:30000,encoding:'stream'});
  stream = download.body;
  if (download.statusCode === 404) return [{json:K.err(404,'AUDIO_NOT_FOUND','Audio file could not be found')}];
  if (download.statusCode !== 200) return [{json:K.err(503,'STT_UNAVAILABLE','Audio service is unavailable')}];
  const limit=24*1024*1024;
  if (Number(download.headers?.['content-length'])>limit) return [{json:K.err(400,'INVALID_INPUT','Audio file is too large')}];
  let size=0;
  for await (const chunk of stream) {
    const data=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    chunks.push(data); size+=data.length;
    if(size>limit) return [{json:K.err(400,'INVALID_INPUT','Audio file is too large')}];
  }
  if(!size) return [{json:K.err(400,'INVALID_INPUT','Audio file is empty')}];
  audio=Buffer.concat(chunks);
  const mime=String(download.headers?.['content-type']||'').split(';')[0].toLowerCase();
  const types={'audio/wav':'wav','audio/x-wav':'wav','audio/mpeg':'mp3','audio/mp3':'mp3','audio/mp4':'m4a','video/mp4':'mp4','audio/webm':'webm','video/webm':'webm','audio/ogg':'ogg','application/ogg':'ogg','audio/flac':'flac'};
  const extension=types[mime];
  if(!extension) return [{json:K.err(400,'INVALID_INPUT','Unsupported audio format')}];
  const boundary='medassist-'+randomUUID();
  const field=(name,value)=>`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const head=Buffer.from(field('model','whisper-1')+field('language',input.language)+field('response_format','verbose_json')+`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.${extension}"\r\nContent-Type: ${mime}\r\n\r\n`);
  multipart=Buffer.concat([head,audio,Buffer.from(`\r\n--${boundary}--\r\n`)]);
  phase='whisper';
  const result=await helpers.httpRequestWithAuthentication('openAiApi',{
    method:'POST',url:'https://api.openai.com/v1/audio/transcriptions',
    headers:{'Content-Type':`multipart/form-data; boundary=${boundary}`},body:multipart,
    encoding:'json',returnFullResponse:true,ignoreHttpStatusErrors:true,
    disableFollowRedirect:true,timeout:90000,
  });
  const status=Number(result.statusCode);
  if(status!==200) {
    const unavailable=[401,403,408,429].includes(status)||status>=500;
    return [{json:K.err(unavailable?503:502,unavailable?'STT_UNAVAILABLE':'TRANSCRIPTION_FAILED',unavailable?'Speech service is unavailable':'Audio transcription failed')}];
  }
  let body=result.body;
  if(typeof body==='string') { try{body=JSON.parse(body);}catch{body=null;} }
  if(!body || typeof body.text!=='string' || !body.text.trim() || typeof body.duration!=='number' || !Number.isFinite(body.duration) || body.duration<0) {
    return [{json:K.err(502,'TRANSCRIPTION_FAILED','Audio transcription failed')}];
  }
  return [{json:{status:200,response:{transcript:body.text.trim(),language:input.language,duration_seconds:body.duration}}}];
} catch {
  // Never serialize provider exceptions: they can contain signed URLs or audio.
  return [{json:K.err(503,'STT_UNAVAILABLE',phase==='download'?'Audio service is unavailable':'Speech service is unavailable')}];
} finally {
  if(stream && typeof stream.destroy==='function') stream.destroy();
  for(const b of chunks) b.fill(0);
  if(audio) audio.fill(0);
  if(multipart) multipart.fill(0);
  chunks.length=0; audio=null; multipart=null; stream=null;
}

}).call(this);return [result];}
}
module.exports={BeshoyTranscribe};
