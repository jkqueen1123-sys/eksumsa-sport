import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
const secretKey = secretKeysRaw ? JSON.parse(secretKeysRaw)["default"] : (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
const publishableKeysRaw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
const publishableKey = publishableKeysRaw ? JSON.parse(publishableKeysRaw)["default"] : (Deno.env.get("SUPABASE_ANON_KEY") ?? "");

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "application/json",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status, headers:corsHeaders});
const clean = (v: unknown, max=120) => String(v ?? "").trim().replace(/\s+/g," ").slice(0,max);
const normalizeMatric = (v: unknown) => clean(v,40).toUpperCase().replace(/[^A-Z0-9]/g,"");
function generateTemporaryPassword() {
  const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const random=new Uint8Array(20);
  crypto.getRandomValues(random);
  return Array.from(random,function(byte){return alphabet[byte%alphabet.length];}).join("");
}

function normalizeWhatsapp(v: unknown) {
  let digits=clean(v,40).replace(/[^0-9+]/g,"");
  if(digits.startsWith("00"))digits="+"+digits.slice(2);
  if(digits.startsWith("0"))digits="+234"+digits.slice(1);
  else if(digits.startsWith("234"))digits="+"+digits;
  if(!digits.startsWith("+")&&/^\d{10,15}$/.test(digits))digits="+"+digits;
  if(!/^\+[1-9]\d{9,14}$/.test(digits))throw new Error("Enter a valid WhatsApp number.");
  return digits;
}
function allowedOrigin(origin: string) {
  return origin==="https://eksumsa-sport.vercel.app" || origin==="http://localhost:3000"
    || /^https:\/\/eksumsa-sport(?:-[a-z0-9-]+)?-jkqueen1123-9163s-projects\.vercel\.app$/.test(origin);
}
async function requireStaffApprover(req: Request, admin: any, anon: any) {
  const header=req.headers.get("Authorization")??"";
  const token=header.replace(/^Bearer\s+/i,"");
  if(!token||token===header)return {error:json({error:"Sign in with an authorised website committee account."},401)};
  const verified=await anon.auth.getUser(token);
  const user=verified.data?.user;
  if(verified.error||!user?.id||!user?.email)return {error:json({error:"Your session has expired. Sign in again."},401)};
  const row=await admin.from("staff_access_approvers")
    .select("permission,is_active")
    .eq("user_id",user.id)
    .maybeSingle();
  if(row.error)throw row.error;
  if(!row.data||!row.data.is_active)return {error:json({error:"This account is not authorised to approve website committee members."},403)};
  if(row.data.permission==="super_admin"){
    const adminRow=await admin.from("admin_users").select("role,is_active")
      .eq("email",String(user.email).trim().toLowerCase()).maybeSingle();
    if(adminRow.error)throw adminRow.error;
    if(!adminRow.data||adminRow.data.role!=="super_admin"||!adminRow.data.is_active)
      return {error:json({error:"Super administrator access is not active for this account."},403)};
  }else if(row.data.permission==="committee_head"){
    const staffRow=await admin.from("sports_user_roles").select("role,is_active")
      .eq("user_id",user.id).maybeSingle();
    if(staffRow.error)throw staffRow.error;
    if(!staffRow.data||staffRow.data.role!=="staff"||!staffRow.data.is_active)
      return {error:json({error:"Website committee head access is not active for this account."},403)};
  }else{
    return {error:json({error:"This account does not have an approved permission level."},403)};
  }
  return {user,permission:row.data.permission};
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return json({error:"Method not allowed."},405);
  if(!supabaseUrl||!secretKey||!publishableKey)return json({error:"Staff access is temporarily unavailable."},500);
  try{
    const origin=req.headers.get("origin")??"";
    if(origin&&!allowedOrigin(origin))return json({error:"This website is not allowed to submit staff requests."},403);
    const body=await req.json();
    const action=String(body.action??"");
    const admin=createClient(supabaseUrl,secretKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const anon=createClient(supabaseUrl,publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});

    if(action==="submit-request"){
      if(clean(body.website,200))return json({success:true,message:"Your staff access request has been received."},201);
      const fullName=clean(body.full_name,100);
      const matric=clean(body.matric_number,40);
      const normalized=normalizeMatric(matric);
      const email=clean(body.email,254).toLowerCase();
      let whatsapp="";
      try{whatsapp=normalizeWhatsapp(body.whatsapp_number);}catch(_){return json({error:"Enter a valid WhatsApp number."},400);}
      const className=clean(body.class_name,60);
      const unit=clean(body.committee_unit,100);
      const role=clean(body.committee_role,100);
      if(unit!=="Website Committee")return json({error:"This registration is only for appointed EKSUMSA Sports website committee members."},403);
      const reason=clean(body.reason,600);
      if(fullName.length<2||normalized.length<3||className.length<2||unit.length<2||role.length<2||!/^\S+@\S+\.\S+$/.test(email)){
        return json({error:"Complete all required fields with valid details."},400);
      }
      const ip=req.headers.get("cf-connecting-ip")||req.headers.get("x-real-ip")||(req.headers.get("x-forwarded-for")??"").split(",")[0].trim()||"unknown";
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(ip+"|staff-access|"+supabaseUrl));
      const ipHash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
      const rate=await admin.rpc("consume_staff_access_registration_limit",{p_ip_hash:ipHash});
      if(rate.error)throw rate.error;
      if(rate.data!==true)return json({error:"Too many attempts from this connection. Please try again in a few minutes."},429);
      const inserted=await admin.from("staff_access_requests").insert({
        full_name:fullName,matric_number:matric,email,whatsapp_number:whatsapp,
        class_name:className,committee_unit:unit,committee_role:role,reason:reason||null,status:"pending"
      }).select("id").single();
      if(inserted.error){
        if(/duplicate key|staff_access_requests_matric_unique/i.test(inserted.error.message)||/staff_access_requests_email_unique/i.test(inserted.error.message)){
          return json({error:"A staff access request already exists for this matric number or email address. Contact the Sports Directorate if you need to correct it."},409);
        }
        throw inserted.error;
      }
      return json({success:true,message:"Your request has been received. The Website Committee Head or Super Administrator will review it and provide login details directly if approved."},201);
    }

    const auth=await requireStaffApprover(req,admin,anon);
    if(auth.error)return auth.error;

    if(action==="my-access"){
      return json({permission:auth.permission,email:auth.user.email});
    }

    if((action==="team-list"||action==="team-toggle")&&auth.permission!=="super_admin"){
      return json({error:"Only the super administrator can manage or suspend website staff accounts."},403);
    }

    if(action==="admin-list"){
      const result=await admin.from("staff_access_requests")
        .select("id,full_name,matric_number,email,whatsapp_number,class_name,committee_unit,committee_role,reason,status,created_at,review_note,linked_user_id")
        .order("created_at",{ascending:false}).limit(300);
      if(result.error)throw result.error;
      return json({requests:result.data??[]});
    }

    if(action==="team-list"){
      const staffResult=await admin.from("sports_user_roles")
        .select("user_id,email,role,is_active,created_at,updated_at")
        .eq("role","staff")
        .order("created_at",{ascending:false})
        .limit(300);
      if(staffResult.error)throw staffResult.error;
      const ids=(staffResult.data??[]).map((row:any)=>row.user_id);
      let requestRows:any[]=[];
      if(ids.length){
        const linked=await admin.from("staff_access_requests")
          .select("linked_user_id,full_name,matric_number,class_name,committee_role,status,created_at")
          .in("linked_user_id",ids);
        if(linked.error)throw linked.error;
        requestRows=linked.data??[];
      }
      const staff=(staffResult.data??[]).map((row:any)=>{
        const request=requestRows.find((item:any)=>item.linked_user_id===row.user_id);
        return {...row,full_name:request?.full_name??null,matric_number:request?.matric_number??null,
          class_name:request?.class_name??null,committee_role:request?.committee_role??"Existing website staff",
          request_status:request?.status??null};
      });
      return json({staff});
    }

    if(action==="reset-temp-password"){
      if(auth.permission!=="super_admin"){
        return json({error:"Only the super administrator can issue or reset staff temporary passwords."},403);
      }
      const userId=clean(body.user_id,50);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)){
        return json({error:"Choose a valid website staff account."},400);
      }
      const role=await admin.from("sports_user_roles")
        .select("user_id,email,role,is_active").eq("user_id",userId).maybeSingle();
      if(role.error)throw role.error;
      if(!role.data||role.data.role!=="staff"||!role.data.is_active){
        return json({error:"Only active website committee staff accounts can receive a temporary password."},404);
      }
      const userResult=await admin.auth.admin.getUserById(userId);
      if(userResult.error||!userResult.data.user){
        return json({error:"The staff account could not be found."},404);
      }
      const target=userResult.data.user;
      const temporaryPassword=generateTemporaryPassword();
      const metadata={
        ...(target.user_metadata??{}),
        must_change_password:true,
        staff_portal:true
      };
      const updated=await admin.auth.admin.updateUserById(userId,{
        password:temporaryPassword,
        email_confirm:true,
        user_metadata:metadata
      });
      if(updated.error)throw updated.error;
      return json({
        success:true,
        account_email:role.data.email,
        temporary_password:temporaryPassword,
        requires_password_change:true,
        email_sent:false,
        message:"A new temporary password has been created. No email was sent. Share it securely with the staff member."
      });
    }

    if(action==="team-toggle"){
      const userId=clean(body.user_id,50);
      const enabled=body.is_active;
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
        ||typeof enabled!=="boolean"){
        return json({error:"Choose a valid staff account and access status."},400);
      }
      const existing=await admin.from("sports_user_roles")
        .select("user_id,email,role,is_active")
        .eq("user_id",userId).maybeSingle();
      if(existing.error)throw existing.error;
      if(!existing.data||existing.data.role!=="staff"){
        return json({error:"Only website committee staff accounts can be changed here."},404);
      }
      const updated=await admin.from("sports_user_roles")
        .update({is_active:enabled,updated_at:new Date().toISOString()})
        .eq("user_id",userId).eq("role","staff")
        .select("user_id,email,role,is_active").single();
      if(updated.error)throw updated.error;
      return json({success:true,staff:updated.data,
        message:enabled?"Website committee access reactivated.":"Website committee access suspended."});
    }

    if(action==="review"){
      const requestId=clean(body.request_id,50);
      const decision=clean(body.decision,20);
      const note=clean(body.review_note,500);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||!["approve","reject"].includes(decision)){
        return json({error:"Choose a valid staff request and decision."},400);
      }
      const found=await admin.from("staff_access_requests").select("*").eq("id",requestId).eq("status","pending").maybeSingle();
      if(found.error)throw found.error;
      if(!found.data)return json({error:"This request is no longer pending."},404);
      const request=found.data;
      const now=new Date().toISOString();
      if(decision==="reject"){
        const rejected=await admin.from("staff_access_requests").update({status:"rejected",reviewed_by:auth.user.id,reviewed_at:now,review_note:note||null,updated_at:now}).eq("id",requestId);
        if(rejected.error)throw rejected.error;
        return json({success:true,message:"Staff access request rejected."});
      }

      const email=String(request.email).trim().toLowerCase();
      const existingAdmin=await admin.from("admin_users").select("email").ilike("email",email).maybeSingle();
      if(existingAdmin.error)throw existingAdmin.error;
      if(existingAdmin.data)return json({error:"This email already belongs to a Sports administrator. Use a different email address for website committee access."},409);

      const users=await admin.auth.admin.listUsers({page:1,perPage:1000});
      if(users.error)throw users.error;
      let authUser=(users.data?.users??[]).find((u:any)=>String(u.email??"").trim().toLowerCase()===email);
      let roleRow:any=null;
      if(authUser){
        const roleResult=await admin.from("sports_user_roles")
          .select("role,is_active").eq("user_id",authUser.id).maybeSingle();
        if(roleResult.error)throw roleResult.error;
        roleRow=roleResult.data;
        if(roleRow&&roleRow.role!=="staff"){
          return json({error:"This email is already attached to another EKSUMSA account type. Use a separate email address for website committee access."},409);
        }
      }

      // Direct account setup: create/repair the Auth account without sending an invitation or confirmation email.
      const temporaryPassword=generateTemporaryPassword();
      const accountMetadata={
        ...(authUser?.user_metadata??{}),
        must_change_password:true,
        staff_portal:true,
        staff_access_request_id:requestId
      };
      if(authUser){
        const repaired=await admin.auth.admin.updateUserById(authUser.id,{
          password:temporaryPassword,
          email_confirm:true,
          user_metadata:accountMetadata
        });
        if(repaired.error)throw repaired.error;
        authUser=repaired.data.user??authUser;
      }else{
        const created=await admin.auth.admin.createUser({
          email,
          password:temporaryPassword,
          email_confirm:true,
          user_metadata:accountMetadata
        });
        if(created.error||!created.data.user){
          throw new Error(created.error?.message??"Could not create the staff account.");
        }
        authUser=created.data.user;
      }

      if(roleRow){
        const activated=await admin.from("sports_user_roles")
          .update({is_active:true,updated_at:now})
          .eq("user_id",authUser.id).eq("role","staff");
        if(activated.error)throw activated.error;
      }else{
        const createdRole=await admin.from("sports_user_roles").insert({
          user_id:authUser.id,email,role:"staff",is_active:true,player_id:null
        });
        if(createdRole.error)throw createdRole.error;
      }

      const approved=await admin.from("staff_access_requests").update({
        status:"approved",linked_user_id:authUser.id,reviewed_by:auth.user.id,reviewed_at:now,
        review_note:note||null,updated_at:now
      }).eq("id",requestId);
      if(approved.error)throw approved.error;
      return json({
        success:true,
        account_email:email,
        temporary_password:temporaryPassword,
        requires_password_change:true,
        email_sent:false,
        message:"Staff request approved. No email was sent. Give the applicant this temporary password; they will be required to change it at first login."
      });

    }
    return json({error:"Unsupported staff access action."},400);
  }catch(error){
    console.error("staff-access failed:",error);
    return json({error:"We could not complete that request. Please try again or contact the Sports super administrator."},500);
  }
});
