(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.EKSUMSA_ADMIN_DB||(window.supabase&&cfg.url&&cfg.publishableKey
    ?window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
    :null);
  var $=function(id){return document.getElementById(id);};
  var panel=$('athleteRegistryPanel');
  if(!panel)return;
  var records=[];
  var loaded=false;
  function esc(value){
    return String(value==null?'':value).replace(/[&<>"']/g,function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function setStatus(text,error){
    var el=$('athleteRegistryStatus');
    el.textContent=text;
    el.classList.toggle('error',!!error);
  }
  async function call(action,payload){
    var sessionResult=await db.auth.getSession();
    var session=sessionResult.data&&sessionResult.data.session;
    if(!session)throw new Error('Please sign in again to review athlete registrations.');
    var response=await fetch(cfg.url+'/functions/v1/athlete-registry',{
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        'apikey':cfg.publishableKey,
        'Authorization':'Bearer '+session.access_token
      },
      body:JSON.stringify(Object.assign({action:action},payload||{}))
    });
    var result=await response.json().catch(function(){return {};});
    if(!response.ok)throw new Error(result.error||'Could not complete the athlete registry action.');
    return result;
  }
  function sportLabels(key){
    return {
      football:'Football',basketball:'Basketball',volleyball:'Volleyball',badminton:'Badminton',
      lawn_tennis:'Lawn tennis',table_tennis:'Table tennis',swimming:'Swimming',chess:'Chess',
      scrabble:'Scrabble',ludo:'Ludo',console_games:'Console games',handball:'Handball',
      athletics:'Athletics',other:'Other sport'
    }[key]||key;
  }
  function render(){
    var query=$('athleteRegistrySearch').value.trim().toLowerCase();
    var visible=records.filter(function(a){
      var sports=(a.sports_athlete_sports||[]).map(function(s){return sportLabels(s.sport_key);}).join(' ');
      return [a.full_name,a.student_number,a.class_name,a.email,a.whatsapp_number,sports].join(' ').toLowerCase().includes(query);
    });
    var pending=records.filter(function(a){
      return a.registration_status==='pending'||(a.sports_athlete_sports||[]).some(function(s){return s.status==='pending';});
    }).length;
    var approved=records.filter(function(a){return a.registration_status==='approved';}).length;
    $('athletePendingCount').textContent=String(pending);
    $('athleteApprovedCount').textContent=String(approved);
    $('athleteRegistryList').innerHTML=visible.length?visible.map(function(a){
      var sports=(a.sports_athlete_sports||[]).map(function(s){
        return '<span class="'+(s.status==='pending'?'pending':'')+'">'+esc(sportLabels(s.sport_key))+' · '+esc(s.status)+'</span>';
      }).join('');
      var phone=String(a.whatsapp_number||'').replace(/[^0-9]/g,'');
      var isPending=a.registration_status==='pending'||(a.sports_athlete_sports||[]).some(function(s){return s.status==='pending';});
      var actions=isPending
        ?'<div class="athlete-admin-actions"><button class="approve" type="button" data-athlete-review="approve" data-athlete-id="'+esc(a.id)+'">Approve registration</button><button type="button" data-athlete-review="reject" data-athlete-id="'+esc(a.id)+'">Reject pending sports</button></div>'
        :'<div class="athlete-admin-meta">Registration: '+esc(a.registration_status)+'</div>';
      return '<article class="athlete-admin-card" data-search="'+esc([a.full_name,a.student_number,a.class_name,a.email,a.whatsapp_number].join(' ').toLowerCase())+'">'
        +'<div class="athlete-admin-head"><div><h3>'+esc(a.full_name)+'</h3><div class="athlete-admin-meta">'+esc(a.class_name)+' · '+esc(a.student_number||'Football roster')+' · '+(a.source==='football_roster'?'Football roster':'Self-registration')+'</div></div>'
        +'<span class="tag '+(isPending?'pending':'good')+'">'+esc(a.registration_status)+'</span></div>'
        +'<div class="athlete-admin-contact">'+(a.email?'<a href="mailto:'+esc(a.email)+'">'+esc(a.email)+'</a>':'')
        +(phone?'<a href="https://wa.me/'+esc(phone)+'" target="_blank" rel="noopener">WhatsApp '+esc(a.whatsapp_number)+'</a>':'')+'</div>'
        +'<div class="athlete-admin-sports">'+sports+'</div>'+actions+'</article>';
    }).join(''):'<div class="empty"><b>No athlete registrations found.</b><p>New registrations will appear here when athletes submit them.</p></div>';
    if(!loaded&&!records.length)setStatus('No athlete registrations have been submitted yet.');
    else setStatus('Showing '+visible.length+' of '+records.length+' athlete registrations.');
  }
  async function load(){
    if(!db){panel.hidden=true;return;}
    try{
      var result=await call('admin-list');
      panel.hidden=false;
      records=result.athletes||[];
      loaded=true;
      render();
    }catch(error){
      panel.hidden=true;
      if(/only sports administrators|authorised sports directorate/i.test(error.message))return;
      console.warn('Athlete registration review unavailable:',error);
    }
  }
  $('athleteRegistrySearch').addEventListener('input',render);
  $('athleteRegistryList').addEventListener('click',async function(event){
    var button=event.target.closest('[data-athlete-review]');
    if(!button)return;
    var decision=button.dataset.athleteReview;
    var athleteId=button.dataset.athleteId;
    var label=button.closest('.athlete-admin-card').querySelector('h3').textContent;
    if(decision==='reject'&&!confirm('Reject the pending sport registrations for '+label+'?'))return;
    button.disabled=true;
    setStatus(decision==='approve'?'Approving athlete registration…':'Rejecting pending sports…');
    try{
      var result=await call('review',{athlete_id:athleteId,decision:decision});
      setStatus(result.message||'Registration reviewed.');
      await load();
    }catch(error){
      setStatus(error.message||'Could not review this registration.',true);
      button.disabled=false;
    }
  });
  if(db){
    db.auth.getSession().then(function(result){
      if(result.data&&result.data.session)load();
    });
    db.auth.onAuthStateChange(function(event,session){
      if(event==='SIGNED_IN'&&session)load();
      else if(event==='SIGNED_OUT'){panel.hidden=true;records=[];loaded=false;}
    });
  }
})();