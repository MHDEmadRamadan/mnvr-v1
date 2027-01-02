// The PR 4 review's gap probe with the Phase 1 fields added. LOCAL ONLY. Needs SUPABASE_URL ANON_KEY SERVICE_ROLE_KEY.
const U=process.env.SUPABASE_URL,A=process.env.ANON_KEY,S=process.env.SERVICE_ROLE_KEY,PW="Test-Password-1!";
if(!["127.0.0.1","localhost"].includes(new URL(U).hostname)){console.error("Refusing a non-local host");process.exit(2)}
const h=async(m,p,{t,k=A,b,pr}={})=>{const r=await fetch(U+p,{method:m,headers:{apikey:k,"Content-Type":"application/json",...(t?{Authorization:"Bearer "+t}:{}),...(pr?{Prefer:pr}:{})},body:b?JSON.stringify(b):undefined});const x=await r.text();let j;try{j=JSON.parse(x)}catch{j=x}return{s:r.status,j}};
const SV={k:S,t:S},g=(p)=>h("GET","/rest/v1/"+p,SV).then(r=>r.j);
const login=async e=>{const r=await h("POST","/auth/v1/token?grant_type=password",{b:{email:e,password:PW}});return{id:r.j.user.id,t:r.j.access_token}};
const st=Date.now();
const mk=async(n,role)=>{const e=`probe.${n}.${st}@example.invalid`;await h("POST","/auth/v1/admin/users",{...SV,b:{email:e,password:PW,email_confirm:true}});const l=await login(e);await h("PATCH","/rest/v1/profiles?id=eq."+l.id,{...SV,b:{role}});return l};
const t1=await mk("t1","user"),t2=await mk("t2","user"),ad=await mk("ad","admin");
const cr=(w,n,x={})=>h("POST","/rest/v1/rpc/create_maintenance_record",{t:w.t,b:{p:{vehicle_number:`P-V-${st}-${n}`,imei:`P-I-${st}-${n}`,issue_type:"T",software_version:"sw-"+n,power_on_hours:1000,records_missing_readings:true,confirm_new_vehicle:true,...x}}});
const out=(id,txt)=>console.log(id.padEnd(4),txt);
const rec=async(w,n)=>{const r=await cr(w,n);const d=(await g("device?select=vehicle_id&id=eq."+r.j.device_id))[0];return{i:r.j.issues[0].id,d:r.j.device_id,v:d.vehicle_id,n}};
const r1=await rec(t1,"1"),r2=await rec(t2,"2");
const sw=async r=>(await g("device_status?select=software_version&device_id=eq."+r.d)).map(x=>x.software_version).join();
const up=(w,r,x)=>h("POST","/rest/v1/rpc/update_maintenance_record",{t:w.t,b:{p:{issue_id:r.i,device_id:r.d,vehicle_id:r.v,vehicle_number:`P-V-${st}-${r.n}`,imei:`P-I-${st}-${r.n}`,issue_type:"T",records_missing_readings:true,...x}}});
let r;
// X1 public sign-up, with a forged role in metadata
r=await h("POST","/auth/v1/signup",{b:{email:`probe.pub.${st}@example.invalid`,password:PW,data:{role:"admin",full_name:"x"}}});
const pub={id:r.j.user?.id??r.j.id,t:r.j.access_token};const pr=(await g("profiles?select=role,disabled_at&id=eq."+pub.id))[0];
r=await h("GET","/rest/v1/issues?select=id",{t:pub.t});out("X1",`public sign-up account: role=${pr?.role}, reads ${r.j.length} records`);
r=await h("GET","/rest/v1/profiles?select=email,role",{t:pub.t});out("X2",`that account reads ${r.j.length} user profiles incl. email`);
r=await cr(pub,"pub");out("X3",`that account creates a record: ${r.s}`);
// X4 foreign edit
r=await up(t1,r2,{software_version:"hack"});out("X4",`tech1 edits tech2 record directly: ${r.s} ${r.j.message??"ALLOWED"}`);
// X5 create on someone else's IMEI
let b=await sw(r2);r=await cr(t1,"2",{software_version:"overwritten-by-create"});out("X5",`tech1 creates own record on tech2's IMEI: ${r.s}; tech2's reading ${b} -> ${await sw(r2)}`);
// X6 edit own record, IMEI changed to tech2's device
const r3=await rec(t1,"3");b=await sw(r2);const vb=(await g("device?select=vehicle_id&id=eq."+r2.d))[0].vehicle_id;
r=await up(t1,r3,{imei:`P-I-${st}-2`,software_version:"overwritten-by-edit"});const va=(await g("device?select=vehicle_id&id=eq."+r2.d))[0].vehicle_id;
out("X6",`tech1 edits own record, types tech2's IMEI: ${r.s} ${r.j.message??""}; tech2's reading ${b} -> ${await sw(r2)}; tech2's device moved vehicle: ${vb!==va}`);
// X7 edit own record: rename shared vehicle used by another record
const r4=await rec(t1,"4");await cr(t2,"4b",{vehicle_number:`P-V-${st}-4`});
r=await up(t1,r4,{vehicle_number:`P-V-${st}-RENAMED`});out("X7",`tech1 types a new vehicle number on own record: ${r.s}; shared vehicle now ${(await g("vehicles?select=vehicle_number&id=eq."+r4.v))[0].vehicle_number.replace(String(st),"")}`);
// X8 legacy record
await h("PATCH","/rest/v1/issues?id=eq."+r4.i,{...SV,b:{created_by:null}});
r=await up(t1,r4,{vehicle_number:`P-V-${st}-RENAMED`});out("X8",`technician edits a record with no creator: ${r.s} ${r.j.message??"ALLOWED"}`);
r=await up(ad,r4,{vehicle_number:`P-V-${st}-RENAMED`});out("X9",`admin edits it: ${r.s}`);
// X10 self-promotion
r=await h("PATCH","/rest/v1/profiles?id=eq."+t1.id,{t:t1.t,b:{role:"admin"}});out("X10",`technician sets own role=admin: ${r.s}; role is now ${(await g("profiles?select=role&id=eq."+t1.id))[0].role}`);
// X11 last admin / self demotion
r=await h("POST","/rest/v1/rpc/admin_update_user",{t:ad.t,b:{p_user_id:ad.id,p_role:"user"}});out("X11",`admin demotes own account via admin function: ${r.s} ${r.j.code??""}`);
