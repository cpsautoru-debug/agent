import {clearSession,clearCrmSession} from '../auth/session.js';
export function onRequestPost({request}){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return new Response(null,{status:403});
 const headers=new Headers({'Cache-Control':'no-store'});headers.append('Set-Cookie',clearSession());headers.append('Set-Cookie',clearCrmSession());
 return new Response(null,{status:204,headers})
}
