(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.supabase&&cfg.url&&cfg.publishableKey
    ?window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
    :null;
  var $=function(id){return document.getElementById(id);};
  var session=null,requests=[],filter='pending',busy=false;
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function message(text,type,target){
    var el=$(target||'headLoginStatus');el.textContent=text;el.className='committee-status show '+(type||'');
  }
  function dateText(value){
    var d=new Date(value);
    return Number.isFinite(d.getTime())?d.toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
  }
  function phoneText(value){
    var digits=String(value||'').replace(/[^0-9]/g,'');
    return digits?'<a href="https://wa.me/'+esc(digits)+'" target="_blank" rel="noopener">'+esc(value)+'</a>':'—';
  }
  async function api(action,payload){
    if(!session)throw new Error('Sign in to your website committee account.');
    var response=await fetch(cfg.url.replace(/\/$/,'')+'/functions/v1/staff-access',{
      method:'POST',
      headers:{'Content-Type':'application/json','apikey':cfg.publishableKey,'Authorization':'Bearer '+session.access_token,'Accept':'application/json'},
      body:JSON.stringify(Object.assign({action:action},payload||{}))
    });
    var data=await response.json().catch(function(){return {};});
    if(!response.ok)throw Object.assign(new Error(data.error||'Could not complete the request.'),{status:response.status});
    return data;
  }
  async function verifyHead(){
    var result=await api('my-access');
    if(result.permission!=='committee_head'){
      throw Object.assign(new Error('This page is reserved for the appointed Website Committee Head. Use the Super Administrator Console for full administration.'),{status:403});
    }
    return result;
  }
  function render(){
    var pending=requests.filter(function(r){return r.status==='pending';}).length;
    $('headPendingCount').textContent=String(pending);
    $('headTotalCount').textContent=String(requests.length);
    var rows=requests.filter(function(r){return filter==='all'||r.status==='pending';});
    $('headApplications').innerHTML=rows.length?rows.map(function(r){
      var actions=r.status==='pending'
        ?'<div class="committee-application-actions"><button type="button" data-head-decision="approve" data-head-id="'+esc(r.id)+'">Approve &amp; create account</button><button type="button" class="reject" data-head-decision="reject" data-head-id="'+esc(r.id)+'">Reject request</button></div>'
        :'<div class="committee-application-reason">Reviewed '+esc(r.reviewed_at?dateText(r.reviewed_at):'')+(r.review_note?'<br>Note: '+esc(r.review_note):'')+'</div>';
      return '<article class="committee-application"><div class="committee-applicant-head"><div><h4>'+esc(r.full_name)+'</h4><small>'+esc(r.matric_number)+' · '+esc(r.class_name)+' · Submitted '+esc(dateText(r.created_at))+'</small></div><span class="committee-state '+esc(r.status)+'">'+esc(r.status)+'</span></div>'
        +'<div class="committee-application-details"><div class="committee-detail"><b>Email</b><a href="mailto:'+esc(r.email)+'">'+esc(r.email)+'</a></div><div class="committee-detail"><b>WhatsApp</b>'+phoneText(r.whatsapp_number)+'</div><div class="committee-detail"><b>Website role</b>'+esc(r.committee_role)+'</div><div class="committee-detail"><b>Committee</b>'+esc(r.committee_unit)+'</div></div>'
        +(r.reason?'<div class="committee-application-reason">'+esc(r.reason)+'</div>':'')+actions+'</article>';
    }).join(''):'<div class="committee-empty"><b>'+(filter==='pending'?'No pending applications':'No applications found')+'</b>'+(filter==='pending'?'All website committee applications have been reviewed.':'New requests will appear here when members register.')+'</div>';
    document.querySelectorAll('[data-head-filter]').forEach(function(button){button.classList.toggle('active',button.dataset.headFilter===filter);});
  }
  function showTemporaryPassword(result){
    $('headTempPasswordEmail').value=result.account_email||'';
    $('headTempPasswordValue').value=result.temporary_password||'';
    var modal=$('headTempPassword');
    if(typeof modal.showModal==='function')modal.showModal();else modal.setAttribute('open','');
  }
  function closeTemporaryPassword(){
    var modal=$('headTempPassword');
    if(typeof modal.close==='function')modal.close();else modal.removeAttribute('open');
    $('headTempPasswordValue').value='';
  }
  $('headTempPasswordClose').addEventListener('click',closeTemporaryPassword);
  $('headTempPasswordCopy').addEventListener('click',async function(){
    var value=$('headTempPasswordValue').value;
    try{
      await navigator.clipboard.writeText(value);
      this.textContent='Copied';
      setTimeout(()=>{this.textContent='Copy';},1500);
    }catch(error){
      $('headTempPasswordValue').focus();$('headTempPasswordValue').select();
      message('Select and copy the temporary password manually.','','headNotice');
    }
  });
  $('headTempPassword').addEventListener('click',function(event){if(event.target===this)closeTemporaryPassword();});
  async function loadApplications(){
    if(!session||busy)return;
    busy=true;$('headRefresh').disabled=true;$('headRefresh').textContent='Refreshing…';
    try{
      await verifyHead();
      var result=await api('admin-list');
      requests=result.requests||[];
      render();
      $('headSignedInAs').textContent='Signed in as '+(session.user.email||'Website Committee Head');
      $('headLogin').hidden=true;$('headDashboard').hidden=false;
    }catch(error){
      if(error.status===401||error.status===403){
        $('headDashboard').hidden=true;$('headLogin').hidden=false;
        message(error.message||'This account is not authorised to use this page.','error');
      }else message(error.message||'Could not load applications.','error','headNotice');
      throw error;
    }finally{
      busy=false;$('headRefresh').disabled=false;$('headRefresh').textContent='Refresh ↻';
    }
  }
  $('headLoginForm').addEventListener('submit',async function(event){
    event.preventDefault();if(!this.reportValidity())return;
    var button=$('headLoginButton');button.disabled=true;button.textContent='Verifying committee access…';
    try{
      var auth=await db.auth.signInWithPassword({email:$('headEmail').value.trim().toLowerCase(),password:$('headPassword').value});
      if(auth.error)throw auth.error;
      session=auth.data.session;
      if(session.user.user_metadata&&session.user.user_metadata.must_change_password){
        $('headLoginForm').hidden=true;
        $('headPasswordForm').hidden=false;
        message('Before entering your committee workspace, create your own password.','');
        return;
      }
      await verifyHead();
      await loadApplications();
      message('Welcome to your website committee approvals page.','success','headNotice');
    }catch(error){
      if(error.status===403){if(db)await db.auth.signOut();session=null;}
      message(error.message||'Sign-in failed. Check your email and password.','error');
    }finally{button.disabled=false;button.textContent='Open committee approvals ↗';}
  });
  $('headPasswordForm').addEventListener('submit',async function(event){
    event.preventDefault();if(!this.reportValidity())return;
    var password=$('headNewPassword').value,confirmPassword=$('headConfirmPassword').value;
    if(password.length<10||password!==confirmPassword){
      message('Use at least 10 characters and make sure both passwords match.','error');return;
    }
    var button=$('headSavePassword');button.disabled=true;button.textContent='Saving password…';
    try{
      var updated=await db.auth.updateUser({
        password:password,
        data:Object.assign({},session.user.user_metadata||{},{must_change_password:false})
      });
      if(updated.error)throw updated.error;
      var current=await db.auth.getSession();session=current.data&&current.data.session;
      $('headPasswordForm').hidden=true;
      await verifyHead();
      await loadApplications();
      message('Password updated. Your committee workspace is ready.','success','headNotice');
    }catch(error){message(error.message||'Could not update your password.','error');}
    finally{button.disabled=false;button.textContent='Save password and continue ↗';}
  });
  $('headRefresh').addEventListener('click',async function(){
    try{await loadApplications();message('Applications refreshed.','success','headNotice');}
    catch(error){}
  });
  $('headSignOut').addEventListener('click',async function(){
    if(db)await db.auth.signOut();session=null;requests=[];
    $('headDashboard').hidden=true;$('headLogin').hidden=false;$('headLoginForm').reset();
    message('You have signed out of the committee head workspace.','success');
  });
  document.querySelectorAll('[data-head-filter]').forEach(function(button){
    button.addEventListener('click',function(){filter=button.dataset.headFilter;render();});
  });
  $('headApplications').addEventListener('click',async function(event){
    var button=event.target.closest('[data-head-decision]');if(!button)return;
    var request=requests.find(function(r){return r.id===button.dataset.headId;});if(!request)return;
    var decision=button.dataset.headDecision;
    var prompt=decision==='approve'
      ?'Approve '+request.full_name+' as a website committee member and generate temporary login details?'
      :'Reject the website committee application from '+request.full_name+'?';
    if(!confirm(prompt))return;
    button.disabled=true;
    try{
      var result=await api('review',{request_id:request.id,decision:decision});
      await loadApplications();
      if(decision==='approve'&&result.temporary_password){
        showTemporaryPassword(result);
        message('Account created without email. Copy the temporary password and share it directly with '+request.full_name+'.','success','headNotice');
      }else message(result.message||'Application reviewed.','success','headNotice');
    }catch(error){button.disabled=false;message(error.message||'Could not review application.','error','headNotice');}
  });
  $('headYear').textContent=String(new Date().getFullYear());
  if(!db){message('Authentication could not initialise. Refresh this page and try again.','error');}
  else{
    db.auth.getSession().then(async function(result){
      session=result.data&&result.data.session;
      if(session){
        if(session.user.user_metadata&&session.user.user_metadata.must_change_password){
          $('headLoginForm').hidden=true;$('headPasswordForm').hidden=false;
          message('Create your own password to finish activating your account.','');
        }else{try{await loadApplications();}catch(error){}}
      }
    }).catch(function(){message('Could not restore your session. Please sign in again.','error');});
    db.auth.onAuthStateChange(function(event,newSession){
      if(event==='SIGNED_OUT'){session=null;requests=[];$('headDashboard').hidden=true;$('headLogin').hidden=false;}
      if(event==='TOKEN_REFRESHED'&&newSession)session=newSession;
    });
  }
})();