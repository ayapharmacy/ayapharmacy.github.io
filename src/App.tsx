import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as api from './api';
import { buildReport } from './report';
import { invoiceText, parseQuickEntry, whatsappLink, type ParsedDay } from './quick';
import type { ClaimRow, DayRow } from './api';
import { claimPaid, claimRemaining, isClaimPartial, isLegacySettled, paymentsOf } from './claims';
import {
    addDaysIso, currentMonth, dayLabel, daysWord, diffDays, lastMonths, money, monthLabel, num, parseAmount, pctLabel, shiftMonth, shortLabel, todayIso,
} from './helpers';

type Tab = 'month' | 'days' | 'claims' | 'dash';
type SheetState =
    | null
    | { kind: 'day'; day?: string; draft?: ParsedDay }
    | { kind: 'claim' }
    | { kind: 'pay'; claim: ClaimRow }
    | { kind: 'voice' }
    | { kind: 'price' }
    | { kind: 'invoice' };

const TODAY = todayIso();

const PRESET_COMPANIES = ['فارما', 'ابن سينا', 'هاني برعي', 'الصيادلة', 'مستلزمات', 'كوزمو'];
const COMPANIES_KEY = 'aya.companies.v1';

function loadCompanies(): string[] {
    try {
        const raw = localStorage.getItem(COMPANIES_KEY);
        if (raw) {
            const saved = JSON.parse(raw) as string[];
            return Array.from(new Set([...PRESET_COMPANIES, ...saved.filter((x) => typeof x === 'string' && x.trim())]));
        }
    } catch {}
    return PRESET_COMPANIES.slice();
}

function rememberCompany(name: string) {
    const clean = name.trim();
    if (!clean) return;
    try {
        const raw = localStorage.getItem(COMPANIES_KEY);
        const saved = raw ? (JSON.parse(raw) as string[]) : [];
        if (!saved.includes(clean)) localStorage.setItem(COMPANIES_KEY, JSON.stringify([...saved, clean]));
    } catch {}
}

function Bars({ days }: { days: DayRow[] }) {
    if (!days.length) return null;
    const rows = days.map((d) => ({ day: d.day, sales: d.sales, spent: d.expenses.reduce((s, e) => s + e.amount, 0) }));
    const max = Math.max(...rows.map((r) => Math.max(r.sales, r.spent)), 1);
    return (
        <div className="bars" dir="rtl">
            {rows.map((r) => (
                <div className="bar-col" key={r.day} title={`${dayLabel(r.day)} · مبيعات ${num(r.sales)} · مصاريف ${num(r.spent)}`}>
                    <div className="bar-pair">
                        <span className="bar bar-sales" style={{ height: `${Math.max(3, (r.sales / max) * 100)}%` }} />
                        <span className="bar bar-spent" style={{ height: `${Math.max(2, (r.spent / max) * 100)}%` }} />
                    </div>
                    <span className="bar-day">{Number(r.day.slice(8))}</span>
                </div>
            ))}
        </div>
    );
}

function SplitBar({ parts }: { parts: { label: string; value: number; tone: string }[] }) {
    const shown = parts.filter((p) => p.value > 0);
    const total = shown.reduce((s, p) => s + p.value, 0);
    if (!total) return null;
    return (
        <div className="split">
            <div className="split-track">
                {shown.map((p) => (
                    <span key={p.label} className={`split-seg tone-${p.tone}`} style={{ width: `${(p.value / total) * 100}%` }} />
                ))}
            </div>
            <ul className="split-legend">
                {parts.map((p) => (
                    <li key={p.label}>
                        <i className={`dot tone-${p.tone}`} />
                        <span>{p.label}</span>
                        <b>{num(p.value)}</b>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function CompanyBars({ claims }: { claims: ClaimRow[] }) {
    const byCompany = new Map<string, number>();
    claims.filter((c) => claimRemaining(c) > 0).forEach((c) => byCompany.set(c.company, (byCompany.get(c.company) ?? 0) + claimRemaining(c)));
    const rows = Array.from(byCompany.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (!rows.length) return null;
    const max = Math.max(...rows.map((r) => r[1]), 1);
    return (
        <ul className="hbars">
            {rows.map(([company, value]) => (
                <li key={company}>
                    <span className="h-label">{company}</span>
                    <span className="h-track"><span className="h-fill" style={{ width: `${(value / max) * 100}%` }} /></span>
                    <b>{num(value)}</b>
                </li>
            ))}
        </ul>
    );
}

function ExpenseBars({ days }: { days: DayRow[] }) {
    const byName = new Map<string, number>();
    days.forEach((d) => d.expenses.forEach((e) => byName.set(e.name, (byName.get(e.name) ?? 0) + e.amount)));
    const rows = Array.from(byName.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (!rows.length) return null;
    const max = Math.max(...rows.map((r) => r[1]), 1);
    return (
        <ul className="hbars">
            {rows.map(([name, value]) => (
                <li key={name}>
                    <span className="h-label">{name}</span>
                    <span className="h-track"><span className="h-fill tone-fill-spent" style={{ width: `${(value / max) * 100}%` }} /></span>
                    <b>{num(value)}</b>
                </li>
            ))}
        </ul>
    );
}

function MonthlyBars({ months }: { months: { key: string; sales: number; spent: number; net: number }[] }) {
    if (!months.length) return null;
    const max = Math.max(...months.map((m) => Math.max(m.sales, m.spent, Math.abs(m.net))), 1);
    return (
        <div className="bars bars-months" dir="rtl">
            {months.map((m) => (
                <div className="bar-col" key={m.key} title={`${monthLabel(m.key)} · مبيعات ${num(m.sales)} · مصاريف ${num(m.spent)} · صافي ${num(m.net)}`}>
                    <div className="bar-pair">
                        <span className="bar bar-sales" style={{ height: `${Math.max(3, (m.sales / max) * 100)}%` }} />
                        <span className="bar bar-spent" style={{ height: `${Math.max(2, (m.spent / max) * 100)}%` }} />
                        <span className="bar bar-net" style={{ height: `${Math.max(3, (Math.max(0, m.net) / max) * 100)}%` }} />
                    </div>
                    <span className="bar-day">{monthLabel(m.key).split(' ')[0]}</span>
                </div>
            ))}
        </div>
    );
}

function Icon({ name }: { name: string }) {
    const paths: Record<string, React.ReactNode> = {
        month: <><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M8 2v4M16 2v4M3 10h18" /></>,
        days: <><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M8 2v4M16 2v4M3 10h18M8 15h3M13 15h3" /></>,
        claims: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>,
        plus: <path d="M12 5v14M5 12h14" />,
        close: <path d="M6 6l12 12M18 6L6 18" />,
        logout: <><path d="M15 12H4" /><path d="M8 8l-4 4 4 4" /><path d="M12 4h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" /></>,
        alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></>,
        chevron: <path d="M14 6l-6 6 6 6" />,
        chevronR: <path d="M10 6l6 6-6 6" />,
        dash: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
    };
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {paths[name] ?? null}
        </svg>
    );
}

function useCountUp(value: number, ms = 700) {
    const [shown, setShown] = useState(value);
    const fromRef = useRef(value);
    const rafRef = useRef(0);
    useEffect(() => {
        const from = fromRef.current;
        const to = value;
        if (from === to) { setShown(to); return; }
        const start = performance.now();
        const tick = (t: number) => {
            const k = Math.min(1, (t - start) / ms);
            const eased = 1 - Math.pow(1 - k, 3);
            setShown(from + (to - from) * eased);
            if (k < 1) rafRef.current = requestAnimationFrame(tick);
            else fromRef.current = to;
        };
        cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(tick);
        const settle = window.setTimeout(() => { fromRef.current = to; setShown(to); }, ms + 120);
        return () => { cancelAnimationFrame(rafRef.current); window.clearTimeout(settle); };
    }, [value, ms]);
    return shown;
}

function Count({ value }: { value: number }) {
    const shown = useCountUp(value);
    return <>{num(shown)}</>;
}

function Auth({ onDone }: { onDone: () => void }) {
    const [mode, setMode] = useState<'in' | 'up'>('in');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);

    async function submit(event: React.FormEvent) {
        event.preventDefault();
        setBusy(true);
        setMessage('');
        const error = mode === 'in' ? await api.signIn(email.trim(), password) : await api.signUp(email.trim(), password);
        setBusy(false);
        if (error) {
            setMessage(error);
            return;
        }
        if (mode === 'up') setMessage('تمام. لو الموقع طلب تأكيد الإيميل، افتح الرسالة وبعدها ادخل.');
        onDone();
    }

    return (
        <div className="auth">
            <div className="auth-card">
                <div className="brand">
                    <span className="brand-mark">آية</span>
                    <div>
                        <h1>حسابات صيدلية آية</h1>
                        <p>مبيعات ومصاريف كل يوم، وصافي الشهر، ومطالبات الشركات.</p>
                    </div>
                </div>
                <form onSubmit={submit} className="auth-form">
                    <label className="field">
                        <span>الإيميل</span>
                        <input type="email" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
                    </label>
                    <label className="field">
                        <span>الباسورد</span>
                        <input type="password" dir="ltr" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="٦ حروف على الأقل" />
                    </label>
                    {message && <p className="form-message">{message}</p>}
                    <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'لحظة…' : mode === 'in' ? 'دخول' : 'إنشاء حساب'}</button>
                    <button className="btn btn-ghost" type="button" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMessage(''); }}>
                        {mode === 'in' ? 'معنديش حساب، أعمل واحد' : 'عندي حساب، أدخل'}
                    </button>
                </form>
            </div>
        </div>
    );
}

function MonthSwitch({ month, onChange }: { month: string; onChange: (m: string) => void }) {
    const now = currentMonth();
    return (
        <div className="monthbar">
            <button className="mb-arrow" type="button" aria-label="الشهر اللي فات" onClick={() => onChange(shiftMonth(month, -1))}>
                <Icon name="chevronR" />
            </button>
            <div className="mb-center">
                <b>{monthLabel(month)}</b>
                {month !== now && (
                    <button className="mb-today" type="button" onClick={() => onChange(now)}>الشهر الحالي</button>
                )}
            </div>
            <button className="mb-arrow" type="button" aria-label="الشهر الجاي" onClick={() => onChange(shiftMonth(month, 1))}>
                <Icon name="chevron" />
            </button>
        </div>
    );
}

export default function App() {
    const [user, setUser] = useState<any>(api.demoMode ? { email: 'demo@aya' } : undefined);
    const [data, setData] = useState<{ days: DayRow[]; claims: ClaimRow[] }>({ days: [], claims: [] });
    const [ready, setReady] = useState(api.demoMode);
    const [tab, setTab] = useState<Tab>(() => {
        const hash = window.location.hash.replace('#', '');
        return hash === 'days' || hash === 'claims' || hash === 'dash' ? (hash as Tab) : 'month';
    });
    const [month, setMonth] = useState(currentMonth());
    const [sheet, setSheet] = useState<SheetState>(null);
    const [toast, setToast] = useState('');
    const [claimFilter, setClaimFilter] = useState<'all' | 'open' | 'done'>('all');
    const [period, setPeriod] = useState(6);
    const [exporting, setExporting] = useState<'' | 'xlsx' | 'pdf'>('');

    useEffect(() => {
        if (api.demoMode) return;
        api.getUser().then((u) => setUser(u ?? null));
        return api.onAuthChange((u) => setUser(u ?? null));
    }, []);

    useEffect(() => {
        if (!user) return;
        refresh();
    }, [user]);

    useEffect(() => {
        if (window.location.hash !== `#${tab}`) window.history.replaceState(null, '', `#${tab}`);
    }, [tab]);

    async function refresh() {
        try {
            setData(await api.fetchAll());
        } catch (error) {
            showToast('مش عارف أجيب البيانات. جرّب تحدّث الصفحة.');
        } finally {
            setReady(true);
        }
    }

    function showToast(text: string) {
        setToast(text);
        window.setTimeout(() => setToast(''), 2600);
    }

    const monthDays = useMemo(
        () => data.days.filter((d) => d.day.slice(0, 7) === month).sort((a, b) => a.day.localeCompare(b.day)),
        [data.days, month],
    );

    const monthClaims = useMemo(() => data.claims.filter((c) => c.month === month), [data.claims, month]);

    const totals = useMemo(() => {
        const sales = monthDays.reduce((s, d) => s + d.sales, 0);
        const spent = monthDays.reduce((s, d) => s + d.expenses.reduce((x, e) => x + e.amount, 0), 0);
        const inMonth = monthClaims;
        const claimsOnly = inMonth.filter((c) => c.kind === 'claim').reduce((s, c) => s + c.amount, 0);
        const duesOnly = inMonth.filter((c) => c.kind === 'due').reduce((s, c) => s + c.amount, 0);
        // المفتوح = الباقي بعد الدفعات (مش المبلغ كله)
        const openAll = inMonth.reduce((s, c) => s + claimRemaining(c), 0);
        const owedNow = data.claims.filter((c) => c.kind === 'due').reduce((s, c) => s + claimRemaining(c), 0);
        const owedToMe = data.claims.filter((c) => c.kind === 'claim').reduce((s, c) => s + claimRemaining(c), 0);
        return { sales, spent, operating: sales - spent, claimsOnly, duesOnly, openAll, owedNow, owedToMe, net: sales - spent - claimsOnly - duesOnly };
    }, [monthDays, monthClaims, data.claims, month]);

    const monthly = useMemo(() => {
        const map = new Map<string, { key: string; sales: number; spent: number; claims: number; dues: number }>();
        const touch = (key: string) => {
            if (!map.has(key)) map.set(key, { key, sales: 0, spent: 0, claims: 0, dues: 0 });
            return map.get(key) as { key: string; sales: number; spent: number; claims: number; dues: number };
        };
        data.days.forEach((d) => {
            const m = touch(d.day.slice(0, 7));
            m.sales += d.sales;
            m.spent += d.expenses.reduce((x, e) => x + e.amount, 0);
        });
        data.claims.forEach((c) => {
            const m = touch(c.month);
            if (c.kind === 'claim') m.claims += c.amount;
            else m.dues += c.amount;
        });
        return Array.from(map.values())
            .map((m) => ({ ...m, net: m.sales - m.spent - m.claims - m.dues }))
            .sort((a, b) => a.key.localeCompare(b.key));
    }, [data]);

    const showed = useMemo(() => monthly.slice(-period), [monthly, period]);

    const openClaims = useMemo(
        () => data.claims.filter((c) => claimRemaining(c) > 0).slice().sort((a, b) => a.due_date.localeCompare(b.due_date)),
        [data.claims],
    );
    const dueSoon = openClaims.filter((c) => diffDays(TODAY, c.due_date) <= 10);

    const sortedClaims = useMemo(() => {
        const list = data.claims.slice().sort((a, b) => {
            const aDone = claimRemaining(a) <= 0;
            const bDone = claimRemaining(b) <= 0;
            if (aDone !== bDone) return aDone ? 1 : -1;
            return a.due_date.localeCompare(b.due_date);
        });
        if (claimFilter === 'open') return list.filter((c) => claimRemaining(c) > 0);
        if (claimFilter === 'done') return list.filter((c) => claimRemaining(c) <= 0);
        return list;
    }, [data.claims, claimFilter]);

    async function exportMonth(kind: 'xlsx' | 'pdf') {
        setExporting(kind);
        try {
            const report = buildReport(month, data.days, data.claims);
            const name = `ayapharmacy-${month}`;
            if (kind === 'xlsx') {
                const { buildXlsx, reportSheets, downloadBlob } = await import('./export-xlsx');
                const bytes = buildXlsx(reportSheets(report));
                downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`);
                showToast('اتنزّل ملف Excel');
            } else {
                const { exportPdf } = await import('./export-pdf');
                await exportPdf(report, `${name}.pdf`);
                showToast('اتنزّل ملف PDF');
            }
        } catch {
            showToast('مقدرتش أجهّز الملف، جرّب تاني.');
        } finally {
            setExporting('');
        }
    }

    function claimState(claim: ClaimRow) {
        const remaining = claimRemaining(claim);
        if (remaining <= 0) return claim.kind === 'due' ? 'اتدفعت' : 'خلصت';
        if (isClaimPartial(claim)) return `باقي ${num(remaining)}`;
        const left = diffDays(TODAY, claim.due_date);
        if (left < 0) return `فات ميعادها ${daysWord(Math.abs(left))}`;
        if (left === 0) return 'ميعادها النهارده';
        return `باقي ${daysWord(left)}`;
    }

    async function saveDay(row: DayRow, isNew: boolean) {
        setSheet(null);
        await api.upsertDay(row);
        await refresh();
        setMonth(row.day.slice(0, 7));
        showToast(isNew ? `اتسجل ${dayLabel(row.day)}` : `اتظبط ${dayLabel(row.day)}`);
    }

    async function deleteDay(day: string) {
        setSheet(null);
        await api.removeDay(day);
        await refresh();
        showToast(`اتشال ${dayLabel(day)}`);
    }

    async function saveClaim(row: Omit<ClaimRow, 'id' | 'payments'>) {
        setSheet(null);
        await api.createClaim(row);
        await refresh();
        setMonth(row.month);
        showToast(`اتسجلت مطالبة ${row.company}`);
    }

    async function toggleClaim(claim: ClaimRow) {
        await api.updateClaim(claim.id, { settled: !claim.settled });
        await refresh();
        showToast(claim.settled ? 'رجعت مفتوحة' : claim.kind === 'due' ? 'اتسجل إنها اتدفعت' : 'اتسجل إن الشركة خدتها');
    }

    /** دفعة كاملة أو جزء: بتتسجل بتاريخها، ولو كملت المبلغ المطالبة بتتقفل. */
    async function savePayment(claim: ClaimRow, amount: number, paidOn: string) {
        setSheet(null);
        await api.addClaimPayment(claim.id, amount, paidOn);
        if (claimPaid(claim) + amount >= claim.amount - 0.005 && !claim.settled) {
            await api.updateClaim(claim.id, { settled: true });
        }
        await refresh();
        showToast(`اتسجلت دفعة ${money(amount)} · ${shortLabel(paidOn)}`);
    }

    async function payFull(claim: ClaimRow) {
        const remaining = claimRemaining(claim);
        if (remaining <= 0) return;
        await api.addClaimPayment(claim.id, remaining, TODAY);
        if (!claim.settled) await api.updateClaim(claim.id, { settled: true });
        await refresh();
        showToast(claim.kind === 'due' ? 'اتسجل إنها اتدفعت كاملة' : 'اتسجل إن الشركة خدتها كاملة');
    }

    async function removePayment(claim: ClaimRow, payment: api.ClaimPayment) {
        if (!window.confirm(`تشيل دفعة ${money(payment.amount)} بتاريخ ${shortLabel(payment.paid_on)}؟`)) return;
        await api.deleteClaimPayment(payment.id);
        if (claim.settled && claimRemaining(claim) + payment.amount > 0.005) {
            await api.updateClaim(claim.id, { settled: false });
        }
        await refresh();
        showToast('اتشالت الدفعة');
    }

    async function removeClaim(claim: ClaimRow) {
        await api.deleteClaim(claim.id);
        await refresh();
        showToast('اتشالت');
    }

    if (!api.demoMode && user === undefined) {
        return <div className="splash"><div className="spinner" /></div>;
    }
    if (!user) {
        return <Auth onDone={() => {}} />;
    }

    return (
        <div className="app">
            <header className="topbar">
                <div className="topbar-text">
                    <span className="kicker">صيدلية آية</span>
                    <h1>حسابات الصيدلية</h1>
                </div>
                {!api.demoMode && (
                    <button className="icon-btn" type="button" aria-label="خروج" onClick={async () => { await api.signOut(); setUser(null); }}>
                        <Icon name="logout" />
                    </button>
                )}
            </header>

            <main className="content">
                <div className="tabpane" key={`${tab}-${month}`}>
                {!ready ? (
                    <div className="loading"><div className="spinner" /></div>
                ) : tab === 'month' ? (
                    <>
                        <MonthSwitch month={month} onChange={setMonth} />

                        <div className="quick-row">
                            <button className="quick-btn" type="button" onClick={() => setSheet({ kind: 'day', day: TODAY })}>
                                <i><Icon name="plus" /></i>سجّل يوم
                            </button>
                            <button className="quick-btn alt" type="button" onClick={() => setSheet({ kind: 'claim' })}>
                                <i><Icon name="claims" /></i>مطالبة شركة
                            </button>
                        </div>

                        <section className="hero">
                            <span className="hero-label">صافي الشهر</span>
                            <span className="hero-amount">
                                <span className="hero-value"><Count value={totals.net} /></span>
                                <span className="hero-unit">جنيه</span>
                            </span>
                            <div className="hero-split">
                                <span>مبيعات <b>{num(totals.sales)}</b></span>
                                <span>مصاريف <b>{num(totals.spent)}</b></span>
                                <span>هامش الربح <b>{pctLabel(totals.net, totals.sales)}</b></span>
                            </div>
                        </section>

                        <section className="facts">
                            <div><span>ربح قبل مطالبات الشركات</span><b><Count value={totals.operating} /> جنيه</b></div>
                            <div><span>مطالبات اتخصمت من الشهر</span><b><Count value={totals.claimsOnly + totals.duesOnly} /> جنيه</b></div>
                            <div><span>مطالبات لسه مفتوحة</span><b><Count value={totals.openAll} /> جنيه</b></div>
                        </section>
                        {monthDays.length > 0 && (
                            <section className="card chart-card">
                                <div className="card-head">
                                    <h2 className="card-title">مبيعات ومصاريف كل يوم</h2>
                                    <span className="chart-key"><i className="dot tone-sales" />مبيعات<i className="dot tone-spent" />مصاريف</span>
                                </div>
                                <Bars days={monthDays} />
                            </section>
                        )}

                        {(totals.spent > 0 || totals.claimsOnly > 0 || totals.duesOnly > 0) && (
                            <section className="card chart-card">
                                <div className="card-head"><h2 className="card-title">الشهر بيتقسم إزاي</h2></div>
                                <SplitBar
                                    parts={[
                                        { label: 'مصاريف', value: Math.round(totals.spent), tone: 'spent' },
                                        { label: 'مطالبات الشركات', value: Math.round(totals.claimsOnly), tone: 'claim' },
                                        { label: 'مبالغ عليا', value: Math.round(totals.duesOnly), tone: 'due' },
                                        { label: 'صافي', value: Math.max(0, Math.round(totals.net)), tone: 'net' },
                                    ]}
                                />
                            </section>
                        )}

                        <details className="note-details">
                            <summary>إزاي بيتحسب؟</summary>
                            <p>صافي الشهر = المبيعات ناقص المصاريف ناقص مطالبات الشركات. المطالبة بتتخصم من شهر المبيعات اللي اتعملت فيه، حتى لو الشركة خدتها في شهر تاني. وهامش الربح = الصافي ÷ المبيعات.</p>
                        </details>

                        <section className="card export-card">
                            <div className="card-head">
                                <h2 className="card-title">تصدير الشهر</h2>
                                <span className="muted">{monthDays.length} يوم · {monthClaims.length} مطالبة</span>
                            </div>
                            <p className="note small">ملف فيه الأيام والمصاريف والمطالبات وملخص الشهر بنفس الأرقام، عربي.</p>
                            <div className="export-actions">
                                <button className="btn btn-primary" type="button" disabled={exporting !== ''} onClick={() => exportMonth('xlsx')}>
                                    {exporting === 'xlsx' ? 'بجهّز الملف…' : 'Excel (xlsx)'}
                                </button>
                                <button className="btn" type="button" disabled={exporting !== ''} onClick={() => exportMonth('pdf')}>
                                    {exporting === 'pdf' ? 'بجهّز الملف…' : 'PDF'}
                                </button>
                            </div>
                        </section>

                        {dueSoon.length > 0 && (
                            <section className="card warn">
                                <h2 className="card-title"><Icon name="alert" /> مطالبات محتاجة متابعة</h2>
                                <ul className="reminders">
                                    {dueSoon.map((c) => (
                                        <li key={c.id}>
                                            <div>
                                                <b>{c.company}</b>
                                                <span>{c.kind === 'due' ? 'عليا للشركة' : 'الشركة بتاخدها'} · على شهر {monthLabel(c.month)}</span>
                                            </div>
                                            <div className="reminder-side">
                                                <b>{num(claimRemaining(c))}</b>
                                                <span className={diffDays(TODAY, c.due_date) < 0 ? 'late' : ''}>{claimState(c)}</span>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}

                        <section className="card">
                            <div className="card-head">
                                <h2 className="card-title">آخر الأيام</h2>
                                <button className="link-btn" type="button" onClick={() => setTab('days')}>كل الأيام</button>
                            </div>
                            {monthDays.length === 0 ? (
                                <p className="empty">مفيش أيام مسجّلة في الشهر ده لسه.</p>
                            ) : (
                                <ul className="day-list compact">
                                    {monthDays.slice(-3).reverse().map((day) => (
                                        <li key={day.day}>
                                            <div>
                                                <b>{dayLabel(day.day)}</b>
                                                <span>مصاريف {num(day.expenses.reduce((s, e) => s + e.amount, 0))}</span>
                                            </div>
                                            <div className="day-side">
                                                <b>{num(day.sales)}</b>
                                                <span>{num(day.sales - day.expenses.reduce((s, e) => s + e.amount, 0))} صافي</span>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    </>
                ) : tab === 'days' ? (
                    <>
                        <MonthSwitch month={month} onChange={setMonth} />
                        <div className="tool-chips">
                            <button className="chip" type="button" onClick={() => setSheet({ kind: 'voice' })}>سجّل بالكلام</button>
                            <button className="chip" type="button" onClick={() => setSheet({ kind: 'price' })}>حاسبة سعر البيع</button>
                            <button className="chip" type="button" onClick={() => setSheet({ kind: 'invoice' })}>فاتورة واتساب</button>
                        </div>
                        <section className="card">
                            <div className="card-head">
                                <h2 className="card-title">أيام {monthLabel(month)}</h2>
                                <span className="muted">{monthDays.length} يوم</span>
                            </div>
                            {monthDays.length === 0 ? (
                                <p className="empty">مفيش أيام مسجّلة في الشهر ده. اضغط + وسجّل يوم.</p>
                            ) : (
                                <ul className="day-list">
                                    {monthDays.slice().reverse().map((day) => {
                                        const spent = day.expenses.reduce((s, e) => s + e.amount, 0);
                                        return (
                                            <li key={day.day}>
                                                <button className="day-main" type="button" onClick={() => setSheet({ kind: 'day', day: day.day })}>
                                                    <span className="day-info">
                                                        <b>{dayLabel(day.day)}</b>
                                                        <span className="day-metrics">
                                                            <span>مبيعات <b>{num(day.sales)}</b></span>
                                                            <span>مصاريف <b>{num(spent)}</b></span>
                                                            <span>صافي <b>{num(day.sales - spent)}</b></span>
                                                            <span>هامش <b>{pctLabel(day.sales - spent, day.sales)}</b></span>
                                                        </span>
                                                        {day.expenses.length > 0 && (
                                                            <span className="day-expenses">{day.expenses.map((e) => `${e.name} ${num(e.amount)}`).join(' · ')}</span>
                                                        )}
                                                    </span>
                                                    <Icon name="chevron" />
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </section>
                    </>
                ) : tab === 'dash' ? (
                    <>
                        <div className="segmented">
                            {[3, 6, 9, 12].map((value) => (
                                <button key={value} type="button" className={period === value ? 'is-active' : ''} onClick={() => setPeriod(value)}>
                                    {value === 12 ? 'سنة' : `${num(value)} شهور`}
                                </button>
                            ))}
                        </div>

                        <section className="dash-strip">
                            <div><span>مبيعات</span><b>{num(showed.reduce((s, m) => s + m.sales, 0))}</b></div>
                            <div><span>مصاريف</span><b>{num(showed.reduce((s, m) => s + m.spent, 0))}</b></div>
                            <div><span>صافي</span><b>{num(showed.reduce((s, m) => s + m.net, 0))}</b></div>
                        </section>

                        <section className="card chart-card">
                            <div className="card-head">
                                <h2 className="card-title">هامش الربح</h2>
                                <span className="muted">{pctLabel(showed.reduce((s, m) => s + m.net, 0), showed.reduce((s, m) => s + m.sales, 0))} في المدة</span>
                            </div>
                            <ul className="hbars">
                                {showed.slice().reverse().map((m) => (
                                    <li key={m.key}>
                                        <span className="h-label">{monthLabel(m.key)}</span>
                                        <span className="h-track"><span className="h-fill" style={{ width: `${Math.max(0, Math.min(100, m.sales ? ((m.net / m.sales) * 100) : 0))}%` }} /></span>
                                        <b>{pctLabel(m.net, m.sales)}</b>
                                    </li>
                                ))}
                            </ul>
                        </section>

                        <section className="card chart-card">
                            <div className="card-head">
                                <h2 className="card-title">الشهور</h2>
                                <span className="chart-key"><i className="dot tone-sales" />مبيعات<i className="dot tone-spent" />مصاريف<i className="dot tone-net" />صافي</span>
                            </div>
                            {showed.length ? <MonthlyBars months={showed} /> : <p className="empty">لسه مفيش بيانات.</p>}
                        </section>

                        <section className="card chart-card">
                            <div className="card-head"><h2 className="card-title">توزيع المصاريف</h2></div>
                            {data.days.some((d) => d.expenses.length) ? <ExpenseBars days={data.days} /> : <p className="empty">لسه مفيش مصاريف مسجّلة.</p>}
                        </section>

                        <section className="card chart-card">
                            <div className="card-head"><h2 className="card-title">المطالبات والمبالغ</h2></div>
                            <SplitBar
                                parts={[
                                    { label: 'عليا للشركات', value: Math.round(totals.owedNow), tone: 'due' },
                                    { label: 'ليك عند الشركات', value: Math.round(totals.owedToMe), tone: 'claim' },
                                ]}
                            />
                            {data.claims.some((c) => !c.settled) ? <CompanyBars claims={data.claims} /> : <p className="empty">مفيش حاجة مفتوحة.</p>}
                        </section>
                    </>
                ) : (
                    <>
                        <div className="segmented">
                            {(['all', 'open', 'done'] as const).map((value) => (
                                <button key={value} type="button" className={claimFilter === value ? 'is-active' : ''} onClick={() => setClaimFilter(value)}>
                                    {value === 'all' ? 'الكل' : value === 'open' ? 'لسه' : 'خلصت'}
                                </button>
                            ))}
                        </div>
                        <section className="card">
                            <div className="card-head">
                                <h2 className="card-title">مطالبات الشركات</h2>
                                <span className="muted">{num(openClaims.reduce((s, c) => s + claimRemaining(c), 0))} لسه</span>
                            </div>
                            {sortedClaims.length === 0 ? (
                                <p className="empty">مفيش مطالبات هنا. اضغط + وضيف مطالبة.</p>
                            ) : (
                                <ul className="claim-list">
                                    {sortedClaims.map((claim) => {
                                        const paid = claimPaid(claim);
                                        const remaining = claimRemaining(claim);
                                        const done = remaining <= 0;
                                        const partial = isClaimPartial(claim);
                                        return (
                                            <li key={claim.id} className={done ? 'is-done' : ''}>
                                                <div className="claim-head">
                                                    <b>{claim.company}</b>
                                                    <span className={`pill${!done && diffDays(TODAY, claim.due_date) < 0 ? ' is-late' : ''}${done ? ' is-done' : ''}${partial ? ' is-partial' : ''}`}>
                                                        {claimState(claim)}
                                                    </span>
                                                </div>
                                                <div className="claim-meta">
                                                    <span><b>{money(claim.amount)}</b> · {claim.kind === 'due' ? 'عليا للشركة' : 'الشركة بتاخدها'}</span>
                                                    <span>على شهر {monthLabel(claim.month)} · {claim.kind === 'due' ? 'بتتدفع' : 'بتتحصّل'} {shortLabel(claim.due_date)}</span>
                                                </div>
                                                {paid > 0 && (
                                                    <div className="claim-pay">
                                                        <div className="pay-line">
                                                            <span>دفعت <b>{money(paid)}</b></span>
                                                            <span>باقي <b>{money(remaining)}</b></span>
                                                        </div>
                                                        <ul className="pay-list">
                                                            {paymentsOf(claim).map((p) => (
                                                                <li key={p.id}>
                                                                    <span className="pay-amount">{money(p.amount)}</span>
                                                                    <span className="pay-date">{dayLabel(p.paid_on)}</span>
                                                                    <button type="button" className="pay-del" aria-label="امسح الدفعة" onClick={() => removePayment(claim, p)}>×</button>
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                )}
                                                <div className="claim-actions">
                                                    {remaining > 0 && (
                                                        <>
                                                            <button className="btn btn-small btn-primary" type="button" onClick={() => payFull(claim)}>دفعت الكل</button>
                                                            <button className="btn btn-small" type="button" onClick={() => setSheet({ kind: 'pay', claim })}>دفعت جزء</button>
                                                        </>
                                                    )}
                                                    {isLegacySettled(claim) && (
                                                        <button className="btn btn-small" type="button" onClick={() => toggleClaim(claim)}>رجّعها مفتوحة</button>
                                                    )}
                                                    <button className="btn btn-small btn-danger" type="button" onClick={() => { if (window.confirm('تشيل المطالبة دي؟')) removeClaim(claim); }}>حذف</button>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </section>
                    </>
                )}
                </div>
            </main>

            {(tab === 'days' || tab === 'claims') && (
                <button className="fab" type="button" aria-label={tab === 'days' ? 'سجّل يوم' : 'ضيف مطالبة'} onClick={() => setSheet(tab === 'days' ? { kind: 'day' } : { kind: 'claim' })}>
                    <Icon name="plus" />
                    <span className="fab-label">{tab === 'days' ? 'سجّل يوم' : 'مطالبة'}</span>
                </button>
            )}

            <nav className="tabbar">
                {([['month', 'الشهر'], ['days', 'الأيام'], ['claims', 'المطالبات'], ['dash', 'الرسوم']] as const).map(([value, label]) => (
                    <button key={value} type="button" className={tab === value ? 'is-active' : ''} onClick={() => setTab(value as Tab)}>
                        <Icon name={value} />
                        <span>{label}</span>
                    </button>
                ))}
            </nav>

            {sheet?.kind === 'day' && (
                <DaySheet
                    initial={sheet.day ? data.days.find((d) => d.day === sheet.day) : undefined}
                    draft={sheet.draft}
                    onClose={() => setSheet(null)}
                    onSave={saveDay}
                    onDelete={deleteDay}
                />
            )}
            {sheet?.kind === 'voice' && (
                <VoiceSheet
                    onClose={() => setSheet(null)}
                    onParsed={(parsed) => setSheet({ kind: 'day', day: todayIso(), draft: parsed })}
                />
            )}
            {sheet?.kind === 'price' && <PriceSheet onClose={() => setSheet(null)} />}
            {sheet?.kind === 'invoice' && <InvoiceSheet onClose={() => setSheet(null)} />}
            {sheet?.kind === 'claim' && (
                <ClaimSheet defaultMonth={month} onClose={() => setSheet(null)} onSave={saveClaim} />
            )}
            {sheet?.kind === 'pay' && (
                <PaymentSheet
                    claim={sheet.claim}
                    onClose={() => setSheet(null)}
                    onSave={(amount, paidOn) => savePayment(sheet.claim, amount, paidOn)}
                />
            )}

            {toast && <div className="toast">{toast}</div>}
        </div>
    );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = '';
        };
    }, [onClose]);
    return (
        <div className="sheet-wrap">
            <div className="sheet-backdrop" onClick={onClose} />
            <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
                <div className="sheet-head">
                    <h2>{title}</h2>
                    <button className="icon-btn" type="button" aria-label="إغلاق" onClick={onClose}><Icon name="close" /></button>
                </div>
                <div className="sheet-body">{children}</div>
            </div>
        </div>
    );
}

function VoiceSheet({ onClose, onParsed }: { onClose: () => void; onParsed: (parsed: ParsedDay) => void }) {
    const [text, setText] = useState('');
    const [listening, setListening] = useState(false);
    const [error, setError] = useState('');
    const [supported, setSupported] = useState(false);
    const recRef = useRef<any>(null);

    useEffect(() => {
        const w = window as any;
        setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
        return () => {
            try {
                recRef.current?.stop();
            } catch {}
        };
    }, []);

    function toggleMic() {
        const w = window as any;
        const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
        if (!SR) return;
        if (listening) {
            try {
                recRef.current?.stop();
            } catch {}
            setListening(false);
            return;
        }
        const rec = new SR();
        rec.lang = 'ar-EG';
        rec.interimResults = false;
        rec.continuous = false;
        rec.onresult = (event: any) => {
            const said = Array.from(event.results)
                .map((r: any) => r[0].transcript)
                .join(' ');
            setText((prev) => (prev ? `${prev} ${said}` : said));
        };
        rec.onerror = () => {
            setListening(false);
            setError('المايك مش راضي يسمع. اكتب الكلام في الخانة وأنا هفهمه.');
        };
        rec.onend = () => setListening(false);
        recRef.current = rec;
        try {
            rec.start();
            setListening(true);
            setError('');
        } catch {
            setError('مش قادر أشغّل المايك هنا.');
        }
    }

    function submit(event: React.FormEvent) {
        event.preventDefault();
        const parsed = parseQuickEntry(text);
        if (parsed.sales === null && parsed.expenses.length === 0) {
            setError('مش لاقي أرقام. اكتب مثلاً: مبيعات 3500 ومصاريف بضاعة 800 وكهربا 200');
            return;
        }
        onParsed(parsed);
    }

    return (
        <Sheet title="سجّل يوم بالكلام" onClose={onClose}>
            <form className="form" onSubmit={submit}>
                <label className="field">
                    <span>اتكلم أو اكتب زي ما بتحكي</span>
                    <textarea
                        className="voice-box"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder="مثال: النهارده مبيعات 3500 ومصاريف بضاعة 800 وكهربا 200"
                        rows={4}
                    />
                </label>
                <div className="voice-actions">
                    {supported ? (
                        <button className={`btn${listening ? ' btn-danger' : ''}`} type="button" onClick={toggleMic}>
                            {listening ? 'وقّف التسجيل' : 'اتكلم'}
                        </button>
                    ) : (
                        <span className="note small">المايك مش متاح على المتصفح ده، اكتب في الخانة فوق.</span>
                    )}
                </div>
                {error && <p className="form-message">{error}</p>}
                <p className="note small">هجهّز الأرقام في نموذج اليوم، وتراجعها قبل الحفظ.</p>
                <div className="form-actions">
                    <button className="btn btn-primary" type="submit">جهّز اليوم</button>
                </div>
            </form>
        </Sheet>
    );
}

function PriceSheet({ onClose }: { onClose: () => void }) {
    const [cost, setCost] = useState('');
    const [margin, setMargin] = useState('25');
    const [sale, setSale] = useState('');

    const costValue = parseAmount(cost);
    const marginValue = parseAmount(margin);
    const saleValue = parseAmount(sale);

    const suggested = costValue && costValue > 0 && marginValue !== null && marginValue < 100 ? costValue / (1 - marginValue / 100) : null;
    const profit = suggested !== null && costValue ? suggested - costValue : null;
    const actualMargin = saleValue && saleValue > 0 && costValue && costValue > 0 ? ((saleValue - costValue) / saleValue) * 100 : null;

    return (
        <Sheet title="حاسبة سعر البيع" onClose={onClose}>
            <div className="form">
                <label className="field">
                    <span>سعر الشراء (جنيه)</span>
                    <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" />
                </label>
                <label className="field">
                    <span>نسبة الربح المطلوبة (% من سعر البيع)</span>
                    <input inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} placeholder="25" />
                </label>
                <div className="calc-result">
                    <div>
                        <span>سعر البيع المقترح</span>
                        <b>{suggested !== null ? `${num(Math.round(suggested * 100) / 100)} جنيه` : '—'}</b>
                    </div>
                    <div>
                        <span>الربح في الوحدة</span>
                        <b>{profit !== null ? `${num(Math.round(profit * 100) / 100)} جنيه` : '—'}</b>
                    </div>
                </div>
                <label className="field">
                    <span>أو: عايز تشوف نسبة ربح سعر بيع معين؟</span>
                    <input inputMode="decimal" value={sale} onChange={(e) => setSale(e.target.value)} placeholder="سعر البيع اللي في دماغك" />
                </label>
                {actualMargin !== null && (
                    <div className="calc-result">
                        <div>
                            <span>النسبة الفعلية</span>
                            <b>{pctLabel(saleValue! - costValue!, saleValue!)}</b>
                        </div>
                        <div>
                            <span>الربح</span>
                            <b>{num(Math.round((saleValue! - costValue!) * 100) / 100)} جنيه</b>
                        </div>
                    </div>
                )}
                <p className="note small">الحساب على أساس إن النسبة من سعر البيع نفسه (زي هامش الربح في البرنامج).</p>
            </div>
        </Sheet>
    );
}

function InvoiceSheet({ onClose }: { onClose: () => void }) {
    const [customer, setCustomer] = useState('');
    const [items, setItems] = useState<{ name: string; qty: string; price: string }[]>([{ name: '', qty: '1', price: '' }]);
    const [copied, setCopied] = useState(false);

    const parsedItems = items.map((item) => ({
        name: item.name,
        qty: parseAmount(item.qty) ?? 1,
        price: parseAmount(item.price) ?? 0,
    }));
    const text = invoiceText(parsedItems, customer, dayLabel(todayIso()));
    const total = parsedItems.reduce((sum, item) => sum + (item.name.trim() ? item.qty * item.price : 0), 0);

    function update(index: number, patch: Partial<{ name: string; qty: string; price: string }>) {
        setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    }

    async function copy() {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    }

    return (
        <Sheet title="فاتورة سريعة" onClose={onClose}>
            <div className="form">
                <label className="field">
                    <span>اسم العميل (اختياري)</span>
                    <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="مثال: أ. محمد" />
                </label>
                <div className="field">
                    <span>الأصناف</span>
                    {items.map((item, index) => (
                        <div className="inv-row" key={index}>
                            <input value={item.name} onChange={(e) => update(index, { name: e.target.value })} placeholder="الصنف" />
                            <input inputMode="decimal" value={item.qty} onChange={(e) => update(index, { qty: e.target.value })} placeholder="عدد" className="inv-qty" />
                            <input inputMode="decimal" value={item.price} onChange={(e) => update(index, { price: e.target.value })} placeholder="سعر" className="inv-price" />
                        </div>
                    ))}
                    <button className="link-btn" type="button" onClick={() => setItems((prev) => [...prev, { name: '', qty: '1', price: '' }])}>
                        + ضيف صنف
                    </button>
                </div>
                <div className="calc-result">
                    <div>
                        <span>الإجمالي</span>
                        <b>{num(total)} جنيه</b>
                    </div>
                </div>
                <pre className="inv-preview">{text}</pre>
                <div className="export-actions">
                    <a className="btn btn-primary" href={whatsappLink(text)} target="_blank" rel="noopener noreferrer">ابعت على واتساب</a>
                    <button className="btn" type="button" onClick={copy}>{copied ? 'اتنسخ ✓' : 'انسخ النص'}</button>
                </div>
                <p className="note small">واتساب هيفتح وانت تختار العميل من جهات الاتصال.</p>
            </div>
        </Sheet>
    );
}

function DaySheet({ initial, draft, onClose, onSave, onDelete }: {
    initial?: DayRow;
    draft?: ParsedDay;
    onClose: () => void;
    onSave: (row: DayRow, isNew: boolean) => void;
    onDelete: (day: string) => void;
}) {
    const [day, setDay] = useState(initial?.day ?? todayIso());
    const [sales, setSales] = useState(initial ? String(initial.sales) : draft && draft.sales !== null ? String(draft.sales) : '');
    const [expenses, setExpenses] = useState<{ name: string; amount: string }[]>(
        initial && initial.expenses.length
            ? initial.expenses.map((e) => ({ name: e.name, amount: String(e.amount) }))
            : draft && draft.expenses.length
              ? draft.expenses.map((e) => ({ name: e.name, amount: String(e.amount) }))
              : [{ name: '', amount: '' }],
    );
    const [error, setError] = useState('');
    const [confirmDelete, setConfirmDelete] = useState(false);

    function submit(event: React.FormEvent) {
        event.preventDefault();
        const amount = parseAmount(sales);
        if (!day) { setError('اختار التاريخ.'); return; }
        if (amount === null || amount < 0) { setError('اكتب مبيعات اليوم بأرقام.'); return; }
        const list = [];
        for (const row of expenses) {
            const value = parseAmount(row.amount);
            if (value === null || value < 0) { setError('فيه مبلغ مصروف مش مفهوم.'); return; }
            if (row.name.trim() || value > 0) list.push({ name: row.name.trim() || 'مصروف', amount: value });
        }
        onSave({ day, sales: amount, expenses: list }, !initial);
    }

    return (
        <Sheet title={initial ? 'تعديل يوم' : 'تسجيل يوم'} onClose={onClose}>
            <form className="form" onSubmit={submit}>
                <label className="field">
                    <span>التاريخ</span>
                    <input type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
                </label>
                <label className="field">
                    <span>مبيعات اليوم (جنيه)</span>
                    <input inputMode="decimal" value={sales} onChange={(e) => setSales(e.target.value)} placeholder="0" />
                </label>
                <div className="field">
                    <span>مصاريف اليوم</span>
                    {expenses.map((row, index) => (
                        <div className="expense-row" key={index}>
                            <input placeholder="البيان" aria-label={`بيان المصروف ${index + 1}`} value={row.name} onChange={(e) => setExpenses(expenses.map((x, i) => (i === index ? { ...x, name: e.target.value } : x)))} />
                            <input inputMode="decimal" placeholder="0" aria-label={`مبلغ المصروف ${index + 1}`} value={row.amount} onChange={(e) => setExpenses(expenses.map((x, i) => (i === index ? { ...x, amount: e.target.value } : x)))} />
                            <button className="icon-btn" type="button" aria-label={`شيل المصروف ${index + 1}`} onClick={() => setExpenses(expenses.length > 1 ? expenses.filter((_, i) => i !== index) : [{ name: '', amount: '' }])}>
                                <Icon name="close" />
                            </button>
                        </div>
                    ))}
                    <button className="btn btn-ghost btn-small align-start" type="button" onClick={() => setExpenses([...expenses, { name: '', amount: '' }])}>+ ضيف مصروف</button>
                </div>
                {error && <p className="form-message">{error}</p>}
                <div className="form-actions">
                    <button className="btn btn-primary" type="submit">احفظ</button>
                    {initial && (
                        <button className="btn btn-danger" type="button" onClick={() => { if (confirmDelete) onDelete(initial.day); else setConfirmDelete(true); }}>
                            {confirmDelete ? 'تأكيد الحذف' : 'حذف اليوم'}
                        </button>
                    )}
                </div>
            </form>
        </Sheet>
    );
}

function ClaimSheet({ defaultMonth, onClose, onSave }: {
    defaultMonth: string;
    onClose: () => void;
    onSave: (row: Omit<ClaimRow, 'id' | 'payments'>) => void;
}) {
    const [company, setCompany] = useState('');
    const [companies] = useState<string[]>(loadCompanies);
    const [amount, setAmount] = useState('');
    const kind: 'claim' = 'claim';
    const [month, setMonth] = useState(defaultMonth);
    const [due, setDue] = useState(addDaysIso(todayIso(), 30));
    const [error, setError] = useState('');

    function submit(event: React.FormEvent) {
        event.preventDefault();
        const value = parseAmount(amount);
        if (!company.trim()) { setError('اكتب اسم الشركة.'); return; }
        if (value === null || value <= 0) { setError('اكتب مبلغ المطالبة.'); return; }
        if (!due) { setError('اختار الميعاد.'); return; }
        rememberCompany(company);
        onSave({ company: company.trim(), amount: value, kind, month, due_date: due, settled: false });
    }

    return (
        <Sheet title="مطالبة شركة" onClose={onClose}>
            <form className="form" onSubmit={submit}>
                <div className="field">
                    <span>اسم الشركة</span>
                    <div className="chips">
                        {companies.map((name) => (
                            <button key={name} type="button" className={`chip${company === name ? ' is-active' : ''}`} onClick={() => setCompany(name)}>
                                {name}
                            </button>
                        ))}
                    </div>
                    <input list="company-options" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="أو اكتب اسم شركة تانية" />
                    <datalist id="company-options">
                        {companies.map((name) => <option key={name} value={name} />)}
                    </datalist>
                </div>
                <label className="field">
                    <span>المبلغ (جنيه)</span>
                    <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
                </label>
                <label className="field">
                    <span>شهر المطالبة</span>
                    <select value={month} onChange={(e) => setMonth(e.target.value)}>
                        {lastMonths(18).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
                    </select>
                </label>
                <label className="field">
                    <span>ميعاد التحصيل</span>
                    <input type="date" value={due} onChange={(e) => setDue(e.target.value)} required />
                </label>
                <p className="note small">شهر المطالبة هو شهر المبيعات اللي بتتخصم منه، والميعاد هو اللي الشركة بتحصّله فيه.</p>
                {error && <p className="form-message">{error}</p>}
                <div className="form-actions">
                    <button className="btn btn-primary" type="submit">احفظ المطالبة</button>
                </div>
            </form>
        </Sheet>
    );
}

function PaymentSheet({ claim, onClose, onSave }: {
    claim: ClaimRow;
    onClose: () => void;
    onSave: (amount: number, paidOn: string) => void;
}) {
    const paid = claimPaid(claim);
    const remaining = claimRemaining(claim);
    const [amount, setAmount] = useState(String(remaining));
    const [paidOn, setPaidOn] = useState(todayIso());
    const [error, setError] = useState('');

    function submit(event: React.FormEvent) {
        event.preventDefault();
        const value = parseAmount(amount);
        if (value === null || value <= 0) { setError('اكتب المبلغ اللي دفعته.'); return; }
        if (value > remaining + 0.005) { setError(`المبلغ أكبر من الباقي (${money(remaining)}).`); return; }
        if (!paidOn) { setError('اختار تاريخ الدفع.'); return; }
        onSave(value, paidOn);
    }

    return (
        <Sheet title="دفعة على المطالبة" onClose={onClose}>
            <form className="form" onSubmit={submit}>
                <div className="pay-summary">
                    <div><span>المطالبة</span><b>{claim.company}</b></div>
                    <div><span>المبلغ</span><b>{money(claim.amount)}</b></div>
                    <div><span>مدفوع قبل كده</span><b>{money(paid)}</b></div>
                    <div className="is-left"><span>الباقي</span><b>{money(remaining)}</b></div>
                </div>
                <label className="field">
                    <span>المبلغ اللي دفعته (جنيه)</span>
                    <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
                </label>
                <div className="chips">
                    <button type="button" className="chip" onClick={() => setAmount(String(remaining))}>الباقي كله</button>
                    <button type="button" className="chip" onClick={() => setAmount(String(Math.round(remaining / 2)))}>نصه</button>
                </div>
                <label className="field">
                    <span>تاريخ الدفع</span>
                    <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
                </label>
                <p className="note small">الدفعة بتتسجل بتاريخها، ولو كمّلت المبلغ المطالبة بتتقفل لوحدها.</p>
                {error && <p className="form-message">{error}</p>}
                <div className="form-actions">
                    <button className="btn btn-primary" type="submit">سجّل الدفعة</button>
                </div>
            </form>
        </Sheet>
    );
}
