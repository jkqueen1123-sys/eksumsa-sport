(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.EKSUMSA_ADMIN_DB||(window.supabase&&cfg.url&&cfg.publishableKey
    ?window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
    :null);
  var $=function(id){return document.getElementById(id);};
  var panel=$('athleteRegistryPanel');
  var programmingPanel=$('athleteProgrammingPanel');
  if(!panel)return;
  var records=[],programming={training:[],competitions:[],suggestions:[]};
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
      return [a.full_name,a.nickname,a.student_number,a.class_name,a.email,a.whatsapp_number,sports].join(' ').toLowerCase().includes(query);
    });
    var pending=records.filter(function(a){
      return a.registration_status==='pending'||(a.sports_athlete_sports||[]).some(function(s){return s.status==='pending';});
    }).length;
    var approved=records.filter(function(a){return a.registration_status==='approved';}).length;
    $('athletePendingCount').textContent=String(pending);
    $('athleteApprovedCount').textContent=String(approved);
    $('athleteRegistryList').innerHTML=visible.length?visible.map(function(a){
      var sports=(a.sports_athlete_sports||[]).map(function(s){
        return '<div class="athlete-admin-sport-row" data-athlete-sport-row data-athlete-id="'+esc(a.id)+'" data-sport-key="'+esc(s.sport_key)+'">'
          +'<span class="athlete-admin-sport-label">'+esc(sportLabels(s.sport_key))+' · '+esc(s.status)+'</span>'
          +'<input data-team-name maxlength="80" value="'+esc(s.team_name||'')+'" placeholder="Team / class team">'
          +'<input data-playing-position maxlength="80" value="'+esc(s.playing_position||'')+'" placeholder="Playing position (if applicable)">'
          +'<button type="button" data-save-sport-details>Save</button></div>';
      }).join('');
      var phone=String(a.whatsapp_number||'').replace(/[^0-9]/g,'');
      var isPending=a.registration_status==='pending'||(a.sports_athlete_sports||[]).some(function(s){return s.status==='pending';});
      var account=(a.sports_athlete_accounts||[])[0],accountActive=account&&account.status==='active';
      var accessLabel=accountActive?(account.activated_at?'Athlete dashboard access active':'Invitation sent · awaiting activation'):'';
      var actions=isPending
        ?'<div class="athlete-admin-actions"><button class="approve" type="button" data-athlete-review="approve" data-athlete-id="'+esc(a.id)+'">Approve registration</button><button type="button" data-athlete-review="reject" data-athlete-id="'+esc(a.id)+'">Reject pending sports</button></div>'
        :accountActive
          ?'<div class="athlete-admin-meta">Registration approved · '+esc(accessLabel)+'</div>'
          :a.registration_status==='approved'
            ?'<div class="athlete-admin-actions"><button class="approve" type="button" data-athlete-review="grant" data-athlete-id="'+esc(a.id)+'">Issue dashboard access</button></div>'
            :'<div class="athlete-admin-meta">Registration: '+esc(a.registration_status)+'</div>';
      return '<article class="athlete-admin-card" data-search="'+esc([a.full_name,a.nickname,a.student_number,a.class_name,a.email,a.whatsapp_number].join(' ').toLowerCase())+'">'
        +'<div class="athlete-admin-head"><div><h3>'+esc(a.full_name)+'</h3>'+(a.nickname?'<div class="athlete-admin-meta">P.K.A. '+esc(a.nickname)+'</div>':'')+'<div class="athlete-admin-meta">'+esc(a.class_name)+' · '+esc(a.student_number||'Football roster')+' · '+(a.source==='football_roster'?'Football roster':'Self-registration')+'</div></div>'
        +'<span class="tag '+(isPending?'pending':'good')+'">'+esc(a.registration_status)+'</span></div>'
        +'<div class="athlete-admin-contact">'+(a.email?'<a href="mailto:'+esc(a.email)+'">'+esc(a.email)+'</a>':'')
        +(phone?'<a href="https://wa.me/'+esc(phone)+'" target="_blank" rel="noopener">WhatsApp '+esc(a.whatsapp_number)+'</a>':'')+'</div>'
        +'<div class="athlete-admin-sports">'+sports+'</div>'+actions+'</article>';
    }).join(''):'<div class="empty"><b>No athlete registrations found.</b><p>New registrations will appear here when athletes submit them.</p></div>';
    if(!loaded&&!records.length)setStatus('No athlete registrations have been submitted yet.');
    else setStatus('Showing '+visible.length+' of '+records.length+' athlete registrations.');
  }
  function dateTime(value){
    var d=new Date(value);
    return Number.isFinite(d.getTime())?d.toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Date TBC';
  }
  function fillSportOptions(){
    var options=Object.keys({
      football:1,basketball:1,volleyball:1,badminton:1,lawn_tennis:1,table_tennis:1,
      swimming:1,chess:1,scrabble:1,ludo:1,console_games:1,handball:1,athletics:1,other:1
    }).map(function(key){return '<option value="'+key+'">'+esc(sportLabels(key))+'</option>';}).join('');
    if($('trainingSport'))$('trainingSport').innerHTML=options;
    if($('competitionSport'))$('competitionSport').innerHTML=options;
  }
  function renderProgramming(){
    if(!programmingPanel)return;
    $('adminTrainingList').innerHTML=programming.training.length?programming.training.map(function(row){
      return '<article class="athlete-programming-item"><b>'+esc(row.title)+'</b><small>'+esc(sportLabels(row.sport_key))+' · '+esc(dateTime(row.starts_at))+' · '+esc(row.venue||'Venue TBC')+' · '+esc(row.status)+'</small>'+(row.description?'<p>'+esc(row.description)+'</p>':'')+'</article>';
    }).join(''):'<p class="muted">No training sessions published yet.</p>';
    $('adminCompetitionList').innerHTML=programming.competitions.length?programming.competitions.map(function(row){
      return '<article class="athlete-programming-item"><b>'+esc(row.name)+'</b><small>'+esc(sportLabels(row.sport_key))+' · '+esc(dateTime(row.starts_at))+' · '+esc(row.venue||'Venue TBC')+' · '+esc(row.status)+'</small>'+(row.description?'<p>'+esc(row.description)+'</p>':'')+(row.registration_url?'<p><a href="'+esc(row.registration_url)+'" target="_blank" rel="noopener">Registration link ↗</a></p>':'')+'</article>';
    }).join(''):'<p class="muted">No upcoming competitions published yet.</p>';
    $('adminSuggestionList').innerHTML=programming.suggestions.length?programming.suggestions.map(function(row){
      var person=Array.isArray(row.sports_athletes)?row.sports_athletes[0]:row.sports_athletes;
      return '<article class="athlete-programming-item" data-suggestion-id="'+esc(row.id)+'"><b>'+esc(row.subject)+'</b><small>'+esc(person&&person.full_name||'Athlete')+' · '+esc(person&&person.class_name||'')+' · '+esc(row.category)+' · '+esc(dateTime(row.created_at))+'</small><p>'+esc(row.message)+'</p><select data-suggestion-status aria-label="Suggestion status"><option value="new" '+(row.status==='new'?'selected':'')+'>New</option><option value="reviewing" '+(row.status==='reviewing'?'selected':'')+'>Reviewing</option><option value="resolved" '+(row.status==='resolved'?'selected':'')+'>Resolved</option><option value="closed" '+(row.status==='closed'?'selected':'')+'>Closed</option></select><textarea data-suggestion-note rows="2" maxlength="1000" placeholder="Optional response for the athlete">'+esc(row.admin_note||'')+'</textarea><button type="button" data-save-suggestion>Update suggestion</button></article>';
    }).join(''):'<p class="muted">No athlete suggestions have been submitted yet.</p>';
  }
  async function loadProgramming(){
    if(!programmingPanel)return;
    try{
      fillSportOptions();
      var result=await call('admin-programming-list');
      programming=result;
      programmingPanel.hidden=false;
      renderProgramming();
    }catch(error){
      programmingPanel.hidden=true;
      console.warn('Athlete programming tools unavailable:',error);
    }
  }
  function dateToIso(value){return value?new Date(value).toISOString():null;}
  if($('trainingPublishForm')){
    $('trainingPublishForm').addEventListener('submit',async function(event){
      event.preventDefault();
      var button=$('publishTrainingButton');button.disabled=true;
      try{
        await call('save-training',{
          sport_key:$('trainingSport').value,title:$('trainingTitle').value.trim(),
          starts_at:dateToIso($('trainingStarts').value),ends_at:dateToIso($('trainingEnds').value),
          venue:$('trainingVenue').value.trim(),description:$('trainingDescription').value.trim()
        });
        $('trainingPublishForm').reset();fillSportOptions();
        $('athleteProgrammingStatus').textContent='Training session published to approved athletes in that sport.';
        await loadProgramming();
      }catch(error){$('athleteProgrammingStatus').textContent=error.message||'Could not publish training session.';}
      finally{button.disabled=false;}
    });
    $('competitionPublishForm').addEventListener('submit',async function(event){
      event.preventDefault();
      var button=$('publishCompetitionButton');button.disabled=true;
      try{
        await call('save-competition',{
          sport_key:$('competitionSport').value,name:$('competitionTitle').value.trim(),
          starts_at:dateToIso($('competitionStarts').value),registration_deadline:dateToIso($('competitionDeadline').value),
          venue:$('competitionVenue').value.trim(),registration_url:$('competitionLink').value.trim(),
          description:$('competitionDescription').value.trim(),status:$('competitionStatus').value
        });
        $('competitionPublishForm').reset();fillSportOptions();
        $('athleteProgrammingStatus').textContent='Competition published to approved athletes in that sport.';
        await loadProgramming();
      }catch(error){$('athleteProgrammingStatus').textContent=error.message||'Could not publish competition.';}
      finally{button.disabled=false;}
    });
    $('adminSuggestionList').addEventListener('click',async function(event){
      var button=event.target.closest('[data-save-suggestion]');
      if(!button)return;
      var card=button.closest('[data-suggestion-id]');button.disabled=true;
      try{
        await call('update-suggestion',{
          id:card.dataset.suggestionId,status:card.querySelector('[data-suggestion-status]').value,
          admin_note:card.querySelector('[data-suggestion-note]').value.trim()
        });
        $('athleteProgrammingStatus').textContent='Suggestion updated. The athlete will see your response in their dashboard.';
        await loadProgramming();
      }catch(error){$('athleteProgrammingStatus').textContent=error.message||'Could not update suggestion.';button.disabled=false;}
    });
  }
  async function load(){
    if(!db){panel.hidden=true;return;}
    try{
      var result=await call('admin-list');
      panel.hidden=false;
      records=result.athletes||[];
      loaded=true;
      render();
      await loadProgramming();
    }catch(error){
      panel.hidden=true;
      if(/only sports administrators|authorised sports directorate/i.test(error.message))return;
      console.warn('Athlete registration review unavailable:',error);
    }
  }
  $('athleteRegistrySearch').addEventListener('input',render);
  $('athleteRegistryList').addEventListener('click',async function(event){
    var saveSport=event.target.closest('[data-save-sport-details]');
    if(saveSport){
      var row=saveSport.closest('[data-athlete-sport-row]');
      saveSport.disabled=true;
      setStatus('Saving team and position details…');
      try{
        var result=await call('update-sport-details',{
          athlete_id:row.dataset.athleteId,
          sport_key:row.dataset.sportKey,
          team_name:row.querySelector('[data-team-name]').value.trim(),
          playing_position:row.querySelector('[data-playing-position]').value.trim()
        });
        setStatus(result.message||'Athlete team and position saved.');
        await load();
      }catch(error){
        setStatus(error.message||'Could not save athlete details.',true);
        saveSport.disabled=false;
      }
      return;
    }

    var button=event.target.closest('[data-athlete-review]');
    if(!button)return;
    var decision=button.dataset.athleteReview;
    var athleteId=button.dataset.athleteId;
    var label=button.closest('.athlete-admin-card').querySelector('h3').textContent;
    if(decision==='reject'&&!confirm('Reject the pending sport registrations for '+label+'?'))return;
    if(decision==='grant'&&!confirm('Issue athlete dashboard access to '+label+' using the registered email address?'))return;
    button.disabled=true;
    setStatus(decision==='approve'?'Approving athlete registration…':decision==='grant'?'Issuing athlete dashboard access…':'Rejecting pending sports…');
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
      else if(event==='SIGNED_OUT'){panel.hidden=true;records=[];loaded=false;if(programmingPanel)programmingPanel.hidden=true;}
    });
  }
})();