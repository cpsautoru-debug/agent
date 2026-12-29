const form=document.getElementById('login'),status=document.getElementById('status');
form.onsubmit=async ev=>{ev.preventDefault();const b=form.querySelector('button');b.disabled=true;status.textContent='Проверяем…';try{
 const r=await fetch('/api/ceh/local-login',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Ceh-Action':'save'},body:JSON.stringify(Object.fromEntries(new FormData(form))),signal:AbortSignal.timeout(15000)});
 if(!r.ok){status.textContent=r.status===429?'Слишком много попыток. Повторите позже.':r.status===401?'Неверный логин или пароль.':'Вход временно недоступен.';return}
 location.replace('/crm-manager.html')
}catch{status.textContent='Вход временно недоступен.'}finally{b.disabled=false;form.elements.password.value=''}};
