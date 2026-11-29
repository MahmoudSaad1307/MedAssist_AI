import {mkdirSync,writeFileSync} from 'node:fs';
const symptom={symptom:'headache',duration:'2 days',severity:'mild',pattern:null};
const samples={
  transcribe:{audio_url:'{{audio_url}}',language:'en'},
  'symptoms-extract':{patient_id:'pat_001',visit_id:null,text:'mild headache for 2 days',language:'en'},
  'symptoms-confirm':{patient_id:'pat_001',visit_id:'visit_0042',confirmed_symptoms:[symptom],raw_text:'mild headache for 2 days',language:'en'},
  'notes-generate':{doctor_id:'doc_003',patient_id:'pat_001',visit_id:'visit_0042',rough_notes:'Complaint: headache. History: started yesterday. Assessment: headache reported. Plan: review the documented history.',language:'en'},
  'missing-info-detect':{patient_id:'pat_001',visit_id:null,symptoms:[symptom],notes_text:'',language:'en'},
};
const examples={
  transcribe:{transcript:'Synthetic transcript',language:'en',duration_seconds:3.1},
  'symptoms-extract':{patient_id:'pat_001',visit_id:null,symptoms:[symptom],missing_information:['onset','medications','allergies'],questions:['When did the symptoms begin?','What medicines are you currently taking, if any?','Do you have any known allergies?'],requires_clinician_review:true},
  'symptoms-confirm':{analysis_id:'ana_example',status:'draft',flagged:false,confirmation_message:'Your report was saved as a draft. Your doctor will review it.'},
  'notes-generate':{analysis_id:'ana_example',visit_id:'visit_0042',draft_note:{complaint:'headache',history:'started yesterday',vitals:'not available in the provided record',assessment:'headache reported',plan:'review the documented history'},review_status:'pending'},
  'missing-info-detect':{missing_fields:['onset','medications','allergies'],questions:['When did the symptoms begin?','What medicines are you currently taking, if any?','Do you have any known allergies?'],is_complete:false},
};
const routes={transcribe:'/api/transcribe','symptoms-extract':'/api/symptoms/extract','symptoms-confirm':'/api/symptoms/confirm','notes-generate':'/api/notes/generate','missing-info-detect':'/api/missing-info'};
const testEvent=(status)=>[{listen:'test',script:{type:'text/javascript',exec:[`pm.test('Expected status', () => pm.response.to.have.status(${status}));`,"pm.test('Single JSON object', () => { const b=pm.response.json(); pm.expect(b).to.be.an('object'); pm.expect(Array.isArray(b)).to.eql(false); });",...(status>=400?["pm.test('Contract error', () => { pm.expect(Object.keys(pm.response.json()).sort()).to.eql(['code','error']); });"]:[]) ]}}];
function item(k,name,body,status){const url=`{{n8n_url}}/webhook/${k}`;return {name,request:{method:'POST',header:[{key:'Content-Type',value:'application/json'},{key:'X-MedAssist-Key',value:'{{medassist_key}}'}],url,body:{mode:'raw',raw:JSON.stringify(body,null,2),options:{raw:{language:'json'}}}},event:testEvent(status),response:[]};}
const folders=Object.keys(samples).map(k=>{
  const status=['symptoms-confirm','notes-generate'].includes(k)?201:200;
  const en=item(k,'English success',samples[k],status);
  en.response=[{name:'Example success (synthetic, AI wording may vary)',originalRequest:en.request,status:status===201?'Created':'OK',code:status,header:[{key:'Content-Type',value:'application/json'}],body:JSON.stringify(examples[k],null,2)}];
  const ar={...samples[k],language:'ar'};
  if(ar.text)ar.text='صداع خفيف منذ يومين';
  if(ar.raw_text)ar.raw_text='صداع خفيف منذ يومين';
  if(ar.confirmed_symptoms)ar.confirmed_symptoms=[{symptom:'صداع',duration:'يومين',severity:'خفيف',pattern:null}];
  if(ar.rough_notes)ar.rough_notes='الشكوى: صداع. التاريخ: بدأ أمس. التقييم: صداع مذكور في السجل. الخطة: مراجعة التاريخ المذكور.';
  return {name:`${k} → ${routes[k]}`,item:[en,item(k,'Arabic success',ar,status),item(k,'Missing required fields',{},400),item(k,'Unsupported language',{...samples[k],language:'fr'},400),item(k,'Unexpected extra field',{...samples[k],extra:true},400)]};
});
const collection={info:{name:'Beshoy — Symptoms, Notes & Cloud STT',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',description:'Direct n8n production webhooks. Install the included transcription node, bind credentials, set audio_url to a synthetic audio object on MEDASSIST_AUDIO_BASE_URL, then activate. Gateway routes are not changed by this contribution. AI example wording is illustrative.'},variable:[{key:'n8n_url',value:'http://localhost:5678'},{key:'medassist_key',value:''},{key:'audio_url',value:'https://YOUR-AUDIO-HOST/audio/synthetic.wav'}],item:folders};
const dir=new URL('../postman/',import.meta.url);mkdirSync(dir,{recursive:true});writeFileSync(new URL('beshoy-workflows.postman_collection.json',dir),JSON.stringify(collection,null,2)+'\n');
console.log('Built 25 Postman requests with synthetic response examples.');
