'use strict';
// Auth-client contracts and explicit gap characterizations only. No Supabase SDK,
// production config, network, email, passwords or real accounts are loaded.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const cloudSource = fs.readFileSync(path.join(root, 'cloud.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
function authFixture(overrides = {}) {
  const calls = [], storage = new Map();
  let listener, clientOptions;
  const sessionStorage = { getItem: key => storage.get(key) ?? null,
    setItem: (key,value) => storage.set(key,value), removeItem: key => storage.delete(key) };
  const auth = {
    onAuthStateChange(fn) { listener = fn; return { data: { subscription: { unsubscribe() {} } } }; },
    getSession: async () => ({ data: { session: null }, error: null }),
    signInWithOtp: async args => { calls.push(['request',plain(args)]); return { data: { user:null,session:null },error:null }; },
    verifyOtp: async args => { calls.push(['verify',plain(args)]); return { data: { user:{id:'synthetic-A'},session:{user:{id:'synthetic-A'}} },error:null }; },
    signInWithOAuth: async args => { calls.push(['google',plain(args)]); return { data:{provider:'google',url:'https://oauth.fixture.invalid'},error:null }; },
    signOut: async () => { calls.push(['signOut']); return { error:null }; },
    ...overrides
  };
  const window = { SUPABASE_URL:'https://auth.fixture.invalid', SUPABASE_ANON_KEY:'synthetic-public-key', sessionStorage,
    supabase:{createClient(url,key,options) {
      assert.equal(url,'https://auth.fixture.invalid'); assert.equal(key,'synthetic-public-key');
      clientOptions=options;
      return {auth,from(){throw Error('Auth contract must not query application/profile tables');}};
    }} };
  vm.runInNewContext(cloudSource,{window,location:{origin:'https://app.fixture.invalid',pathname:'/flush'},
    fetch(){throw Error('Network forbidden in auth tests');},Date,crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'}});
  assert.equal(window.Cloud.init(),true);
  return {cloud:window.Cloud,auth,calls,sessionStorage,options:()=>clientOptions,
    emit:(event,session)=>listener(event,session)};
}
function uiFixture(cloud) {
  const elements=new Map(),intervals=new Map(); let timer=0;
  const $=id=>{
    if(!elements.has(id)) {
      const classes=new Set(['hide']);
      const node={value:'',textContent:'',className:'',disabled:false,focus(){},listeners:{},
        classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},
        addEventListener(event,fn){this.listeners[event]=fn;},
        click(){return this.disabled?undefined:this.onclick?.();}};
      elements.set(id,node);
    }
    return elements.get(id);
  };
  const state={Cloud:cloud,user:null,$,statusEl:{textContent:''},pullAndMerge:async()=>{},
    setTimeout(fn){fn();return 0;},setInterval(fn){const id=++timer;intervals.set(id,fn);return id;},
    clearInterval:id=>intervals.delete(id)};
  const start=html.indexOf('/* ========== auth UI ========== */');
  const end=html.indexOf('/* ========== cloud sync ========== */',start);
  assert.ok(start>=0&&end>start);
  vm.createContext(state); vm.runInContext(html.slice(start,end),state);
  $('authEmail').value='alpha@example.test'; $('authCode').value='12345678';
  return {state,$,tick(seconds){for(let n=0;n<seconds;n++)for(const fn of [...intervals.values()])fn();},
    enter:id=>$(id).listeners.keydown({key:'Enter'})};
}

test('inventory: password signup/login/reset/update are absent from the app',()=>{
  assert.doesNotMatch(cloudSource,/auth\.(?:signUp|signInWithPassword|resetPasswordForEmail|updateUser)\s*\(/);
  assert.doesNotMatch(html,/<input\b[^>]*type\s*=\s*["']password["']/i);
  const f=authFixture();
  for(const method of ['signUp','signInWithPassword','resetPasswordForEmail','updateUser']) {
    assert.equal(typeof f.cloud[method],'undefined');
  }
});
test('OTP request passes only email and the application redirect, preserving SDK signup defaults',async()=>{
  const f=authFixture(); await settle();
  await f.cloud.signInEmail('alpha@example.test');
  assert.deepEqual(f.calls,[['request',{email:'alpha@example.test',options:{emailRedirectTo:'https://app.fixture.invalid/flush'}}]]);
  assert.equal(f.cloud.current(),null); // Requesting mail is not authentication.
});
test('OTP verification accepts the configured eight-digit token and waits for the SDK auth event',async()=>{
  const f=authFixture(); await settle();
  const result=await f.cloud.verifyOtp('alpha@example.test','12345678');
  assert.equal(result.error,null);
  assert.deepEqual(f.calls,[['verify',{email:'alpha@example.test',token:'12345678',type:'email'}]]);
  assert.equal(f.cloud.current(),null);
  f.emit('SIGNED_IN',result.data.session);
  assert.equal(f.cloud.current().id,'synthetic-A');
});
for(const code of ['otp_invalid','otp_expired'])test('OTP client preserves mocked '+code+' errors without signing in',async()=>{
  const error={message:'Synthetic code failure',code};
  const f=authFixture({verifyOtp:async()=>({data:{user:null,session:null},error})});await settle();
  assert.equal((await f.cloud.verifyOtp('alpha@example.test','12345678')).error,error);
  assert.equal(f.cloud.current(),null);
});
test('OTP UI advances to code entry only after a successful request',async()=>{
  const f=authFixture();await settle();const u=uiFixture(f.cloud);
  await u.$('authEmailBtn').click();
  assert.equal(u.$('authSentTo').textContent,'alpha@example.test');
  assert.equal(u.$('authStep2').classList.contains('hide'),false);
  assert.equal(u.$('authResendBtn').disabled,true);
  assert.equal(u.$('authEmailBtn').disabled,false);
});
test('OTP UI surfaces request errors and re-enables request submission',async()=>{
  const f=authFixture({signInWithOtp:async()=>({error:{message:'Synthetic mail unavailable'}})});await settle();const u=uiFixture(f.cloud);
  await u.$('authEmailBtn').click();
  assert.equal(u.$('authStep2').classList.contains('hide'),true);
  assert.equal(u.$('authMsg').textContent,'Synthetic mail unavailable');
  assert.equal(u.$('authEmailBtn').disabled,false);
});
test('OTP UI submits eight digits and reports success only on a successful response',async()=>{
  const f=authFixture();await settle();const u=uiFixture(f.cloud);
  await u.$('authVerifyBtn').click();
  assert.equal(f.calls[0][1].token,'12345678');
  assert.equal(u.$('authMsg').textContent,'Signed in!');
  assert.equal(u.$('authVerifyBtn').disabled,false);
});
for(const code of ['otp_invalid','otp_expired'])test('OTP UI displays mocked '+code+' and remains retryable',async()=>{
  const f=authFixture({verifyOtp:async()=>({error:{code,message:'Synthetic '+code}})});await settle();const u=uiFixture(f.cloud);
  await u.$('authVerifyBtn').click();
  assert.equal(u.$('authMsg').className,'err');
  assert.equal(u.$('authMsg').textContent,'Synthetic '+code);
  assert.equal(u.$('authVerifyBtn').disabled,false);
});
test('resend cooldown expires after 60 simulated seconds and another request starts it again',async()=>{
  const f=authFixture();await settle();const u=uiFixture(f.cloud);
  await u.$('authEmailBtn').click(); u.tick(59);
  assert.equal(u.$('authResendBtn').disabled,true);u.tick(1);
  assert.equal(u.$('authResendBtn').disabled,false);
  await u.$('authResendBtn').click();
  assert.equal(f.calls.length,2);
  assert.equal(u.$('authResendBtn').disabled,true);
});
for(const kind of ['request','verify'])test(kind+' button and Enter clicks are blocked while its request is in flight',async()=>{
  const pending=deferred();let count=0;
  const f=authFixture({[kind==='request'?'signInWithOtp':'verifyOtp']:async()=>{count++;return pending.promise;}});
  await settle();const u=uiFixture(f.cloud),button=kind==='request'?'authEmailBtn':'authVerifyBtn',input=kind==='request'?'authEmail':'authCode';
  const first=u.$(button).click();u.$(button).click();u.enter(input);
  assert.equal(count,1);assert.equal(u.$(button).disabled,true);
  pending.resolve({error:null});await first;assert.equal(u.$(button).disabled,false);
});
test('KNOWN GAP: two resend clicks before resolution produce two requests',async()=>{
  const pending=deferred();let count=0;
  const f=authFixture({signInWithOtp:async()=>{count++;return pending.promise;}});await settle();const u=uiFixture(f.cloud);
  const one=u.$('authResendBtn').click(),two=u.$('authResendBtn').click();
  assert.equal(count,2); // Characterization, NOT a successful duplicate-prevention check.
  pending.resolve({error:null});await Promise.all([one,two]);
});
test('KNOWN GAP: the UI forwards a nonnumeric six-character OTP instead of validating the configured shape',async()=>{
  const f=authFixture();await settle();const u=uiFixture(f.cloud);u.$('authCode').value='abcdef';
  await u.$('authVerifyBtn').click();
  assert.equal(f.calls[0][1].token,'abcdef'); // SDK/service validation still required.
});
test('session persistence is requested per tab with refresh and URL callback detection',async()=>{
  const session={user:{id:'synthetic-A',email:'alpha@example.test'}};
  const f=authFixture({getSession:async()=>({data:{session},error:null})});await settle();
  assert.equal(f.options().auth.storage,f.sessionStorage);
  assert.equal(f.options().auth.storageKey,'fc-auth');
  for(const key of ['persistSession','autoRefreshToken','detectSessionInUrl'])assert.equal(f.options().auth[key],true);
  assert.equal(f.cloud.current().id,'synthetic-A');
  const other=authFixture();await settle();assert.notEqual(other.sessionStorage,f.sessionStorage);assert.equal(other.cloud.current(),null);
});
test('SDK-delivered magic-link and OAuth sessions use the existing listener and sign-out clears the adapter identity',async()=>{
  const f=authFixture();await settle();const seen=[];f.cloud.onAuth(user=>seen.push(user?.id??null));
  f.emit('SIGNED_IN',{user:{id:'synthetic-A'}});
  f.emit('TOKEN_REFRESHED',{user:{id:'synthetic-A'}});
  f.emit('SIGNED_OUT',null);
  assert.deepEqual(seen,[null,'synthetic-A','synthetic-A',null]);assert.equal(f.cloud.current(),null);
});
test('Google initiation uses provider google and the same application callback',async()=>{
  const f=authFixture();await settle();await f.cloud.signInGoogle();
  assert.deepEqual(f.calls,[['google',{provider:'google',options:{redirectTo:'https://app.fixture.invalid/flush'}}]]);
});
test('Google thrown failures are displayed by the existing UI catch',async()=>{
  const f=authFixture({signInWithOAuth:async()=>{throw Error('Synthetic OAuth failure');}});await settle();const u=uiFixture(f.cloud);
  await u.$('authGoogleBtn').click();assert.equal(u.$('authMsg').textContent,'Synthetic OAuth failure');assert.equal(u.$('authMsg').className,'err');
});
test('KNOWN GAP: a returned Google error is ignored by the UI handler',async()=>{
  const f=authFixture({signInWithOAuth:async()=>({data:null,error:{message:'Synthetic returned OAuth failure'}})});await settle();const u=uiFixture(f.cloud);
  await u.$('authGoogleBtn').click();assert.equal(u.$('authMsg').textContent,'');
});
test('KNOWN GAP: initial callback/session errors are not surfaced through the adapter',async()=>{
  const f=authFixture({getSession:async()=>({data:{session:null},error:{message:'Synthetic callback failure'}})});await settle();
  assert.equal(f.cloud.current(),null); // No callback-error channel is exposed.
});
test('auth adapter performs no profile fetch/write and exposes no password recovery handler',async()=>{
  const f=authFixture();await settle();
  await f.cloud.signInEmail('alpha@example.test');await f.cloud.verifyOtp('alpha@example.test','12345678');await f.cloud.signInGoogle();
  f.emit('PASSWORD_RECOVERY',{user:{id:'synthetic-A'}});
  assert.equal(f.cloud.current().id,'synthetic-A');
  assert.doesNotMatch(cloudSource,/from\(["']profiles["']\)/);
  assert.doesNotMatch(html,/PASSWORD_RECOVERY|resetPasswordForEmail|exchangeCodeForSession/);
});
test('KNOWN GAP: a returned sign-out error still makes the UI claim Signed out',async()=>{
  const f=authFixture({signOut:async()=>({error:{message:'Synthetic sign-out failure'}})});await settle();
  f.emit('SIGNED_IN',{user:{id:'synthetic-A'}});const u=uiFixture(f.cloud);
  await u.$('acctSignOutBtn').click();
  assert.equal(u.state.statusEl.textContent,'Signed out.');assert.equal(f.cloud.current().id,'synthetic-A');
});

// Illustrative ASCII new-password input rules ONLY. This is not a Supabase Auth
// implementation and is never used to predict login, reset-token or stored-user behavior.
const illustrativeRule=(password,minimum,symbols)=>password.length>=minimum &&
  (minimum===6 || (/[a-z]/.test(password)&&/[A-Z]/.test(password)&&/[0-9]/.test(password)&&(!symbols||/[!@#$%^&*]/.test(password))));
test('illustrative current rule accepts 6-7 characters and rejects shorter new-password examples',()=>{
  for(const password of ['abcdef','abcdefg','abcdefgh','Abcdef12','Abcdef1!'])assert.equal(illustrativeRule(password,6,false),true);
  assert.equal(illustrativeRule('abcde',6,false),false);
});
test('illustrative 8-character candidates distinguish length from required character classes',()=>{
  for(const symbols of [false,true]) {
    for(const password of ['Abcd12','Abcde12','abcdefgh','ABCDEFGH','12345678'])assert.equal(illustrativeRule(password,8,symbols),false);
    assert.equal(illustrativeRule('Abcdef1!',8,symbols),true);
  }
  assert.equal(illustrativeRule('Abcdef12',8,false),true);
  assert.equal(illustrativeRule('Abcdef12',8,true),false);
});
