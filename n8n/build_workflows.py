#!/usr/bin/env python3
"""Generate n8n core-node workflows and operation-specific Postman collections.
All SQL values are bound through Postgres queryReplacement; no business Code nodes.
"""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parent
WORKFLOWS = {
    "document-processing": ["process", "list", "get", "retry"],
    "lab-report-analyzer": ["analyze", "read", "review"],
    "lab-explainer": ["trend", "generate", "explanation_read", "decide"],
}
PATHS = {
    "process":"proposed-medical-documents-process", "list":"proposed-medical-documents-list",
    "get":"proposed-medical-documents-get", "retry":"proposed-medical-documents-retry",
    "analyze":"proposed-lab-report-analyze", "read":"proposed-lab-extractions-read",
    "review":"proposed-lab-extraction-review", "trend":"proposed-lab-trend-read",
    "generate":"proposed-lab-explanation-generate", "explanation_read":"proposed-lab-explanation-read",
    "decide":"proposed-lab-explanation-decide",
}

class Builder:
    def __init__(self, workflow):
        self.workflow=workflow; self.nodes=[]; self.connections={}; self.count=0; self.entry_nodes={}
    def add(self, name, typ, version, params, x, y, error=False, credentials=None):
        self.count += 1; nid=f"{self.workflow}-{self.count}"
        item={"id":nid,"name":name,"type":typ,"typeVersion":version,"position":[x,y],"parameters":params}
        if error: item["onError"]="continueErrorOutput"
        if credentials: item["credentials"]=credentials
        self.nodes.append(item); self.connections.setdefault(name,{"main":[[],[]] if error else [[]]})
        return name
    def link(self, source, target, output=0):
        outs=self.connections.setdefault(source,{"main":[[]]})["main"]
        while len(outs)<=output: outs.append([])
        outs[output].append({"node":target,"type":"main","index":0})
    def respond(self, name, status=200, body_expr="={{ $json }}", x=1500, y=0):
        return self.add(name,"n8n-nodes-base.respondToWebhook",1.4,{"respondWith":"json","responseBody":body_expr,"options":{"responseCode":status}},x,y)
    def http(self,name,url,method="POST",body=None,headers=None,x=0,y=0):
        params={"method":method,"url":url,"sendHeaders":bool(headers),"headerParameters":{"parameters":[{"name":k,"value":v} for k,v in (headers or {}).items()]},"options":{"response":{"response":{"responseFormat":"file" if method == "GET" else "json","fullResponse":False,"neverError":False}}}}
        if body is not None: params.update({"sendBody":True,"specifyBody":"json","jsonBody":body})
        return self.add(name,"n8n-nodes-base.httpRequest",4.2,params,x,y,error=True)
    def pg(self,name,query,replacements,x=0,y=0):
        params={"operation":"executeQuery","query":query,"options":{"queryReplacement":replacements}}
        return self.add(name,"n8n-nodes-base.postgres",2.6,params,x,y,error=True,credentials={"postgres":{"id":"d4b0c8c7-3d6f-4c5b-9f0e-2b8a1d7c0011","name":"medassist-postgres"}})
    def webhook(self,op,y):
        name=f"Webhook {op}"
        self.add(name,"n8n-nodes-base.webhook",2.1,{"httpMethod":"POST","path":PATHS[op],"authentication":"headerAuth","responseMode":"responseNode","options":{}},180,y,credentials={"httpHeaderAuth":{"id":"a3e1b9f2-6c4d-4a80-9b2e-5f7d8c900022","name":"medassist-webhook-key"}})
        return name
    def err(self,source,op,y):
        e=self.respond(f"Error response {op} — {source}","={{ $json.statusCode || 500 }}","={{ { error: 'Request could not be processed', code: $json.body?.code || $json.code || 'INTERNAL_ERROR' } }}",1500,y+130)
        self.link(source,e,1)
    def chain(self,op,y,steps):
        wh=self.webhook(op,y); prev=wh; x=420
        for step in steps:
            typ=step[0]
            if typ=="http": name=self.http(step[1],step[2],step[3] if len(step)>3 else "POST",step[4] if len(step)>4 else None,step[5] if len(step)>5 else None,x,y)
            elif typ=="pg": name=self.pg(step[1],step[2],step[3],x,y)
            elif typ=="set": name=self.add(step[1],"n8n-nodes-base.set",3.4,step[2],x,y)
            elif typ=="extract": name=self.add(step[1],"n8n-nodes-base.extractFromFile",1.1,step[2],x,y)
            else: raise ValueError(typ)
            self.link(prev,name); 
            if typ in ("http","pg"): self.err(name,op,y)
            prev=name; x+=250
        response=self.respond(f"Respond {op}",step_status(op),"={{ $json }}",x+80,y)
        self.link(prev,response)
        return wh
    def export(self):
        return {"name":f"PROVISIONAL — {self.workflow}","nodes":self.nodes,"connections":self.connections,"active":False,
                "settings":{"executionOrder":"v1","saveDataSuccessExecution":"none","saveDataErrorExecution":"none"},"pinData":{},"meta":{"templateCredsSetupCompleted":False}}


def step_status(op): return 202 if op in {"process","retry","analyze","generate"} else 200

# Individual entry-point builders keep paths, SQL and node sequences explicit.
def build_process(b,y):
    wh=b.webhook("process",y)
    validate=b.http("Validate document input", "={{ $env.LOGIC_URL + '/validate/document-input' }}",body="={{ $json.body }}",headers={"Content-Type":"application/json"},x=420,y=y); next(n for n in b.nodes if n["name"]==validate)["parameters"]["options"]["response"]["response"].update({"fullResponse":True,"neverError":True}); b.link(wh,validate); b.err(validate,"process",y)
    valid_input=b.add("Document input valid","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.statusCode < 400 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},640,y); b.link(validate,valid_input)
    invalid_resp=b.respond("Respond document validation error","={{ $json.statusCode }}","={{ $json.body }}",880,y+140); b.link(valid_input,invalid_resp,1)
    ins=b.pg("Insert uploaded document","WITH inserted AS (INSERT INTO medical_documents (document_id, patient_id, file_name, size_bytes, category, user_selected_category, status, idempotency_key, processing_step, source_file_url, uploaded_by) VALUES ($1,$2,$3,$4,$5,$5,'uploaded',$6,'queued',$7,$8) ON CONFLICT DO NOTHING RETURNING document_id,status) SELECT document_id,status FROM inserted UNION ALL SELECT document_id,status FROM medical_documents WHERE (idempotency_key=$6 OR document_id=$1) AND NOT EXISTS (SELECT 1 FROM inserted) LIMIT 1", "={{ [$node['Webhook process'].json.body.document_id, $node['Webhook process'].json.body.patient_id, $node['Webhook process'].json.body.original_filename, $node['Webhook process'].json.body.size_bytes || 0, $node['Webhook process'].json.body.category || 'laboratory', $node['Webhook process'].json.body.idempotency_key,$node['Webhook process'].json.body.file_url,$node['Webhook process'].json.body.uploaded_by] }}",900,y); b.link(valid_input,ins,0); b.err(ins,"process",y)
    accepted=b.respond("Respond process accepted",202,"={{ { document_id: $node['Webhook process'].json.body.document_id, status: 'uploaded' } }}",1150,y); b.link(ins,accepted)
    state=b.add("Set document processing","n8n-nodes-base.set",3.4,{"assignments":{"assignments":[{"name":"document_id","value":"={{ $node['Webhook process'].json.body.document_id }}","type":"string"},{"name":"processing_step","value":"downloading","type":"string"}]},"options":{}},1390,y+180); b.link(accepted,state)
    upd=b.pg("Mark document processing","UPDATE medical_documents SET status='processing', processing_step=$2 WHERE document_id=$1", "={{ [$json.document_id, $json.processing_step] }}",1400,y+180); b.link(state,upd); b.err(upd,"process",y+180)
    dl=b.http("Download source file","={{ $node['Webhook process'].json.body.file_url }}","GET",None,{"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},1640,y+180); dl_node=next(n for n in b.nodes if n["name"]==dl); dl_node["parameters"]["options"]["response"]["response"]["responseFormat"]="file"; b.link(upd,dl)
    fail_update=b.pg("Mark download failure","UPDATE medical_documents SET status='failed',processing_step='download_failed',error_message='Could not download source file' WHERE document_id=$1","={{ [$node['Webhook process'].json.body.document_id] }}",1640,y+420); b.link(dl,fail_update,1); b.err(fail_update,"process",y+420)
    fail_resp=b.respond("Respond source download failure",502,"={{ {error:'Could not download source file',code:'INTERNAL_ERROR'} }}",1880,y+420); b.link(fail_update,fail_resp)
    is_pdf=b.add("Is PDF", "n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":False,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $node['Webhook process'].json.body.original_filename.toLowerCase().endsWith('.pdf') }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},1880,y+180); b.link(dl,is_pdf)
    extract=b.add("Extract selectable PDF text","n8n-nodes-base.extractFromFile",1.1,{"operation":"pdf","binaryPropertyName":"data","options":{}},2120,y+80); b.link(is_pdf,extract,0)
    has_text=b.add("PDF has selectable text","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ !!($json.text || $json.extractedText) }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},2360,y+40); b.link(extract,has_text,0)
    ocr=b.http("OCR image or scan","={{ $env.OCR_URL + '/ocr' }}","POST",None,None,2120,y+280); next(n for n in b.nodes if n["name"]==ocr)["parameters"].update({"sendBody":True,"contentType":"multipart-form-data","bodyParameters":{"parameters":[{"parameterType":"formBinaryData","name":"file","inputDataFieldName":"data"}]}}); b.link(is_pdf,ocr,1); b.link(has_text,ocr,1); b.err(ocr,"process",y+280)
    merge=b.add("Merge extracted text","n8n-nodes-base.merge",3,{"mode":"append","options":{}},2600,y+180); b.link(has_text,merge,0); b.link(ocr,merge)
    llm=b.http("Classify document with gateway","={{ $env.GATEWAY_URL + '/api/llm' }}",body="={{ { workflow_id: 'document-processing', prompt_version: 'classify-v1', temperature: 0.1, response_schema: { type: 'object', additionalProperties:false, required: ['category','page_count','extracted_text','report_date'], properties: { category: { type:'string', enum: ['laboratory','imaging','medication','clinical_history'] }, page_count: { type: 'integer' }, extracted_text: { type: 'string' }, report_date: { type: ['string','null'] } } }, source_text: $json.text || $json.extracted_text || '', mock_failure:$node['Webhook process'].json.body.mock_failure } }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}","Content-Type":"application/json"},x=2840,y=y+180); b.link(merge,llm); b.err(llm,"process",y+180)
    classify_validate=b.http("Validate classification output","={{ $env.LOGIC_URL + '/validate/classification-output' }}",body="={{ {output:$node['Classify document with gateway'].json.output} }}",headers={"Content-Type":"application/json"},x=3080,y=y+180); b.link(llm,classify_validate); b.err(classify_validate,"process",y+180)
    store=b.pg("Store immutable extracted text and classification","WITH stored AS (INSERT INTO medical_document_text (document_id, extracted_text) VALUES ($1,$2) ON CONFLICT (document_id) DO NOTHING RETURNING document_id) UPDATE medical_documents SET classified_category=$3, page_count=$4, report_date=$5::date, status='needs_review', processing_step='complete', error_message=NULL WHERE document_id=$1", "={{ [$node['Webhook process'].json.body.document_id, $node['Validate classification output'].json.extracted_text, $node['Validate classification output'].json.category, $node['Validate classification output'].json.page_count,$node['Validate classification output'].json.report_date] }}",3320,y+180); b.link(classify_validate,store); b.err(store,"process",y+180)
    audit=b.http("Audit document processed","={{ $env.GATEWAY_URL + '/api/audit' }}",body="={{ {actor:$node['Webhook process'].json.body.uploaded_by || $node['Webhook process'].json.body.actor || 'system',action:'document_processed',workflow_id:'proposed-medical-documents-process',entity_type:'medical_document',entity_id:$node['Webhook process'].json.body.document_id,model:$node['Classify document with gateway'].json.model || null,prompt_version:'classify-v1'} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=3560,y=y+180); b.link(store,audit); b.err(audit,"process",y+180)


def build_list(b,y):
    wh=b.webhook("list",y)
    validate=b.http("Validate document list filters","={{ $env.LOGIC_URL + '/validate/list-filters' }}",body="={{ $json.body }}",headers={"Content-Type":"application/json"},x=420,y=y); next(n for n in b.nodes if n["name"]==validate)["parameters"]["options"]["response"]["response"].update({"fullResponse":True,"neverError":True}); b.link(wh,validate); b.err(validate,"list",y)
    ok=b.add("List filters valid","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.statusCode < 400 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},680,y); b.link(validate,ok)
    invalid=b.respond("Respond invalid list filters","={{ $json.statusCode }}","={{ $json.body }}",940,y+150); b.link(ok,invalid,1)
    query="WITH filtered AS (SELECT document_id,patient_id,file_name,size_bytes,category,status,uploaded_at,page_count,error_message FROM medical_documents WHERE ($1::text IS NULL OR patient_id=$1) AND ($2::text IS NULL OR category=$2) AND ($3::text IS NULL OR status=$3)), page AS (SELECT * FROM filtered ORDER BY uploaded_at DESC LIMIT $4 OFFSET $5) SELECT COALESCE((SELECT jsonb_agg(to_jsonb(page)) FROM page),'[]'::jsonb) AS items,(SELECT count(*) FROM filtered) AS total"
    pg=b.pg("List documents","WITH filtered AS (SELECT document_id,patient_id,file_name,size_bytes,category,status,uploaded_at,page_count,error_message FROM medical_documents WHERE ($1::text IS NULL OR patient_id=$1) AND ($2::text IS NULL OR category=$2) AND ($3::text IS NULL OR status=$3)), page AS (SELECT * FROM filtered ORDER BY uploaded_at DESC LIMIT $4 OFFSET $5) SELECT COALESCE((SELECT jsonb_agg(to_jsonb(page)) FROM page),'[]'::jsonb) AS items,(SELECT count(*) FROM filtered) AS total","={{ [$node['Webhook list'].json.body.patient_id || null,$node['Webhook list'].json.body.category || null,$node['Webhook list'].json.body.status || null,$node['Webhook list'].json.body.limit || 20,$node['Webhook list'].json.body.offset || 0] }}",940,y); b.link(ok,pg,0); b.err(pg,"list",y)
    resp=b.respond("Respond document list",200,"={{ {items:$json.items,total:$json.total} }}",1200,y); b.link(pg,resp)


def build_get(b,y):
    wh=b.webhook("get",y)
    query="WITH requested AS (SELECT $1::text AS id), target AS (SELECT d.document_id,d.patient_id,d.status FROM medical_documents d JOIN requested r ON d.document_id=r.id) SELECT CASE WHEN EXISTS(SELECT 1 FROM target) THEN 200 ELSE 404 END AS response_status, CASE WHEN EXISTS(SELECT 1 FROM target) THEN (SELECT to_jsonb(target) FROM target) ELSE jsonb_build_object('error','Document not found','code','DOCUMENT_NOT_FOUND') END AS response_body"
    pg=b.pg("Get document with not-found response",query,"={{ [$json.body.document_id] }}",420,y); b.link(wh,pg); b.err(pg,"get",y)
    resp=b.respond("Respond document read","={{ $json.response_status }}","={{ $json.response_body }}",680,y); b.link(pg,resp)


def build_retry(b,y):
    wh=b.webhook("retry",y)
    query="WITH target AS (SELECT document_id FROM medical_documents WHERE document_id=$1 AND status='failed' FOR UPDATE), updated AS (UPDATE medical_documents d SET status='uploaded',error_message=NULL,processing_step='queued' FROM target t WHERE d.document_id=t.document_id RETURNING d.document_id,d.patient_id,d.file_name,d.source_file_url,d.uploaded_by) SELECT CASE WHEN EXISTS(SELECT 1 FROM updated) THEN 202 ELSE 409 END AS response_status,CASE WHEN EXISTS(SELECT 1 FROM updated) THEN (SELECT to_jsonb(updated) FROM updated) ELSE jsonb_build_object('error','Document is not in failed status','code','INVALID_STATE') END AS response_body"
    pg=b.pg("Reset failed document for retry",query,"={{ [$json.body.document_id] }}",420,y); b.link(wh,pg); b.err(pg,"retry",y)
    accepted=b.add("Retry allowed","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.response_status === 202 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},680,y); b.link(pg,accepted)
    denied=b.respond("Respond retry conflict","={{ $json.response_status }}","={{ $json.response_body }}",940,y+160); b.link(accepted,denied,1)
    retry_validate=b.http("Validate retry source URL","={{ $env.LOGIC_URL + '/validate/document-input' }}",body="={{ {file_url:$json.response_body.source_file_url,original_filename:$json.response_body.file_name,patient_id:$json.response_body.patient_id,uploaded_by:$json.response_body.uploaded_by} }}",headers={"Content-Type":"application/json"},x=940,y=y); next(n for n in b.nodes if n["name"]==retry_validate)["parameters"]["options"]["response"]["response"].update({"fullResponse":True,"neverError":True}); b.link(accepted,retry_validate,0)
    retry_url_ok=b.add("Retry source origin validated","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.statusCode < 400 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},1180,y); b.link(retry_validate,retry_url_ok)
    restore_invalid=b.pg("Restore failed status after invalid retry URL","UPDATE medical_documents SET status='failed',processing_step='retry_url_rejected',error_message='Invalid source file URL' WHERE document_id=$1","={{ [$node['Reset failed document for retry'].json.response_body.document_id] }}",1420,y+300); b.link(retry_url_ok,restore_invalid,1); b.err(restore_invalid,"retry",y+300)
    retry_url_reject=b.respond("Respond retry URL rejected","={{ $node['Validate retry source URL'].json.statusCode }}","={{ $node['Validate retry source URL'].json.body }}",1660,y+420); b.link(restore_invalid,retry_url_reject)
    restore_validation_error=b.pg("Restore failed status after retry validation error","UPDATE medical_documents SET status='failed',processing_step='retry_validation_failed',error_message='Could not validate source file URL' WHERE document_id=$1","={{ [$node['Reset failed document for retry'].json.response_body.document_id] }}",1420,y+560); b.link(retry_validate,restore_validation_error,1); b.err(restore_validation_error,"retry",y+560)
    retry_validation_error_resp=b.respond("Respond retry validation service error",500,"={{ {error:'Request could not be processed',code:'INTERNAL_ERROR'} }}",1660,y+680); b.link(restore_validation_error,retry_validation_error_resp)
    response=b.respond("Respond retry accepted",202,"={{ {document_id:$node['Reset failed document for retry'].json.response_body.document_id,status:'uploaded'} }}",1420,y); b.link(retry_url_ok,response,0)
    dl=b.http("Download retry source","={{ $node['Reset failed document for retry'].json.response_body.source_file_url }}","GET",None,{"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},1660,y); next(n for n in b.nodes if n["name"]==dl)["parameters"]["options"]["response"]["response"]["responseFormat"]="file"; b.link(response,dl); b.err(dl,"retry",y)
    is_pdf=b.add("Retry source is PDF","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":False,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $node['Reset failed document for retry'].json.response_body.file_name.toLowerCase().endsWith('.pdf') }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},1460,y); b.link(dl,is_pdf)
    extract=b.add("Extract retry PDF text","n8n-nodes-base.extractFromFile",1.1,{"operation":"pdf","binaryPropertyName":"data","options":{}},1720,y-100); b.link(is_pdf,extract,0)
    ocr=b.http("OCR retry image","={{ $env.OCR_URL + '/ocr' }}","POST",None,None,1720,y+120); next(n for n in b.nodes if n["name"]==ocr)["parameters"].update({"sendBody":True,"contentType":"multipart-form-data","bodyParameters":{"parameters":[{"parameterType":"formBinaryData","name":"file","inputDataFieldName":"data"}]}}); b.link(is_pdf,ocr,1); b.err(ocr,"retry",y)
    merge=b.add("Merge retry text","n8n-nodes-base.merge",3,{"mode":"append","options":{}},1980,y); b.link(extract,merge); b.link(ocr,merge)
    llm=b.http("Reclassify retried document","={{ $env.GATEWAY_URL + '/api/llm' }}",body="={{ {workflow_id:'document-processing',prompt_version:'classify-v1',temperature:0.1,response_schema:{type:'object',additionalProperties:false,required:['category','page_count','extracted_text','report_date'],properties:{category:{type:'string',enum:['laboratory','imaging','medication','clinical_history']},page_count:{type:'integer'},extracted_text:{type:'string'},report_date:{type:['string','null']}}},source_text:$json.text || $json.extractedText || ''} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=2240,y=y); b.link(merge,llm); b.err(llm,"retry",y)
    valid=b.http("Validate retry classification","={{ $env.LOGIC_URL + '/validate/classification-output' }}",body="={{ {output:$node['Reclassify retried document'].json.output} }}",headers={"Content-Type":"application/json"},x=2500,y=y); b.link(llm,valid); b.err(valid,"retry",y)
    store=b.pg("Store retried document text","WITH stored AS (INSERT INTO medical_document_text(document_id,extracted_text) VALUES($1,$2) ON CONFLICT(document_id) DO NOTHING RETURNING document_id) UPDATE medical_documents SET classified_category=$3,page_count=$4,report_date=$5::date,status='needs_review',processing_step='complete' WHERE document_id=$1","={{ [$node['Reset failed document for retry'].json.response_body.document_id,$json.extracted_text,$json.category,$json.page_count,$json.report_date] }}",2760,y); b.link(valid,store); b.err(store,"retry",y)
    audit=b.http("Audit document retry","={{ $env.GATEWAY_URL + '/api/audit' }}",body="={{ {actor:$node['Reset failed document for retry'].json.response_body.uploaded_by || $node['Webhook retry'].json.body.actor || 'system',action:'document_processed',workflow_id:'proposed-medical-documents-retry',entity_type:'medical_document',entity_id:$node['Reset failed document for retry'].json.response_body.document_id,model:$node['Reclassify retried document'].json.model || null,prompt_version:'classify-v1'} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=3020,y=y); b.link(store,audit); b.err(audit,"retry",y)


def build_analyze(b,y):
    wh=b.webhook("analyze",y)
    accepted=b.respond("Respond analyze accepted",202,"={{ {document_id:$node['Webhook analyze'].json.body.document_id,status:'processing'} }}",420,y); b.link(wh,accepted)
    # Continue after the early response; every integration error has a safe response path.
    steps=[("pg","Load extracted document text","SELECT d.document_id,d.patient_id,d.report_date,t.extracted_text FROM medical_documents d JOIN medical_document_text t USING(document_id) WHERE d.document_id=$1 AND d.status IN ('needs_review','validated')","={{ [$json.body.document_id] }}"),("http","Extract lab results with gateway","={{ $env.GATEWAY_URL + '/api/llm' }}","POST","={{ { workflow_id: 'lab-report-analyzer', prompt_version: 'extract-v1', temperature: 0.1, response_schema: { type:'object', additionalProperties:false, required:['report_date','results'], properties:{ report_date:{type:['string','null']}, results:{type:'array',items:{type:'object',additionalProperties:false,required:['test_name','value_text','unit','reference_range_text','source_page','source_excerpt','confidence'],properties:{test_name:{type:'string'},value_text:{type:'string'},unit:{type:['string','null']},reference_range_text:{type:['string','null']},source_page:{type:'integer'},source_excerpt:{type:'string'},confidence:{type:['number','null']}}}}} }, source_text: $json.extracted_text, mock_failure:$node['Webhook analyze'].json.body.mock_failure } }}",{"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"}),("http","Validate and parse candidate results","={{ $env.LOGIC_URL + '/parse/lab-results' }}","POST","={{ { source_text: $node['Load extracted document text'].json.extracted_text, results: $node['Extract lab results with gateway'].json.output.results } }}",{"Content-Type":"application/json"}),("pg","Insert extraction results","WITH parsed AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(test_name text,canonical_test_key text,value_text text,value_number double precision,unit text,range_low double precision,range_high double precision,reference_range_text text,source_page integer,source_excerpt text,confidence double precision,is_uncertain boolean)), inserted AS (INSERT INTO lab_extraction_results(result_id,document_id,patient_id,test_name,canonical_test_key,report_date,value_text,value_number,unit,range_low,range_high,range_text,source_page,source_excerpt,confidence,is_uncertain) SELECT 'result_'||gen_random_uuid()::text,$2,$3,p.test_name,p.canonical_test_key,$4::date,p.value_text,p.value_number,p.unit,p.range_low,p.range_high,p.reference_range_text,p.source_page,p.source_excerpt,p.confidence,COALESCE(p.is_uncertain,true) FROM parsed p RETURNING result_id) INSERT INTO lab_review_state(result_id,status,version) SELECT result_id,'pending',1 FROM inserted ON CONFLICT(result_id) DO NOTHING","={{ [JSON.stringify($node['Validate and parse candidate results'].json.results),$node['Load extracted document text'].json.document_id,$node['Load extracted document text'].json.patient_id,$node['Extract lab results with gateway'].json.output.report_date] }}"),("http","Audit lab analysis","={{ $env.GATEWAY_URL + '/api/audit' }}","POST","={{ {actor:$node['Webhook analyze'].json.body.actor || $node['Webhook analyze'].json.body.uploaded_by || 'system',action:'lab_analysis_completed',workflow_id:'proposed-lab-report-analyze',entity_type:'medical_document',entity_id:$node['Load extracted document text'].json.document_id,model:$node['Extract lab results with gateway'].json.model || null,prompt_version:'extract-v1'} }}",{"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"})]
    prev=accepted; x=700
    for step in steps:
        if step[0]=="pg": name=b.pg(step[1],step[2],step[3],x,y+180)
        else: name=b.http(step[1],step[2],step[3],step[4],step[5],x,y+180)
        b.link(prev,name); b.err(name,"analyze",y+180); prev=name; x+=260
    finished=b.add("Analysis background complete","n8n-nodes-base.set",3.4,{"assignments":{"assignments":[{"name":"processing_complete","value":True,"type":"boolean"}]},"options":{}},x,y+180); b.link(prev,finished)

def build_read_lab(b,y):
    wh=b.webhook("read",y)
    query="WITH rows AS (SELECT e.result_id,e.document_id,e.patient_id,e.test_name,e.canonical_test_key,e.report_date,e.value_text,e.value_number,e.unit,e.range_low,e.range_high,e.range_text,e.source_page,e.source_excerpt,e.confidence,e.is_uncertain,r.status AS review_status,r.verified_value_number,r.verified_unit,r.verified_low,r.verified_high,r.flag_reason,r.acknowledged_uncertain,r.reviewed_by,r.reviewed_at,r.version FROM lab_extraction_results e JOIN lab_review_state r USING(result_id) WHERE e.document_id=$1) SELECT count(*) AS total,COALESCE(jsonb_agg(to_jsonb(rows) ORDER BY rows.source_page,rows.result_id),'[]'::jsonb) AS items FROM rows"
    pg=b.pg("Read lab extraction results",query,"={{ [$json.body.document_id] }}",420,y); b.link(wh,pg); b.err(pg,"read",y)
    resp=b.respond("Respond lab extraction read","={{ $json.total > 0 ? 200 : 404 }}","={{ $json.total > 0 ? {items:$json.items} : {error:'Document not found',code:'DOCUMENT_NOT_FOUND'} }}",680,y); b.link(pg,resp)


def build_review(b,y):
    wh=b.webhook("review",y)
    load=b.pg("Load result and review state","SELECT e.*,r.status AS review_status,r.verified_value_number,r.verified_unit,r.verified_low,r.verified_high,r.flag_reason,r.acknowledged_uncertain,r.reviewed_by,r.reviewed_at,r.version FROM lab_extraction_results e JOIN lab_review_state r USING(result_id) WHERE e.result_id=$1 AND e.patient_id=$2","={{ [$json.body.result_id,$json.body.patient_id] }}",420,y); b.link(wh,load); b.err(load,"review",y)
    logic=b.http("Apply review state machine","={{ $env.LOGIC_URL + '/review/decide' }}",body="={{ { extraction: { result_id:$json.result_id,document_id:$json.document_id,patient_id:$json.patient_id,test_name:$json.test_name,canonical_test_key:$json.canonical_test_key,report_date:$json.report_date,extracted:{value_text:$json.value_text,value_number:$json.value_number,unit:$json.unit},reference_range:{low:$json.range_low,high:$json.range_high,text:$json.range_text},confidence:$json.confidence,is_uncertain:$json.is_uncertain,version:$json.version,review:{status:$json.review_status,verified: $json.verified_value_number === null ? null : {value_number:$json.verified_value_number,unit:$json.verified_unit,low:$json.verified_low,high:$json.verified_high},flag_reason:$json.flag_reason,acknowledged_uncertain:$json.acknowledged_uncertain,reviewed_by:$json.reviewed_by,reviewed_at:$json.reviewed_at} }, request:$node['Webhook review'].json.body, reviewer_id:$node['Webhook review'].json.body.reviewer_id } }}",headers={"Content-Type":"application/json"},x=680,y=y); logic_node=next(n for n in b.nodes if n["name"]==logic); logic_node["parameters"]["options"]["response"]["response"].update({"fullResponse":True,"neverError":True}); b.link(load,logic); b.err(logic,"review",y)
    ok=b.add("Review decision accepted","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.statusCode < 400 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},940,y); b.link(logic,ok)
    rejected=b.respond("Respond review validation error","={{ $json.statusCode }}","={{ $json.body }}",1200,y+150); b.link(ok,rejected,1)
    commit=b.pg("Commit review decision transaction","WITH updated AS (UPDATE lab_review_state SET status=$7,verified_value_number=$8,verified_unit=$9,verified_low=$10,verified_high=$11,flag_reason=$12,acknowledged_uncertain=$13,reviewed_by=$14,reviewed_at=$15,version=$6 WHERE result_id=$1 AND version=$5 RETURNING result_id) INSERT INTO lab_review_decisions(decision_id,result_id,reviewer_id,decision,reason,previous_version,new_version) SELECT 'decision_'||gen_random_uuid()::text,result_id,$2,$3,$4,$5,$6 FROM updated RETURNING result_id","={{ [$node['Webhook review'].json.body.result_id,$node['Webhook review'].json.body.reviewer_id,$node['Webhook review'].json.body.decision,$node['Webhook review'].json.body.flag_reason || null,$node['Apply review state machine'].json.body.extraction.version-1,$node['Apply review state machine'].json.body.extraction.version,$node['Apply review state machine'].json.body.extraction.review.status,$node['Apply review state machine'].json.body.extraction.review.verified?.value_number ?? null,$node['Apply review state machine'].json.body.extraction.review.verified?.unit ?? null,$node['Apply review state machine'].json.body.extraction.review.verified?.low ?? null,$node['Apply review state machine'].json.body.extraction.review.verified?.high ?? null,$node['Apply review state machine'].json.body.extraction.review.flag_reason,$node['Apply review state machine'].json.body.extraction.review.acknowledged_uncertain,$node['Apply review state machine'].json.body.extraction.review.reviewed_by,$node['Apply review state machine'].json.body.extraction.review.reviewed_at] }}",1320,y); b.link(ok,commit,0); b.err(commit,"review",y)
    audit=b.http("Audit lab review","={{ $env.GATEWAY_URL + '/api/audit' }}",body="={{ {actor:$node['Webhook review'].json.body.reviewer_id || 'system',action:'lab_result_reviewed',workflow_id:'proposed-lab-extraction-review',entity_type:'lab_extraction',entity_id:$node['Webhook review'].json.body.result_id,model:null,prompt_version:null} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=1580,y=y); b.link(commit,audit); b.err(audit,"review",y)
    done=b.respond("Respond review result",200,"={{ {result_id:$node['Webhook review'].json.body.result_id,review_status:$node['Apply review state machine'].json.body.extraction.review.status,version:$node['Apply review state machine'].json.body.extraction.version} }}",1840,y); b.link(audit,done)


def build_trend(b,y):
    return b.chain("trend",y,[("pg","Load verified observations","SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.observed_on),'[]'::jsonb) AS observations FROM (SELECT * FROM lab_validated_observations WHERE patient_id=$1 AND canonical_test_key=$2 ORDER BY observed_on) x","={{ [$json.body.patient_id,$json.body.canonical_test_key] }}"),("http","Build trend and text alternative","={{ $env.LOGIC_URL + '/trend/build' }}","POST","={{ {observations:$json.observations} }}",{"Content-Type":"application/json"})])


def build_generate(b,y):
    wh=b.webhook("generate",y)
    load=b.pg("Load verified explanation input","SELECT e.result_id,e.document_id,e.patient_id,e.test_name,e.canonical_test_key,r.status AS review_status FROM lab_extraction_results e JOIN lab_review_state r USING(result_id) WHERE e.document_id=$1 AND e.patient_id=$2 ORDER BY CASE WHEN r.status='verified' THEN 0 ELSE 1 END,e.test_name LIMIT 1","={{ [$json.body.document_id,$json.body.patient_id] }}",420,y); b.link(wh,load); b.err(load,"generate",y)
    check=b.http("Validate explanation input","={{ $env.LOGIC_URL + '/check/explanation-input' }}",body="={{ {patient_id:$json.patient_id,document_id:$json.document_id,test_name:$json.test_name,review_status:$json.review_status} }}",headers={"Content-Type":"application/json"},x=680,y=y); next(n for n in b.nodes if n["name"]==check)["parameters"]["options"]["response"]["response"].update({"fullResponse":True,"neverError":True}); b.link(load,check); b.err(check,"generate",y)
    check_ok=b.add("Explanation input validated","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.statusCode < 400 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},920,y); b.link(check,check_ok)
    check_fail=b.respond("Respond non-validated explanation input","={{ $json.statusCode }}","={{ $json.body }}",1160,y+180); b.link(check_ok,check_fail,1)
    draft=b.pg("Insert generating explanation draft","INSERT INTO lab_explanation_drafts(explanation_id,patient_id,document_id,language,explanation_text,text_en,text_ar,sources,review_status,generation_status,generation_error_code,error_message) VALUES($1,$2,$3,$4,'','','', '[]'::jsonb,'pending','generating',NULL,NULL) RETURNING explanation_id,review_status,generation_status","={{ [$node['Webhook generate'].json.body.explanation_id,$node['Webhook generate'].json.body.patient_id,$node['Webhook generate'].json.body.document_id,$node['Webhook generate'].json.body.language || 'en'] }}",1160,y); b.link(check_ok,draft,0); b.err(draft,"generate",y)
    accepted=b.respond("Respond explanation accepted (202)",202,"={{ {explanation_id:$node['Insert generating explanation draft'].json.explanation_id,review_status:'pending',generation_status:'generating'} }}",1400,y); b.link(draft,accepted)
    retrieval=b.http("Retrieve knowledge passages","={{ $env.KNOWLEDGE_SEARCH_URL }}",body="={{ {query:$node['Validate explanation input'].json.body.retrieval_query,language:$node['Webhook generate'].json.body.language || 'en',filters:{organization:null,topic:null,year_from:null},top_k:5,mock_no_passages:$node['Webhook generate'].json.body.mock_no_passages} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=1640,y=y+180); b.link(accepted,retrieval)
    has_sources=b.add("Knowledge has answerable passages","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.answerable === true && Array.isArray($json.results) && $json.results.length > 0 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},1880,y+180); b.link(retrieval,has_sources)
    no_sources=b.pg("Mark explanation failed without sources","UPDATE lab_explanation_drafts SET generation_status='failed',generation_error_code='NO_SOURCES_FOUND',error_message='No trusted sources were found' WHERE explanation_id=$1","={{ [$node['Webhook generate'].json.body.explanation_id] }}",2120,y+360); b.link(has_sources,no_sources,1); b.err(no_sources,"generate",y+360)
    no_sources_ack=b.respond("Acknowledge no-source background result",200,"={{ {accepted:true} }}",2360,y+360); b.link(no_sources,no_sources_ack)
    llm=b.http("Generate bilingual explanation from passages","={{ $env.GATEWAY_URL + '/api/llm' }}",body="={{ {workflow_id:'lab-explainer',prompt_version:'explain-v1',temperature:0.1,language:$node['Webhook generate'].json.body.language,response_schema:{type:'object',additionalProperties:false,required:['text_en','text_ar','sources'],properties:{text_en:{type:'string'},text_ar:{type:'string'},sources:{type:'array',items:{type:'object',additionalProperties:false,required:['document_id','title','organization','year','page','topic','url'],properties:{document_id:{type:'string'},title:{type:'string'},organization:{type:'string'},year:{type:'integer'},page:{type:['integer','null']},topic:{type:'string'},url:{type:['string','null']}}}}}},passages:$node['Retrieve knowledge passages'].json.results.map(r => ({text:r.text,source:r.source})),mock_failure:$node['Webhook generate'].json.body.mock_failure} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=2120,y=y); b.link(has_sources,llm,0)
    valid=b.http("Validate explanation output","={{ $env.LOGIC_URL + '/validate/explanation-output' }}",body="={{ {output:$node['Generate bilingual explanation from passages'].json.output,passages:$node['Retrieve knowledge passages'].json.results.map(r => ({text:r.text,source:r.source})),mock_failure:$node['Webhook generate'].json.body.mock_failure} }}",headers={"Content-Type":"application/json"},x=2380,y=y); b.link(llm,valid)
    failed=b.pg("Mark explanation generation failed","UPDATE lab_explanation_drafts SET generation_status='failed',generation_error_code='INTERNAL_ERROR',error_message='Explanation generation failed' WHERE explanation_id=$1","={{ [$node['Webhook generate'].json.body.explanation_id] }}",2640,y+360); b.link(retrieval,failed,1); b.link(llm,failed,1); b.link(valid,failed,1); failed_ack=b.respond("Acknowledge background failure state",500,"={{ {error:'Explanation generation failed',code:'INTERNAL_ERROR'} }}",2900,y+480); b.link(failed,failed_ack); b.err(failed,"generate",y+360)
    ready=b.pg("Mark explanation generation ready","UPDATE lab_explanation_drafts SET explanation_text=$2,text_en=$2,text_ar=$3,sources=$4::jsonb,generation_status='ready',generation_error_code=NULL,error_message=NULL WHERE explanation_id=$1 RETURNING explanation_id,review_status,generation_status","={{ [$node['Webhook generate'].json.body.explanation_id,$json.text_en,$json.text_ar,JSON.stringify($json.sources)] }}",2640,y); b.link(valid,ready); b.err(ready,"generate",y)
    audit=b.http("Audit explanation generated","={{ $env.GATEWAY_URL + '/api/audit' }}",body="={{ {actor:$node['Webhook generate'].json.body.actor || $node['Webhook generate'].json.body.user_id || 'system',action:'lab_explanation_generated',workflow_id:'proposed-lab-explanation-generate',entity_type:'lab_explanation',entity_id:$node['Mark explanation generation ready'].json.explanation_id,model:$node['Generate bilingual explanation from passages'].json.model || null,prompt_version:'explain-v1'} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=2900,y=y); b.link(ready,audit); b.err(audit,"generate",y)

def build_read_explanation(b,y):
    wh=b.webhook("explanation_read",y)
    query="WITH target AS (SELECT explanation_id,document_id,patient_id,review_status,reviewed_by,reviewed_at,NULLIF(text_en,'') AS text_en,NULLIF(text_ar,'') AS text_ar,sources,generation_status,generation_error_code FROM lab_explanation_drafts WHERE explanation_id=$1) SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM target) THEN 404 WHEN $2='patient' AND (SELECT review_status FROM target)<>'approved' THEN 403 WHEN (SELECT generation_status FROM target)='failed' AND (SELECT generation_error_code FROM target)='NO_SOURCES_FOUND' THEN 422 ELSE 200 END AS response_status, CASE WHEN NOT EXISTS(SELECT 1 FROM target) THEN jsonb_build_object('error','Explanation not found','code','DOCUMENT_NOT_FOUND') WHEN $2='patient' AND (SELECT review_status FROM target)<>'approved' THEN jsonb_build_object('error','Content is not approved for patient viewing','code','CONTENT_NOT_APPROVED') WHEN (SELECT generation_status FROM target)='failed' AND (SELECT generation_error_code FROM target)='NO_SOURCES_FOUND' THEN jsonb_build_object('error','No trusted sources were found','code','NO_SOURCES_FOUND') ELSE (SELECT jsonb_build_object('explanation_id',explanation_id,'document_id',document_id,'patient_id',patient_id,'review_status',review_status,'reviewed_by',reviewed_by,'reviewed_at',reviewed_at,'text_en',text_en,'text_ar',text_ar,'sources',COALESCE(sources,'[]'::jsonb),'generation_status',generation_status) FROM target) END AS response_body"
    pg=b.pg("Read explanation with patient visibility gate",query,"={{ [$json.body.explanation_id,$json.body.audience || 'clinician'] }}",420,y); b.link(wh,pg); b.err(pg,"explanation_read",y)
    resp=b.respond("Respond explanation read","={{ $json.response_status }}","={{ $json.response_body }}",680,y); b.link(pg,resp)


def build_decide(b,y):
    wh=b.webhook("decide",y)
    approval=b.http("Request gateway approval","={{ $env.GATEWAY_URL + '/api/approvals' }}",body="={{ {entity_type:'lab_explanation',entity_id:$json.body.explanation_id,decision:$json.body.decision,reviewer_id:$json.body.reviewer_id,edited_fields:$json.body.decision === 'edit' ? {text:$json.body.edited_text} : null,reason:$json.body.reason || null} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=420,y=y); approval_node=next(n for n in b.nodes if n["name"]==approval); approval_node["parameters"]["options"]["response"]["response"].update({"fullResponse":True,"neverError":True}); b.link(wh,approval); b.err(approval,"decide",y)
    ok=b.add("Gateway approval accepted","n8n-nodes-base.if",2.2,{"conditions":{"options":{"caseSensitive":True,"typeValidation":"strict"},"conditions":[{"leftValue":"={{ $json.statusCode < 400 }}","rightValue":True,"operator":{"type":"boolean","operation":"true","singleValue":True}}],"combinator":"and"},"options":{}},680,y); b.link(approval,ok)
    rejected=b.respond("Respond approval error","={{ $json.statusCode }}","={{ $json.body }}",940,y+150); b.link(ok,rejected,1)
    update=b.pg("Update explanation review state","UPDATE lab_explanation_drafts SET review_status=$2,explanation_text=COALESCE($3,explanation_text),text_en=COALESCE($3,text_en),reviewed_by=$4,reviewed_at=now() WHERE explanation_id=$1 AND review_status='pending' RETURNING explanation_id,review_status,reviewed_by,reviewed_at","={{ [$node['Webhook decide'].json.body.explanation_id,$node['Request gateway approval'].json.body.review_status,$node['Request gateway approval'].json.body.review_status === 'approved' && $node['Webhook decide'].json.body.decision === 'edit' ? ($node['Webhook decide'].json.body.edited_text || null) : null,$node['Request gateway approval'].json.body.reviewed_by] }}",940,y); b.link(ok,update,0); b.err(update,"decide",y)
    audit=b.http("Audit explanation decision","={{ $env.GATEWAY_URL + '/api/audit' }}",body="={{ {actor:$node['Webhook decide'].json.body.reviewer_id || 'system',action:'lab_explanation_decided',workflow_id:'proposed-lab-explanation-decide',entity_type:'lab_explanation',entity_id:$node['Webhook decide'].json.body.explanation_id,model:null,prompt_version:null} }}",headers={"X-MedAssist-Key":"={{ $env.MEDASSIST_WEBHOOK_KEY }}"},x=1200,y=y); b.link(update,audit); b.err(audit,"decide",y)
    done=b.respond("Respond explanation decision",200,"={{ {explanation_id:$node['Webhook decide'].json.body.explanation_id,review_status:$node['Update explanation review state'].json.review_status} }}",1460,y); b.link(audit,done)

BUILDERS={"process":build_process,"list":build_list,"get":build_get,"retry":build_retry,"analyze":build_analyze,"read":build_read_lab,"review":build_review,"trend":build_trend,"generate":build_generate,"explanation_read":build_read_explanation,"decide":build_decide}

# Operation-specific cases only; every response assertion checks status and a closed object shape.
POSTMAN_CASES={
"process":[("happy path",{"document_id":"doc_postman_process_001","patient_id":"patient_demo_001","file_url":"{{mock_gateway_url}}/files/synthetic-cbc-report.pdf","original_filename":"synthetic-cbc-report.pdf","size_bytes":1024,"category":"laboratory","uploaded_by":"reviewer_demo","idempotency_key":"upload-demo-001"},202,["document_id","status"]),("unsupported extension",{"document_id":"doc_demo_002","patient_id":"patient_demo_001","file_url":"x","original_filename":"bad.exe","uploaded_by":"reviewer_demo"},400,["error","code"]),("missing required fields",{"value_number":"13.8","source_excerpt":"synthetic-secret-canary"},400,["error","code","details"]),("unauthorized",{"_omit_auth":True},401,["error","code"])],
"list":[("happy path",{"patient_id":"patient_demo_001","limit":10,"offset":0},200,["items","total"]),("invalid paging",{"patient_id":"patient_demo_001","limit":-1},400,["error","code"])],
"get":[("happy path",{"document_id":"doc_demo_001"},200,["document_id","patient_id","status"]),("not found",{"document_id":"missing_doc"},404,["error","code"])],
"retry":[("happy path failed document",{"document_id":"doc_failed_001"},202,["document_id","status"]),("not failed conflict",{"document_id":"doc_demo_001"},409,["error","code"])],
"analyze":[("happy path",{"document_id":"doc_demo_001","patient_id":"patient_demo_001"},202,["document_id","status"]),],
"read":[("happy path",{"document_id":"doc_demo_001"},200,["items"]),("unknown document",{"document_id":"missing_doc"},404,["error","code"])],
"review":[("verify",{"patient_id":"patient_demo_001","result_id":"result_demo_001","expected_version":1,"decision":"verify","reviewer_id":"reviewer_demo"},200,["result_id","review_status","version"]),("uncertain verify without acknowledgement",{"patient_id":"patient_demo_001","result_id":"result_uncertain_001","expected_version":1,"decision":"verify","reviewer_id":"reviewer_demo","acknowledge_uncertain":False},400,["error","code"]),("stale version",{"patient_id":"patient_demo_001","result_id":"result_demo_001","expected_version":0,"decision":"verify","reviewer_id":"reviewer_demo"},409,["error","code"]),("error body does not echo health values",{"patient_id":"patient_demo_001","result_id":"result_demo_001","expected_version":0,"decision":"verify","reviewer_id":"reviewer_demo","value_number":"13.8","source_excerpt":"synthetic-secret-canary"},409,["error","code"]),("flag without reason",{"patient_id":"patient_demo_001","result_id":"result_demo_001","expected_version":1,"decision":"flag","reviewer_id":"reviewer_demo"},400,["error","code"]),("flag result",{"patient_id":"patient_demo_001","result_id":"result_flaggable_001","expected_version":1,"decision":"flag","flag_reason":"Synthetic QA flag","reviewer_id":"reviewer_demo"},200,["result_id","review_status","version"]),("edit after verify invalidates",{"patient_id":"patient_demo_001","result_id":"result_reviewed_001","expected_version":2,"decision":"correct","reviewer_id":"reviewer_demo","edit":{"value_number":14,"unit":"g/dL","low":12,"high":16}},200,["result_id","review_status","version"]),],
"trend":[("happy path",{"patient_id":"patient_demo_001","canonical_test_key":"hemoglobin"},200,["observations","text_alternative"]),("mixed units refused",{"patient_id":"patient_demo_001","canonical_test_key":"mixed_unit_test"},422,["error","code"]),("flagged excluded from observations",{"patient_id":"patient_demo_001","canonical_test_key":"platelets"},200,["observations","text_alternative"])],
"generate":[("happy path",{"patient_id":"patient_demo_001","document_id":"doc_verified_001","language":"en","explanation_id":"explanation_generated_demo_001"},202,["explanation_id","review_status","generation_status"]),("pending result rejected",{"patient_id":"patient_demo_001","document_id":"doc_pending_001","language":"en"},409,["error","code"]),("no passages accepted then stored failed",{"patient_id":"patient_demo_001","document_id":"doc_verified_001","language":"en","explanation_id":"explanation_no_sources_001","mock_no_passages":True},202,["explanation_id","review_status","generation_status"]),("error body does not echo health values",{"patient_id":"patient_demo_001","document_id":"doc_pending_001","language":"en","value_number":"13.8","source_excerpt":"synthetic-secret-canary"},409,["error","code"]),("AI unavailable accepted asynchronously",{"patient_id":"patient_demo_001","document_id":"doc_verified_001","language":"en","explanation_id":"explanation_ai_unavailable_001","mock_failure":"unavailable"},202,["explanation_id","review_status","generation_status"])],
"explanation_read":[("doctor sees pending draft",{"explanation_id":"explanation_pending_001","audience":"doctor"},200,["explanation_id","document_id","patient_id","review_status","reviewed_by","reviewed_at","text_en","text_ar","sources","generation_status"]),("poll generated explanation until ready",{"explanation_id":"{{generated_explanation_id}}","audience":"doctor"},200,["explanation_id","document_id","patient_id","review_status","reviewed_by","reviewed_at","text_en","text_ar","sources","generation_status"]),("patient blocked on pending",{"explanation_id":"explanation_pending_001","audience":"patient"},403,["error","code"]),("patient blocked on rejected",{"explanation_id":"explanation_rejected_001","audience":"patient"},403,["error","code"]),("approved visible to patient",{"explanation_id":"explanation_approved_001","audience":"patient"},200,["explanation_id","document_id","patient_id","review_status","reviewed_by","reviewed_at","text_en","text_ar","sources","generation_status"]),("unknown explanation",{"explanation_id":"missing_explanation","audience":"doctor"},404,["error","code"]),("no sources generation failed",{"explanation_id":"explanation_no_sources_001","audience":"doctor"},422,["error","code"]),("AI unavailable background failure readback",{"explanation_id":"explanation_ai_unavailable_001","audience":"doctor"},200,["explanation_id","document_id","patient_id","review_status","reviewed_by","reviewed_at","text_en","text_ar","sources","generation_status"])],
"decide":[("approve",{"explanation_id":"explanation_demo_001","decision":"approve"},200,["explanation_id","review_status"]),("entity missing",{"explanation_id":"missing_explanation","decision":"approve"},404,["error","code"]),("already reviewed",{"explanation_id":"explanation_approved_001","decision":"approve"},409,["error","code"])]}


HAPPY_RESPONSES={
"process":{"document_id":"doc_postman_process_001","status":"uploaded"},"list":{"items":[],"total":0},
"get":{"document_id":"doc_demo_001","patient_id":"patient_demo_001","status":"needs_review"},
"retry":{"document_id":"doc_failed_001","status":"uploaded"},"analyze":{"document_id":"doc_demo_001","status":"processing"},
"read":{"items":[]},"review":{"result_id":"result_demo_001","review_status":"verified","version":2},
"trend":{"observations":[],"text_alternative":"No validated observations are available."},
"generate":{"explanation_id":"explanation_generated_demo_001","review_status":"pending","generation_status":"generating"},
"explanation_read":{"explanation_id":"explanation_approved_001","document_id":"doc_demo_001","patient_id":"patient_demo_001","review_status":"approved","reviewed_by":"reviewer_demo","reviewed_at":"2026-11-06T10:00:00Z","text_en":"Synthetic explanation","text_ar":"شرح اصطناعي","sources":[],"generation_status":"ready"},
"decide":{"explanation_id":"explanation_demo_001","review_status":"approved"}}


def build_collection(name, ops):
    items=[]
    for op in ops:
        reqs=[]
        for title,body,status,fields in POSTMAN_CASES[op]:
            clean={k:v for k,v in body.items() if not k.startswith('_')}
            headers=[{"key":"Content-Type","value":"application/json"}]
            if not body.get('_omit_auth'): headers.append({"key":"X-MedAssist-Key","value":"{{medassist_webhook_key}}"})
            script=[f"pm.test('status {status}',()=>pm.response.to.have.status({status}));", "const b=pm.response.json(); pm.test('one JSON object',()=>pm.expect(b).to.be.an('object').and.not.be.an('array'));", f"pm.test('closed response shape',()=>{{pm.expect(Object.keys(b).sort()).to.eql({json.dumps(sorted(fields))});}});"]
            if "value_number" in clean or "source_excerpt" in clean:
                script.append("pm.test('no health values in error body',()=>{const s=JSON.stringify(b);pm.expect(s).not.to.include('13.8');pm.expect(s).not.to.include('synthetic-secret-canary');});")
            if op=="generate" and title=="happy path":
                script.append("pm.collectionVariables.set('generated_explanation_id', b.explanation_id);")
            if title=="poll generated explanation until ready":
                script.append("pm.test('generation state is pollable',()=>pm.expect(['generating','ready']).to.include(b.generation_status));")
            if title=="no passages accepted then stored failed":
                script.append("pm.test('accepted asynchronously',()=>pm.expect(b.generation_status).to.eql('generating'));")
            request={"method":"POST","header":headers,"body":{"mode":"raw","raw":json.dumps(clean)},"url":{"raw":"{{n8n_base_url}}/webhook/"+PATHS[op],"host":["{{n8n_base_url}}"],"path":["webhook",PATHS[op]]}}
            response_examples=[]
            if title=="happy path" or title in {"doctor sees pending draft","approved visible to patient","verify","approve","happy path failed document"}:
                sample=HAPPY_RESPONSES[op]
                if op=="explanation_read" and title=="doctor sees pending draft":
                    sample={"explanation_id":"explanation_pending_001","document_id":"doc_demo_001","patient_id":"patient_demo_001","review_status":"pending","reviewed_by":None,"reviewed_at":None,"text_en":None,"text_ar":None,"sources":[],"generation_status":"generating"}
                response_examples=[{"name":"Expected response — UNTESTED","originalRequest":request,"status":"Expected","code":status,"_postman_previewlanguage":"json","header":[{"key":"Content-Type","value":"application/json"}],"body":json.dumps(sample)}]
            reqs.append({"name":title,"request":request,"response":response_examples,"event":[{"listen":"test","script":{"type":"text/javascript","exec":script}}],"description":"UNTESTED expected contract case; run against the local compose rig."})
        items.append({"name":op,"item":reqs})
    return {"info":{"name":name+" — UNTESTED integration collection","schema":"https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},"item":items,"variable":[{"key":"n8n_base_url","value":"http://localhost:5678"},{"key":"mock_gateway_url","value":"http://mock-gateway:8082"},{"key":"medassist_webhook_key","value":"replace-locally"}]}


def main():
    for wf,ops in WORKFLOWS.items():
        b=Builder(wf)
        for i,op in enumerate(ops): BUILDERS[op](b,i*560+80)
        (ROOT/'workflows'/f'{wf}.json').write_text(json.dumps(b.export(),indent=2)+'\n',encoding='utf-8')
        (ROOT/'workflows'/f'{wf}.postman_collection.json').write_text(json.dumps(build_collection(wf,ops),indent=2)+'\n',encoding='utf-8')
        counts={}
        by_name={n['name']:n for n in b.nodes}
        for op in ops:
            start=f"Webhook {op}" if op not in {"explanation_read"} else "Webhook explanation_read"
            seen=set(); queue=[start]
            while queue:
                cur=queue.pop(0)
                if cur in seen: continue
                seen.add(cur)
                for group in b.connections.get(cur,{}).get("main",[]):
                    for edge in group: queue.append(edge["node"])
            counts[op]=len(seen)
        print(f"{wf}: {len(b.nodes)} nodes; entry-point reachable nodes {counts}")
    print(f"Generated {len(WORKFLOWS)} workflow exports and {len(WORKFLOWS)} operation-specific Postman collections (UNTESTED).")

if __name__=='__main__': main()
