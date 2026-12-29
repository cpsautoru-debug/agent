// Only known office sections can appear after Google OAuth. Never allow arbitrary redirects.
const SECTION_NAMES = new Set([
  'dashboard','overview','departments','agents','workflow','studio','contentFactory','production',
  'connections','wbFinance','ozonFinance','ozonProfit','crmManager'
]);
export function safeOfficeReturn(value) {
  return typeof value === 'string' && SECTION_NAMES.has(value) ? value : 'overview';
}
