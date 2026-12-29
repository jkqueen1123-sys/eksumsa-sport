(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.supabase&&cfg.url&&cfg.publishableKey
    ?window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
    :null;
  var $=function(id){return document.getElementById(id);};
  var session=null,requests=[],staff=[],filter="pending",loading=false;
  var auth=$('superAuth'),dashboard=$('superDashboard');

  function esc(value){
    return String(value==null?'':value).replace(/[&<>"']/g,function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function setAuthStatus(message,type){
    var box=$('superAuthStatus');
    box.textContent=message;
    box.className='super-status show '+(type||'');
  }
  function setToast(message,type){
    var box=$('superAuthStatus');
    box.textContent=message;
    box.className='super-status show '+(type||'');
  }
  function dateText(value){
    var date=new Date(value);
    return Number.isFinite(date.getTime())
      ?date.toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
      :'Date unavailable';
  }
  function phoneLink(phone){
    var clean=String(phone||'').replace(/[^0-9]/g,'');
    return clean?'<a href="https://wa.me/'+esc(clean)+'" target="_blank" rel="noopener">'+esc(phone)+'</a>':'Not supplied';
  }
  async function api(action,payload){
    if(!session)throw new Error('Sign in as the super administrator first.');
    var response=await fetch(cfg.url.replace(/\/$/,'')+'/functions/v1/staff-access',{
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        'apikey':cfg.publishableKey,
        'Authorization':'Bearer '+session.access_token,
        'Accept':'application/json'
      },
      body:JSON.stringify(Object.assign({action:action},payload||{}))
    });
    var data=await response.json().catch(function(){return {};});
    if(!response.ok)throw Object.assign(new Error(data.error||'The administrator request could not be completed.'),{status:response.status});
    return data;
  }
  function showLogin(message,type){
    auth.hidden=false;dashboard.hidden=true;
    $('switchAccountButton').hidden=false;
    if(message)setAuthStatus(message,type||'');
  }
  function renderStats(){
    var pending=requests.filter(function(row){return row.status==='pending';}).length;
    var active=staff.filter(function(row){return row.is_active;}).length;
    var suspended=staff.length-active;
    $('superPendingCount').textContent=String(pending);
    $('pendingPill').textContent=String(pending);
    $('superActiveCount').textContent=String(active);
    $('superSuspendedCount').textContent=String(suspended);
  }
  function requestCard(row){
    var isPending=row.status==='pending';
    var actions=isPending
      ?'<div class="super-review-actions"><button type="button" data-review="approve" data-id="'+esc(row.id)+'">Approve &amp; invite</button><button class="reject" type="button" data-review="reject" data-id="'+esc(row.id)+'">Reject request</button></div>'
      :'<div class="super-request-reason">Reviewed '+esc(row.reviewed_at?dateText(row.reviewed_at):'')+(row.review_note?'<br>Note: '+esc(row.review_note):'')+'</div>';
    return '<article class="super-request-card">'
      +'<div class="super-request-head"><div class="super-person"><h4>'+esc(row.full_name)+'</h4><small>'+esc(row.matric_number)+' · '+esc(row.class_name)+' · Submitted '+esc(dateText(row.created_at))+'</small></div><span class="super-state '+esc(row.status)+'">'+esc(row.status)+'</span></div>'
      +'<div class="super-request-details">'
      +'<div class="super-detail"><b>Email address</b><a href="mailto:'+esc(row.email)+'">'+esc(row.email)+'</a></div>'
      +'<div class="super-detail"><b>WhatsApp number</b>'+phoneLink(row.whatsapp_number)+'</div>'
      +'<div class="super-detail"><b>Website committee role</b>'+esc(row.committee_role)+'</div>'
      +'<div class="super-detail"><b>Committee</b>'+esc(row.committee_unit||'Website Committee')+'</div>'
      +'</div>'
      +(row.reason?'<div class="super-request-reason">'+esc(row.reason)+'</div>':'')
      +actions+'</article>';
  }
  function renderRequests(){
    var rows=requests.filter(function(row){return filter==='all'||row.status==='pending';});
    $('superRequests').innerHTML=rows.length
      ?rows.map(requestCard).join('')
      :'<div class="super-empty"><b>'+(filter==='pending'?'No pending applications':'No applications yet')+'</b>'+(filter==='pending'?'All website committee requests have been reviewed.':'Applications will appear here when a committee member registers.')+'</div>';
    document.querySelectorAll('[data-request-filter]').forEach(function(button){
      button.classList.toggle('active',button.dataset.requestFilter===filter);
    });
  }
  function renderStaff(){
    $('superStaffAccounts').innerHTML=staff.length?staff.map(function(row){
      var active=!!row.is_active;
      var name=row.full_name||'Website committee member';
      var details=[row.matric_number,row.class_name].filter(Boolean).join(' · ');
      return '<article class="super-account-card"><div class="super-account-head"><div class="super-person"><h4>'+esc(name)+'</h4><small>'+esc(row.email)+' · '+esc(details||'Existing staff account')+'</small><small>'+esc(row.committee_role||'Website committee')+' · Added '+esc(dateText(row.created_at))+'</small></div><span class="super-state '+(active?'active':'suspended')+'">'+(active?'Access active':'Suspended')+'</span></div>'
        +'<div class="super-account-actions"><button type="button" data-toggle-staff="'+esc(row.user_id)+'" data-enabled="'+(!active)+'" class="'+(active?'suspend':'')+'">'+(active?'Suspend website access':'Reactivate access')+'</button></div></article>';
    }).join(''):'<div class="super-empty"><b>No website staff accounts yet</b>Approved website committee applications will create accounts here.</div>';
  }
  async function loadConsole(){
    if(!session)throw new Error('Sign in as the super administrator.');
    if(loading)return;
    loading=true;
    $('refreshSuperButton').disabled=true;
    $('refreshSuperButton').textContent='Refreshing…';
    try{
      var results=await Promise.all([api('admin-list'),api('team-list')]);
      requests=results[0].requests||[];
      staff=results[1].staff||[];
      $('superSignedInAs').textContent='Authenticated as '+(session.user&&session.user.email||'super administrator');
      renderStats();renderRequests();renderStaff();
      auth.hidden=true;dashboard.hidden=false;
    }catch(error){
      dashboard.hidden=true;auth.hidden=false;
      if(error.status===401||error.status===403){
        setAuthStatus('This account is not authorised for the Super Administrator Console. Sign in with the active super administrator account.','error');
        $('switchAccountButton').hidden=false;
      }else{
        setAuthStatus(error.message||'Could not load the administrator console.','error');
      }
      throw error;
    }finally{
      loading=false;
      $('refreshSuperButton').disabled=false;
      $('refreshSuperButton').textContent='Refresh data ↻';
    }
  }
  async function signIn(email,password){
    if(!db)throw new Error('Authentication is unavailable. Refresh the page and try again.');
    var result=await db.auth.signInWithPassword({email:email,password:password});
    if(result.error)throw result.error;
    session=result.data.session;
    try{
      await loadConsole();
      setToast('Super administrator access verified.','success');
    }catch(error){
      if(error.status===401||error.status===403){
        session=null;
        await db.auth.signOut();
      }
      throw error;
    }
  }
  $('superLoginForm').addEventListener('submit',async function(event){
    event.preventDefault();
    var button=$('superLoginButton');
    if(!this.reportValidity())return;
    button.disabled=true;button.textContent='Verifying administrator…';
    try{
      await signIn($('superEmail').value.trim().toLowerCase(),$('superPassword').value);
    }catch(error){
      setAuthStatus(error.message||'Sign-in failed. Check your details and try again.','error');
    }finally{
      button.disabled=false;button.textContent='Enter super administrator console ↗';
    }
  });
  $('switchAccountButton').addEventListener('click',async function(){
    if(db)await db.auth.signOut();
    session=null;requests=[];staff=[];
    dashboard.hidden=true;auth.hidden=false;
    $('superLoginForm').reset();
    setAuthStatus('You can now sign in with the super administrator account.');
  });
  $('superSignOutButton').addEventListener('click',async function(){
    if(db)await db.auth.signOut();
    session=null;requests=[];staff=[];
    dashboard.hidden=true;auth.hidden=false;
    $('superLoginForm').reset();
    setAuthStatus('You have signed out of the super administrator console.');
  });
  $('refreshSuperButton').addEventListener('click',async function(){
    try{await loadConsole();setToast('Application and staff records refreshed.','success');}
    catch(error){setToast(error.message||'Refresh failed.','error');}
  });
  document.querySelectorAll('[data-request-filter]').forEach(function(button){
    button.addEventListener('click',function(){filter=button.dataset.requestFilter;renderRequests();});
  });
  $('superRequests').addEventListener('click',async function(event){
    var button=event.target.closest('[data-review]');
    if(!button)return;
    var row=requests.find(function(item){return item.id===button.dataset.id;});
    if(!row)return;
    var decision=button.dataset.review;
    var prompt=decision==='approve'
      ?'Approve '+row.full_name+' as a website committee staff member and issue staff access?'
      :'Reject the website committee application from '+row.full_name+'?';
    if(!confirm(prompt))return;
    button.disabled=true;
    try{
      var result=await api('review',{request_id:row.id,decision:decision});
      await loadConsole();
      setToast(result.message||'Application reviewed.','success');
    }catch(error){
      button.disabled=false;
      setToast(error.message||'Could not review this application.','error');
    }
  });
  $('superStaffAccounts').addEventListener('click',async function(event){
    var button=event.target.closest('[data-toggle-staff]');
    if(!button)return;
    var userId=button.dataset.toggleStaff,enabled=button.dataset.enabled==='true';
    var row=staff.find(function(item){return item.user_id===userId;});
    if(!row)return;
    if(!confirm((enabled?'Restore':'Suspend')+' website access for '+(row.full_name||row.email)+'?'))return;
    button.disabled=true;
    try{
      var result=await api('team-toggle',{user_id:userId,is_active:enabled});
      await loadConsole();
      setToast(result.message||'Website staff account updated.','success');
    }catch(error){
      button.disabled=false;
      setToast(error.message||'Could not update staff access.','error');
    }
  });
  $('superYear').textContent=String(new Date().getFullYear());
  if(!db){
    showLogin('The authentication service could not initialise. Refresh the page and try again.','error');
  }else{
    db.auth.getSession().then(async function(result){
      session=result.data&&result.data.session;
      if(session){
        try{await loadConsole();}
        catch(error){/* The login panel explains non-super-admin access. */}
      }
    }).catch(function(){showLogin('Could not check the current session. Sign in again.','error');});
    db.auth.onAuthStateChange(function(event,newSession){
      if(event==='SIGNED_OUT'){
        session=null;dashboard.hidden=true;auth.hidden=false;
      }
      if(event==='TOKEN_REFRESHED'&&newSession)session=newSession;
    });
  }
})();