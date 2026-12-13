import type { Expense } from './api';
import { num } from './helpers';

const AR_DIGITS: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

export function normalizeDigits(text: string): string {
    return text.replace(/[٠-٩۰-۹]/g, (d) => AR_DIGITS[d] ?? d);
}

const SALES_WORDS = ['مبيعات', 'بعت', 'بيعت', 'دخل', 'ايراد', 'إيراد', 'كاش', 'بيع', 'البيع', 'تحصيل', 'دخلت'];
const EXPENSE_WORDS = ['مصاريف', 'مصروف', 'صرفت', 'دفعت', 'خرج'];
const KNOWN_EXPENSES = ['بضاعة', 'بضاعه', 'كهربا', 'كهرباء', 'انترنت', 'إنترنت', 'مياه', 'ايجار', 'إيجار', 'صيانة', 'صيانه', 'مواصلات', 'بوفيه', 'مرتبات', 'مرتب'];

export type ParsedDay = { sales: number | null; expenses: Expense[] };

/** يفهم جملة زي: "النهارده مبيعات 3500 ومصاريف بضاعة 800 وكهربا 200" */
export function parseQuickEntry(input: string): ParsedDay {
    const text = normalizeDigits(input).replace(/[,٬]/g, ' ').replace(/[.!?،؛]/g, ' ');
    const tokens = text.split(/\s+/).filter(Boolean);
    let sales: number | null = null;
    const expenses: Expense[] = [];

    const pushExpense = (name: string, amount: number) => {
        const clean = name || 'مصروف';
        const found = expenses.find((e) => e.name === clean);
        if (found) found.amount += amount;
        else expenses.push({ name: clean, amount });
    };

    tokens.forEach((token, index) => {
        const value = Number(token.replace(/[^\d.]/g, ''));
        if (!token.match(/\d/) || !Number.isFinite(value) || value <= 0) return;

        const before = [tokens[index - 1] ?? '', tokens[index - 2] ?? ''];
        const after = [tokens[index + 1] ?? '', tokens[index + 2] ?? ''];
        const context = [...before, ...after].join(' ');

        const isSales = SALES_WORDS.some((w) => context.includes(w));
        const isExpense = EXPENSE_WORDS.some((w) => context.includes(w));
        const known = KNOWN_EXPENSES.find((w) => context.includes(w));

        if (known && !isSales) {
            pushExpense(known, value);
        } else if (isSales && !isExpense) {
            sales = (sales ?? 0) + value;
        } else if (isExpense) {
            pushExpense('مصروف', value);
        } else if (sales === null) {
            sales = value;
        } else {
            pushExpense('مصروف', value);
        }
    });

    return { sales, expenses };
}

export type InvoiceItem = { name: string; qty: number; price: number };

export function invoiceText(items: InvoiceItem[], customer: string, dateLabel: string): string {
    const lines = items
        .filter((item) => item.name.trim() && item.price > 0)
        .map((item) => `• ${item.name.trim()} × ${num(item.qty)} = ${num(item.qty * item.price)}`);
    const total = items.reduce((sum, item) => sum + (item.name.trim() ? item.qty * item.price : 0), 0);
    const head = customer.trim() ? `فاتورة لـ ${customer.trim()}` : 'فاتورة';
    return [
        `*صيدلية آية*`,
        head,
        dateLabel,
        '',
        ...lines,
        '',
        `*الإجمالي: ${num(total)} جنيه*`,
        '',
        'شكرًا لتعاملكم مع صيدلية آية 🌿',
    ].join('\n');
}

export function whatsappLink(text: string): string {
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
