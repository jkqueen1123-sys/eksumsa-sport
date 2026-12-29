(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.supabase&&cfg.url&&cfg.publishableKey
    ?window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
    :null;
  var $=function(id){return document.getElementById(id);};
  var authPanel=$('superAuth'),dashboard=$('superDashboard');
  var session=null,requests=[],staff=[],filter='pending',busy=false;
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function setAuth(message,type){
    var el=$('superAuthStatus');el.textContent=message;el.className='super-status show '+(type||'');
  }
  function setNotice(message,type){
    if(!dashboard.hidden){
      var box=$('superDashboardStatus');
      box.textContent=message;
      box.className='super-status show '+(type||'');
    }else setAuth(message,type);
  }
  function dateLabel(value){
    var d=new Date(value);
    return Number.isFinite(d.getTime())?d.toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
  }
  function phoneLabel(value){
    var digits=String(value||'').replace(/[^0-9]/g,'');
    return digits?'<a href="https://wa.me/'+esc(digits)+'" target="_blank" rel="noopener">'+esc(value)+'</a>':'—';
  }
  async function call(action,payload){
    if(!session)throw new Error('Sign in with the super administrator account.');
    var response=await fetch(cfg.url.replace(/\/$/,'')+'/functions/v1/staff-access',{
      method:'POST',
      headers:{'Content-Type':'application/json','apikey':cfg.publishableKey,'Authorization':'Bearer '+session.access_token,'Accept':'application/json'},
      body:JSON.stringify(Object.assign({action:action},payload||{}))
    });
    var data=await response.json().catch(function(){return {};});
    if(!response.ok)throw Object.assign(new Error(data.error||'The request could not be completed.'),{status:response.status});
    return data;
  }
  function renderStats(){
    var pending=requests.filter(function(r){return r.status==='pending';}).length;
    var active=staff.filter(function(r){return !!r.is_active;}).length;
    $('superPendingCount').textContent=String(pending);
    $('pendingPill').textContent=String(pending);
    $('superActiveCount').textContent=String(active);
    $('superSuspendedCount').textContent=String(staff.length-active);
  }
  function requestCard(r){
    var actions=r.status==='pending'
      ?'<div class="super-review-actions"><button type="button" data-review="approve" data-id="'+esc(r.id)+'">Approve &amp; create account</button><button type="button" class="reject" data-review="reject" data-id="'+esc(r.id)+'">Reject request</button></div>'
      :'<div class="super-request-reason">Reviewed '+esc(r.reviewed_at?dateLabel(r.reviewed_at):'')+(r.review_note?'<br>Note: '+esc(r.review_note):'')+'</div>';
    return '<article class="super-request-card"><div class="super-request-head"><div class="super-person"><h4>'+esc(r.full_name)+'</h4><small>'+esc(r.matric_number)+' · '+esc(r.class_name)+' · Submitted '+esc(dateLabel(r.created_at))+'</small></div><span class="super-state '+esc(r.status)+'">'+esc(r.status)+'</span></div>'
      +'<div class="super-request-details"><div class="super-detail"><b>Email address</b><a href="mailto:'+esc(r.email)+'">'+esc(r.email)+'</a></div><div class="super-detail"><b>WhatsApp</b>'+phoneLabel(r.whatsapp_number)+'</div><div class="super-detail"><b>Website committee role</b>'+esc(r.committee_role)+'</div><div class="super-detail"><b>Committee</b>'+esc(r.committee_unit||'Website Committee')+'</div></div>'
      +(r.reason?'<div class="super-request-reason">'+esc(r.reason)+'</div>':'')+actions+'</article>';
  }
  function renderRequests(){
    var rows=requests.filter(function(r){return filter==='all'||r.status==='pending';});
    $('superRequests').innerHTML=rows.length?rows.map(requestCard).join(''):'<div class="super-empty"><b>'+(filter==='pending'?'No pending applications':'No applications yet')+'</b>'+(filter==='pending'?'All website committee applications have been reviewed.':'New website committee submissions will appear here.')+'</div>';
    document.querySelectorAll('[data-request-filter]').forEach(function(b){b.classList.toggle('active',b.dataset.requestFilter===filter);});
  }
  function renderStaff(){
    $('superStaffAccounts').innerHTML=staff.length?staff.map(function(r){
      var active=!!r.is_active;
      var name=r.full_name||'Website committee staff';
      var identity=[r.matric_number,r.class_name].filter(Boolean).join(' · ');
      return '<article class="super-account-card"><div class="super-account-head"><div class="super-person"><h4>'+esc(name)+'</h4><small>'+esc(r.email)+'</small><small>'+esc(identity||'Existing committee account')+' · '+esc(r.committee_role||'Website committee')+' · Added '+esc(dateLabel(r.created_at))+'</small></div><span class="super-state '+(active?'active':'suspended')+'">'+(active?'Access active':'Suspended')+'</span></div><div class="super-account-actions">'+(active?'<button type="button" data-reset-temp="'+esc(r.user_id)+'">Issue temporary password</button>':'')+'<button type="button" data-toggle-staff="'+esc(r.user_id)+'" data-enabled="'+(!active)+'" class="'+(active?'suspend':'')+'">'+(active?'Suspend website access':'Reactivate website access')+'</button></div></article>';
    }).join(''):'<div class="super-empty"><b>No website staff accounts yet</b>Approved applications create staff accounts here.</div>';
  }
  function showTemporaryPassword(result){
    $('superTempPasswordEmail').value=result.account_email||'';
    $('superTempPasswordValue').value=result.temporary_password||'';
    var modal=$('superTempPassword');
    if(typeof modal.showModal==='function')modal.showModal();else modal.setAttribute('open','');
  }
  function closeTemporaryPassword(){
    var modal=$('superTempPassword');
    if(typeof modal.close==='function')modal.close();else modal.removeAttribute('open');
    $('superTempPasswordValue').value='';
  }
  $('superTempPasswordClose').addEventListener('click',closeTemporaryPassword);
  $('superTempPasswordCopy').addEventListener('click',async function(){
    var value=$('superTempPasswordValue').value;
    try{
      await navigator.clipboard.writeText(value);
      this.textContent='Copied';
      setTimeout(()=>{this.textContent='Copy';},1500);
    }catch(error){
      $('superTempPasswordValue').focus();$('superTempPasswordValue').select();
      setNotice('Select and copy the temporary password manually.','');
    }
  });
  $('superTempPassword').addEventListener('click',function(event){if(event.target===this)closeTemporaryPassword();});
  async function loadConsole(){
    if(!session||busy)return;
    busy=true;$('refreshSuperButton').disabled=true;$('refreshSuperButton').textContent='Refreshing…';
    try{
      var pair=await Promise.all([call('admin-list'),call('team-list')]);
      requests=pair[0].requests||[];staff=pair[1].staff||[];
      renderStats();renderRequests();renderStaff();
      $('superSignedInAs').textContent='Authenticated as '+(session.user&&session.user.email||'super administrator');
      authPanel.hidden=true;dashboard.hidden=false;
      return true;
    }catch(error){
      dashboard.hidden=true;authPanel.hidden=false;
      if(error.status===401||error.status===403){
        setAuth('This account does not have super administrator permission. Use the active super administrator account.','error');
        $('switchAccountButton').hidden=false;
        session=null;
        if(db)await db.auth.signOut();
      }else setAuth(error.message||'Could not load the control console.','error');
      throw error;
    }finally{
      busy=false;$('refreshSuperButton').disabled=false;$('refreshSuperButton').textContent='Refresh data ↻';
    }
  }
  async function login(email,password){
    if(!db)throw new Error('The authentication service is unavailable. Refresh and try again.');
    var result=await db.auth.signInWithPassword({email:email,password:password});
    if(result.error)throw result.error;
    session=result.data.session;
    await loadConsole();
  }
  $('superLoginForm').addEventListener('submit',async function(event){
    event.preventDefault();if(!this.reportValidity())return;
    var b=$('superLoginButton');b.disabled=true;b.textContent='Verifying administrator…';
    try{await login($('superEmail').value.trim().toLowerCase(),$('superPassword').value);setAuth('Super administrator access verified.','success');}
    catch(error){setAuth(error.message||'Could not sign in. Check the account details and try again.','error');}
    finally{b.disabled=false;b.textContent='Enter super administrator console ↗';}
  });
  $('switchAccountButton').addEventListener('click',async function(){
    if(db)await db.auth.signOut();session=null;requests=[];staff=[];
    dashboard.hidden=true;authPanel.hidden=false;$('superLoginForm').reset();
    setAuth('Enter the active super administrator email and password.');
  });
  $('superSignOutButton').addEventListener('click',async function(){
    if(db)await db.auth.signOut();session=null;requests=[];staff=[];
    dashboard.hidden=true;authPanel.hidden=false;$('superLoginForm').reset();
    setAuth('You have signed out of the super administrator console.');
  });
  $('refreshSuperButton').addEventListener('click',async function(){
    try{await loadConsole();setAuth('Application and account records refreshed.','success');}
    catch(error){setNotice(error.message||'Refresh failed.','error');}
  });
  document.querySelectorAll('[data-request-filter]').forEach(function(b){
    b.addEventListener('click',function(){filter=b.dataset.requestFilter;renderRequests();});
  });
  $('superRequests').addEventListener('click',async function(event){
    var b=event.target.closest('[data-review]');if(!b)return;
    var r=requests.find(function(x){return x.id===b.dataset.id;});if(!r)return;
    var action=b.dataset.review;
    var question=action==='approve'
      ?'Approve '+r.full_name+' as website committee staff and generate temporary login details?'
      :'Reject the website committee application from '+r.full_name+'?';
    if(!confirm(question))return;
    b.disabled=true;
    try{
      var result=await call('review',{request_id:r.id,decision:action});
      await loadConsole();
      if(action==='approve'&&result.temporary_password){
        showTemporaryPassword(result);
        setNotice('Account created without sending an email. Copy the temporary password and share it directly with '+r.full_name+'.','success');
      }else setNotice(result.message||'Application reviewed.','success');
    }catch(error){b.disabled=false;setNotice(error.message||'Could not review application.','error');}
  });
  $('superStaffAccounts').addEventListener('click',async function(event){
    var reset=event.target.closest('[data-reset-temp]');
    if(!reset)return;
    var userId=reset.dataset.resetTemp;
    var row=staff.find(function(x){return x.user_id===userId;});
    if(!row)return;
    if(!confirm('Generate a new temporary password for '+(row.full_name||row.email)+'? Their current password will stop working.'))return;
    reset.disabled=true;
    try{
      var result=await call('reset-temp-password',{user_id:userId});
      showTemporaryPassword(result);
      setNotice('A new temporary password was generated. No email was sent. Share it directly with the staff member.','success');
    }catch(error){
      reset.disabled=false;setNotice(error.message||'Could not issue a temporary password.','error');
    }
  });
  $('superStaffAccounts').addEventListener('click',async function(event){
    var b=event.target.closest('[data-toggle-staff]');if(!b)return;
    var userId=b.dataset.toggleStaff,enabled=b.dataset.enabled==='true';
    var row=staff.find(function(x){return x.user_id===userId;});if(!row)return;
    if(!confirm((enabled?'Reactivate':'Suspend')+' website access for '+(row.full_name||row.email)+'?'))return;
    b.disabled=true;
    try{
      var result=await call('team-toggle',{user_id:userId,is_active:enabled});
      await loadConsole();
      setNotice(result.message||'Website staff account updated.','success');
    }catch(error){b.disabled=false;setNotice(error.message||'Could not update staff access.','error');}
  });
  $('superYear').textContent=String(new Date().getFullYear());
  if(!db){
    setAuth('Authentication could not initialise. Refresh the page and try again.','error');
  }else{
    db.auth.getSession().then(async function(result){
      session=result.data&&result.data.session;
      if(session){try{await loadConsole();}catch(error){}}
    }).catch(function(){setAuth('Could not check your current session. Sign in again.','error');});
    db.auth.onAuthStateChange(function(event,newSession){
      if(event==='SIGNED_OUT'){session=null;dashboard.hidden=true;authPanel.hidden=false;}
      if(event==='TOKEN_REFRESHED'&&newSession)session=newSession;
    });
  }
})();