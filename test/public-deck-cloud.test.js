'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');
function fixture({rpcData=null,rpcError=null,randomBytes=[0,1,2,3,4,5,6,7,8,9]}={}) {
  let authCallback,updatePayload=null;
  const calls=[];
  const window={SUPABASE_URL:'synthetic',SUPABASE_ANON_KEY:'synthetic',sessionStorage:{}};
  const crypto={
    getRandomValues(bytes){calls.push(['getRandomValues',bytes.length]);bytes.set(randomBytes);return bytes;},
    randomUUID(){return '11111111-1111-4111-8111-111111111111';}
  };
  window.supabase={createClient:()=>({
    auth:{
      onAuthStateChange:fn=>{authCallback=fn;},
      getSession:()=>new Promise(()=>{})
    },
    rpc:async(name,args)=>{calls.push(['rpc',name,args]);return {data:rpcData,error:rpcError};},
    from(table){
      calls.push(['from',table]);
      const query={
        update(payload){updatePayload=payload;calls.push(['update',payload]);return this;},
        eq(key,value){calls.push(['eq',key,value]);return this;},
        select(){calls.push(['select']);return this;},
        single(){return Promise.resolve({data:{
          id:'aaaaaaaa-0000-4000-8000-000000000001',
          user_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          name:'Owned deck',color:null,cards:[],is_public:true,
          public_slug:updatePayload.public_slug,
          created_at:'2026-11-30T12:00:00.000Z',updated_at:'2026-11-30T12:00:00.000Z'
        },error:null});}
      };
      return query;
    }
  })};
  vm.runInNewContext(source,{window,Date,globalThis:{crypto},Uint8Array});
  window.Cloud.init();
  if(authCallback)authCallback('SIGNED_IN',{user:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}});
  return {Cloud:window.Cloud,calls,get updatePayload(){return updatePayload;}};
}
test('public share lookup calls exact-slug RPC and maps only approved fields',async()=>{
  const payload={name:'Shared deck',cards:[{front:'Q',back:'A'}],created_at:'2026-11-30T12:00:00.000Z'};
  const f=fixture({rpcData:payload});
  const deck=await f.Cloud.getPublicDeck('only-test');
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.find(c=>c[0]==='rpc'))),
    ['rpc','get_public_deck',{p_slug:'only-test'}]);
  assert.equal(deck.name,'Shared deck');
  assert.deepEqual(JSON.parse(JSON.stringify(deck.cards)),[{front:'Q',back:'A'}]);
  assert.equal(deck.created,Date.parse(payload.created_at));
  assert.equal(deck.slug,'only-test');
});
test('public share lookup returns null for unknown or unpublished slug',async()=>{
  const f=fixture({rpcData:null});
  assert.equal(await f.Cloud.getPublicDeck('missing999'),null);
});
test('public share lookup rejects invalid slug before issuing RPC',async()=>{
  const f=fixture();
  await assert.rejects(f.Cloud.getPublicDeck(''),/Invalid public deck link/);
  assert.equal(f.calls.some(c=>c[0]==='rpc'),false);
});
test('public share lookup surfaces RPC errors',async()=>{
  const f=fixture({rpcError:new Error('RPC unavailable')});
  await assert.rejects(f.Cloud.getPublicDeck('only-test'),/RPC unavailable/);
});
test('publishing uses cryptographic randomness and preserves the ten-character slug alphabet',async()=>{
  const bytes=[0,1,2,3,4,5,6,7,8,9];
  const f=fixture({randomBytes:bytes});
  const deck=await f.Cloud.publishDeck('aaaaaaaa-0000-4000-8000-000000000001');
  const alphabet='abcdefghijkmnpqrstuvwxyz23456789';
  const expected=bytes.map(value=>alphabet[value&31]).join('');
  assert.equal(f.updatePayload.public_slug,expected);
  assert.equal(f.updatePayload.public_slug.length,10);
  assert.equal(deck.slug,expected);
  assert.ok(f.calls.some(c=>c[0]==='getRandomValues'&&c[1]===10));
});
