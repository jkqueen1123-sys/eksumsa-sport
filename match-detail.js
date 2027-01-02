(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.supabase&&cfg.url&&cfg.publishableKey?window.supabase.createClient(cfg.url,cfg.publishableKey):null;
  var params=new URLSearchParams(location.search),matchId=params.get('id');
  var match=null,events=[],stats=[],lineups=[],tab='overview',channel=null,busy=false;
  var $=function(id){return document.getElementById(id);};
  var sportNames={football:'Football',basketball:'Basketball',volleyball:'Volleyball',badminton:'Badminton',lawn_tennis:'Lawn Tennis',table_tennis:'Table Tennis',swimming:'Swimming',chess:'Chess',scrabble:'Scrabble',ludo:'Ludo',console_games:'Console Games',handball:'Handball',athletics:'Athletics',other:'Sport'};
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function formatDate(value,options){
    if(!value)return 'To be confirmed';
    var d=new Date(value);if(!Number.isFinite(d.getTime()))return 'To be confirmed';
    return d.toLocaleString('en-GB',options||{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
  }
  function initials(v){return String(v||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(function(x){return x.slice(0,1);}).join('').toUpperCase()||'E';}
  function needsStatusUpdate(){
    if(!match)return false;
    var kickoff=new Date(match.kickoff_at).getTime(),now=Date.now();
    if(!Number.isFinite(kickoff)||kickoff<=0)return false;
    if(['live','half_time'].includes(match.status)){
      if(kickoff>now+10*60*1000)return true;
      return !match.clock_running&&now-kickoff>6*60*60*1000;
    }
    if(match.status==='scheduled')return now-kickoff>3*60*60*1000;
    if(match.status==='full_time')return kickoff>now+30*60*1000;
    return false;
  }
  function statusLabel(status){return needsStatusUpdate()?'Awaiting status update':({scheduled:'Upcoming fixture',live:'Live now',half_time:'Half-time',full_time:'Full-time',postponed:'Postponed',abandoned:'Abandoned'})[status]||String(status||'').replace(/_/g,' ');}
  function liveClock(){
    if(!match)return '';
    if(match.status==='half_time')return 'Half-time';
    if(match.status==='full_time')return 'Full-time';
    var minute=Number(match.clock_minute||0),added=Number(match.clock_added_time||0);
    if(match.clock_running&&match.clock_updated_at){
      var elapsed=Math.max(0,Math.floor((Date.now()-new Date(match.clock_updated_at).getTime())/60000));
      if(added>0)added+=elapsed;else minute+=elapsed;
    }
    return minute+(added?'+'+added:'')+"'";
  }
  function statusClass(){return needsStatusUpdate()?'attention':match.status==='live'||match.status==='half_time'?'live':match.status==='scheduled'?'upcoming':match.status;}
  function scoreContent(){
    if(match.status==='scheduled'&&!needsStatusUpdate())return '<strong class="vs">VS</strong><small>'+esc(formatDate(match.kickoff_at,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))+'</small>';
    return '<strong>'+Number(match.home_score||0)+' – '+Number(match.away_score||0)+'</strong><small>'+esc(needsStatusUpdate()?'Awaiting staff update':match.status==='live'?liveClock():statusLabel(match.status))+'</small>';
  }
  function renderHeader(){
    var sport=sportNames[match.sport]||'Sport';
    $('detailBreadcrumb').textContent=match.home_team+' v '+match.away_team;
    $('detailCompetition').textContent=sport+' · '+(match.competition||'Competition');
    $('detailStatus').className='mc-status '+statusClass();
    $('detailStatus').textContent=statusLabel(match.status);
    $('detailScoreboard').innerHTML=
      '<div class="mc-score-team"><span class="mc-big-crest">'+esc(initials(match.home_team))+'</span><span class="mc-big-team-name">'+esc(match.home_team)+'</span></div>'
      +'<div class="mc-score-center">'+scoreContent()+'</div>'
      +'<div class="mc-score-team away"><span class="mc-big-crest">'+esc(initials(match.away_team))+'</span><span class="mc-big-team-name">'+esc(match.away_team)+'</span></div>';
    var meta=[formatDate(match.kickoff_at,{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'}),match.venue||'Venue to be confirmed',match.competition||'Competition']
      .filter(Boolean);
    $('detailMeta').innerHTML=meta.map(function(value,i){return (i?'<i></i>':'')+'<span>'+esc(value)+'</span>';}).join('');
    document.title=match.home_team+' v '+match.away_team+' | EKSUMSA Sports';
  }
  function eventLabel(type){
    return ({goal:'Goal',own_goal:'Own goal',penalty:'Penalty',penalty_missed:'Penalty missed',yellow_card:'Yellow card',red_card:'Red card',substitution:'Substitution',shot:'Shot',save:'Save',commentary:'Commentary',point:'Point',try:'Try',set:'Set',period:'Period',result:'Result'})[type]||String(type||'Update').replace(/_/g,' ').replace(/\b\w/g,function(x){return x.toUpperCase();});
  }
  function eventSymbol(type){
    return ({goal:'⚽',own_goal:'OG',penalty:'P',penalty_missed:'×',yellow_card:'YC',red_card:'RC',substitution:'↔',save:'GK',point:'+',try:'T',set:'S'})[type]||'•';
  }
  function eventRows(rows){
    if(!rows.length)return '<div class="mc-empty"><h3>No match updates yet</h3><p>Official commentary and match events will appear here as the staff desk records them.</p></div>';
    return '<div class="mc-timeline">'+rows.map(function(e){
      var team=e.team_side==='home'?match.home_team:e.team_side==='away'?match.away_team:e.team_side;
      var people=[e.player_name,e.secondary_player_name].filter(Boolean).join(' · ');
      return '<article class="mc-timeline-row"><span class="mc-event-mark">'+esc(eventSymbol(e.event_type))+'</span><div class="mc-event-copy"><small>'+esc(e.minute_label||'Update')+' · '+esc(eventLabel(e.event_type))+(team&&team!=='neutral'?' · '+esc(team):'')+'</small>'+(people?'<b>'+esc(people)+'</b>':'')+'<p>'+esc(e.body||'')+'</p></div></article>';
    }).join('')+'</div>';
  }
  function recentEvents(limit){
    var rows=events.slice().sort(function(a,b){return new Date(b.created_at)-new Date(a.created_at);});
    return limit?rows.slice(0,limit):rows;
  }
  function infoItem(label,value){return '<div class="mc-summary-item"><span>'+esc(label)+'</span><b>'+esc(value||'—')+'</b></div>';}
  function renderOverview(){
    var latest=recentEvents(5);
    return '<div class="mc-overview-grid"><section class="mc-panel"><h2 class="mc-panel-title">Match timeline <span class="mc-panel-kicker">'+events.length+' updates</span></h2>'+eventRows(latest)+(events.length>5?'<p class="mc-table-note"><button class="mc-inline-link" type="button" data-go-tab="commentary">View full commentary →</button></p>':'')+'</section>'
      +'<aside class="mc-panel"><h2 class="mc-panel-title">Match information</h2><div class="mc-summary-list">'
      +infoItem('Competition',match.competition)+infoItem('Sport',sportNames[match.sport]||'Sport')+infoItem('Date & time',formatDate(match.kickoff_at))+infoItem('Venue',match.venue||'To be confirmed')+infoItem('Match status',statusLabel(match.status))
      +'</div></aside></div>';
  }
  function renderLineups(){
    if(!lineups.length){
      return '<div class="mc-lineup-empty"><div class="mc-lineup-empty-mark"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.5"/><circle cx="16" cy="8" r="3" stroke="currentColor" stroke-width="1.5"/><path d="M2.5 20v-1.5A4.5 4.5 0 0 1 7 14h2a4.5 4.5 0 0 1 4.5 4.5V20m-1.5 0v-1.5A4.5 4.5 0 0 1 16.5 14h.5a4.5 4.5 0 0 1 4.5 4.5V20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></div><h3>Lineups not published yet</h3><p>The official team sheets will appear here once match staff publish the starting players and substitutes.</p></div>';
    }
    function teamPanel(side,name){
      var rows=lineups.filter(function(p){return p.team_side===side;});
      var starters=rows.filter(function(p){return p.lineup_role==='starter';});
      var subs=rows.filter(function(p){return p.lineup_role==='substitute';});
      function group(title,items){
        if(!items.length)return '<div class="mc-lineup-group-empty">'+(title==='Starting lineup'?'Starting lineup not published yet':'No substitutes published yet')+'</div>';
        return '<section class="mc-lineup-group"><h3>'+esc(title)+' <small>'+items.length+'</small></h3><ol>'+items.map(function(p){
          return '<li><span class="mc-lineup-number">'+(p.shirt_number==null?'—':esc(p.shirt_number))+'</span><span class="mc-lineup-player"><b>'+esc(p.player_name)+'</b><small>'+esc(p.position||'')+'</small></span></li>';
        }).join('')+'</ol></section>';
      }
      return '<section class="mc-lineup-team"><header class="mc-lineup-team-head"><span class="mc-lineup-team-mark">'+esc(initials(name))+'</span><div><h2>'+esc(name)+'</h2><small>'+rows.length+' players named</small></div></header>'+group('Starting lineup',starters)+group('Substitutes',subs)+'</section>';
    }
    return '<div class="mc-lineup-grid">'+teamPanel('home',match.home_team)+teamPanel('away',match.away_team)+'</div><p class="mc-table-note">Official team sheets published by EKSUMSA match staff. Lineups may be updated before kick-off.</p>';
  }
  function renderCommentary(){return '<section class="mc-panel"><h2 class="mc-panel-title">Match commentary <span class="mc-panel-kicker">Oldest to newest</span></h2>'+eventRows(events.slice().sort(function(a,b){return new Date(a.created_at)-new Date(b.created_at);} ))+'</section>';}
  function renderStats(){
    if(match.sport!=='football')return '<div class="mc-lineup-empty"><h3>Sport-specific statistics</h3><p>Detailed '+esc(sportNames[match.sport]||'sport')+' statistics are not part of the current public match report. Score changes and official event updates remain available in Commentary.</p></div>';
    var home=stats.find(function(s){return s.team_side==='home';})||{},away=stats.find(function(s){return s.team_side==='away';})||{};
    var metrics=[
      ['Possession',home.possession_pct,away.possession_pct,'%'],
      ['Shots',home.shots,away.shots,''],
      ['Shots on target',home.shots_on_target,away.shots_on_target,''],
      ['Corners',home.corners,away.corners,''],
      ['Fouls',home.fouls,away.fouls,''],
      ['Offsides',home.offsides,away.offsides,''],
      ['Saves',home.saves,away.saves,''],
      ['Yellow cards',home.yellow_cards,away.yellow_cards,''],
      ['Red cards',home.red_cards,away.red_cards,'']
    ];
    var available=metrics.filter(function(row){return Number(row[1]||0)!==0||Number(row[2]||0)!==0;});
    if(!available.length)return '<div class="mc-lineup-empty"><h3>Statistics not recorded yet</h3><p>Detailed statistics will appear here when they are added to the official match report. Check Commentary for recorded match events.</p></div>';
    return '<section class="mc-panel"><h2 class="mc-panel-title">Match statistics <span class="mc-panel-kicker">'+esc(match.home_team)+' · '+esc(match.away_team)+'</span></h2><div class="mc-stat-list">'+available.map(function(row){
      var a=Number(row[1]||0),b=Number(row[2]||0),max=Math.max(a,b,1),pa=a/max*100,pb=b/max*100;
      return '<div><div class="mc-stat-row"><b class="mc-stat-number home">'+esc(a)+esc(row[3])+'</b><span class="mc-stat-label">'+esc(row[0])+'</span><b class="mc-stat-number away">'+esc(b)+esc(row[3])+'</b></div><div class="mc-stat-bars"><i class="home" style="width:'+pa+'%"></i><i class="away" style="width:'+pb+'%"></i></div></div>';
    }).join('')+'</div></section>';
  }
  async function renderTable(){
    if(match.sport!=='football')return '<div class="mc-lineup-empty"><h3>Competition table not available</h3><p>Automatic league tables are currently supported for football competitions only.</p></div>';
    var result=await db.from('sports_matches').select('home_team,away_team,home_score,away_score,status,is_published')
      .eq('is_published',true).eq('sport','football').eq('competition',match.competition).eq('status','full_time').limit(400);
    if(result.error)throw result.error;
    var rows=result.data||[],table={};
    rows.forEach(function(m){
      [[m.home_team,Number(m.home_score||0),Number(m.away_score||0)],[m.away_team,Number(m.away_score||0),Number(m.home_score||0)]].forEach(function(item){
        var name=item[0];
        if(!table[name])table[name]={team:name,p:0,w:0,d:0,l:0,gf:0,ga:0,pts:0};
        var t=table[name];t.p++;t.gf+=item[1];t.ga+=item[2];
        if(item[1]>item[2]){t.w++;t.pts+=3;}else if(item[1]===item[2]){t.d++;t.pts++;}else t.l++;
      });
    });
    var standings=Object.keys(table).map(function(k){var t=table[k];t.gd=t.gf-t.ga;return t;})
      .sort(function(a,b){return b.pts-a.pts||b.gd-a.gd||b.gf-a.gf||a.team.localeCompare(b.team);});
    if(!standings.length)return '<div class="mc-lineup-empty"><h3>Table taking shape</h3><p>The competition table will appear after the first completed and published football fixtures in '+esc(match.competition)+'.</p></div>';
    return '<section class="mc-panel"><h2 class="mc-panel-title">Competition table <span class="mc-panel-kicker">'+esc(match.competition)+'</span></h2><div class="mc-table-wrap"><table class="mc-table"><thead><tr><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr></thead><tbody>'+standings.map(function(t,i){
      var current=t.team===match.home_team||t.team===match.away_team;
      return '<tr class="'+(current?'current':'')+'"><td><span class="position">'+(i+1)+'</span>'+esc(t.team)+'</td><td>'+t.p+'</td><td>'+t.w+'</td><td>'+t.d+'</td><td>'+t.l+'</td><td>'+t.gf+'</td><td>'+t.ga+'</td><td>'+((t.gd>0?'+':'')+t.gd)+'</td><td><b>'+t.pts+'</b></td></tr>';
    }).join('')+'</tbody></table></div><p class="mc-table-note">Overall table calculated from completed, published football matches in this competition (win = 3 points; draw = 1). Group-specific tables require group assignments in the fixture data.</p></section>';
  }
  async function renderTab(){
    if(!match)return;
    document.querySelectorAll('[data-tab]').forEach(function(button){
      button.classList.toggle('active',button.dataset.tab===tab);
      button.setAttribute('aria-selected',String(button.dataset.tab===tab));
    });
    var content=$('detailContent');
    content.innerHTML='<div class="mc-skeleton"></div>';
    try{
      var html;
      if(tab==='overview')html=renderOverview();
      else if(tab==='lineups')html=renderLineups();
      else if(tab==='commentary')html=renderCommentary();
      else if(tab==='stats')html=renderStats();
      else if(tab==='table')html=await renderTable();
      else html=renderOverview();
      content.innerHTML='<div class="mc-tab-panel">'+html+'</div>';
    }catch(error){
      console.error('Match tab:',error);
      content.innerHTML='<div class="mc-load-error">This match section could not be loaded. Please try again.</div>';
    }
  }
  async function loadMatch(){
    if(!db){$('detailContent').innerHTML='<div class="mc-load-error">Match information is temporarily unavailable.</div>';return;}
    if(!matchId){$('detailContent').innerHTML='<div class="mc-empty"><h3>Match not found</h3><p>Open a match from the fixtures and results page.</p><a class="mc-section-link" href="/match-center.html">Back to all fixtures ↗</a></div>';return;}
    if(busy)return;busy=true;
    try{
      var matchResult=await db.from('sports_matches').select('id,competition,sport,home_team,away_team,venue,kickoff_at,status,clock_minute,clock_added_time,clock_running,clock_updated_at,home_score,away_score,is_published')
        .eq('id',matchId).eq('is_published',true).maybeSingle();
      if(matchResult.error)throw matchResult.error;
      if(!matchResult.data){
        match=null;
        $('detailContent').innerHTML='<div class="mc-empty"><h3>This match is not available</h3><p>The fixture may have been removed or is not published for public viewing.</p><a class="mc-section-link" href="/match-center.html">Back to all fixtures ↗</a></div>';
        $('detailScoreboard').innerHTML='';
        return;
      }
      match=matchResult.data;
      var results=await Promise.all([
        db.from('sports_match_events').select('id,match_id,event_type,team_side,minute_label,player_name,secondary_player_name,body,created_at').eq('match_id',matchId).order('created_at',{ascending:true}).limit(500),
        db.from('sports_match_team_stats').select('match_id,team_side,possession_pct,shots,shots_on_target,corners,fouls,offsides,saves,yellow_cards,red_cards').eq('match_id',matchId),
        db.from('sports_match_lineups').select('id,match_id,team_side,player_name,shirt_number,position,lineup_role,sort_order,created_at').eq('match_id',matchId).order('team_side',{ascending:true}).order('lineup_role',{ascending:true}).order('sort_order',{ascending:true}).order('created_at',{ascending:true})
      ]);
      var failed=results.find(function(r){return r.error;});if(failed)throw failed.error;
      events=results[0].data||[];stats=results[1].data||[];lineups=results[2].data||[];
      renderHeader();await renderTab();
    }catch(error){
      console.error('Match detail load:',error);
      $('detailContent').innerHTML='<div class="mc-load-error">Match details could not be loaded just now. Please refresh the page.</div>';
    }finally{busy=false;}
  }
  document.querySelectorAll('[data-tab]').forEach(function(button){
    button.addEventListener('click',function(){
      tab=button.dataset.tab;
      history.replaceState(null,'',location.pathname+location.search+'#'+tab);
      renderTab();
    });
  });
  $('detailContent').addEventListener('click',function(event){
    var button=event.target.closest('[data-go-tab]');if(!button)return;
    tab=button.dataset.goTab;
    history.replaceState(null,'',location.pathname+location.search+'#'+tab);
    renderTab();
    $('detailTabs').scrollIntoView({behavior:'smooth',block:'nearest'});
  });
  $('shareMatch').addEventListener('click',async function(){
    var url=location.href;
    try{
      if(navigator.share)await navigator.share({title:document.title,url:url});
      else if(navigator.clipboard){await navigator.clipboard.writeText(url);this.textContent='Link copied ✓';}
      else{this.textContent='Copy the page address to share';}
    }catch(error){if(error.name!=='AbortError')this.textContent='Unable to share right now';}
  });
  $('detailYear').textContent=String(new Date().getFullYear());
  var hashTab=location.hash.replace('#','');
  if(['overview','lineups','commentary','stats','table'].includes(hashTab))tab=hashTab;
  if(db&&matchId){
    channel=db.channel('eksumsa-match-detail-'+matchId)
      .on('postgres_changes',{event:'*',schema:'public',table:'sports_matches',filter:'id=eq.'+matchId},loadMatch)
      .on('postgres_changes',{event:'*',schema:'public',table:'sports_match_events',filter:'match_id=eq.'+matchId},loadMatch)
      .on('postgres_changes',{event:'*',schema:'public',table:'sports_match_team_stats',filter:'match_id=eq.'+matchId},loadMatch)
      .on('postgres_changes',{event:'*',schema:'public',table:'sports_match_lineups',filter:'match_id=eq.'+matchId},loadMatch)
      .subscribe();
  }
  loadMatch();
  window.setInterval(function(){if(match&&match.status==='live')renderHeader();},15000);
})();