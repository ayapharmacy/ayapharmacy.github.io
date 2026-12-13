export const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const num = (n: number) => nf.format(Math.round(n * 100) / 100);
export const money = (n: number) => `${num(n)} جنيه`;

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayIso = () => isoOf(new Date());
export const currentMonth = () => todayIso().slice(0, 7);

export function parseIso(iso: string) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}
export function addDaysIso(iso: string, days: number) {
    const d = parseIso(iso);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}
export function diffDays(from: string, to: string) {
    return Math.round((parseIso(to).getTime() - parseIso(from).getTime()) / 86400000);
}
export const dayLabel = (iso: string) => {
    const d = parseIso(iso);
    return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
export const shortLabel = (iso: string) => {
    const d = parseIso(iso);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
export const monthLabel = (month: string) => {
    const [y, m] = month.split('-').map(Number);
    return `${MONTHS[(m || 1) - 1]} ${y}`;
};
export const monthFirstDay = (month: string) => `${month}-01`;
export function shiftMonth(month: string, delta: number) {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
export function daysWord(n: number) {
    if (n === 1) return 'يوم واحد';
    if (n === 2) return 'يومين';
    if (n <= 10) return `${n} أيام`;
    return `${n} يوم`;
}
export function lastMonths(count: number) {
    const out: string[] = [];
    let m = currentMonth();
    for (let i = 0; i < count; i += 1) {
        out.push(m);
        m = shiftMonth(m, -1);
    }
    return out;
}
export function parseAmount(value: string): number | null {
    const cleaned = value
        .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
        .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
        .replace(/[,\s]/g, '')
        .replace(/[^\d.]/g, '');
    if (!cleaned || cleaned === '.') return 0;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
}

/** نسبة مئوية مقرّبة لخانة عشرية واحدة، أو null لو مفيش مبيعات. */
export function pct(part: number, whole: number): number | null {
    if (!whole) return null;
    return Math.round((part / whole) * 1000) / 10;
}

export function pctLabel(part: number, whole: number): string {
    const value = pct(part, whole);
    return value === null ? '—' : `${num(value)}%`;
}
