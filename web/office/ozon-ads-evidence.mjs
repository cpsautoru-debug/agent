// Owner-only diagnostic for Ozon Performance Ads. Never changes P&L amounts.
export function describeOzonAdsEvidence(data,month){
  if(data?.code!=='ozon_ads_office_preview'||
    data.month!==month||data.source!=='OZON_PERFORMANCE_API'||
    data.readOnly!==true||data.changedRecords!==0||
    !Number.isSafeInteger(data.recordCount)||data.recordCount<0||
    data.totalExpenseKopecks!==null||
    data.monetaryTotalsVerified!==false||
    data.reconciledToFinance!==false)
    throw Error('unverified_ads_source');
  // Current Pages finance endpoint reads the canonical Ozon Profit XLSX.
  // Do not reject it because the previous diagnostic used a legacy D1 shape.
  if(data.performanceSourceAvailable===true&&data.financeStatus==='unavailable'&&data.financeAudit===null){
    const money=data.columnAudit?.find(x=>x?.field==='moneySpent');
    const valid=data.recordCount>0&&Number.isSafeInteger(money?.rawColumnSumKopecks)&&money.validRows===data.recordCount&&money.missingRows===0&&money.invalidRows===0&&money.sourceReconciled===false;
    return 'Ozon Performance API ответил: '+data.recordCount+' строк за '+month+'. '+(valid?'Сумма поля moneySpent: '+(money.rawColumnSumKopecks/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽. ':'Сумма расходов не подтверждена. ')+'Финансовая сверка недоступна. Повторно вычитать рекламу из прибыли нельзя.';
  }
  const canonical=data.financeAudit;
  if(canonical?.source==='CANONICAL_OZON_FINANCE_XLSX'){
    const valid=canonical.month===month&&
      Number.isSafeInteger(canonical.accrualRows)&&canonical.accrualRows>=0&&
      Number.isSafeInteger(canonical.advertisingRows)&&
      canonical.advertisingRows>=0&&
      canonical.advertisingRows<=canonical.accrualRows&&
      Number.isSafeInteger(canonical.advertisingAccrualKopecks)&&
      Number.isSafeInteger(canonical.daysInMonth)&&
      canonical.daysInMonth>=28&&canonical.daysInMonth<=31&&
      Number.isSafeInteger(canonical.daysWithAdvertisingRows)&&
      canonical.daysWithAdvertisingRows>=0&&
      canonical.daysWithAdvertisingRows<=canonical.daysInMonth&&
      Number.isSafeInteger(canonical.financeApiCoveredDays)&&
      canonical.financeApiCoveredDays>=0&&
      canonical.financeApiCoveredDays<=canonical.daysInMonth&&
      typeof canonical.sourceTotalsMatched==='boolean'&&
      canonical.matchedToPerformance===false&&
      canonical.reconciled===false&&
      canonical.deductedFromProfit===false&&
      Number.isSafeInteger(canonical.performanceComparableKopecks)&&
      Number.isSafeInteger(canonical.premiumKopecks)&&
      Number.isSafeInteger(canonical.comparableRows)&&
      Number.isSafeInteger(canonical.premiumRows)&&
      Number.isSafeInteger(canonical.otherRows)&&
      canonical.comparableRows>=0&&canonical.premiumRows>=0&&
      canonical.otherRows>=0&&
      canonical.comparableRows+canonical.premiumRows+
        canonical.otherRows===canonical.advertisingRows&&
      canonical.performanceComparableKopecks+canonical.premiumKopecks<=0&&
      (canonical.otherRows!==0||
       canonical.advertisingAccrualKopecks===
         canonical.performanceComparableKopecks+canonical.premiumKopecks)&&
      canonical.performanceSourceReconciled===false;
    if(!valid)throw Error('unverified_finance_audit');
    const amount=(Math.abs(canonical.advertisingAccrualKopecks)/100)
      .toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
    const columns=Array.isArray(data.columnAudit)?data.columnAudit:[];
    const money=columns.find(c=>c?.field==='moneySpent');
    const moneyValid=money&&Number.isSafeInteger(money.rawColumnSumKopecks)&&
      money.validRows===data.recordCount&&money.invalidRows===0&&
      money.missingRows===0;
    const rub=n=>(Math.abs(n)/100).toLocaleString('ru-RU',
      {minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
    const aggregateComparable=moneyValid&&canonical.otherRows===0;
    const difference=aggregateComparable?
      Math.abs(money.rawColumnSumKopecks)-
      Math.abs(canonical.performanceComparableKopecks):null;
    const comparison=moneyValid?
      ' Performance moneySpent: '+rub(money.rawColumnSumKopecks)+'.'+
      (aggregateComparable?
        ' Арифметическая разница с продвижением XLSX без Premium: '+
          (difference<0?'-':'')+rub(difference)+'.':
        ' Другие рекламные услуги требуют отдельной классификации.')+
      ' Совпадение общей суммы не доказывает совпадение операций.':'';
    const components=' Продвижение в XLSX без Premium: '+
      rub(canonical.performanceComparableKopecks)+
      ' ('+canonical.comparableRows+' строк); Premium Plus: '+
      rub(canonical.premiumKopecks)+' ('+canonical.premiumRows+
      ' строк); прочие рекламные строки: '+canonical.otherRows+'.';
    return 'Ozon Performance API ответил: '+data.recordCount+
      ' строк за '+month+'. В официальном XLSX: '+
      canonical.advertisingRows+' рекламных строк, сумма '+
      (canonical.advertisingAccrualKopecks<0?'-':'')+amount+
      ' ₽ (уже включена в сальдо). Покрытие API Finance: '+
      canonical.financeApiCoveredDays+'/'+canonical.daysInMonth+
      ' дней. Совпадение итогов XLSX и API Finance: '+
      (canonical.sourceTotalsMatched?'да':'нет')+'.'+components+comparison+
      ' Расходы Performance ещё не сопоставлены по операциям. '+
      'Повторно вычитать рекламу из прибыли нельзя.';
  }
  const a=data.financeAudit;
  if(!a||a.month!==month||a.source!=='ozon_accruals_export'||
    !Number.isSafeInteger(a.accrualRows)||a.accrualRows<0||
    !Number.isSafeInteger(a.advertisingRows)||a.advertisingRows<0||
    !Number.isSafeInteger(a.advertisingAccrualKopecks)||
    a.advertisingRows>a.accrualRows||a.matchedToPerformance!==false||
    a.reconciled!==false||
    !Number.isSafeInteger(a.daysInMonth)||a.daysInMonth<28||a.daysInMonth>31||
    !Number.isSafeInteger(a.daysWithAccrualRows)||
    a.daysWithAccrualRows<0||a.daysWithAccrualRows>a.daysInMonth||
    !Array.isArray(a.missingAccrualDates)||
    a.missingAccrualDates.length!==a.daysInMonth-a.daysWithAccrualRows||
    new Set(a.missingAccrualDates).size!==a.missingAccrualDates.length||
    a.missingAccrualDates.some(d=>typeof d!=='string'||
      !/^20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(d)||
      !d.startsWith(month+'-')))
    throw Error('unverified_finance_audit');
  const amount=(Math.abs(a.advertisingAccrualKopecks)/100)
    .toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
  const last=a.lastDate||'нет дат';
  const coverage=' Даты с записями начислений в D1: '+
    a.daysWithAccrualRows+'/'+a.daysInMonth+
    (a.missingAccrualDates.length?
      '; без записей: '+a.missingAccrualDates.join(', ')+
      ' (не считать расходы за эти даты нулевыми).':
      '; даты присутствуют, но полнота начислений всё равно не доказана.');
  const monetary=data.columnAudit?.find(x=>x?.field==='moneySpent');
  const comparable=(monetary?.rawColumnSumKopecks!==null&&
    Number.isSafeInteger(monetary?.rawColumnSumKopecks)&&
    monetary?.validRows===data.recordCount);
  const difference=comparable?
    Math.abs(monetary.rawColumnSumKopecks)-Math.abs(a.advertisingAccrualKopecks):null;
  const comparison=difference===null?'':(
    ' Арифметическая разница абсолютных сумм moneySpent и рекламной категории D1: '+
    (difference/100).toLocaleString('ru-RU',{
      minimumFractionDigits:2,maximumFractionDigits:2})+
    ' ₽. Это НЕ подтверждённое расхождение операций: периоды и состав источников ещё не сопоставлены.');

  const fields=Array.isArray(data.fieldNames)&&data.fieldNames.every(x=>
    typeof x==='string'&&/^[a-zA-Z_][a-zA-Z0-9_]{0,80}$/.test(x))
    ? data.fieldNames.slice(0,12).join(', '):'не определены';
  const col=data.columnAudit;
  let columnDetails='';
  if(col!==null&&col!==undefined){
    const expected=['moneySpent','bonusSpent','prepaymentSpent'];
    if(!Array.isArray(col)||col.length!==3||col.some((x,i)=>
      !x||x.field!==expected[i]||
      !Number.isSafeInteger(x.validRows)||x.validRows<0||
      !Number.isSafeInteger(x.missingRows)||x.missingRows<0||
      !Number.isSafeInteger(x.invalidRows)||x.invalidRows<0||
      x.validRows+x.missingRows+x.invalidRows!==data.recordCount||
      !x.invalidFormats||typeof x.invalidFormats!=='object'||
      ['object','array','boolean','decimalPrecision','other'].some(k=>
        !Number.isSafeInteger(x.invalidFormats[k])||x.invalidFormats[k]<0)||
      Object.values(x.invalidFormats).reduce((s,n)=>s+n,0)!==x.invalidRows||
      (x.rawColumnSumKopecks!==null&&!Number.isSafeInteger(x.rawColumnSumKopecks))||
      x.sourceReconciled!==false))throw Error('unverified_column_audit');
    const format=n=>(n/100).toLocaleString('ru-RU',{
      minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
    columnDetails=' Отдельные суммы полей Performance API (не складывать): '+
      col.map(x=>x.field+' = '+(x.rawColumnSumKopecks===null?'не подтверждено':
      format(x.rawColumnSumKopecks))+
      ' [распознано '+x.validRows+'/'+data.recordCount+
      ', отсутствует '+x.missingRows+', неверный формат '+x.invalidRows+
      (x.invalidRows?', из них объекты '+x.invalidFormats.object+
      ', массивы '+x.invalidFormats.array+
      ', точность >2 знаков '+x.invalidFormats.decimalPrecision+
      ', прочее '+(x.invalidFormats.other+x.invalidFormats.boolean):'')+
      ']').join('; ')+'.';
  }
  return 'Ozon Performance API: '+data.recordCount+' строк за '+month+
    '. Отдельный источник D1 (ozon_accruals_export): '+
    a.advertisingRows+' рекламных строк из '+a.accrualRows+
    ' начислений, сумма '+(a.advertisingAccrualKopecks<0?'-':'')+
    amount+' ₽, последняя дата '+last+
    '. Источники имеют разную детализацию и пока НЕ СВЕРЕНЫ. '+
    'Это не сумма расходов Performance API. Реклама повторно из прибыли не вычитается.'+
    ' Поля ответа Performance API: '+fields+'.'+columnDetails+coverage+comparison;
}
export function attachOzonAdsEvidence({documentRef=document,fetcher=fetch,locationRef=location}={}){
  const status=documentRef.getElementById('profitOzonAdsApiStatus');
  const button=documentRef.getElementById('profitOzonAdsApiRefresh');
  const monthInput=documentRef.getElementById('profitMonth');
  if(!status||!button||!monthInput)return false;
  let inFlight=false;
  async function refresh(){
    if(inFlight)return;
    const month=monthInput.value;
    if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)){
      status.textContent='Выберите месяц для проверки Ozon Ads.';return;
    }
    inFlight=true;button.disabled=true;
    status.textContent='Проверяем Ozon Ads через сервер онлайн-офиса…';
    try{
      const res=await fetcher('/api/ozon/ads-expense?month='+encodeURIComponent(month),{
        method:'GET',credentials:'same-origin',cache:'no-store',
        headers:{accept:'application/json'},signal:AbortSignal.timeout(20000)
      });
      const data=await res.json();
      if(!res.ok){
        const reasons={
          owner_check_unavailable:'Проверка прав владельца недоступна. Рекламный запрос не выполнялся.',
          office_configuration_unavailable:'Конфигурация авторизации недоступна.',
          ozon_ads_canonical_finance_unavailable:'Финансовая сверка недоступна.',
          unauthorized:'Требуется войти в аккаунт владельца.',
          forbidden:'Нет доступа владельца.',
          ads_bridge_secret_missing:'Сервер Pages не получил ADS_READ_TOKEN. Проверьте Production и новый деплой.',
          ads_bridge_secret_too_short:'ADS_READ_TOKEN доступен Pages, но его длина меньше 32 символов. Проверьте значение секрета.',
          ads_bridge_token_rejected:'Секреты Pages и Worker не совпадают.',
          ozon_ads_finance_audit_unavailable:'Не удалось проверить начисления Ozon в D1: суммы не подтверждены.',
          ozon_ads_column_audit_unrecognized:'Данные денежных колонок Ozon не прошли строгую проверку формата.',
          ozon_expense_schema_unverified:'Ответ Ozon получен, но формат расходов требует проверки.',
          ozon_ads_source_unavailable:'Ozon Ads не отвечает. Требуется проверка соединения.',
          ads_service_binding_missing:'Работающий деплой Pages не видит Service Binding OZON_ADS_WORKER. Проверьте Production и повторную публикацию после создания привязки.',
          ozon_ads_transport_failure:'Не удалось вызвать Ozon Ads через внутреннюю Service Binding. Проверьте привязку и Worker.',
          ozon_ads_binding_entrypoint_error:'Cloudflare отклонил вызов обработчика Service Binding. Требуется исправить Entrypoint привязки.',
          ozon_ads_binding_network_error:'Ошибка сетевого соединения Service Binding внутри Cloudflare.',
          ozon_ads_binding_type_error:'Ошибка типа при вызове Service Binding. Требуется проверить обработчик Worker.',
          ozon_ads_worker_route_not_found:'Cloudflare не нашёл маршрут /api/internal/expense в Ozon Ads Worker. Проверьте опубликованную версию.',
          ozon_ads_worker_rate_limited:'Cloudflare ограничил вызовы рекламного Worker.',
          ozon_ads_worker_http_error:'Worker Ozon Ads ответил серверной ошибкой; проверьте его журнал событий.',
          private_access_not_configured:'В рекламном Worker не настроен защитный токен.',
          ozon_credentials_missing:'Рекламный Worker не получил ключи Ozon Performance.',
          ozon_performance_auth_rejected:'Ozon отклонил Client ID или Client Secret рекламного API (401/403).',
          ozon_performance_token_unavailable:'Ozon не выдал OAuth-токен. Проверьте API Ozon и статус сервисного аккаунта.',
          ozon_performance_token_unrecognized:'Ответ Ozon при получении OAuth-токена имеет неизвестный формат.',
          ozon_performance_expense_unauthorized:'Ozon отклонил доступ к статистике расходов (401/403).',
          ozon_performance_rate_limited:'Ozon ограничил частоту запросов. Не повторяйте запросы часто.',
          ozon_performance_expense_unavailable:'Метод расходов Ozon вернул ошибку. Требуется проверить метод и параметры.',
          ozon_performance_network_or_schema_error:'Не удалось получить или разобрать ответ рекламного Ozon API.',
          ozon_expense_schema_unverified:'Ответ Ozon получен, но структура статистики пока не распознана.',
          ozon_expense_rows_unrecognized:'Ozon вернул строки расходов неизвестного формата.',
          invalid_closed_month:'Выберите полностью завершённый месяц.'
        };
        const reason=reasons[data?.code]||
          'Сверка Ozon Ads не выполнена. Источник данных недоступен.';
        const safePhase=['request_setup','service_binding_fetch','service_binding_rpc','upstream_response','upstream_json']
          .includes(data?.phase)?data.phase:null;
        status.textContent=reason+(safePhase?' Этап: '+safePhase+'.':'');
        return;
      }
      // Data may have changed month during the request.
      if(monthInput.value!==month)return;
      status.textContent=describeOzonAdsEvidence(data,month);
    }catch{
      status.textContent='Подключение рекламы Ozon не подтверждено. Не считать расходы нулевыми.';
    }finally{inFlight=false;button.disabled=false;}
  }
  button.addEventListener('click',refresh);
  return true;
}
if(typeof window!=='undefined'&&typeof document!=='undefined')
  attachOzonAdsEvidence();
