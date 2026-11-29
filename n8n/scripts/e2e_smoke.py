#!/usr/bin/env python3
"""UNTESTED compose smoke runner using Python stdlib urllib only."""
import json, os, time, urllib.error, urllib.request
BASE=os.getenv('N8N_BASE_URL','http://localhost:5678').rstrip('/')
KEY=os.getenv('MEDASSIST_WEBHOOK_KEY','replace-locally')
PATHS={
 'upload':'proposed-medical-documents-process','get':'proposed-medical-documents-get',
 'analyze':'proposed-lab-report-analyze','read':'proposed-lab-extractions-read',
 'review':'proposed-lab-extraction-review','trend':'proposed-lab-trend-read',
 'generate':'proposed-lab-explanation-generate','read_explanation':'proposed-lab-explanation-read',
 'decide':'proposed-lab-explanation-decide'}

def call(name,body,expected,keys=None):
    req=urllib.request.Request(BASE+'/webhook/'+PATHS[name],data=json.dumps(body).encode(),headers={'Content-Type':'application/json','X-MedAssist-Key':KEY},method='POST')
    try:
        with urllib.request.urlopen(req,timeout=45) as res: status=res.status; data=json.loads(res.read())
    except urllib.error.HTTPError as exc:
        status=exc.code
        try: data=json.loads(exc.read())
        except Exception: data={}
    except Exception as exc:
        print(f'FAIL {name}: {type(exc).__name__}: {exc}'); return None
    ok=status==expected and isinstance(data,dict) and (keys is None or set(data)==set(keys))
    print(f"{'PASS' if ok else 'FAIL'} {name}: expected {expected}, got {status}; keys={sorted(data) if isinstance(data,dict) else 'not-object'}")
    return data if ok else None

def poll(name,body,expected_status,ready,attempts=60):
    for _ in range(attempts):
        result=call(name,body,expected_status)
        if result is not None and ready(result): return result
        time.sleep(2)
    print(f'FAIL poll {name}: result did not reach expected state')
    return None

def main():
    doc='doc_e2e_'+str(int(time.time())); patient='patient_demo_001'; expl='explanation_e2e_'+str(int(time.time()))
    uploaded=call('upload',{'document_id':doc,'patient_id':patient,'file_url':'http://mock-gateway:8082/files/synthetic-cbc-report.pdf','original_filename':'synthetic-cbc-report.pdf','size_bytes':1024,'category':'laboratory','uploaded_by':'reviewer_demo','idempotency_key':doc},202,{'document_id','status'})
    if not uploaded:return 1
    document=poll('get',{'document_id':doc},200,lambda x:x.get('status')=='needs_review')
    if not document:return 1
    if not call('analyze',{'document_id':doc,'patient_id':patient},202,{'document_id','status'}):return 1
    extraction=poll('read',{'document_id':doc},200,lambda x:len(x.get('items',[]))>=3)
    if not extraction:return 1
    items=extraction['items']; by_name={x['test_name']:x for x in items}
    hemoglobin=by_name.get('Hemoglobin'); wbc=by_name.get('White blood cells'); platelets=by_name.get('Platelets')
    if not all((hemoglobin,wbc,platelets)):
        print('FAIL read: expected three synthetic analytes'); return 1
    rid=hemoglobin['result_id']
    for decision,version,extra in [
        ('verify',hemoglobin['version'],{}),
        ('correct',hemoglobin['version']+1,{'edit':{'value_number':14.0,'unit':'g/dL','low':12.0,'high':16.0}}),
        ('verify',hemoglobin['version']+2,{}),
    ]:
        response=call('review',{'patient_id':patient,'result_id':rid,'expected_version':version,'decision':decision,'reviewer_id':'reviewer_demo',**extra},200,{'result_id','review_status','version'})
        if not response:return 1
    flagged=call('review',{'patient_id':patient,'result_id':wbc['result_id'],'expected_version':wbc['version'],'decision':'flag','flag_reason':'Synthetic QA flag','reviewer_id':'reviewer_demo'},200,{'result_id','review_status','version'})
    if not flagged:return 1
    verified=call('review',{'patient_id':patient,'result_id':platelets['result_id'],'expected_version':platelets['version'],'decision':'verify','reviewer_id':'reviewer_demo'},200,{'result_id','review_status','version'})
    if not verified:return 1
    if not call('trend',{'patient_id':patient,'canonical_test_key':'hemoglobin'},200,{'observations','text_alternative'}):return 1
    if not call('generate',{'patient_id':patient,'document_id':doc,'language':'en','explanation_id':expl},202,{'explanation_id','review_status','generation_status'}):return 1
    explanation=poll('read_explanation',{'explanation_id':expl,'audience':'doctor'},200,lambda x:x.get('generation_status')=='ready')
    if not explanation:return 1
    if not call('read_explanation',{'explanation_id':expl,'audience':'patient'},403,{'error','code'}):return 1
    if not call('decide',{'explanation_id':expl,'decision':'approve'},200,{'explanation_id','review_status'}):return 1
    if not call('read_explanation',{'explanation_id':expl,'audience':'patient'},200,{'explanation_id','document_id','patient_id','review_status','reviewed_by','reviewed_at','text_en','text_ar','sources','generation_status'}):return 1
    print('E2E SMOKE: sequence reached expected HTTP statuses and response shapes. UNTESTED until executed with docker compose.')
    return 0
if __name__=='__main__': raise SystemExit(main())
