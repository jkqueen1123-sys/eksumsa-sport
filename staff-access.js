(function(){
  'use strict';
  var cfg=window.EKSUMSA_SUPABASE_CONFIG||{};
  var form=document.getElementById('staffRequestForm');
  var button=document.getElementById('staffSubmit');
  var status=document.getElementById('staffFormStatus');
  if(!form||!button||!status)return;

  var submitting=false;
  function value(id){var el=document.getElementById(id);return el?String(el.value||'').trim():'';}
  function show(message,type){
    status.textContent=message;
    status.className='staff-form-status show '+(type||'');
    status.setAttribute('tabindex','-1');
    status.focus({preventScroll:true});
    status.scrollIntoView({behavior:'smooth',block:'nearest'});
  }
  function setBusy(busy){
    submitting=busy;
    button.disabled=busy;
    form.setAttribute('aria-busy',String(busy));
    button.innerHTML=busy
      ?'<span class="staff-submit-spinner" aria-hidden="true"></span> Sending request…'
      :'Submit staff request <span aria-hidden="true">↗</span>';
  }
  function explainError(statusCode,message){
    if(statusCode===409)return message||'A request already exists for this matric number or email. Contact the website committee administrator if you need a correction.';
    if(statusCode===429)return 'Too many attempts were made from this network. Please wait a few minutes and try again.';
    if(statusCode===403)return message||'This form is only for appointed members of the EKSUMSA Sports Website Committee.';
    if(statusCode>=500)return 'The registration service is temporarily unavailable. Your details have not been confirmed as submitted. Please try again.';
    return message||'Please check your details and try again.';
  }

  form.addEventListener('submit',async function(event){
    event.preventDefault();
    if(submitting)return;
    if(!form.checkValidity()){
      form.reportValidity();
      return;
    }
    if(!cfg.url||!cfg.publishableKey){
      show('The registration form did not load correctly. Refresh the page and try again.','error');
      return;
    }

    var payload={
      action:'submit-request',
      full_name:value('staffName'),
      matric_number:value('staffMatric'),
      class_name:value('staffClass'),
      whatsapp_number:value('staffWhatsapp'),
      email:value('staffEmail').toLowerCase(),
      committee_unit:'Website Committee',
      committee_role:value('staffRole'),
      reason:value('staffReason'),
      website:value('staffWebsite')
    };

    setBusy(true);
    status.className='staff-form-status';
    var controller=typeof AbortController!=='undefined'?new AbortController():null;
    var timeout=controller?setTimeout(function(){controller.abort();},25000):null;
    try{
      var response=await fetch(cfg.url.replace(/\/$/, '')+'/functions/v1/staff-access',{
        method:'POST',
        mode:'cors',
        cache:'no-store',
        headers:{
          'Content-Type':'application/json',
          'apikey':cfg.publishableKey,
          'Accept':'application/json'
        },
        body:JSON.stringify(payload),
        signal:controller?controller.signal:undefined
      });
      var result=await response.json().catch(function(){return {};});
      if(!response.ok)throw Object.assign(new Error(explainError(response.status,result.error)),{status:response.status});
      show(result.message||'Your website committee access request has been received. The committee head will provide login details if it is approved.','success');
      form.reset();
      var honeypot=document.getElementById('staffWebsite');
      if(honeypot)honeypot.value='';
    }catch(error){
      var message;
      if(error&&error.name==='AbortError'){
        message='The request took too long and may not have reached the server. Check your internet connection, then submit again. If you receive a duplicate warning, your first request was received.';
      }else if(error instanceof TypeError){
        message='We could not reach the registration service. Check your internet connection and try again.';
      }else{
        message=error.message||'Your request could not be submitted. Please try again.';
      }
      show(message,'error');
    }finally{
      if(timeout)clearTimeout(timeout);
      setBusy(false);
    }
  });
  var year=document.getElementById('year');
  if(year)year.textContent=String(new Date().getFullYear());
})();