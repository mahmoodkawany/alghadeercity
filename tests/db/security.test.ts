import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {pool,close,P,uuid} from './helpers.ts';
after(close);
async function as<T>(uid:string,query:string,args:unknown[]=[],session?:string):Promise<T>{
 const c=await pool.connect();try{await c.query('begin');await c.query('set local role authenticated');await c.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:uid,role:'authenticated',aal:'aal2',iat:Math.floor(Date.now()/1000),session_id:session})]);const r=await c.query(query,args);await c.query('commit');return r.rows[0]?.v as T}catch(e){await c.query('rollback');throw e}finally{c.release()}
}
test('Gate security: permission, opaque pass, concurrent check-in, walk-in approval, revocation',async()=>{
 const gm=(await pool.query("select user_id from public.user_roles where project_id=$1 and role_key='general_manager' limit 1",[P])).rows[0].user_id;
 const resident='00000000-0000-4000-a000-000000000001';
 const unit=(await pool.query("select p.id,p.number from public.properties p join public.contracts c on c.property_id=p.id where c.customer_id=$1 and c.status in ('active','completed') limit 1",[resident])).rows[0];
 const gate=await as<string>(gm,"select public.security_save_gate($1,null,'بوابة اختبار','TEST-SEC','main',true) v",[P]);
 const guard=uuid(),sid=uuid();await pool.query("insert into auth.users(id,phone,raw_app_meta_data,raw_user_meta_data) values($1,$2,'{\"security_guard\":true}','{\"full_name\":\"حارس اختبار\"}')",[guard,'+964799'+String(Date.now()).slice(-7)]);
 await pool.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,guard]);
 const shift=(await pool.query("select ((now() at time zone 'Asia/Baghdad')-interval '1 hour')::time a,((now() at time zone 'Asia/Baghdad')+interval '1 hour')::time b")).rows[0];
 await as(gm,"select public.security_save_guard($1,$2,'حارس اختبار','SEC-TEST',$3,$4,$5,'custom',true)",[P,guard,gate,shift.a,shift.b]);
 await as(guard,'select public.security_shift(true)',[],sid);
 await assert.rejects(as(resident,'select public.security_guard_context() v'));
 const pass=await as<string>(resident,"select public.security_request_pass($1,'زائر اختبار',1,null,now()-interval '1 minute',now()+interval '1 hour',null,$2,'family',1,null) v",[unit.id,gate]);
 const row=(await pool.query('select code,status from public.visitor_passes where id=$1',[pass])).rows[0];assert.match(row.code,/^[0-9A-F]{64}$/);
 if(row.status==='pending')await as(gm,'select public.decide_visitor_pass($1,true)',[pass]);
 const scan=(dir:string,confirm:boolean)=>as<{allowed:boolean;reason?:string}>(guard,'select public.security_scan($1,$2,$3) v',[row.code,dir,confirm],sid);
 assert.equal((await scan('in',false)).allowed,true);
 const entries=await Promise.all([scan('in',true),scan('in',true)]);assert.equal(entries.filter(e=>e.allowed).length,1);
 assert.equal((await scan('out',true)).allowed,true);assert.equal((await scan('in',true)).allowed,false);
 const walk=await as<string>(guard,"select public.security_walkin($1,'زائر انتظار',1,null,'زيارة') v",[unit.number],sid);
 const check=()=>as<{allowed:boolean;reason?:string}>(guard,"select public.security_scan('','in',true,$1) v",[walk],sid);
 assert.equal((await check()).reason,'PENDING');
 const host=(await pool.query('select requester_id from public.visitor_passes where id=$1',[walk])).rows[0].requester_id;
 await as(host,'select public.security_resident_decide($1,true)',[walk]);assert.equal((await check()).allowed,true);
 await as(gm,'select public.security_revoke_guard($1,$2)',[P,guard]);await assert.rejects(as(guard,'select public.security_guard_context() v',[],sid));
 await pool.query('update public.compound_gates set is_active=false where id=$1',[gate]);
});
