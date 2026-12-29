(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.EKSUMSA_ADMIN_DB;
  var $=function(id){return document.getElementById(id);};
  var panel=$('staffAccessPanel');
  if(!panel)return;
  var requests=[];
  function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function setStatus(text,error){var el=$('staffAccessStatus');el.textContent=text;el.classList.toggle('error',!!error);}
  async function call(action,payload){
    var auth=await db.auth.getSession(),session=auth.data&&auth.data.session;
    if(!session)throw new Error('Sign in again to review staff requests.');
    var response=await fetch(cfg.url+'/functions/v1/staff-access',{
      method:'POST',
      headers:{'Content-Type':'application/json','apikey':cfg.publishableKey,'Authorization':'Bearer '+session.access_token},
      body:JSON.stringify(Object.assign({action:action},payload||{}))
    });
    var result=await response.json().catch(function(){return {};});
    if(!response.ok)throw new Error(result.error||'Could not complete the staff access action.');
    return result;
  }
  function render(){
    var pending=requests.filter(function(r){return r.status==='pending';}).length;
    $('staffPendingCount').textContent=String(pending);
    var q=$('staffAccessSearch').value.trim().toLowerCase();
    var rows=requests.filter(function(r){
      return [r.full_name,r.matric_number,r.email,r.class_name,r.committee_unit,r.committee_role].join(' ').toLowerCase().includes(q);
    });
    $('staffAccessList').innerHTML=rows.length?rows.map(function(r){
      var phone=String(r.whatsapp_number||'').replace(/[^0-9]/g,'');
      var actions=r.status==='pending'
        ?'<div class="staff-request-actions"><button type="button" class="approve" data-staff-decision="approve" data-staff-request="'+esc(r.id)+'">Approve &amp; invite</button><button type="button" data-staff-decision="reject" data-staff-request="'+esc(r.id)+'">Reject</button></div>'
        :'<div class="staff-request-reviewed">Reviewed · '+esc(r.status)+(r.linked_user_id?' · Account linked':'')+'</div>';
      return '<article class="staff-request-card"><div class="staff-request-head"><div><h3>'+esc(r.full_name)+'</h3><small>'+esc(r.matric_number)+' · '+esc(r.class_name)+' · '+esc(new Date(r.created_at).toLocaleDateString('en-GB'))+'</small></div><span class="tag '+(r.status==='pending'?'pending':r.status==='approved'?'good':'bad')+'">'+esc(r.status)+'</span></div>'
        +'<div class="staff-request-meta"><span><b>Unit:</b> '+esc(r.committee_unit)+'</span><span><b>Role:</b> '+esc(r.committee_role)+'</span></div>'
        +'<div class="staff-request-contact"><a href="mailto:'+esc(r.email)+'">'+esc(r.email)+'</a>'+(phone?'<a href="https://wa.me/'+esc(phone)+'" target="_blank" rel="noopener">WhatsApp '+esc(r.whatsapp_number)+'</a>':'')+'</div>'
        +(r.reason?'<p class="staff-request-reason">'+esc(r.reason)+'</p>':'')+actions+'</article>';
    }).join(''):'<div class="empty"><b>No staff requests found.</b><p>New committee applications will appear here.</p></div>';
  }
  async function load(){
    if(!db){panel.hidden=true;return;}
    try{
      var result=await call('admin-list');
      requests=result.requests||[];
      panel.hidden=false;
      render();
      setStatus('Showing '+requests.length+' staff access request'+(requests.length===1?'':'s')+'.');
    }catch(error){
      panel.hidden=true;
      if(!/only the active sports super administrator/i.test(error.message))console.warn('Staff access review unavailable:',error);
    }
  }
  $('staffAccessSearch').addEventListener('input',render);
  $('staffAccessList').addEventListener('click',async function(event){
    var button=event.target.closest('[data-staff-decision]');
    if(!button)return;
    var decision=button.dataset.staffDecision,id=button.dataset.staffRequest;
    var row=requests.find(function(x){return x.id===id;});
    if(!row)return;
    if(!confirm((decision==='approve'?'Approve staff access and send an invitation to ':'Reject the staff request from ')+row.full_name+'?'))return;
    button.disabled=true;
    setStatus(decision==='approve'?'Approving request and preparing invitation…':'Rejecting staff request…');
    try{
      var result=await call('review',{request_id:id,decision:decision});
      setStatus(result.message||'Staff request reviewed.');
      await load();
    }catch(error){setStatus(error.message||'Could not review this request.',true);button.disabled=false;}
  });
  if(db){
    db.auth.getSession().then(function(result){if(result.data&&result.data.session)load();});
    db.auth.onAuthStateChange(function(event,session){
      if(event==='SIGNED_IN'&&session)load();
      if(event==='SIGNED_OUT'){panel.hidden=true;requests=[];}
    });
  }
})();