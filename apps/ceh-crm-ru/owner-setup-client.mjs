const form=document.getElementById('setup'),status=document.getElementById('status');
const fields=form.elements;
function validate(v){
 if(!/^[A-Za-z0-9_-]{43}$/.test(v.token))return 'Код активации должен содержать ровно 43 символа. Скопируйте его целиком.';
 if(!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(v.login))return 'Логин: от 3 до 64 символов, латинские буквы, цифры, точка, дефис или подчёркивание.';
 if(v.password.length<16||v.password.length>200)return 'В пароле '+v.password.length+' символов. Требуется от 16 до 200.';
 if(v.password!==v.confirm)return 'Пароли не совпадают.';
 return '';
}
const info=document.createElement('p');info.setAttribute('aria-live','polite');
info.style.margin='4px 0';fields.password.parentElement.after(info);
function count(){info.textContent='Длина пароля: '+fields.password.value.length+' / минимум 16';}
fields.password.addEventListener('input',count); count();
form.noValidate=true;
form.onsubmit=async e=>{
 e.preventDefault();const b=form.querySelector('button');
 const v=Object.fromEntries(new FormData(form));
 v.token=v.token.trim();v.login=v.login.trim().toLowerCase();
 fields.login.value=v.login;
 const err=validate(v);if(err){status.textContent=err;count();return;}
 b.disabled=true;status.textContent='Создаём первый вход...';
 try{
 const r=await fetch('/api/ceh/owner-setup',{method:'POST',cache:'no-store',credentials:'same-origin',
 headers:{'Content-Type':'application/json','X-Ceh-Action':'save'},body:JSON.stringify({token:v.token,login:v.login,password:v.password}),signal:AbortSignal.timeout(15000)});
 if(r.status===201){form.reset();location.replace('/local-login.html');return}
 const data=await r.json().catch(()=>({}));
 status.textContent=({invalid:'Сервер не смог прочитать форму. Обновите страницу и попробуйте ещё раз.',invalid_credentials:'Сервер отклонил логин или пароль. Проверьте длину и латиницу.',invalid_setup_code:'Код активации неверный. Скопируйте его заново.',setup_unavailable:'Активация завершена либо код истёк.',rate_limit:'Слишком много попыток. Подождите минуту.',origin:'Запрос заблокирован. Откройте форму непосредственно на crm.autosklad63.ru.'})[data.code]||'Не удалось создать вход. Попробуйте позже.';
 if(data.code==='invalid_setup_code')fields.token.value='';
 }catch{status.textContent='Не удалось связаться с сервером.'}finally{b.disabled=false;count()}
};