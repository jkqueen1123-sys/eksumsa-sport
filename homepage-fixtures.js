(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var db=window.supabase&&cfg.url&&cfg.publishableKey?window.supabase.createClient(cfg.url,cfg.publishableKey):null;
  var $=function(id){return document.getElementById(id);};
  var matches=[],channel=null,busy=false;
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function dateTime(value){
    var d=new Date(value);if(!Number.isFinite(d.getTime()))return 'Date to be confirmed';
    return d.toLocaleString('en-NG',{timeZone:'Africa/Lagos',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  }
  function validKickoff(m){var t=new Date(m.kickoff_at).getTime();return Number.isFinite(t)?t:0;}
  function isLive(m,now){
    return ['live','half_time'].includes(m.status)&&
      validKickoff(m)>0&&validKickoff(m)<=now&&now-validKickoff(m)<6*60*60*1000;
  }
  function upcoming(m,now){return m.status==='scheduled'&&validKickoff(m)>=now;}
  function completed(m,now){return m.status==='full_time'&&validKickoff(m)>0&&validKickoff(m)<=now;}
  function score(m){return Number(m.home_score||0)+' – '+Number(m.away_score||0);}
  function state(m,now){
    if(isLive(m,now))return m.status==='half_time'?'HALF-TIME':'LIVE NOW';
    if(upcoming(m,now))return 'UPCOMING FIXTURE';
    if(completed(m,now))return 'FULL-TIME';
    return 'AWAITING MATCH UPDATE';
  }
  function href(m){return '/match.html?id='+encodeURIComponent(m.id);}
  function formatCard(m,now,compact){
    var status=state(m,now),isNext=upcoming(m,now),live=isLive(m);
    return '<a class="home-fixture-row '+(live?'is-live':'')+'" href="'+href(m)+'">'
      +'<span class="home-fixture-status '+(live?'live':isNext?'next':'')+'">'+esc(status)+'</span>'
      +'<span class="home-fixture-comp">'+esc(m.competition||'EKSUMSA Sports')+' · '+esc((m.sport||'football').replace(/_/g,' '))+'</span>'
      +'<span class="home-fixture-teams"><b>'+esc(m.home_team)+'</b><strong>'+(isNext?'VS':esc(score(m)))+'</strong><b>'+esc(m.away_team)+'</b></span>'
      +'<span class="home-fixture-meta">'+esc(isNext?dateTime(m.kickoff_at):live?String(m.clock_minute||0)+"'":dateTime(m.kickoff_at))+(m.venue?' · '+esc(m.venue):'')+'</span>'
      +'<span class="home-fixture-arrow" aria-hidden="true">↗</span></a>';
  }
  function chooseHero(now,live,next,results){
    return live[0]||next[0]||results[0]||null;
  }
  function setHero(match,now){
    var host=$('featureMatchDynamic');
    if(!host)return;
    var sidebar=host.closest('.hero-sidebar');
    if(!match){
      if(sidebar)sidebar.hidden=true;
      host.innerHTML='<div class="feature-match-empty"><span class="feature-match-empty-icon" aria-hidden="true">◷</span><div><b>Fixture information is being prepared</b><small>Published fixtures and verified results will appear here automatically.</small></div></div>';
      return;
    }
    if(sidebar)sidebar.hidden=false;
    var live=isLive(match,now),next=upcoming(match,now),done=completed(match,now);
    var status=state(match,now),scoreText=next?'VS':score(match);
    host.innerHTML='<a class="home-feature-fixture '+(live?'live':'')+'" href="'+href(match)+'">'
      +'<span class="home-feature-state '+(live?'live':next?'next':'')+'">'+(live?'<i></i>':'')+esc(status)+'</span>'
      +'<span class="home-feature-comp">'+esc(match.competition||'EKSUMSA Sports')+'</span>'
      +'<div class="home-feature-teams"><div><small>HOME</small><b>'+esc(match.home_team)+'</b></div><strong>'+esc(scoreText)+'</strong><div><small>AWAY</small><b>'+esc(match.away_team)+'</b></div></div>'
      +'<span class="home-feature-time">'+esc(next?dateTime(match.kickoff_at):done?'Final result · '+dateTime(match.kickoff_at):live?String(match.clock_minute||0)+"' · "+esc(match.venue||'Match in progress'):dateTime(match.kickoff_at))+'</span>'
      +'<span class="home-feature-link">Open match centre ↗</span></a>';
  }
  function render(){
    var now=Date.now();
    var live=matches.filter(function(m){return isLive(m,now);}).sort(function(a,b){return validKickoff(b)-validKickoff(a);});
    var next=matches.filter(function(m){return upcoming(m,now);}).sort(function(a,b){return validKickoff(a)-validKickoff(b);});
    var results=matches.filter(function(m){return completed(m,now);}).sort(function(a,b){return validKickoff(b)-validKickoff(a);});
    var usable=live.concat(next,results);
    var section=$('match-centre');
    if(section)section.hidden=usable.length===0;
    setHero(chooseHero(now,live,next,results),now);
    var fixturePanel=$('fixturesPanel'),resultPanel=$('resultsPanel');
    var fixtureTab=$('fixturesTab'),resultTab=$('resultsTab');
    if(fixturePanel){
      fixturePanel.innerHTML=next.length
        ?'<div class="home-fixture-stack">'+next.slice(0,3).map(function(m){return formatCard(m,now,true);}).join('')+'</div><a class="home-fixture-more" href="/match-center.html">See all upcoming fixtures ↗</a>'
        :'<div class="home-fixture-empty"><b>No upcoming fixtures published.</b><span>When staff publish the next match, it will appear here.</span><a href="/match-center.html">Open match centre ↗</a></div>';
    }
    if(resultPanel){
      resultPanel.innerHTML=results.length
        ?'<div class="home-fixture-stack">'+results.slice(0,3).map(function(m){return formatCard(m,now,true);}).join('')+'</div><a class="home-fixture-more" href="/match-center.html">See all results ↗</a>'
        :'<div class="home-fixture-empty"><b>No completed matches yet.</b><span>Verified results will appear here after matches are completed.</span><a href="/match-center.html">Open match centre ↗</a></div>';
    }
    if($('homeMatchCount'))$('homeMatchCount').textContent=String(usable.length);
    var liveBadge=$('homeLiveBadge');
    if(liveBadge){
      liveBadge.hidden=live.length===0;
      liveBadge.textContent=live.length+' live';
    }
    if($('homeFixtureUpdated'))$('homeFixtureUpdated').textContent='Updated '+new Date().toLocaleTimeString('en-NG',{timeZone:'Africa/Lagos',hour:'2-digit',minute:'2-digit'});
  }
  function setTab(which){
    var isFixtures=which==='fixtures';
    var fixtures=$('fixturesTab'),results=$('resultsTab');
    var fixturePanel=$('fixturesPanel'),resultPanel=$('resultsPanel');
    if(!fixtures||!results||!fixturePanel||!resultPanel)return;
    fixtures.classList.toggle('active',isFixtures);results.classList.toggle('active',!isFixtures);
    fixtures.setAttribute('aria-selected',String(isFixtures));results.setAttribute('aria-selected',String(!isFixtures));
    fixturePanel.hidden=!isFixtures;resultPanel.hidden=isFixtures;
  }
  async function load(){
    if(!db)return;
    if(busy)return;busy=true;
    try{
      var result=await db.from('sports_matches')
        .select('id,competition,sport,home_team,away_team,venue,kickoff_at,status,clock_minute,clock_added_time,clock_running,clock_updated_at,home_score,away_score,is_published')
        .eq('is_published',true).order('kickoff_at',{ascending:false}).limit(300);
      if(result.error)throw result.error;
      matches=result.data||[];render();
    }catch(error){
      console.error('Homepage fixture feed:',error);
      var section=$('match-centre');if(section)section.hidden=true;
      setHero(null,Date.now());
    }finally{busy=false;}
  }
  var fixtures=$('fixturesTab'),results=$('resultsTab');
  if(fixtures)fixtures.addEventListener('click',function(){setTab('fixtures');});
  if(results)results.addEventListener('click',function(){setTab('results');});
  var newsroom=$('newsroom');
  function refreshNewsroom(){
    if(!newsroom)return;
    var hasPublishedNews=Array.from(newsroom.querySelectorAll('[data-published="true"]')).some(function(card){return card.textContent.trim().length>30;});
    newsroom.hidden=!hasPublishedNews;
    newsroom.dataset.contentReady=String(hasPublishedNews);
    document.querySelectorAll('a[href="#newsroom"]').forEach(function(link){
      link.hidden=!hasPublishedNews;
    });
  }
  if(newsroom){
    refreshNewsroom();
    if('MutationObserver' in window){
      var newsroomObserver=new MutationObserver(refreshNewsroom);
      newsroomObserver.observe(newsroom,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-published']});
    }
  }
  if(!db){var section=$('match-centre');if(section)section.hidden=true;setHero(null,Date.now());return;}
  channel=db.channel('eksumsa-homepage-fixtures')
    .on('postgres_changes',{event:'*',schema:'public',table:'sports_matches'},load)
    .subscribe();
  load();
  window.setInterval(load,30000);
})();