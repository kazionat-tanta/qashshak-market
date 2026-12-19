/* قشّك — منصة سوق قش الأرز
   Node.js بدون أي مكتبات خارجية. تخزين: ملف JSON على القرص.
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUB = fs.existsSync(path.join(ROOT, 'public', 'index.html')) ? path.join(ROOT, 'public') : ROOT;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

/* ---------- storage ---------- */
function ensureDir(){ if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive:true}); }
function load(){
  ensureDir();
  if(!fs.existsSync(DB_FILE)) return seed();
  try { return JSON.parse(fs.readFileSync(DB_FILE,'utf8')); } catch(e){ return seed(); }
}
function save(db){ ensureDir(); fs.writeFileSync(DB_FILE, JSON.stringify(db,null,1)); }

const DEMO_IDS = { trader:'demo-trader', farmer:'demo-farmer' };

function seed(){
  const now = Date.now();
  const db = {
    users: [
      {id:DEMO_IDS.trader, name:'تاجر تجريبي (بيانات للعرض)', phone:'01000000001', gov:'الغربية', type:'trader', demo:true, created:now},
      {id:DEMO_IDS.farmer, name:'فلاح تجريبي (بيانات للعرض)', phone:'01000000002', gov:'الغربية', type:'farmer', demo:true, created:now}
    ],
    tokens: {},
    listings: [
      {id:'L1', userId:DEMO_IDS.farmer, kind:'sell', gov:'الغربية', village:'بشبيش', qty:40, unit:'ton', price:420, harvest:'2026-09-20', note:'قش جاف ومكبوس، متاح من أول الأسبوع', phone:'01000000002', status:'open', demo:true, created:now-86400000*3},
      {id:'L2', userId:DEMO_IDS.farmer, kind:'sell', gov:'الشرقية', village:'بلبيس', qty:120, unit:'ton', price:380, harvest:'2026-09-25', note:'كمية كبيرة، نقل على المشتري', phone:'01000000002', status:'open', demo:true, created:now-86400000*2},
      {id:'L3', userId:DEMO_IDS.farmer, kind:'sell', gov:'الدقهلية', village:'ميت غمر', qty:25, unit:'ton', price:450, harvest:'2026-09-18', note:'', phone:'01000000002', status:'open', demo:true, created:now-86400000},
      {id:'L4', userId:DEMO_IDS.trader, kind:'buy', gov:'الغربية', village:'طنطا', qty:200, unit:'ton', price:400, harvest:'', note:'محتاج قش جاف للكبس، استلام في المحطة', phone:'01000000001', status:'open', demo:true, created:now-86400000*2},
      {id:'L5', userId:DEMO_IDS.trader, kind:'buy', gov:'كفر الشيخ', village:'كفر الشيخ', qty:500, unit:'ton', price:350, harvest:'', note:'تعاقد موسم كامل مع مصنع أعلاف', phone:'01000000001', status:'open', demo:true, created:now-86400000}
    ]
  };
  save(db);
  return db;
}

let DB = load();

/* ---------- helpers ---------- */
const uid = (p)=> p + '-' + crypto.randomBytes(6).toString('hex');
const json = (res, code, obj)=>{
  const body = JSON.stringify(obj);
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(body);
};
function body(req){
  return new Promise((resolve,reject)=>{
    let d=''; let n=0;
    req.on('data', c=>{ n+=c.length; if(n>1e6){ reject(new Error('too large')); req.destroy(); } d+=c; });
    req.on('end', ()=>{ try{ resolve(d? JSON.parse(d):{}); }catch(e){ reject(new Error('bad json')); } });
  });
}
function auth(req){
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer (.+)$/);
  if(!m) return null;
  const userId = DB.tokens[m[1]];
  if(!userId) return null;
  return DB.users.find(u=>u.id===userId) || null;
}
const PUBLIC_USER = (u)=>({id:u.id, name:u.name, gov:u.gov, type:u.type, demo:!!u.demo});

/* ---------- static ---------- */
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
function serveStatic(req,res){
  let p = decodeURIComponent(req.url.split('?')[0]);
  if(p==='/'||p==='') p='/index.html';
  const file = path.join(PUB, path.normalize(p).replace(/^([.][.][/\\])+/, ''));
  if(!file.startsWith(PUB)){ res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, buf)=>{
    if(err){ res.writeHead(404, {'Content-Type':'text/html; charset=utf-8'}); return res.end('<h1>404</h1>'); }
    res.writeHead(200, {'Content-Type': MIME[path.extname(file)] || 'application/octet-stream'});
    res.end(buf);
  });
}

/* ---------- api ---------- */
async function api(req,res,url){
  const p = url.pathname;

  if(p==='/api/health') return json(res,200,{ok:true, listings:DB.listings.length, users:DB.users.length});

  if(p==='/api/signup' && req.method==='POST'){
    const b = await body(req);
    const name=(b.name||'').trim(), phone=(b.phone||'').replace(/\s|-/g,''), gov=(b.gov||'').trim(), type=b.type;
    if(name.length<2) return json(res,400,{error:'اكتب الاسم'});
    if(!/^01[0-9]{9}$/.test(phone)) return json(res,400,{error:'رقم الموبايل لازم 11 رقم ويبدأ بـ01'});
    if(!['farmer','trader','station'].includes(type)) return json(res,400,{error:'اختار نوع الحساب'});
    if(!gov) return json(res,400,{error:'اختار المحافظة'});
    let user = DB.users.find(u=>u.phone===phone);
    if(user) return json(res,409,{error:'الرقم ده مسجل بالفعل. سجّل دخول بنفس الرقم.'});
    user = {id:uid('u'), name, phone, gov, type, demo:false, created:Date.now()};
    DB.users.push(user);
    const tok = crypto.randomBytes(18).toString('hex');
    DB.tokens[tok]=user.id;
    save(DB);
    return json(res,200,{token:tok, user:PUBLIC_USER(user)});
  }

  if(p==='/api/login' && req.method==='POST'){
    const b = await body(req);
    const phone=(b.phone||'').replace(/\s|-/g,'');
    const user = DB.users.find(u=>u.phone===phone);
    if(!user) return json(res,404,{error:'مفيش حساب بالرقم ده. سجّل حساب جديد.'});
    const tok = crypto.randomBytes(18).toString('hex');
    DB.tokens[tok]=user.id; save(DB);
    return json(res,200,{token:tok, user:PUBLIC_USER(user)});
  }

  if(p==='/api/demo' && req.method==='POST'){
    const b = await body(req).catch(()=>({}));
    const which = b.type==='farmer' ? 'farmer' : 'trader';
    const user = DB.users.find(u=>u.id===DEMO_IDS[which]);
    const tok = crypto.randomBytes(18).toString('hex');
    DB.tokens[tok]=user.id; save(DB);
    return json(res,200,{token:tok, user:PUBLIC_USER(user), demo:true});
  }

  if(p==='/api/me'){
    const u = auth(req);
    if(!u) return json(res,401,{error:'مش مسجل دخول'});
    return json(res,200,{user:PUBLIC_USER(u)});
  }

  if(p==='/api/listings' && req.method==='GET'){
    const q = url.searchParams;
    let rows = DB.listings.filter(l=>l.status==='open');
    if(q.get('kind')) rows = rows.filter(l=>l.kind===q.get('kind'));
    if(q.get('gov')) rows = rows.filter(l=>l.gov===q.get('gov'));
    if(q.get('minPrice')) rows = rows.filter(l=>l.price>=+q.get('minPrice'));
    if(q.get('maxPrice')) rows = rows.filter(l=>l.price<=+q.get('maxPrice'));
    if(q.get('minQty')) rows = rows.filter(l=>l.qty>=+q.get('minQty'));
    const s = (q.get('q')||'').trim();
    if(s) rows = rows.filter(l=> (l.village+' '+l.gov+' '+l.note).includes(s));
    rows = rows.sort((a,b)=>b.created-a.created).slice(0,200);
    return json(res,200,{count:rows.length, listings:rows.map(l=>({...l, owner: PUBLIC_USER(DB.users.find(u=>u.id===l.userId)||{id:'',name:'',gov:'',type:''})}))});
  }

  if(p==='/api/listings' && req.method==='POST'){
    const u = auth(req);
    if(!u) return json(res,401,{error:'سجّل دخول الأول'});
    const b = await body(req);
    const kind = b.kind==='buy' ? 'buy' : 'sell';
    const gov = (b.gov||'').trim(), village=(b.village||'').trim();
    const qty = Number(b.qty), price = Number(b.price);
    if(!gov) return json(res,400,{error:'اختار المحافظة'});
    if(!(qty>0)) return json(res,400,{error:'الكمية لازم أكبر من صفر'});
    if(!(price>0)) return json(res,400,{error:'السعر لازم أكبر من صفر'});
    const l = {id:uid('L'), userId:u.id, kind, gov, village, qty, unit:'ton', price,
      harvest:(b.harvest||'').slice(0,10), note:(b.note||'').slice(0,300),
      phone:(b.phone||u.phone).replace(/\s|-/g,''), status:'open', demo:false, created:Date.now()};
    DB.listings.push(l); save(DB);
    return json(res,200,{listing:l});
  }

  if(p==='/api/my/listings'){
    const u = auth(req);
    if(!u) return json(res,401,{error:'مش مسجل دخول'});
    const rows = DB.listings.filter(l=>l.userId===u.id).sort((a,b)=>b.created-a.created);
    return json(res,200,{count:rows.length, listings:rows});
  }

  const mStatus = p.match(/^\/api\/listings\/([^/]+)\/status$/);
  if(mStatus && req.method==='POST'){
    const u = auth(req);
    if(!u) return json(res,401,{error:'مش مسجل دخول'});
    const l = DB.listings.find(x=>x.id===mStatus[1]);
    if(!l) return json(res,404,{error:'العرض مش موجود'});
    if(l.userId!==u.id) return json(res,403,{error:'ده مش عرضك'});
    const b = await body(req);
    l.status = b.status==='closed' ? 'closed' : 'open';
    save(DB);
    return json(res,200,{listing:l});
  }

  if(p==='/api/stats'){
    const open = DB.listings.filter(l=>l.status==='open');
    const sell = open.filter(l=>l.kind==='sell'), buy = open.filter(l=>l.kind==='buy');
    return json(res,200,{
      sell:{count:sell.length, tons:sell.reduce((s,l)=>s+l.qty,0)},
      buy:{count:buy.length, tons:buy.reduce((s,l)=>s+l.qty,0)},
      users:DB.users.length
    });
  }

  return json(res,404,{error:'not found'});
}

const server = http.createServer(async (req,res)=>{
  const url = new URL(req.url, 'http://x');
  try{
    if(url.pathname.startsWith('/api/')) return await api(req,res,url);
    return serveStatic(req,res);
  }catch(e){
    return json(res,500,{error:e.message||'server error'});
  }
});

server.listen(PORT, ()=> console.log('qashshak listening on ' + PORT));
