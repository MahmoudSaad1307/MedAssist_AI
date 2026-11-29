// Embedded in a credential-aware n8n custom node by the export builder.
// Never returns audio/binary execution data. The test harness runs this source.
const input = $('Validate').first().json.input;
let audio = null, multipart = null, stream = null;
const chunks = [];
let phase = 'download';
try {
  const {URL} = require('url');
  const {randomUUID} = require('crypto');
  let url;
  try { url = new URL(input.audio_url); }
  catch { return [{json:K.err(400,'INVALID_INPUT','Invalid audio URL')}]; }
  const base = new URL($env.MEDASSIST_AUDIO_BASE_URL);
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
