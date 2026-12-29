const form=document.getElementById('setup'),status=document.getElementById('status');
form.onsubmit=async e=>{
 e.preventDefault();const b=form.querySelector('button'),v=Object.fromEntries(new FormData(form));
 if(v.password!==v.confirm){status.textContent='Пароли не совпадают.';return}
 b.disabled=true;status.textContent='Создаём защищённый вход...';
 try{
 const r=await fetch('/api/ceh/owner-setup',{method:'POST',cache:'no-store',credentials:'same-origin',
 headers:{'Content-Type':'application/json','X-Ceh-Action':'save'},body:JSON.stringify({token:v.token,login:v.login,password:v.password}),signal:AbortSignal.timeout(15000)});
 if(r.status===201){form.reset();location.replace('/local-login.html');return}
 status.textContent=({400:'Проверьте логин и длину пароля.',403:'Код активации неверный.',404:'Активация завершена или срок истёк.',429:'Слишком много попыток. Повторите позже.'})[r.status]||'Не удалось создать вход. Попробуйте позже.';
 }catch{status.textContent='Не удалось связаться с сервером.'}finally{b.disabled=false;form.elements.password.value='';form.elements.confirm.value='';form.elements.token.value=''}
};
