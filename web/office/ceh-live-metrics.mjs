export function channelEvidence(financial,month){
 const pnl=financial?.pnl, i=financial?.interim||{};
 if(pnl?.month!==month)return [];
 const known=id=>pnl.channels?.find(c=>c.id===id&&Number.isSafeInteger(c.profitKopecks))?.profitKopecks;
 const result=(name,value,note)=>({name,value:Number.isSafeInteger(value)?value:null,note});
 const oz=i.ozonApi, wb=i.wbApi, wbs=i.wbSettlement, ya=i.sadManagement, y=i.yandex;
 return [
  oz?.month===month&&Number.isSafeInteger(oz.contributionBeforeReturnRecoveryKopecks)?
    result('Ozon',oz.contributionBeforeReturnRecoveryKopecks,'После прямых затрат · до налога и общих расходов'):
    result('Ozon',known('ozon'),Number.isSafeInteger(known('ozon'))?'После прямых затрат · до общих расходов':'Отчёт ещё не сверён'),
  wb?.month===month&&Number.isSafeInteger(wb.contributionKopecks)?
    result('Wildberries',wb.contributionKopecks,i.wbFullPeriod?'После прямых затрат · до налога и общих расходов':'Предварительно · неполный период, себестоимость по справочнику · до налога и общих расходов'):
    Number.isSafeInteger(known('wb'))?result('Wildberries',known('wb'),'После прямых затрат · до налога и общих расходов'):
    wbs?.month===month?result('Wildberries',wbs.amountKopecks,'После удержаний WB, до себестоимости · НЕ прибыль'+(wbs.covered?'':' · неполный период')):
    result('Wildberries',null,'Отчёт ещё не сверён'),
  ['management_calculated','management_direct_calculated','management_direct_provisional'].includes(ya?.status)&&Number.isSafeInteger(ya.operatingProfitKopecks)?
    result('Яндекс Маркет · САД',ya.operatingProfitKopecks,'Операционный результат · предварительно'):
    Number.isSafeInteger(known('yandex'))?result('Яндекс Маркет · САД',known('yandex'),'После прямых затрат · до общих расходов'):
    y?.month===month&&Number.isSafeInteger(y.incomeKopecks)?result('Яндекс Маркет · САД',y.incomeKopecks,y.partial?'По архиву заказов после включённых услуг · нет сверки платежей и себестоимости, НЕ прибыль':'После услуг Яндекса · до себестоимости, НЕ прибыль'):
    result('Яндекс Маркет · САД',null,'Ожидаем актуальные финансовые отчёты')
 ];
}
