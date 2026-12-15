import type { ClaimRow, DayRow } from './api';
import { claimPaid, claimRemaining } from './claims';
import { dayLabel, diffDays, money, monthLabel, num, pctLabel, shortLabel, todayIso } from './helpers';

export type ReportData = {
    month: string;
    monthTitle: string;
    printedAt: string;
    summary: { label: string; value: string }[];
    days: { date: string; sales: number; expenses: number; net: number; margin: string }[];
    expenseRows: { date: string; name: string; amount: number }[];
    claimRows: { company: string; amount: number; paid: number; remaining: number; month: string; due: string; payments: string; state: string }[];
    totals: { sales: number; expenses: number; claims: number; net: number };
};

function claimState(claim: ClaimRow): string {
    const remaining = claimRemaining(claim);
    if (remaining <= 0) return claim.kind === 'due' ? 'اتدفعت' : 'خلصت';
    const paid = claimPaid(claim);
    if (paid > 0) return `مدفوع جزء · باقي ${Math.round(remaining)}`;
    const left = diffDays(todayIso(), claim.due_date);
    if (left < 0) return `فات ميعادها ${Math.abs(left)} يوم`;
    if (left === 0) return 'ميعادها النهارده';
    return `باقي ${left} يوم`;
}

export function buildReport(month: string, days: DayRow[], claims: ClaimRow[]): ReportData {
    const monthDays = days.filter((d) => d.day.slice(0, 7) === month).slice().sort((a, b) => a.day.localeCompare(b.day));
    const monthClaims = claims.filter((c) => c.month === month);

    const sales = monthDays.reduce((s, d) => s + d.sales, 0);
    const expenses = monthDays.reduce((s, d) => s + d.expenses.reduce((x, e) => x + e.amount, 0), 0);
    const claimsTotal = monthClaims.reduce((s, c) => s + c.amount, 0);
    const net = sales - expenses - claimsTotal;
    const openClaims = monthClaims.reduce((s, c) => s + claimRemaining(c), 0);
    const collected = monthClaims.reduce((s, c) => s + claimPaid(c), 0);

    const summary = [
        { label: 'صافي الشهر', value: money(net) },
        { label: 'المبيعات', value: money(sales) },
        { label: 'المصاريف', value: money(expenses) },
        { label: 'الربح التشغيلي', value: money(sales - expenses) },
        { label: 'هامش الربح', value: pctLabel(net, sales) },
        { label: 'مطالبات الشركات', value: money(claimsTotal) },
        { label: 'اتحصّل من المطالبات', value: money(collected) },
        { label: 'مطالبات لسه مفتوحة', value: money(openClaims) },
        { label: 'عدد الأيام المسجّلة', value: num(monthDays.length) },
    ];

    const dayRows = monthDays.map((d) => {
        const spent = d.expenses.reduce((s, e) => s + e.amount, 0);
        return { date: dayLabel(d.day), sales: d.sales, expenses: spent, net: d.sales - spent, margin: pctLabel(d.sales - spent, d.sales) };
    });

    const expenseRows: { date: string; name: string; amount: number }[] = [];
    monthDays.forEach((d) => d.expenses.forEach((e) => expenseRows.push({ date: dayLabel(d.day), name: e.name, amount: e.amount })));

    const claimRows = monthClaims
        .slice()
        .sort((a, b) => a.due_date.localeCompare(b.due_date))
        .map((c) => ({
            company: c.company,
            amount: c.amount,
            paid: claimPaid(c),
            remaining: claimRemaining(c),
            month: monthLabel(c.month),
            due: shortLabel(c.due_date),
            payments: (c.payments ?? []).map((p) => `${num(p.amount)} (${shortLabel(p.paid_on)})`).join(' · '),
            state: claimState(c),
        }));

    return {
        month,
        monthTitle: monthLabel(month),
        printedAt: new Date().toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }),
        summary,
        days: dayRows,
        expenseRows,
        claimRows,
        totals: { sales, expenses, claims: claimsTotal, net },
    };
}

const esc = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function reportHtml(report: ReportData): string {
    const summaryRows = report.summary.map((s) => `<tr><th>${esc(s.label)}</th><td>${esc(s.value)}</td></tr>`).join('');
    const dayRows = report.days.length
        ? report.days.map((d) => `<tr><td>${esc(d.date)}</td><td>${num(d.sales)}</td><td>${num(d.expenses)}</td><td>${num(d.net)}</td><td>${esc(d.margin)}</td></tr>`).join('')
        : '<tr><td colspan="5" class="empty">مفيش أيام مسجّلة</td></tr>';
    const expenseRows = report.expenseRows.length
        ? report.expenseRows.map((e) => `<tr><td>${esc(e.date)}</td><td>${esc(e.name)}</td><td>${num(e.amount)}</td></tr>`).join('')
        : '<tr><td colspan="3" class="empty">مفيش مصاريف</td></tr>';
    const claimRows = report.claimRows.length
        ? report.claimRows.map((c) => `<tr><td>${esc(c.company)}</td><td>${num(c.amount)}</td><td>${num(c.paid)}</td><td>${num(c.remaining)}</td><td>${esc(c.payments) || '—'}</td><td>${esc(c.due)}</td><td>${esc(c.state)}</td></tr>`).join('')
        : '<tr><td colspan="7" class="empty">مفيش مطالبات</td></tr>';

    return `
<div class="rp" dir="rtl">
  <header class="rp-head">
    <div>
      <div class="rp-kicker">صيدلية آية</div>
      <h1>تقرير شهر ${esc(report.monthTitle)}</h1>
    </div>
    <div class="rp-stamp">
      <span>اتطبع في</span>
      <b>${esc(report.printedAt)}</b>
    </div>
  </header>

  <section class="rp-hero">
    <span>صافي الشهر</span>
    <b>${num(report.totals.net)} <i>جنيه</i></b>
  </section>

  <section>
    <h2>ملخص الشهر</h2>
    <table class="rp-summary"><tbody>${summaryRows}</tbody></table>
  </section>

  <section>
    <h2>الأيام (${num(report.days.length)})</h2>
    <table>
      <thead><tr><th>اليوم</th><th>مبيعات</th><th>مصاريف</th><th>صافي</th><th>هامش</th></tr></thead>
      <tbody>${dayRows}</tbody>
    </table>
  </section>

  <section>
    <h2>المصاريف</h2>
    <table>
      <thead><tr><th>اليوم</th><th>البيان</th><th>المبلغ</th></tr></thead>
      <tbody>${expenseRows}</tbody>
    </table>
  </section>

  <section>
    <h2>المطالبات</h2>
    <table>
      <thead><tr><th>الشركة</th><th>المبلغ</th><th>المدفوع</th><th>الباقي</th><th>الدفعات</th><th>الميعاد</th><th>الحالة</th></tr></thead>
      <tbody>${claimRows}</tbody>
    </table>
  </section>

  <footer class="rp-foot">الأرقام من برنامج حسابات الصيدلية · صافي الشهر = المبيعات ناقص المصاريف ناقص مطالبات الشركات</footer>
</div>`;
}
