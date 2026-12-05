import { compact, currency, type PlanData } from '@/lib/planner-store';
import { planSummary } from '@/lib/plan-metrics';

type Align = 'left' | 'right';
type ReportTable = { title: string; columns: { label: string; align?: Align }[]; rows: string[][]; total?: string[]; empty: string };
type ReportSection = { heading: string; intro?: string; tables: ReportTable[] };
type Kpi = { label: string; value: string; note: string };
type Report = { title: string; preparedFor: string; generated: string; sampleData: boolean; kpis: Kpi[]; observations: string[]; sections: ReportSection[]; disclaimer: string };
type Money = { full: (n: number) => string; short: (n: number) => string };

const pct = (part: number, whole: number, digits = 1) => whole ? `${(part / whole * 100).toFixed(digits)}%` : '—';
const signed = (value: string, n: number) => n < 0 ? `-${value}` : value;

function buildReport(plan: PlanData, userName: string, money: Money): Report {
  const s = planSummary(plan);
  const { full, short } = money;
  const generatedAt = new Date();
  const assetGroups = new Map<string, number>();
  for (const row of s.rows) assetGroups.set(row.group, (assetGroups.get(row.group) || 0) + row.value);

  const observations: string[] = [];
  if (s.income) observations.push(`You keep ${pct(s.surplus, s.income, 0)} of your monthly income (${full(s.surplus)}) after spending; ${full(s.currentSips)} of it already goes into SIPs.`);
  if (s.emergencyTarget) observations.push(s.liquid >= s.emergencyTarget
    ? `Emergency fund is covered: ${short(s.liquid)} in liquid assets against a 6-month target of ${short(s.emergencyTarget)}.`
    : `Emergency fund is ${short(s.emergencyTarget - s.liquid)} short of the 6-month target of ${short(s.emergencyTarget)}.`);
  if (s.goals.length) observations.push(s.goalSipNeeded <= Math.max(0, s.surplus)
    ? `Your goals need ${full(s.goalSipNeeded)}/month in SIPs, which fits within your ${full(Math.max(0, s.surplus))} monthly surplus.`
    : `Your goals need ${full(s.goalSipNeeded)}/month in SIPs, but only ${full(Math.max(0, s.surplus))} is free each month.`);
  if (s.holdingsInvested) observations.push(`Investments are worth ${short(s.holdingsValue)} against ${short(s.holdingsInvested)} put in (${s.holdingsGain >= 0 ? '+' : ''}${pct(s.holdingsGain, s.holdingsInvested)}).`);
  if (s.totalAssets) observations.push(`Debts are ${pct(s.totalDebts, s.totalAssets, 0)} of total assets.`);

  return {
    title: 'Financial Summary Report',
    preparedFor: userName,
    generated: new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(generatedAt),
    sampleData: plan.sampleData,
    kpis: [
      { label: 'Net worth', value: signed(short(Math.abs(s.netWorth)), s.netWorth), note: 'Assets minus debts' },
      { label: 'Total assets', value: short(s.totalAssets), note: `${s.rows.length} items incl. investments` },
      { label: 'Total debts', value: short(s.totalDebts), note: `${plan.liabilities.length} liabilities` },
      { label: 'Investments', value: short(s.holdingsValue), note: `${short(s.holdingsInvested)} put in` },
      { label: 'Monthly income', value: full(s.income), note: `${plan.inflows.length} sources` },
      { label: 'Monthly spending', value: full(s.spending), note: `${plan.outflows.length} items` },
      { label: 'Monthly surplus', value: signed(full(Math.abs(s.surplus)), s.surplus), note: `${full(s.currentSips)} in SIPs` },
      { label: 'Goals add up to', value: short(s.goalFutureTotal), note: 'Adjusted for inflation' },
    ],
    observations,
    sections: [
      {
        heading: 'Monthly cash flow',
        tables: [
          { title: 'Income', columns: [{ label: 'Source' }, { label: 'Type' }, { label: 'Monthly', align: 'right' }], rows: plan.inflows.map(x => [x.name, x.group, full(x.amount)]), total: ['Total income', '', full(s.income)], empty: 'No income added.' },
          { title: 'Expenses', columns: [{ label: 'Expense' }, { label: 'Type' }, { label: 'Monthly', align: 'right' }], rows: plan.outflows.map(x => [x.name, x.group, full(x.amount)]), total: ['Total spending', '', full(s.spending)], empty: 'No expenses added.' },
        ],
      },
      {
        heading: 'Net worth',
        intro: `Liquid assets ${full(s.liquid)} · set aside for goals ${full(s.goalReserved)} · spare after goals ${full(s.liquidAfterGoals)} · emergency target (6 × spending) ${full(s.emergencyTarget)}.`,
        tables: [
          { title: 'Assets by type', columns: [{ label: 'Type' }, { label: 'Value', align: 'right' }, { label: 'Share', align: 'right' }], rows: [...assetGroups].sort((a, b) => b[1] - a[1]).map(([group, value]) => [group, full(value), pct(value, s.totalAssets)]), total: ['Total assets', full(s.totalAssets), s.totalAssets ? '100%' : '—'], empty: 'No assets added.' },
          { title: 'Liabilities', columns: [{ label: 'Item' }, { label: 'Type' }, { label: 'Outstanding', align: 'right' }], rows: plan.liabilities.map(x => [x.name, x.group, full(x.amount)]), total: ['Total debts', '', full(s.totalDebts)], empty: 'No debts added.' },
        ],
      },
      {
        heading: 'Investments',
        tables: [{
          title: 'Holdings',
          columns: [{ label: 'Holding' }, { label: 'Category' }, { label: 'Current value', align: 'right' }, { label: 'Put in', align: 'right' }, { label: 'Monthly SIP', align: 'right' }, { label: 'Change', align: 'right' }],
          rows: plan.holdings.map(x => [x.name, x.category, full(x.value), full(x.invested), full(x.sip), x.invested ? `${x.value >= x.invested ? '+' : ''}${pct(x.value - x.invested, x.invested)}` : '—']),
          total: ['Total', '', full(s.holdingsValue), full(s.holdingsInvested), full(s.currentSips), s.holdingsInvested ? `${s.holdingsGain >= 0 ? '+' : ''}${pct(s.holdingsGain, s.holdingsInvested)}` : '—'],
          empty: 'No holdings added.',
        }],
      },
      {
        heading: 'Goals',
        intro: `Monthly SIP needed across goals: ${full(s.goalSipNeeded)} · planned: ${full(s.goalSipPlanned)} · free each month after current SIPs: ${full(Math.max(0, s.freeAfterSips))}.`,
        tables: [{
          title: 'Goal plan',
          columns: [{ label: 'Goal' }, { label: 'Priority' }, { label: 'Years', align: 'right' }, { label: 'Cost today', align: 'right' }, { label: 'Future cost', align: 'right' }, { label: 'Set aside', align: 'right' }, { label: 'Return', align: 'right' }, { label: 'SIP planned', align: 'right' }, { label: 'SIP needed', align: 'right' }, { label: 'Status' }],
          rows: s.goals.map(({ goal, future, monthly, months, annualReturn }) => [
            goal.name, goal.priority, String(goal.years), short(goal.target), short(future), short(goal.current), `${annualReturn.toFixed(1)}%`, full(goal.sip), months ? full(monthly) : '—',
            months === 0 ? 'Due now' : monthly <= goal.sip ? 'On track' : `Gap ${full(monthly - goal.sip)}`,
          ]),
          total: ['Total', '', '', short(plan.goals.reduce((sum, g) => sum + g.target, 0)), short(s.goalFutureTotal), short(s.goalReserved), '', full(s.goalSipPlanned), full(s.goalSipNeeded), ''],
          empty: 'No goals added.',
        }],
      },
      {
        heading: 'Allocation & assumptions',
        tables: [
          { title: 'Where your goal SIPs go', columns: [{ label: 'Asset class' }, { label: 'Monthly SIP', align: 'right' }, { label: 'Share', align: 'right' }], rows: s.sipAllocation.map(x => [x.className, full(x.value), pct(x.value, s.sipAllocationTotal)]), total: ['Total', full(s.sipAllocationTotal), s.sipAllocationTotal ? '100%' : '—'], empty: 'Add goals to see the split.' },
          { title: 'Return assumptions', columns: [{ label: 'Asset class' }, { label: 'Return', align: 'right' }, { label: '<3y', align: 'right' }, { label: '3–6y', align: 'right' }, { label: '>6y', align: 'right' }], rows: plan.assumptions.map(x => [x.className, `${x.expectedReturn}%`, `${x.shortWeight}%`, `${x.mediumWeight}%`, `${x.longWeight}%`]), total: ['Effective return', '', `${s.effective.short.toFixed(1)}%`, `${s.effective.medium.toFixed(1)}%`, `${s.effective.long.toFixed(1)}%`], empty: 'No assumptions set.' },
        ],
      },
    ],
    disclaimer: 'All figures are entered by you and projections use your own return and inflation estimates. This report is a planning aid, not financial advice.',
  };
}

function fileName(ext: string) { return `financial-report-${new Date().toISOString().slice(0, 10)}.${ext}`; }
function triggerDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const mdCell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
function mdTable(table: ReportTable) {
  if (!table.rows.length) return `_${table.empty}_`;
  const line = (cells: string[]) => `| ${cells.map(mdCell).join(' | ')} |`;
  const rows = [line(table.columns.map(c => c.label)), `|${table.columns.map(c => c.align === 'right' ? ' ---: ' : ' :--- ').join('|')}|`, ...table.rows.map(line)];
  if (table.total) rows.push(line(table.total.map(cell => cell ? `**${cell}**` : '')));
  return rows.join('\n');
}
export function buildMarkdownReport(plan: PlanData, userName = '') {
  const r = buildReport(plan, userName, { full: currency, short: compact });
  const out: string[] = [`# ${r.title}`, '', `${r.preparedFor ? `**Prepared for:** ${r.preparedFor} · ` : ''}**Generated:** ${r.generated}`, ''];
  if (r.sampleData) out.push('> **Note:** This plan still contains sample data. Replace it with your own numbers for an accurate report.', '');
  out.push('## Snapshot', '', '| Measure | Amount | Note |', '| :--- | ---: | :--- |', ...r.kpis.map(k => `| ${mdCell(k.label)} | **${mdCell(k.value)}** | ${mdCell(k.note)} |`), '');
  if (r.observations.length) out.push('## Key observations', '', ...r.observations.map(o => `- ${o}`), '');
  for (const section of r.sections) {
    out.push(`## ${section.heading}`, '');
    if (section.intro) out.push(section.intro, '');
    for (const table of section.tables) {
      if (section.tables.length > 1 || table.title !== section.heading) out.push(`### ${table.title}`, '');
      out.push(mdTable(table), '');
    }
  }
  out.push('---', '', `_${r.disclaimer}_`, '');
  return out.join('\n');
}
export function downloadMarkdownReport(plan: PlanData, userName = '') {
  triggerDownload(new Blob([buildMarkdownReport(plan, userName)], { type: 'text/markdown;charset=utf-8' }), fileName('md'));
}

// jsPDF's built-in fonts only cover WinAnsi (Latin-1 plus a few symbols), so the PDF spells out ₹ as "Rs" and replaces other glyphs that would render as garbage.
const pdfFull = (n: number) => currency(n).replace('₹', 'Rs ');
const pdfShort = (n: number) => compact(n).replace('₹', 'Rs ');
const WIN_ANSI_EXTRAS = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const pdfText = (value: string) => value.replace(/[^\x20-\x7e\xa0-\xff]/gu, ch => ch === '₹' ? 'Rs ' : WIN_ANSI_EXTRAS.includes(ch) ? ch : /\s/.test(ch) ? ' ' : '?');
function pdfSafe<T>(value: T): T {
  if (typeof value === 'string') return pdfText(value) as T;
  if (Array.isArray(value)) return value.map(pdfSafe) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, pdfSafe(v)])) as T;
  return value;
}

export async function downloadPdfReport(plan: PlanData, userName = '') {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const r = pdfSafe(buildReport(plan, userName, { full: pdfFull, short: pdfShort }));
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 12, GAP = 6, BOTTOM = H - 14;
  const green: [number, number, number] = [48, 72, 61], accent: [number, number, number] = [79, 127, 98], muted: [number, number, number] = [110, 122, 114];
  let y = 0;
  const ensure = (space: number) => { if (y + space > BOTTOM) { doc.addPage(); y = M; } };
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  doc.setFillColor(...green); doc.rect(0, 0, W, 24, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(17);
  doc.text(r.title, M, 12);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text(`${r.preparedFor ? `Prepared for ${r.preparedFor}  ·  ` : ''}Generated ${r.generated}`, M, 18.5);
  doc.text('Master Financial Planner', W - M, 12, { align: 'right' });
  y = 30;
  if (r.sampleData) {
    doc.setFillColor(246, 233, 229); doc.roundedRect(M, y, W - 2 * M, 7, 1.5, 1.5, 'F');
    doc.setTextColor(138, 75, 67); doc.setFontSize(8.5);
    doc.text('Note: this plan still contains sample data. Replace it with your own numbers for an accurate report.', M + 3, y + 4.6);
    y += 10;
  }

  const cols = 4, boxW = (W - 2 * M - (cols - 1) * 3) / cols, boxH = 17;
  r.kpis.forEach((k, i) => {
    const x = M + (i % cols) * (boxW + 3), by = y + Math.floor(i / cols) * (boxH + 3);
    doc.setFillColor(239, 242, 232); doc.roundedRect(x, by, boxW, boxH, 2, 2, 'F');
    doc.setTextColor(...muted); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(k.label.toUpperCase(), x + 3, by + 5);
    doc.setTextColor(...green); doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.text(k.value, x + 3, by + 11);
    doc.setTextColor(...muted); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.text(k.note, x + 3, by + 15);
  });
  y += Math.ceil(r.kpis.length / cols) * (boxH + 3) + 2;

  const heading = (title: string) => {
    ensure(22);
    doc.setTextColor(...green); doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.text(title, M, y + 4);
    doc.setDrawColor(...accent); doc.setLineWidth(0.4); doc.line(M, y + 6, W - M, y + 6);
    y += 9;
  };
  const paragraph = (value: string, size = 8.5) => {
    doc.setTextColor(60, 70, 64); doc.setFont('helvetica', 'normal'); doc.setFontSize(size);
    const lines = doc.splitTextToSize(value, W - 2 * M) as string[];
    ensure(lines.length * 3.8);
    doc.text(lines, M, y + 3); y += lines.length * 3.8 + 1.5;
  };

  if (r.observations.length) {
    heading('Key observations');
    for (const o of r.observations) paragraph(`•  ${o}`);
    y += 2;
  }

  const drawTable = (table: ReportTable, left: number, width: number, startY: number) => {
    doc.setTextColor(...accent); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
    doc.text(table.title, left, startY + 3);
    autoTable(doc, {
      startY: startY + 5,
      margin: { left, right: W - left - width, bottom: H - BOTTOM },
      tableWidth: width,
      head: [table.columns.map(c => c.label)],
      body: table.rows.length ? table.rows : [[{ content: table.empty, colSpan: table.columns.length, styles: { textColor: muted, fontStyle: 'italic' } }]],
      foot: table.rows.length && table.total ? [table.total] : undefined,
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.8, cellPadding: 1.4, lineColor: [229, 225, 212], lineWidth: 0.2, textColor: [45, 55, 50], overflow: 'linebreak' },
      headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [239, 242, 232], textColor: green, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [250, 249, 245] },
      didParseCell: (data) => { if (table.rows.length && table.columns[data.column.index]?.align === 'right') data.cell.styles.halign = 'right'; },
      showFoot: 'lastPage',
    });
    return { page: doc.getCurrentPageInfo().pageNumber, y: lastY() };
  };
  // Rough height of a table so short sections move to the next page instead of splitting after a row or two.
  const tableHeight = (table: ReportTable) => 11 + (Math.max(1, table.rows.length) + 1 + (table.total ? 1 : 0)) * 6.4;

  for (const section of r.sections) {
    ensure(Math.min(70, 10 + (section.intro ? 5 : 0) + Math.max(...section.tables.map(tableHeight))));
    heading(section.heading);
    if (section.intro) paragraph(section.intro, 8);
    if (section.tables.length === 2) {
      const half = (W - 2 * M - GAP) / 2, startPage = doc.getCurrentPageInfo().pageNumber;
      const a = drawTable(section.tables[0], M, half, y);
      doc.setPage(startPage);
      const b = drawTable(section.tables[1], M + half + GAP, half, y);
      const end = a.page > b.page || (a.page === b.page && a.y >= b.y) ? a : b;
      doc.setPage(end.page); y = end.y + 6;
    } else {
      for (const table of section.tables) { const end = drawTable(table, M, W - 2 * M, y); y = end.y + 6; }
    }
  }

  ensure(10);
  paragraph(r.disclaimer, 7.5);

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(229, 225, 212); doc.setLineWidth(0.2); doc.line(M, H - 10, W - M, H - 10);
    doc.setTextColor(...muted); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    doc.text(`Master Financial Planner  ·  ${r.generated}  ·  Estimates, not advice`, M, H - 6);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 6, { align: 'right' });
  }
  doc.save(fileName('pdf'));
}
