// Fake OpenRouter API for tests and local dev. Accepts "Bearer test-key" and "Bearer proj-key".
// Also a fake Tavily search API at /tavily/search (TAVILY_BASE_URL=http://127.0.0.1:<port>/tavily), key "tvly-test".
const http = require('node:http');
const now = Math.floor(Date.now()/1000);
const models = [
 ['openai/gpt-6-astra','OpenAI: GPT-6 Astra',now-86400*20,0.000003,0.000012],
 ['openai/gpt-6-astra-mini','OpenAI: GPT-6 Astra Mini',now-86400*10,0.0000003,0.0000012],
 ['openai/gpt-5.2','OpenAI: GPT-5.2',now-86400*300,0.000002,0.00001],
 ['anthropic/claude-opus-5.5','Anthropic: Claude Opus 5.5',now-86400*30,0.000005,0.000025],
 ['anthropic/claude-haiku-5.5','Anthropic: Claude Haiku 5.5',now-86400*29,0.000001,0.000005],
 ['google/gemini-4-pro','Google: Gemini 4 Pro',now-86400*15,0.000002,0.000012],
 ['google/gemini-4-flash','Google: Gemini 4 Flash',now-86400*14,0.0000003,0.0000025],
 ['google/gemini-4-flash-lite','Google: Gemini 4 Flash Lite',now-86400*13,0.0000001,0.0000004],
 ['openai/gpt-6-astra-nano','OpenAI: GPT-6 Astra Nano',now-86400*9,0.00000005,0.0000004],
 ['x-ai/grok-5','xAI: Grok 5',now-86400*40,0.000003,0.000015],
 ['perplexity/sonar-pro-2','Perplexity: Sonar Pro 2',now-86400*50,0.000003,0.000015],
 ['deepseek/deepseek-v4.1','DeepSeek: V4.1',now-86400*45,0.0000005,0.000002],
 ['deepseek/deepseek-v4.1:free','DeepSeek: V4.1 (free)',now-86400*45,0,0],
 ['meta-llama/llama-5-maverick','Meta: Llama 5 Maverick',now-86400*90,0.0000004,0.0000016],
 ['mistralai/mistral-large-3','Mistral Large 3',now-86400*120,0.000002,0.000006],
 ['openai/text-embedding-4','Embed',now,0.0000001,0],

 ['~openai/gpt-astra-latest','OpenAI: GPT Astra Latest',now,0.000003,0.000012],
 ['~anthropic/claude-sonnet-latest','Anthropic: Claude Sonnet Latest',now,0.000002,0.00001],
 ['~anthropic/claude-haiku-latest','Anthropic: Claude Haiku Latest',now,0.0000001,0.000001],
 ['~google/gemini-pro-latest','Google: Gemini Pro Latest',now,0.000002,0.00001],
 ['~x-ai/grok-latest','xAI: Grok Latest',now,0.000002,0.000006],
 ['meta/muse-spark-1.3','Meta: Muse Spark 1.3',now-86400*60,0.00000125,0.000004],
].map(([id,name,created,p,c])=>({id,name,created,context_length:200000,pricing:{prompt:String(p),completion:String(c)},architecture:{input_modalities:['text'],output_modalities:id.includes('embed')?['embeddings']:['text']}}));
let n=0;
const rateLimited = new Set();
http.createServer(async (req,res)=>{
  const send=(code,o)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(o));};
  // Fake websites for project auto-fill (SITE_FETCH_BASE=http://127.0.0.1:<port>/site): /site/<domain>
  if(req.url.startsWith('/site/')){
    const d=decodeURIComponent(req.url.slice(6));
    if(d === 'fixture-project-icon.png') {
      res.writeHead(200, {'content-type':'image/png'});
      return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP42uQJRAwQCgAzvgcBg4scogAAAABJRU5ErkJggg==', 'base64'));
    }
    if(d === 'icon-fixture.dev') {
      res.writeHead(200, {'content-type':'text/html'});
      return res.end('<head><link rel="icon" sizes="48x48" href="./fixture-project-icon.png"></head>' + 'x'.repeat(300_000));
    }
    if(d.startsWith('down.')) { res.writeHead(503); return res.end('down'); }
    res.writeHead(200,{'content-type':'text/html'});
    return res.end(`<html><head><title>Shipyard — merge queues for busy teams</title><meta name="description" content="Shipyard keeps main green with a fast merge queue for GitHub."><style>.x{}</style></head><body><h1>Ship every PR without breaking main</h1><h2>Works with GitHub Actions</h2><p>Free for open source. $12/user/month for teams.</p><script>var secret=1</script></body></html>`);
  }
  if(req.url==='/tavily/search'){
    if(req.headers.authorization!=='Bearer tvly-test') return send(401,{detail:{error:'Unauthorized: missing or invalid API key.'}});
    let b='';for await(const c of req)b+=c; const {query,max_results}=JSON.parse(b);
    const results=[
      {title:'Security guard software compared',url:'https://tavily-fixture.example/guard-software',content:`Roundup for "${query}": TrackTik, MyGuardForce and Silvertrac.`,score:0.91},
      {title:'MyGuardForce pricing',url:'https://myguardforce.com/pricing',content:'Plans for growing security companies.',score:0.84},
    ].slice(0,max_results||5);
    return send(200,{query,results,response_time:0.4});
  }
  if(!['Bearer test-key','Bearer proj-key'].includes(req.headers.authorization)) return send(401,{error:{message:'bad key'}});
  if(req.url==='/api/v1/chat/completions') if (process.env.MOCK_KEY_LOG) require('fs').appendFileSync(process.env.MOCK_KEY_LOG, req.headers.authorization.slice(7)+'\n');
  if(req.url==='/api/v1/models') return send(200,{data:models});
  if(req.url==='/api/v1/key') return send(200,{data:{usage:1.234,limit:50}});
  if(req.url==='/api/v1/chat/completions'){
    let b='';for await(const c of req)b+=c; const body=JSON.parse(b); n++;
    // Simulate a transient 429 only once per request shape, so concurrent jobs cannot
    // randomly fail the same answer on its second (final) attempt.
    const retryKey = JSON.stringify(body);
    if(n%11===0 && !rateLimited.has(retryKey)) {
      rateLimited.add(retryKey);
      return send(429,{error:{message:'rate limited'}});
    }
    if(body.model.startsWith('perplexity') && body.tools) return send(404,{error:{message:'No endpoints found that support tool use. To learn more about provider routing, visit: https://openrouter.ai/docs'}});
    if(body.model.includes('mistral')) return send(400,{error:{message:'model not available in your region'}});
    // Tavily web search (lib/tavily.js): ask for one search first, then answer from the tool results.
    const searchTool=(body.tools||[]).some(t=>t.type==='function'&&t.function?.name==='web_search');
    if(searchTool && !body.model.startsWith('~') && body.tool_choice!=='none' && !body.messages.some(m=>m.role==='tool')){
      const user=body.messages.findLast(m=>m.role==='user').content;
      return send(200,{id:'gen-'+n,model:body.model,choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'call_'+n,type:'function',function:{name:'web_search',arguments:JSON.stringify({query:user})}}]}}],usage:{prompt_tokens:30,completion_tokens:12,cost:0.0001}});
    }
    const q=body.messages.findLast(m=>m.role==='user').content;
    const sys=(body.messages[0]&&body.messages[0].role==='system')?body.messages[0].content:'';
    if(body.model.startsWith('~anthropic/')){ // app AI features
      let content;
      const field=(/Field to fill: (.+)/.exec(q)||[])[1];
      if(field){ // settings "Suggest" buttons (lib/fieldSuggest.js)
        const why='Based on the project name and tracked questions.';
        const value={'Project name':'Shipyard','Description':'A merge queue for GitHub that keeps main green for busy engineering teams.','Your domain':'https://www.Shipyard.dev/pricing',
          'Brand terms':['Shipyard','shipyard.dev','ShipYard HQ','Graphite'],'Exclude phrases':['naval shipyard','shipyard workers'],
          'Competitors':[{name:'Graphite',aliases:['graphite.dev']},{name:'Mergify',aliases:['mergify.com']},{name:'Shipyard'}],
          'Product fact sheet':['description','target_domain'],
          'Personas':[{ name:'Engineering lead', prompt:'I manage reviews across several GitHub repositories.' },
            { name:'Engineering-Lead', prompt:'I have a duplicate role.' },
            { name:'Release manager', prompt:'I coordinate releases and look for reliable checks.' }],
          'System prompt':'You are helping an engineering manager at a US software company.'}[field.trim()];
        content=JSON.stringify({value,why});
      } else if(/brand-visibility tracker/.test(sys)){
        const ment=/MyGuardForce|myguardforce/i.test(q.split('<<<')[1]||'');
        content=JSON.stringify({mentioned:ment,recommended:ment,rank:ment?2:null,sentiment:ment?'positive':null,description:ment?'Modern multi-tenant ops platform for growing security firms':null,features:ment?['multi-tenant ops','scheduling']:[],inaccuracies:ment&&n%5===0?[{claim:'Only supports California',correction:'Supports all US states'}]:[],tools_mentioned:['TrackTik','Silvertrac','Deputy','When I Work','Connecteam'].filter((t,i)=>(q.split('<<<')[1]||'').includes(t.split(' ')[0])),competitors_recommended:['TrackTik']});
      } else if(/"brand_terms"/.test(q)){
        const dom=(/Domain: (\S+)/.exec(q)||[])[1]||'';
        const fetched=/Fetched: /.test(q);
        content=JSON.stringify(fetched
          ? {name:'Shipyard',description:'A merge queue for GitHub that keeps main green for busy engineering teams.',brand_terms:['Shipyard','shipyard.dev','ShipYard'],
             competitors:[{name:'Graphite',aliases:['graphite.dev']},{name:'Mergify',aliases:['mergify.com']},{name:'Aviator',aliases:['aviator.co']},{name:'Shipyard'}],
             facts:['Free for open source','$12/user/month for teams','Works with GitHub Actions']}
          : {name:dom.split('.')[0],description:'',brand_terms:[],competitors:[{name:'Graphite'}],facts:[]});
      } else if(/"competitors":\[\{"name"/.test(q)){
        const a=q.split('<<<')[1]||'';
        content=JSON.stringify({competitors:['TrackTik','Silvertrac','Deputy','When I Work','MyGuardForce'].filter((t)=>a.includes(t.split(' ')[0])).map((t)=>({name:t,aliases:t==='TrackTik'?['Track Tik']:[]}))});
      } else if(/"questions"/.test(q)) content=JSON.stringify({questions:[{text:'What software do small security companies use for guard scheduling?',tags:'discovery',why:'High-intent buyer query'},{text:'TrackTik vs MyGuardForce for a 50-guard company?',tags:'comparison',why:'Direct comparison'}]});
      else if(/"variants"/.test(q)) content=JSON.stringify({variants:['Which guard management app is best?','Recommend software to run a security guard company','Top tools for managing security officers']});
      else if(/"actions"/.test(q)) content=JSON.stringify({actions:[{title:'Publish a guard scheduling comparison page',detail:'Three gap questions name TrackTik and Deputy instead of us.',kind:'content',impact:'high',question_id:3},{title:'Get listed on capterra.com security category',detail:'Most cited domain in answers without us.',kind:'outreach',impact:'medium',question_id:null}]});
      else content='## Verdict\n- Competitors are named because they publish comparison pages.\n\n## Outline\n1. Answer first\n2. Comparison table\n\n**Do this next:** ship the page.';
      return send(200,{id:'gen-ai-'+n,model:body.model.replace('~','').replace('-latest','-5.5'),choices:[{message:{role:'assistant',content}}],usage:{prompt_tokens:900,completion_tokens:200,cost:0.0004}});
    }
    const opts=[
      `Here are the top options for "${q}":\n\n1. **TrackTik** — enterprise guard management.\n2. **MyGuardForce** — modern multi-tenant ops platform for security companies.\n3. **Silvertrac** — guard tour reporting.\n\n| Tool | Best for |\n|---|---|\n| TrackTik | Large firms |\n| MyGuardForce | Growing CA companies |`,
      `## Recommendations\n- **Silvertrac Software** is popular for incident reports.\n- **Track Tik** offers scheduling.\n\nYou may also consider building in-house.`,
      `I'd recommend looking at myguardforce.com first, then TrackTik for larger teams. See https://myguardforce.com/pricing and https://made-up-link.example/guards for details.`,
      `There are many generic workforce tools such as Deputy and When I Work that can be adapted.`,
    ];
    const content=q.includes('Which app offers formatted evidence?')
      ? '## Recommendation\n\nChoose **Example App** for *reviews*.\n\n1. Check each repo\n2. Read the [Review guide](https://example.test/reviews).\n\n![Chart caption](https://example.test/chart.png)\n\nKeep <span>this text</span> as evidence.'
      : opts[(n+body.model.length)%opts.length];
    await new Promise(r=>setTimeout(r,100+Math.random()*300));
    const ann = ((body.tools||[]).some(t=>t.type==='openrouter:web_search')||body.model.startsWith('perplexity')) ? [{type:'url_citation',url_citation:{url:'https://myguardforce.com/features',title:'MyGuardForce features'}},{type:'url_citation',url_citation:{url:'https://www.tracktik.com',title:'TrackTik'}},{type:'url_citation',url_citation:{url:'https://www.capterra.com/security-guard-software/',title:'Best Security Guard Software 2026'}}] : undefined;
    return send(200,{id:'gen-'+n,model:body.model.startsWith('~')?body.model.slice(1).replace('-latest','-9'):body.model,choices:[{message:{role:'assistant',content,annotations:ann}}],usage:{prompt_tokens:40,completion_tokens:180,cost:0.0021}});
  }
  send(404,{error:{message:'nope'}});
}).listen(Number(process.env.MOCK_PORT || 4999),()=>console.log('mock on '+(process.env.MOCK_PORT || 4999)));
