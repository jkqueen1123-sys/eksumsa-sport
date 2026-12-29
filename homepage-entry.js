(function(){
  'use strict';
  var $=function(id){return document.getElementById(id);};
  var dialog=$('guestDialog'),form=$('guestForm'),input=$('guestName'),greeting=$('guestGreeting');
  if(!dialog||!form)return;
  function showGreeting(name){
    greeting.textContent='Welcome, '+name+'. You are browsing EKSUMSA Sports as a guest.';
    greeting.classList.add('show');
  }
  try{
    var existing=sessionStorage.getItem('eksumsaGuestName');
    if(existing)showGreeting(existing);
  }catch(_){}
  $('guestAccessButton').addEventListener('click',function(){
    if(typeof dialog.showModal==='function')dialog.showModal();
    else{dialog.setAttribute('open','');input.focus();}
  });
  $('guestCancel').addEventListener('click',function(){dialog.close?dialog.close():dialog.removeAttribute('open');});
  form.addEventListener('submit',function(event){
    event.preventDefault();
    var name=input.value.trim().replace(/\s+/g,' ').slice(0,80);
    if(name.length<2){input.setCustomValidity('Please enter your name.');input.reportValidity();return;}
    input.setCustomValidity('');
    try{sessionStorage.setItem('eksumsaGuestName',name);}catch(_){}
    showGreeting(name);
    dialog.close?dialog.close():dialog.removeAttribute('open');
    $('entry-access').scrollIntoView({behavior:'smooth',block:'start'});
  });
  dialog.addEventListener('click',function(event){
    if(event.target===dialog)dialog.close();
  });
})();