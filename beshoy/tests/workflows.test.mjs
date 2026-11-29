import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {createKit} from '../lib/runtime.mjs';
const require=createRequire(import.meta.url), K=createKit();
const root=new URL('../../',import.meta.url);
const load=k=>JSON.parse(readFileSync(new URL(`n8n-workflows/${k}.json`,root),'utf8'));
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const symptom={symptom:'headache',duration:null,severity:null,pattern:null};
const inputs={
  transcribe:{audio_url:'https://audio.synthetic.local/audio/demo.wav',language:'en'},
  'symptoms-extract':{patient_id:'pat_001',visit_id:null,text:'headache',language:'en'},
  'symptoms-confirm':{patient_id:'pat_001',visit_id:'visit_0042',confirmed_symptoms:[symptom],raw_text:'headache',language:'en'},
  'notes-generate':{doctor_id:'doc_003',patient_id:'pat_001',visit_id:'visit_0042',rough_notes:'Complaint: headache. Assessment: doctor assessment. Plan: doctor plan.',language:'en'},
  'missing-info-detect':{patient_id:'pat_001',symptoms:[symptom],notes_text:'',language:'en'},
};
// Execute the exported graph and actual Code sources with mocked HTTP/DB boundaries.
// This verifies branch routing, not a substitute for live n8n/PostgreSQL acceptance.
async function run(kind,input=inputs[kind],options={}){
  const w=load(kind),history=new Map(),calls=[], buffers=[];
  let current='Webhook',data={body:input},responded;
  const env={GATEWAY_URL:'https://gateway.synthetic.local',MEDASSIST_AUDIO_BASE_URL:'https://audio.synthetic.local/audio/'};
  const execution={id:'synthetic-execution-001'};
  const $=name=>({first:()=>({json:history.get(name)})});
  const helpers={
    async httpRequest(request){
      calls.push({type:'download',request});
      if(options.downloadThrow)throw Error('signed-url-secret');
      const b=Buffer.from('SYNTHETIC AUDIO'); buffers.push(b);
      return {statusCode:options.downloadStatus??200,headers:{'content-type':'audio/wav'},body:Readable.from([b])};
    },
    async httpRequestWithAuthentication(type,request){
      assert.equal(type,'openAiApi');assert.equal(request.url,'https://api.openai.com/v1/audio/transcriptions');
      assert.equal(request.disableFollowRedirect,true);assert.match(request.body.toString(),/whisper-1/);
      buffers.push(request.body);calls.push({type:'whisper'});
      if(options.whisperThrow)throw Error('provider-secret');
      return {statusCode:options.whisperStatus??200,body:options.whisperBody??{text:'Synthetic transcript',duration:2.5}};
    },
  };
  const evaluate=async expression=>new AsyncFunction('$json','$env','$',`return (${expression.slice(3,-2)});`)(data,env,$);
  for(let step=0;step<100;step++){
    const n=w.nodes.find(n=>n.name===current);assert.ok(n,`Missing node ${current}`);
    let branch=0;
    if(n.type==='n8n-nodes-medassist.beshoyTranscribe'){
      const {BeshoyTranscribe}=require('../n8n-nodes-medassist/nodes/BeshoyTranscribe.node.js');
      const context={helpers,getInputData:()=>[{json:data}],getNodeParameter:()=>env.MEDASSIST_AUDIO_BASE_URL};
      const output=await BeshoyTranscribe.prototype.execute.call(context);
      assert.equal(output.length,1);assert.equal(output[0].length,1);assert.equal(output[0][0].binary,undefined);
      data=output[0][0].json;
    }else if(n.type.endsWith('.code')){
      try {
        const result=await new AsyncFunction('$input','$','$env','helpers','require','Buffer','console','$execution',n.parameters.jsCode)(
          {first:()=>({json:data})},$,env,helpers,require,Buffer,{warn:()=>{}},execution);
        assert.equal(result.length,1);assert.ok(result[0].json);assert.equal(result[0].binary,undefined);data=result[0].json;
      }catch(e){if(options.allowUnexpectedErrors){data={error:{message:e.message}};branch=1;}else throw e;}
    }else if(n.type.endsWith('.if')){
      branch=await evaluate(n.parameters.conditions.conditions[0].leftValue)?0:1;
    }else if(n.type.endsWith('.httpRequest')){
      const url=await evaluate(n.parameters.url),body=JSON.parse(await evaluate(n.parameters.jsonBody));
      if(url.endsWith('/health')) {
        assert.deepEqual(body,{});assert.equal(await evaluate(n.parameters.method),'GET');
        assert.equal(await evaluate(n.parameters.sendBody),false);
        calls.push({type:'health',url});data=options.healthError?{error:'health unavailable'}:{statusCode:200,body:{status:'ok'}};
      } else {
      calls.push({type:url.endsWith('/api/audit')?'audit':'llm',body,url});
      if(url.endsWith('/api/audit')){data=options.auditError?{error:{message:'secret'}}:{statusCode:200,body:{audit_id:'aud_demo'}};branch=options.auditError&&!n.continueOnFail?1:0;}
      else {
        const count=calls.filter(c=>c.type==='llm').length;
        if(options.llmTransport){
          if(n.retryOnFail)for(let attempt=1;attempt<n.maxTries;attempt++)calls.push({type:'llm',body,url});
          data={error:{message:'secret'}};branch=n.continueOnFail?0:1;
        }
        else if(options.llmStatus){data={statusCode:options.llmStatus,body:{error:'secret'}};}
        else {
          let output=K.fallback(kind,input);
          if(kind==='symptoms-confirm')output={flagged:false};
          if(kind==='symptoms-extract')output={symptoms:[symptom],missing_information:[],questions:[],requires_clinician_review:true};
          if(options.outputs)output=options.outputs[Math.min(count-1,options.outputs.length-1)];
          if(options.outputAsString)output=JSON.stringify(output);
          data={statusCode:200,body:options.rawLLMBody??{output,model:'synthetic-cloud-model'}};
        }
      }
      }
    }else if(n.type.endsWith('.postgres')){
      const params=await evaluate(n.parameters.options.queryReplacement);const payload=JSON.parse(params[0]);
      calls.push({type:payload.response?'db_noop':'db',payload});
      if(payload.response)data={analysis_id:null,context_exists:false};
      else if(options.dbError){
        if(n.retryOnFail)for(let attempt=1;attempt<n.maxTries;attempt++)calls.push({type:'db',payload});
        data={error:{message:'sql secret'}};branch=n.continueOnFail?0:1;
      }
      else data=options.dbMissing?{analysis_id:null,context_exists:false}:options.dbNoDoctor?{analysis_id:null,context_exists:true}:{analysis_id:'ana_synthetic_001',context_exists:true};
    }else if(n.type.endsWith('.respondToWebhook')){
      const response=typeof n.parameters.responseBody==='string'&&n.parameters.responseBody.startsWith('=')?await evaluate(n.parameters.responseBody):JSON.parse(n.parameters.responseBody);
      const status=typeof n.parameters.options.responseCode==='string'?await evaluate(n.parameters.options.responseCode):n.parameters.options.responseCode;
      assert.ok(response && !Array.isArray(response));responded={status,response};break;
    }
    history.set(current,data);
    const edges=w.connections[current]?.main?.[branch];assert.equal(edges?.length,1,`Exactly one successor for ${current}:${branch}`);current=edges[0].node;
  }
  assert.ok(responded,'Graph must terminate');
  return {...responded,calls,buffers};
}

test('all workflows are inactive, authenticated, no execution persistence; all Code sources compile',()=>{
  for(const kind of Object.keys(inputs)){
    const w=load(kind);assert.equal(w.active,false);assert.equal(w.settings.saveDataErrorExecution,'none');assert.equal(w.settings.saveDataSuccessExecution,'none');
    assert.equal(w.settings.saveManualExecutions,false);assert.equal(w.settings.timezone,'Africa/Cairo');
    const webhook=w.nodes[0];assert.equal(webhook.parameters.httpMethod,'POST');assert.equal(webhook.parameters.authentication,'headerAuth');
    assert.equal(webhook.credentials.httpHeaderAuth.name,'medassist-webhook-key');
    for(const node of w.nodes){
      if(node.type.endsWith('.code'))new AsyncFunction(node.parameters.jsCode);
      if(node.onError==='continueErrorOutput')assert.ok(w.connections[node.name]?.main[1]?.length);
    }
  }
});
for(const kind of Object.keys(inputs)){
  test(`${kind}: success is one exact object and audited`,async()=>{
    const r=await run(kind);assert.equal(r.status,['symptoms-confirm','notes-generate'].includes(kind)?201:200);
    const expected={transcribe:['transcript','language','duration_seconds'],'symptoms-extract':['patient_id','visit_id','symptoms','missing_information','questions','requires_clinician_review'],'symptoms-confirm':['analysis_id','status','flagged','confirmation_message'],'notes-generate':['analysis_id','visit_id','draft_note','review_status'],'missing-info-detect':['missing_fields','questions','is_complete']}[kind];
    assert.deepEqual(Object.keys(r.response).sort(),expected.sort());assert.equal(r.calls.filter(c=>c.type==='audit').length,1);
    const audit=r.calls.find(c=>c.type==='audit').body;assert.equal(audit.details,undefined);assert.equal(audit.raw_text,undefined);
  });
  test(`${kind}: rejects invalid language, missing fields and extra input`,async()=>{
    for(const b of [{},{...inputs[kind],language:'fr'},{...inputs[kind],unexpected:true}]){
      const r=await run(kind,b);assert.equal(r.status,400);assert.deepEqual(Object.keys(r.response).sort(),['code','error']);
      assert.equal(r.calls.some(c=>['db','llm','download'].includes(c.type)),false);
    }
  });
  test(`${kind}: Arabic is preserved and audit failure cannot overwrite success`,async()=>{
    const r=await run(kind,{...inputs[kind],language:'ar'},{auditError:true});assert.ok(r.status<400);
    if(kind==='symptoms-confirm')assert.match(r.response.confirmation_message,/الطبيب/);
  });
}
test('schema-invalid successful HTTP output uses inline editable fallback',async()=>{
  const r=await run('symptoms-extract',inputs['symptoms-extract'],{outputs:[{symptoms:'bad'}]});
  assert.equal(r.calls.filter(c=>c.type==='llm').length,1);assert.equal(r.status,200);assert.deepEqual(r.response.symptoms,[]);
  assert.equal(r.response.requires_clinician_review,true);
});
test('inline serialization repair and transient AI failures take different paths',async()=>{
  const repaired=K.fallback('symptoms-extract',inputs['symptoms-extract']);
  const good=await run('symptoms-extract',inputs['symptoms-extract'],{outputs:[repaired],outputAsString:true});assert.equal(good.status,200);
  for(const opts of [{llmStatus:503},{llmTransport:true}]){
    const r=await run('notes-generate',inputs['notes-generate'],opts);assert.equal(r.status,503);assert.equal(r.calls.some(c=>c.type==='db'),false);
    if(opts.llmTransport)assert.equal(r.calls.filter(c=>c.type==='llm').length,2);
  }
});
test('deterministic urgency cannot be cleared; AI failure is conservatively flagged',async()=>{
  for(const raw_text of ["chest pain","can't breathe",'shortness of breath','ألم في الصدر','ضيق في التنفس','نهجان']){
    const r=await run('symptoms-confirm',{...inputs['symptoms-confirm'],raw_text});assert.equal(r.response.flagged,true);
  }
  const r=await run('symptoms-confirm',inputs['symptoms-confirm'],{llmStatus:503});assert.equal(r.response.flagged,true);assert.equal(r.status,201);
});
test('notes strip schema-valid invented assessment/plan and save only a pending draft',async()=>{
  const note={complaint:'headache',history:K.marker,vitals:K.marker,assessment:'invented diagnosis',plan:'invented prescription'};
  const r=await run('notes-generate',inputs['notes-generate'],{outputs:[note]});
  assert.equal(r.response.draft_note.assessment,K.marker);assert.equal(r.response.draft_note.plan,K.marker);
  const db=r.calls.find(c=>c.type==='db');assert.deepEqual(db.payload.output,r.response.draft_note);
  const sql=load('notes-generate').nodes.find(n=>n.type.endsWith('.postgres')).parameters.query;
  assert.doesNotMatch(sql,/UPDATE\s+visits/i);assert.match(sql,/'pending'/);assert.match(sql,/\$1::jsonb/);
});
test('AI cannot suppress deterministic missing context',async()=>{
  const r=await run('missing-info-detect',inputs['missing-info-detect'],{outputs:[{missing_fields:[],questions:[],is_complete:true}]});
  assert.equal(r.response.is_complete,false);assert.deepEqual(r.response.missing_fields,['onset','duration','severity','medications','allergies']);
  assert.equal(r.response.questions.length,5);
  const complete={...inputs['missing-info-detect'],notes_text:'Started yesterday, 2 days, mild. Medications: none. No known allergies.'};
  assert.deepEqual(K.missing(complete),[]);
});
test('database errors and missing context produce sanitized errors',async()=>{
  for(const [options,status,code] of [[{dbError:true},500,'INTERNAL_ERROR'],[{dbMissing:true},404,'NOT_FOUND'],[{dbNoDoctor:true},409,'CONFLICT']]){
    const r=await run('symptoms-confirm',inputs['symptoms-confirm'],options);assert.equal(r.status,status);assert.equal(r.response.code,code);assert.doesNotMatch(JSON.stringify(r.response),/secret/);
  }
});
test('transcription clears every held audio buffer on success and failure',async()=>{
  for(const options of [{},{whisperStatus:429},{whisperStatus:400},{whisperThrow:true},{whisperBody:{text:'bad',duration:null}}]){
    const r=await run('transcribe',inputs.transcribe,options);assert.ok(r.buffers.length>=2);
    for(const b of r.buffers)assert.ok(b.every(byte=>byte===0));
  }
});
test('STT maps download/provider failures and rejects off-origin URLs',async()=>{
  for(const [options,status,code] of [[{downloadStatus:404},404,'AUDIO_NOT_FOUND'],[{downloadThrow:true},503,'STT_UNAVAILABLE'],[{whisperStatus:400},502,'TRANSCRIPTION_FAILED'],[{whisperStatus:401},503,'STT_UNAVAILABLE']]){
    const r=await run('transcribe',inputs.transcribe,options);assert.equal(r.status,status);assert.equal(r.response.code,code);
  }
  const r=await run('transcribe',{...inputs.transcribe,audio_url:'https://attacker.invalid/audio/demo.wav'});assert.equal(r.status,400);assert.equal(r.calls.some(c=>c.type==='download'),false);
});
test('schema files are strict Draft-07 objects',()=>{
  for(const name of readdirSync(new URL('beshoy/schemas/',root))){
    const schema=JSON.parse(readFileSync(new URL(`beshoy/schemas/${name}`,root),'utf8'));
    assert.equal(schema.additionalProperties,false);assert.deepEqual(schema.required.sort(),Object.keys(schema.properties).sort());
  }
});
test('custom node declares credentials and package entry resolves to its class',()=>{
  const pkg=JSON.parse(readFileSync(new URL('beshoy/n8n-nodes-medassist/package.json',root),'utf8'));
  const entry=pkg.n8n.nodes[0];const className=entry.split('/').at(-1).split('.')[0];
  const module=require(`../n8n-nodes-medassist/${entry}`);assert.equal(typeof module[className],'function');
  const node=new module[className]();assert.deepEqual(node.description.credentials,[{name:'openAiApi',required:true}]);
  assert.equal(node.description.name,'beshoyTranscribe');
});
test('Postman collection includes every endpoint, language and invalid-input example',()=>{
  const p=JSON.parse(readFileSync(new URL('beshoy/postman/beshoy-workflows.postman_collection.json',root),'utf8'));
  assert.equal(p.item.length,5);assert.equal(p.item.flatMap(x=>x.item).length,25);
  for(const folder of p.item){
    assert.equal(folder.item.length,5);const en=folder.item[0],ar=folder.item[1];
    assert.equal(JSON.parse(en.request.body.raw).language,'en');assert.equal(JSON.parse(ar.request.body.raw).language,'ar');
    assert.ok(en.response[0].body);assert.equal(Array.isArray(JSON.parse(en.response[0].body)),false);
    assert.equal(en.request.header.find(h=>h.key==='X-MedAssist-Key').value,'{{medassist_key}}');
  }
});

test('four non-transcription graphs are single six/seven-node chains with native retries',()=>{
  for(const kind of Object.keys(inputs).filter(k=>k!=='transcribe')) {
    const w=load(kind), persistent=['symptoms-confirm','notes-generate'].includes(kind);
    assert.deepEqual(w.nodes.map(n=>n.name),['Webhook','Validate & Prepare','LLM','Parse & Shape',...(persistent?['Postgres']:[]),'Audit','Respond to Webhook']);
    assert.equal(w.nodes.length,persistent?7:6);
    assert.equal(Object.keys(w.connections).length,w.nodes.length-1);
    w.nodes.slice(0,-1).forEach((n,i)=>assert.deepEqual(w.connections[n.name],{main:[[{node:w.nodes[i+1].name,type:'main',index:0}]]}));
    for(const n of w.nodes) {
      assert.equal(n.onError,undefined);
      if(n.name==='LLM'||n.name==='Postgres') {
        assert.equal(n.retryOnFail,true);assert.equal(n.maxTries,2);assert.equal(n.continueOnFail,true);
      }
      if(n.name==='Audit')assert.equal(n.continueOnFail,true);
      if(n.credentials?.httpHeaderAuth)assert.equal(n.credentials.httpHeaderAuth.id,'REPLACE_WITH_MEDASSIST_WEBHOOK_KEY_ID');
      if(n.credentials?.postgres)assert.equal(n.credentials.postgres.id,'REPLACE_WITH_MEDASSIST_POSTGRES_ID');
    }
  }
});
test('transcription export content stays unchanged across Git line endings',()=>{
  const bytes=readFileSync(new URL('n8n-workflows/transcribe.json',root));
  assert.equal(createHash('sha256').update(bytes.toString('utf8').replace(/\r\n/g,'\n')).digest('hex'),'323d6168a72316714d48fd397651228534f2479d15391ce2b55ef0edf7d712ed');
});
test('LLM JSON envelopes and serialized outputs parse safely; malformed JSON falls back',async()=>{
  const output=K.fallback('symptoms-extract',inputs['symptoms-extract']);
  for(const rawLLMBody of [JSON.stringify({output,model:'cloud'}),{output:'```json\n'+JSON.stringify(output)+'\n```'}]){
    const r=await run('symptoms-extract',inputs['symptoms-extract'],{rawLLMBody});assert.equal(r.status,200);assert.deepEqual(r.response.questions,output.questions);
  }
  for(const rawLLMBody of ['not JSON',{output:'process.exit()'},{output:{...output,extra:true}}]){
    const r=await run('symptoms-extract',inputs['symptoms-extract'],{rawLLMBody});assert.equal(r.status,200);assert.deepEqual(r.response.symptoms,[]);
  }
});
test('native database retries reuse the same execution-scoped draft identity',async()=>{
  const r=await run('symptoms-confirm',inputs['symptoms-confirm'],{dbError:true});
  const writes=r.calls.filter(c=>c.type==='db');assert.equal(writes.length,2);
  assert.equal(writes[0].payload.analysis_id,'ana_n8n_synthetic-execution-001');
  assert.equal(writes[0].payload.analysis_id,writes[1].payload.analysis_id);
  const sql=load('symptoms-confirm').nodes.find(n=>n.name==='Postgres').parameters.query;
  assert.match(sql,/ON CONFLICT \(analysis_id\) DO NOTHING/);
  assert.match(sql,/FROM draft WHERE flagged/);assert.match(sql,/NOT \(d.j \? 'response'\)/);
});
test('Postman paths and assertions still match the simplified exports',()=>{
  const collection=JSON.parse(readFileSync(new URL('beshoy/postman/beshoy-workflows.postman_collection.json',root),'utf8'));
  for(const folder of collection.item){
    const path=folder.name.split(' → ')[0], workflow=load(path);
    assert.equal(workflow.nodes[0].parameters.path,path);
    for(const item of folder.item){
      assert.equal(item.request.method,'POST');assert.equal(item.request.url,`{{n8n_url}}/webhook/${path}`);
      const testSource=item.event[0].script.exec.join('\n');assert.match(testSource,/Expected status/);assert.match(testSource,/Single JSON object/);
    }
  }
});
test('validation errors survive health/audit failures without clinical writes',async()=>{
  for(const kind of Object.keys(inputs).filter(k=>k!=='transcribe')){
    const r=await run(kind,{}, {auditError:true,healthError:true});
    assert.equal(r.status,400);assert.equal(r.response.code,'INVALID_INPUT');
    assert.equal(r.calls.some(c=>c.type==='llm'||c.type==='db'),false);
    assert.equal(r.calls.filter(c=>c.type==='audit').length,1);
  }
});
test('database payload retains deterministic flags and provenance-safe note fields',async()=>{
  const r=await run('symptoms-confirm',{...inputs['symptoms-confirm'],raw_text:'ألم في الصدر',language:'ar'});
  const write=r.calls.find(c=>c.type==='db').payload;
  assert.equal(write.output.flagged,true);assert.equal(write.input.visit_id,'visit_0042');
  assert.equal(write.prompt_version,'urgency_check_v1');assert.equal(r.response.status,'draft');
  assert.doesNotMatch(JSON.stringify(r.calls.find(c=>c.type==='audit').body),/ألم في الصدر/);
});
test('native n8n text-response data property is decoded before schema validation',async()=>{
  const {createLinearKit}=await import('../lib/linear-runtime.mjs');
  const L=createLinearKit(K), input=inputs['notes-generate'];
  const prepared={input,analysis_id:'ana_test'};
  const output={complaint:'headache',history:K.marker,vitals:K.marker,assessment:'doctor assessment',plan:'doctor plan'};
  const result=L.assess('notes-generate',prepared,{statusCode:200,data:JSON.stringify({output,model:'cloud'})});
  assert.equal(result.output.assessment,'doctor assessment');assert.equal(result.model,'cloud');
});
