import { effectiveReturnForYears, effectiveReturns, requiredSipAllocation, type Goal, type PlanData } from '@/lib/planner-store';

export function assetClassFor(category:string) {
  const value=category.toLowerCase();
  if(value.includes('miscellaneous')||value.includes('ulip'))return 'Miscellaneous';
  if(value.includes('debt')||value.includes('deposit')||value.includes('cash')||value.includes('government')||value.includes('fixed'))return 'Debt';
  if(value.includes('domestic stocks')||value.includes('domestic equity')||value.includes('mutual fund')||value.includes('etf · domestic')||value==='smallcase')return 'Domestic Equity';
  if(value.includes('us equity')||value.includes('international equity'))return 'US Equity';
  if(value.includes('real estate')||value.includes('reit'))return 'Real Estate/REITs';
  if(value.includes('gold')||value.includes('jewell')||value==='sgb')return 'Gold (SGB/ETF)';
  if(value.includes('crypto'))return 'Crypto';
  return 'Other';
}
export function isLiquidCategory(category:string) {
  const value=category.toLowerCase();
  return !(value==='real estate'||value.includes('government investments')||value.includes('gold · sgb')||value.includes('gold · jewellery')||value.includes('ulip'));
}
export function isLiquidAssetGroup(group:string,name='') {
  const value=`${group} ${name}`.toLowerCase();
  return !/(home|house|property|real estate|jewell|sgb|sovereign gold bond|ulip|insurance|epf|ppf|vpf|vehicle|car|bike|two.wheeler|scooter|motorcycle)/.test(value);
}
export function uniqueHoldings(plan:PlanData) {
  return plan.holdings.filter(holding=>!plan.assets.some(asset=>asset.name.trim().toLowerCase()===holding.name.trim().toLowerCase()));
}
export function assetRows(plan:PlanData) {
  return [
    ...plan.assets.map(item=>({name:item.name,group:item.group,value:item.amount})),
    ...uniqueHoldings(plan).map(item=>({name:item.name,group:item.category,value:item.value})),
  ];
}
export function goalType(years:number) { return years<3?'Short term':years<=6?'Medium term':'Long term'; }
export function goalReturn(assumptions:PlanData['assumptions'],years:number) {
  return effectiveReturnForYears(assumptions,years);
}
export function goalProjection(goal:Goal,annualReturn:number) {
  const future=goal.target*Math.pow(1+goal.inflation/100,goal.years);
  const months=Math.max(0,Math.floor(goal.years*12));
  const monthlyRate=Math.pow(1+annualReturn/100,1/12)-1;
  const currentAtGoal=goal.current*Math.pow(1+annualReturn/100,goal.years);
  const needed=Math.max(0,future-currentAtGoal);
  let factor=0;
  for(let month=0;month<months;month++) {
    factor+=Math.pow(1+goal.stepUp/100,Math.floor(month/12))*Math.pow(1+monthlyRate,months-month-1);
  }
  return {future,months,annualReturn,currentAtGoal,needed,monthly:months?needed/(factor||1):0};
}
export function liquidAssets(plan:PlanData) {
  return plan.assets.filter(item=>isLiquidAssetGroup(item.group,item.name)).reduce((sum,item)=>sum+item.amount,0)
    +uniqueHoldings(plan).filter(item=>isLiquidCategory(item.category)).reduce((sum,item)=>sum+item.value,0);
}

/** Headline numbers shared by the screens and the downloadable report. */
export function planSummary(plan:PlanData) {
  const sum=<T,>(items:T[],pick:(item:T)=>number)=>items.reduce((total,item)=>total+pick(item),0);
  const rows=assetRows(plan);
  const totalAssets=sum(rows,item=>item.value);
  const totalDebts=sum(plan.liabilities,item=>item.amount);
  const income=sum(plan.inflows,item=>item.amount);
  const spending=sum(plan.outflows,item=>item.amount);
  const surplus=income-spending;
  const currentSips=sum(plan.holdings,item=>item.sip);
  const holdingsValue=sum(plan.holdings,item=>item.value);
  const holdingsInvested=sum(plan.holdings,item=>item.invested);
  const liquidPortfolio=sum(plan.holdings.filter(item=>isLiquidCategory(item.category)),item=>item.value);
  const liquid=liquidAssets(plan);
  const goalReserved=sum(plan.goals,goal=>goal.current);
  const goals=plan.goals.map(goal=>({goal,type:goalType(goal.years),...goalProjection(goal,goalReturn(plan.assumptions,goal.years))}));
  const sipAllocation=requiredSipAllocation(plan.goals,plan.assumptions).filter(item=>item.value>0);
  return {
    rows,totalAssets,totalDebts,netWorth:totalAssets-totalDebts,
    income,spending,surplus,currentSips,freeAfterSips:surplus-currentSips,
    holdingsValue,holdingsInvested,holdingsGain:holdingsValue-holdingsInvested,liquidPortfolio,
    liquid,goalReserved,liquidAfterGoals:Math.max(0,liquid-goalReserved),
    emergencyTarget:spending*6,
    goals,goalFutureTotal:sum(goals,item=>item.future),goalSipNeeded:sum(goals,item=>item.monthly),goalSipPlanned:sum(plan.goals,goal=>goal.sip),
    sipAllocation,sipAllocationTotal:sum(sipAllocation,item=>item.value),
    effective:effectiveReturns(plan.assumptions),
  };
}
export type PlanSummary = ReturnType<typeof planSummary>;
