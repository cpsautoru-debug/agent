import {createRecordsHandler} from './records.js';
export const onRequest=createRecordsHandler({crmOnly:true});
