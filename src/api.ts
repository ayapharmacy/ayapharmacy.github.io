import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export type Expense = { name: string; amount: number };
export type DayRow = { day: string; sales: number; expenses: Expense[] };
// دفعة واحدة على مطالبة: مبلغ + تاريخ الدفع
// (مطالبة واحدة ممكن يكون عليها أكتر من دفعة، والدفع ممكن يكون كامل أو جزء)
export type ClaimPayment = { id: string; amount: number; paid_on: string };

export type ClaimRow = {
    id: string;
    company: string;
    amount: number;
    kind: 'claim' | 'due';
    month: string; // أول يوم في شهر المبيعات
    due_date: string;
    settled: boolean;
    payments: ClaimPayment[];
};

// الشهر بيتخزن في الداتابيز كتاريخ (أول يوم في الشهر)، والتطبيق بيشتغل بـ "YYYY-MM".
function monthStart(month: string): string {
    return month.length === 7 ? `${month}-01` : month;
}

const env = import.meta.env as unknown as Record<string, string | undefined>;
const SUPABASE_URL = env.VITE_SUPABASE_URL;
const SUPABASE_ANON = env.VITE_SUPABASE_ANON_KEY;

export const demoMode = !SUPABASE_URL || !SUPABASE_ANON;

let client: SupabaseClient | null = null;
function db(): SupabaseClient {
    if (!client) client = createClient(SUPABASE_URL as string, SUPABASE_ANON as string);
    return client;
}

/* ------------------------------- الحساب ------------------------------- */

export async function getUser(): Promise<User | null> {
    if (demoMode) return null;
    const { data } = await db().auth.getUser();
    return data.user ?? null;
}

export function onAuthChange(cb: (user: User | null) => void): () => void {
    if (demoMode) return () => {};
    const { data } = db().auth.onAuthStateChange((_event, session) => cb(session?.user ?? null));
    return () => data.subscription.unsubscribe();
}

export async function signIn(email: string, password: string): Promise<string | null> {
    const { error } = await db().auth.signInWithPassword({ email, password });
    return error ? arabicAuthError(error.message) : null;
}

export async function signUp(email: string, password: string): Promise<string | null> {
    const { data, error } = await db().auth.signUp({ email, password });
    if (error) return arabicAuthError(error.message);
    if (!data.session) return 'اتعمل الحساب. افتح الإيميل وأكد الحساب بعدين ادخل.';
    return null;
}

export async function signOut(): Promise<void> {
    if (demoMode) return;
    await db().auth.signOut();
}

function arabicAuthError(message: string): string {
    const m = message.toLowerCase();
    if (m.includes('invalid login')) return 'الإيميل أو الباسورد غلط.';
    if (m.includes('already registered')) return 'الإيميل ده متسجل قبل كده.';
    if (m.includes('password should be')) return 'الباسورد لازم ٦ حروف على الأقل.';
    if (m.includes('email not confirmed')) return 'لازم تأكد الإيميل الأول من الرسالة اللي وصلتك.';
    if (m.includes('rate limit')) return 'حاول كمان شوية، فيه محاولات كتير.';
    return message;
}

/* ------------------------------- البيانات ------------------------------- */

const DEMO_KEY = 'aya.demo.v1';

function seed(): { days: DayRow[]; claims: ClaimRow[] } {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth();
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const iso = (d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
    const month = `${y}-${pad(m + 1)}`;
    const days: DayRow[] = [
        { day: iso(1), sales: 2450, expenses: [{ name: 'بضاعة', amount: 900 }, { name: 'كهربا', amount: 120 }] },
        { day: iso(2), sales: 1980, expenses: [{ name: 'بضاعة', amount: 700 }] },
        { day: iso(3), sales: 3120, expenses: [{ name: 'بضاعة', amount: 1100 }, { name: 'مياه', amount: 60 }] },
        { day: iso(4), sales: 2760, expenses: [] },
        { day: iso(5), sales: 3410, expenses: [{ name: 'بضاعة', amount: 1250 }] },
        { day: iso(6), sales: 2890, expenses: [{ name: 'صيانة تكييف', amount: 400 }] },
        { day: iso(7), sales: 2210, expenses: [{ name: 'بضاعة', amount: 820 }] },
        { day: iso(8), sales: 3350, expenses: [{ name: 'بضاعة', amount: 1300 }, { name: 'إنترنت', amount: 150 }] },
        { day: iso(9), sales: 2980, expenses: [] },
        { day: iso(10), sales: 3640, expenses: [{ name: 'بضاعة', amount: 1400 }] },
        { day: iso(11), sales: 3120, expenses: [{ name: 'بضاعة', amount: 1150 }, { name: 'كهربا', amount: 130 }] },
        { day: iso(12), sales: 2870, expenses: [{ name: 'بضاعة', amount: 980 }] },
    ];
    const claims: ClaimRow[] = [
        { id: 'c1', company: 'شركة النيل للأدوية', amount: 4200, kind: 'claim', month, due_date: iso(28), settled: false, payments: [{ id: 'p1', amount: 1200, paid_on: iso(6) }] },
        { id: 'c2', company: 'ابن سينا فارما', amount: 2800, kind: 'due', month, due_date: iso(8), settled: false, payments: [] },
        { id: 'c3', company: 'فايزر مصر', amount: 6000, kind: 'claim', month, due_date: iso(2), settled: true, payments: [] },
        { id: 'c4', company: 'أبو داوود', amount: 1500, kind: 'due', month, due_date: iso(20), settled: false, payments: [{ id: 'p2', amount: 500, paid_on: iso(10) }, { id: 'p3', amount: 400, paid_on: iso(13) }] },
    ];
    return { days, claims };
}

function readDemo() {
    try {
        const raw = localStorage.getItem(DEMO_KEY);
        if (raw) return JSON.parse(raw) as { days: DayRow[]; claims: ClaimRow[] };
    } catch {}
    const fresh = seed();
    writeDemo(fresh);
    return fresh;
}
function writeDemo(data: { days: DayRow[]; claims: ClaimRow[] }) {
    try {
        localStorage.setItem(DEMO_KEY, JSON.stringify(data));
    } catch {}
}

export async function fetchAll(): Promise<{ days: DayRow[]; claims: ClaimRow[] }> {
    if (demoMode) return readDemo();
    const [days, claims, payments] = await Promise.all([
        db().from('days').select('day,sales,expenses').order('day'),
        db().from('claims').select('id,company,amount,kind,month,due_date,settled').order('due_date'),
        db().from('claim_payments').select('id,claim_id,amount,paid_on').order('paid_on'),
    ]);
    if (days.error) throw days.error;
    if (claims.error) throw claims.error;
    // لو جدول الدفعات لسه مش موجود، التطبيق يشتغل عادي من غير دفعات بدل ما يقع.
    const byClaim = new Map<string, ClaimPayment[]>();
    if (!payments.error) {
        (payments.data ?? []).forEach((r: any) => {
            const list = byClaim.get(r.claim_id) ?? [];
            list.push({ id: r.id, amount: Number(r.amount), paid_on: r.paid_on });
            byClaim.set(r.claim_id, list);
        });
    }
    return {
        days: (days.data ?? []).map((r: any) => ({ day: r.day, sales: Number(r.sales), expenses: (r.expenses ?? []) as Expense[] })),
        claims: (claims.data ?? []).map((r: any) => ({
            id: r.id,
            company: r.company,
            amount: Number(r.amount),
            kind: r.kind,
            month: String(r.month).slice(0, 7),
            due_date: r.due_date,
            settled: r.settled,
            payments: (byClaim.get(r.id) ?? []).slice().sort((a, b) => a.paid_on.localeCompare(b.paid_on)),
        })),
    };
}

export async function upsertDay(row: DayRow): Promise<void> {
    if (demoMode) {
        const data = readDemo();
        const next = { ...data, days: [...data.days.filter((d) => d.day !== row.day), row].sort((a, b) => a.day.localeCompare(b.day)) };
        writeDemo(next);
        return;
    }
    const user = await getUser();
    if (!user) throw new Error('مش مسجل دخول');
    const { error } = await db()
        .from('days')
        .upsert({ user_id: user.id, day: row.day, sales: row.sales, expenses: row.expenses, updated_at: new Date().toISOString() }, { onConflict: 'user_id,day' });
    if (error) throw error;
}

export async function removeDay(day: string): Promise<void> {
    if (demoMode) {
        const data = readDemo();
        writeDemo({ ...data, days: data.days.filter((d) => d.day !== day) });
        return;
    }
    const { error } = await db().from('days').delete().eq('day', day);
    if (error) throw error;
}

export async function createClaim(row: Omit<ClaimRow, 'id' | 'payments'>): Promise<void> {
    if (demoMode) {
        const data = readDemo();
        const id = `c${Date.now()}`;
        writeDemo({ ...data, claims: [...data.claims, { ...row, id, payments: [] }] });
        return;
    }
    const user = await getUser();
    if (!user) throw new Error('مش مسجل دخول');
    const { error } = await db().from('claims').insert({ user_id: user.id, ...row, month: monthStart(row.month) });
    if (error) throw error;
}

/* ------------------------------ الدفعات ------------------------------ */

/** يسجّل دفعة (كاملة أو جزء) على مطالبة، بتاريخ الدفع. */
export async function addClaimPayment(claimId: string, amount: number, paidOn: string): Promise<void> {
    if (demoMode) {
        const data = readDemo();
        const id = `p${Date.now()}`;
        writeDemo({
            ...data,
            claims: data.claims.map((c) => (c.id === claimId ? { ...c, payments: [...(c.payments ?? []), { id, amount, paid_on: paidOn }] } : c)),
        });
        return;
    }
    const user = await getUser();
    if (!user) throw new Error('مش مسجل دخول');
    const { error } = await db().from('claim_payments').insert({ user_id: user.id, claim_id: claimId, amount, paid_on: paidOn });
    if (error) throw error;
}

/** يشيل دفعة اتسجلت بالغلط. */
export async function deleteClaimPayment(paymentId: string): Promise<void> {
    if (demoMode) {
        const data = readDemo();
        writeDemo({ ...data, claims: data.claims.map((c) => ({ ...c, payments: (c.payments ?? []).filter((p) => p.id !== paymentId) })) });
        return;
    }
    const { error } = await db().from('claim_payments').delete().eq('id', paymentId);
    if (error) throw error;
}

export async function updateClaim(id: string, patch: Partial<ClaimRow>): Promise<void> {
    if (demoMode) {
        const data = readDemo();
        writeDemo({ ...data, claims: data.claims.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
        return;
    }
    const next = patch.month ? { ...patch, month: monthStart(patch.month) } : patch;
    const { error } = await db().from('claims').update(next).eq('id', id);
    if (error) throw error;
}

export async function deleteClaim(id: string): Promise<void> {
    if (demoMode) {
        const data = readDemo();
        writeDemo({ ...data, claims: data.claims.filter((c) => c.id !== id) });
        return;
    }
    const { error } = await db().from('claims').delete().eq('id', id);
    if (error) throw error;
}
