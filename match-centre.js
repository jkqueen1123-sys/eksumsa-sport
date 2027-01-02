(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.supabase&&cfg.url&&cfg.publishableKey?window.supabase.createClient(cfg.url,cfg.publishableKey):null;
  var matches=[],view='all',sport='all',search='',channel=null,loading=false;
  var $=function(id){return document.getElementById(id);};
  var sportLabels={football:'Football',basketball:'Basketball',volleyball:'Volleyball',badminton:'Badminton',lawn_tennis:'Lawn Tennis',table_tennis:'Table Tennis',swimming:'Swimming',chess:'Chess',scrabble:'Scrabble',ludo:'Ludo',console_games:'Console Games',handball:'Handball',athletics:'Athletics',other:'Sport'};
  var kickoffTime=function(m){var value=new Date(m.kickoff_at).getTime();return Number.isFinite(value)?value:0;};
  var isStaleLive=function(m){
    if(!['live','half_time'].includes(m.status))return false;
    var kickoff=kickoffTime(m),now=Date.now();
    if(!kickoff)return false;
    if(kickoff>now+10*60*1000)return true;
    return !m.clock_running&&now-kickoff>6*60*60*1000;
  };
  var isPastScheduled=function(m){return m.status==='scheduled'&&kickoffTime(m)>0&&Date.now()-kickoffTime(m)>3*60*60*1000;};
  var isFutureFullTime=function(m){return m.status==='full_time'&&kickoffTime(m)>Date.now()+30*60*1000;};
  var isLive=function(m){return ['live','half_time'].includes(m.status)&&!isStaleLive(m);};
  var isUpcoming=function(m){return m.status==='scheduled'&&!isPastScheduled(m);};
  var needsAttention=function(m){return isStaleLive(m)||isPastScheduled(m)||isFutureFullTime(m);};
  var isResult=function(m){return ['postponed','abandoned'].includes(m.status)||(m.status==='full_time'&&!isFutureFullTime(m));};
  function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function statusLabel(m){if(needsAttention(m))return 'Update needed';return ({scheduled:'Upcoming',live:'Live',half_time:'Half-time',full_time:'Full-time',postponed:'Postponed',abandoned:'Abandoned'})[m.status]||String(m.status||'').replace(/_/g,' ');}
  function isSuperCup(m){
    return !!m&&(
      String(m.competition||'').toLowerCase().includes('super cup')||
      (String(m.home_team||'').toLowerCase()==='supa strikas'&&String(m.away_team||'').toLowerCase()==='excelsiors fc')
    );
  }
  function formatDate(value,withTime){
    if(!value)return 'Date to be confirmed';
    var d=new Date(value);
    if(!Number.isFinite(d.getTime()))return 'Date to be confirmed';
    var options=withTime
      ?{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Africa/Lagos'}
      :{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'Africa/Lagos'};
    return d.toLocaleString('en-GB',options);
  }
  function renderFeaturedMatch(){
    var host=$('mcFeaturedMatch');
    if(!host)return;
    var fixture=matches.find(function(m){return isSuperCup(m)&&(isUpcoming(m)||isLive(m));});
    if(!fixture){host.hidden=true;return;}
    $('mcFeaturedMatchLink').href='/match.html?id='+encodeURIComponent(fixture.id);
    $('mcFeaturedCompetition').textContent=String(fixture.competition||'EKSUMSA Super Cup').toUpperCase()+' FINAL';
    $('mcFeaturedHome').textContent=fixture.home_team;
    $('mcFeaturedAway').textContent=fixture.away_team;
    $('mcFeaturedHomeCrest').textContent=initials(fixture.home_team);
    $('mcFeaturedAwayCrest').textContent=initials(fixture.away_team);
    $('mcFeaturedDate').textContent=new Date(fixture.kickoff_at).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Africa/Lagos'});
    $('mcFeaturedTime').textContent=new Date(fixture.kickoff_at).toLocaleTimeString('en-GB',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Africa/Lagos'});
    $('mcFeaturedVenue').textContent=fixture.venue||'Venue to be confirmed';
    var kicker=host.querySelector('.mc-featured-kicker');
    if(kicker)kicker.innerHTML=isLive(fixture)?'<i></i> Live now · Featured match':'<i></i> Featured fixture · Next up';
    host.hidden=false;
  }
  function initials(team){
    return String(team||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(function(x){return x.slice(0,1);}).join('').toUpperCase()||'E';
  }
  function clockText(m){
    var minute=Number(m.clock_minute||0),added=Number(m.clock_added_time||0);
    if(m.clock_running&&m.clock_updated_at){
      var elapsed=Math.max(0,Math.floor((Date.now()-new Date(m.clock_updated_at).getTime())/60000));
      if(added>0)added+=elapsed;else minute+=elapsed;
    }
    return minute+(added?'+'+added:'')+"'";
  }
  function matchCard(m,index){
    var live=isLive(m),attention=needsAttention(m),scheduled=isUpcoming(m),statusClass=attention?'attention':live?'live':scheduled?'upcoming':m.status;
    var center=scheduled?'<strong class="vs">VS</strong><small>'+esc(formatDate(m.kickoff_at,true))+'</small>'
      :'<strong>'+Number(m.home_score||0)+' – '+Number(m.away_score||0)+'</strong><small>'+(live?esc(clockText(m)):esc(attention?'Awaiting staff update':statusLabel(m)))+'</small>';
    return '<a class="mc-match-card '+(live?'is-live':'')+(attention?' needs-attention':'')+'" href="/match.html?id='+encodeURIComponent(m.id)+'" style="animation-delay:'+Math.min(index*35,210)+'ms">'
      +'<div class="mc-match-top"><span class="mc-match-comp">'+esc(sportLabels[m.sport]||'Sport')+' · '+esc(m.competition||'Competition')+'</span><span class="mc-status '+statusClass+'">'+esc(statusLabel(m))+'</span></div>'
      +'<div class="mc-match-body"><div class="mc-side"><span class="mc-crest">'+esc(initials(m.home_team))+'</span><span class="mc-team-name">'+esc(m.home_team)+'</span></div>'
      +'<div class="mc-score">'+center+'</div><div class="mc-side away"><span class="mc-crest">'+esc(initials(m.away_team))+'</span><span class="mc-team-name">'+esc(m.away_team)+'</span></div></div>'
      +'<div class="mc-match-bottom"><span>'+esc(m.venue||formatDate(m.kickoff_at,false))+'</span><span class="mc-card-arrow">↗</span></div></a>';
  }
  function empty(title,body){
    return '<div class="mc-empty"><div class="mc-empty-icon"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.5"/><path d="M12 7v5l3 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></div><h3>'+esc(title)+'</h3><p>'+esc(body)+'</p></div>';
  }
  function matchesFor(group){
    var rows=matches.filter(function(m){
      if(group==='live')return isLive(m);
      if(group==='attention')return needsAttention(m);
      if(group==='upcoming')return isUpcoming(m);
      if(group==='results')return isResult(m);
      return true;
    });
    if(sport!=='all')rows=rows.filter(function(m){return m.sport===sport;});
    if(search){
      var q=search.toLowerCase();
      rows=rows.filter(function(m){return [m.home_team,m.away_team,m.competition,m.venue,sportLabels[m.sport]].join(' ').toLowerCase().includes(q);});
    }
    rows.sort(function(a,b){
      if(group==='upcoming'){
        if(isSuperCup(a)!==isSuperCup(b))return isSuperCup(a)?-1:1;
        return new Date(a.kickoff_at)-new Date(b.kickoff_at);
      }
      if(group==='results')return new Date(b.kickoff_at)-new Date(a.kickoff_at);
      var av=isLive(a)?0:isUpcoming(a)?1:needsAttention(a)?2:3,bv=isLive(b)?0:isUpcoming(b)?1:needsAttention(b)?2:3;
      if(av!==bv)return av-bv;
      return av===1?new Date(a.kickoff_at)-new Date(b.kickoff_at):new Date(b.kickoff_at)-new Date(a.kickoff_at);
    });
    return rows;
  }
  function section(title,meta,rows,group){
    if(!rows.length)return '';
    return '<section class="mc-section" id="section-'+group+'"><div class="mc-section-head"><div class="mc-section-title"><h2>'+esc(title)+'</h2><small>'+esc(meta)+'</small></div></div><div class="mc-match-grid">'+rows.map(matchCard).join('')+'</div></section>';
  }
  function render(){
    renderFeaturedMatch();
    var all=matchesFor('all'),live=matchesFor('live'),upcoming=matchesFor('upcoming'),attention=matchesFor('attention'),results=matchesFor('results');
    $('hubLiveCount').textContent=String(matches.filter(isLive).length);
    $('hubUpcomingCount').textContent=String(matches.filter(isUpcoming).length);
    $('hubResultsCount').textContent=String(matches.filter(isResult).length);
    $('allCount').textContent=String(matches.length);
    $('liveTabCount').textContent=String(matches.filter(isLive).length);
    $('upcomingTabCount').textContent=String(matches.filter(isUpcoming).length);
    $('resultsTabCount').textContent=String(matches.filter(isResult).length);
    document.querySelectorAll('[data-view]').forEach(function(button){
      button.classList.toggle('active',button.dataset.view===view);
      button.setAttribute('aria-selected',String(button.dataset.view===view));
    });
    var html='';
    if(view==='all')html=section('Live now','HAPPENING NOW',live,'live')
      +section('Upcoming fixtures','NEXT ON THE CALENDAR',upcoming,'upcoming')
      +section('Awaiting match update','STATUS CONFIRMATION',attention,'attention')
      +section('Latest results','COMPLETED & FINAL',results,'results');
    else if(view==='live')html=section('Live matches','HAPPENING NOW',live,'live');
    else if(view==='upcoming')html=section('Upcoming fixtures','NEXT ON THE CALENDAR',upcoming,'upcoming');
    else html=section('Latest results','COMPLETED & FINAL',results,'results');
    $('matchHubContent').innerHTML=html||empty(search||sport!=='all'?'No matches found':'No fixtures available yet',search||sport!=='all'?'Try another search or sport filter.':'Fixtures appear here once they are published by the Sports Committee. Upcoming fixtures are listed before kick-off; choose any match to open its full match centre.');
    $('hubUpdated').textContent='Updated '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
  }
  async function load(){
    if(!db){$('matchHubContent').innerHTML='<div class="mc-load-error">The match centre could not connect. Refresh the page to try again.</div>';return;}
    if(loading)return;loading=true;
    try{
      var result=await db.from('sports_matches').select('id,competition,sport,home_team,away_team,venue,kickoff_at,status,home_score,away_score,is_published,clock_minute,clock_added_time,clock_running,clock_updated_at')
        .eq('is_published',true).order('kickoff_at',{ascending:false}).limit(300);
      if(result.error)throw result.error;
      matches=result.data||[];
      render();
    }catch(error){
      console.error('Public match centre:',error);
      $('matchHubContent').innerHTML='<div class="mc-load-error">Fixtures could not be loaded just now. Please refresh the page.</div>';
      $('hubUpdated').textContent='Connection issue';
    }finally{loading=false;}
  }
  document.querySelectorAll('[data-view]').forEach(function(button){
    button.addEventListener('click',function(){view=button.dataset.view;render();});
  });
  $('hubSearch').addEventListener('input',function(){search=this.value.trim();render();});
  $('sportFilter').addEventListener('change',function(){sport=this.value;render();});
  $('hubYear').textContent=String(new Date().getFullYear());
  if(db){
    channel=db.channel('eksumsa-public-match-list')
      .on('postgres_changes',{event:'*',schema:'public',table:'sports_matches'},load)
      .subscribe();
  }
  load();
  window.setInterval(function(){if(matches.some(isLive))render();},15000);
})();