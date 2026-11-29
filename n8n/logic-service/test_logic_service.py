import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from logic_service import dispatch


def test_document_validation_and_extension():
    assert dispatch('/validate/document-input', {'file_url':'http://mock-gateway:8082/files/a.pdf','original_filename':'a.pdf','patient_id':'p','uploaded_by':'u'})[0] == 200
    status, body = dispatch('/validate/document-input', {'file_url':'http://mock-gateway:8082/files/a.exe','original_filename':'a.exe','patient_id':'p','uploaded_by':'u'})
    assert status == 400 and body['code'] == 'UNSUPPORTED_FILE_TYPE' and 'PDF, PNG or JPG' in body['error']


def test_parse_preserves_uncertain_invalid_candidate():
    source = 'Hemoglobin 13.8 g/dL'
    candidate = {'test_name':'Hemoglobin','value_text':'999999999999','unit':'g/dL','source_excerpt':'not in source','source_page':1,'confidence':0.99}
    status, body = dispatch('/parse/lab-results', {'source_text':source,'results':[candidate]})
    assert status == 200 and len(body['results']) == 1
    assert body['results'][0]['is_uncertain'] is True
    assert body['results'][0]['source_excerpt'] == 'not in source'


def extraction():
    return {'result_id':'r1','document_id':'d1','patient_id':'p1','test_name':'Hemoglobin','canonical_test_key':'hemoglobin','report_date':'2026-01-01','extracted':{'value_text':'13.8','value_number':13.8,'unit':'g/dL'},'reference_range':{'low':12,'high':16},'confidence':0.99,'is_uncertain':False,'version':1,'review':{'status':'pending','verified':None,'flag_reason':None,'acknowledged_uncertain':False,'reviewed_by':None,'reviewed_at':None}}


def test_review_verify_stale_and_flag():
    ex = extraction()
    status, body = dispatch('/review/decide', {'extraction':ex,'request':{'decision':'verify','expected_version':1},'reviewer_id':'reviewer_demo'})
    assert status == 200 and body['extraction']['version'] == 2
    status, body = dispatch('/review/decide', {'extraction':ex,'request':{'decision':'verify','expected_version':0},'reviewer_id':'reviewer_demo'})
    assert status == 409 and body['code'] == 'VERSION_CONFLICT'
    status, body = dispatch('/review/decide', {'extraction':ex,'request':{'decision':'flag','expected_version':1},'reviewer_id':'reviewer_demo'})
    assert status == 400 and body['code'] == 'INVALID_INPUT'


def test_trend_mixed_units_and_missing_dates():
    rows=[{'patient_id':'p','canonical_test_key':'x','test_name':'X','unit':'mg/dL','observed_on':'2026-01-02','value_number':3,'range_status':'within_range'}, {'patient_id':'p','canonical_test_key':'x','test_name':'X','unit':'mmol/L','observed_on':'2026-01-01','value_number':2,'range_status':'above_range'}, {'observed_on':None}]
    status, body = dispatch('/trend/build', {'observations':rows})
    assert status == 422 and body['code'] == 'MIXED_UNITS'
    status, body = dispatch('/trend/build', {'observations':[rows[0],rows[2]]})
    assert status == 200 and len(body['observations']) == 1 and 'text_alternative' in body


def test_explainer_requires_verified_and_query_is_test_name_only():
    status, body = dispatch('/check/explanation-input', {'patient_id':'p','document_id':'d','test_name':'Hemoglobin','review_status':'pending'})
    assert status == 409
    status, body = dispatch('/check/explanation-input', {'patient_id':'p','document_id':'d','test_name':'Hemoglobin','review_status':'verified','value_number':13.8})
    assert status == 200 and body == {'retrieval_query':'Hemoglobin'}


def test_error_body_does_not_echo_input_values():
    status, body = dispatch('/validate/document-input', {'patient_id':'p','value_number':'13.8','source_excerpt':'SECRET'})
    assert status == 400 and '13.8' not in str(body) and 'SECRET' not in str(body)


def test_classification_output_validation():
    good={'output':{'category':'laboratory','page_count':1,'extracted_text':'Synthetic report text','report_date':'2026-10-15'}}
    assert dispatch('/validate/classification-output',good)[0]==200
    assert dispatch('/validate/classification-output',{'output':{'category':'other','page_count':-1,'extracted_text':''}})[1]['code']=='AI_INVALID_OUTPUT'


def test_explanation_output_requires_sources_and_bilingual_text():
    passages=[{'document_id':'s1','title':'Synthetic source','organization':'Demo','year':2026,'page':1,'topic':'hemoglobin','url':'https://example.invalid/source'}]
    good={'output':{'text_en':'Synthetic explanation','text_ar':'شرح اصطناعي','sources':[passages[0]]},'passages':passages}
    assert dispatch('/validate/explanation-output',good)[0]==200
    assert dispatch('/validate/explanation-output',{'output':{'text_en':'x','text_ar':'y','sources':[]},'passages':[]})[1]['code']=='AI_INVALID_OUTPUT'


def test_explanation_sources_must_be_retrieved_passages():
    passage={'document_id':'s1','title':'Title','organization':'Org','year':2026,'page':1,'topic':'x','url':'https://example.invalid/x'}
    output={'text_en':'Text','text_ar':'نص','sources':[passage]}
    assert dispatch('/validate/explanation-output',{'output':output,'passages':[passage]})[0]==200
    assert dispatch('/validate/explanation-output',{'output':output,'passages':[]})[0]==502


def test_list_filter_validation():
    assert dispatch('/validate/list-filters',{'limit':20,'offset':0,'category':'laboratory'})[0]==200
    status, body=dispatch('/validate/list-filters',{'limit':-1,'offset':-2,'status':'bad'})
    assert status==400 and body['code']=='INVALID_INPUT' and set(body['details'])=={'limit','offset','status'}


def test_document_file_url_origin_validation(monkeypatch):
    monkeypatch.setenv('ALLOWED_FILE_ORIGIN', 'http://mock-gateway:8082')
    base = {'original_filename':'report.pdf','patient_id':'p','uploaded_by':'u'}
    cases = [
        ('https://evil.example/files/report.pdf', False),
        ('http://mock-gateway:8083/files/report.pdf', False),
        ('file:///etc/passwd', False),
        ('http://gateway@evil.example/files/report.pdf', False),
        ('http://mock-gateway:8082/files/%252e%252e/private.pdf', False),
        ('http://mock-gateway:8082/files/report.pdf', True),
    ]
    for url, expected in cases:
        status, body = dispatch('/validate/document-input', {**base, 'file_url':url})
        assert (status == 200) is expected
        if not expected:
            assert status == 400 and body['code'] == 'INVALID_INPUT'
            assert url not in str(body)


def test_select_endpoint_returns_only_verified_dated_observations():
    verified = extraction()
    verified['review'] = {
        'status':'verified',
        'verified':{'value_number':13.8,'unit':'g/dL','low':12.0,'high':16.0},
        'flag_reason':None,'acknowledged_uncertain':False,
        'reviewed_by':'reviewer_demo','reviewed_at':'2026-11-06T10:00:00Z',
    }
    flagged = extraction()
    flagged['result_id'] = 'r2'
    flagged['review'] = {
        'status':'flagged','verified':None,'flag_reason':'synthetic flag',
        'acknowledged_uncertain':False,'reviewed_by':'reviewer_demo',
        'reviewed_at':'2026-11-06T10:00:00Z',
    }
    status, body = dispatch('/select/validated-observations', {'extractions':[verified,flagged]})
    assert status == 200 and len(body['observations']) == 1
    assert body['observations'][0]['result_id'] == 'r1'
    assert body['observations'][0]['observed_on'] == '2026-01-01'
