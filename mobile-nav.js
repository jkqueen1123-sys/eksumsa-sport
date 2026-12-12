/* Accessible mobile navigation shared by the inner EKSUMSA Sports pages. */
(function(){
  'use strict';
  var button=document.querySelector('.menu-toggle');
  var nav=document.querySelector('.header .navlinks');
  if(!button||!nav)return;
  function setOpen(open){
    nav.classList.toggle('open',open);
    button.setAttribute('aria-expanded',String(open));
    button.setAttribute('aria-label',open?'Close navigation':'Open navigation');
    button.innerHTML=open
      ?'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
      :'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  }
  button.addEventListener('click',function(){setOpen(button.getAttribute('aria-expanded')!=='true');});
  nav.querySelectorAll('a').forEach(function(link){link.addEventListener('click',function(){setOpen(false);});});
  document.addEventListener('keydown',function(event){if(event.key==='Escape')setOpen(false);});
  document.addEventListener('click',function(event){if(button.getAttribute('aria-expanded')==='true'&&!nav.contains(event.target)&&!button.contains(event.target))setOpen(false);});
  window.addEventListener('resize',function(){if(window.innerWidth>760)setOpen(false);});
})();