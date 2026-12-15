import { strToU8, zipSync } from 'fflate';

type Cell = string | number;
export type Sheet = { name: string; rows: Cell[][]; widths?: number[] };

const esc = (value: string) =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

function colName(index: number): string {
    let n = index + 1;
    let name = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        name = String.fromCharCode(65 + rem) + name;
        n = Math.floor((n - 1) / 26);
    }
    return name;
}

function sheetXml(sheet: Sheet): string {
    const cols = sheet.widths?.length
        ? `<cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
        : '';
    const rows = sheet.rows
        .map((row, r) => {
            const cells = row
                .map((cell, c) => {
                    const ref = `${colName(c)}${r + 1}`;
                    const style = r === 0 ? ' s="1"' : '';
                    if (typeof cell === 'number' && Number.isFinite(cell)) {
                        return `<c r="${ref}"${style}><v>${cell}</v></c>`;
                    }
                    const text = cell === null || cell === undefined ? '' : String(cell);
                    if (!text) return `<c r="${ref}"${style}/>`;
                    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
                })
                .join('');
            return `<row r="${r + 1}">${cells}</row>`;
        })
        .join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="18"/>${cols}<sheetData>${rows}</sheetData></worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF3F0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function buildXlsx(sheets: Sheet[]): Uint8Array {
    const files: Record<string, Uint8Array> = {};

    const sheetEntries = sheets.map((sheet, i) => ({
        id: i + 1,
        name: sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `ورقة${i + 1}`,
        path: `xl/worksheets/sheet${i + 1}.xml`,
        xml: sheetXml(sheet),
    }));

    files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetEntries
        .map((s) => `<Override PartName="/${s.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);

    files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);

    files['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries
        .map((s) => `<sheet name="${esc(s.name)}" sheetId="${s.id}" r:id="rId${s.id}"/>`)
        .join('')}</sheets></workbook>`);

    files['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetEntries
        .map((s) => `<Relationship Id="rId${s.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`)
        .join('')}<Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);

    files['xl/styles.xml'] = strToU8(STYLES);
    sheetEntries.forEach((s) => {
        files[s.path] = strToU8(s.xml);
    });

    return zipSync(files, { level: 6 });
}

export function reportSheets(report: {
    monthTitle: string;
    summary: { label: string; value: string }[];
    days: { date: string; sales: number; expenses: number; net: number; margin: string }[];
    expenseRows: { date: string; name: string; amount: number }[];
    claimRows: { company: string; amount: number; paid: number; remaining: number; month: string; due: string; payments: string; state: string }[];
}): Sheet[] {
    return [
        {
            name: 'ملخص الشهر',
            widths: [26, 18],
            rows: [['البند', 'القيمة'], ...report.summary.map((s) => [s.label, s.value] as Cell[])],
        },
        {
            name: 'الأيام',
            widths: [20, 14, 14, 14, 10],
            rows: [
                ['اليوم', 'مبيعات', 'مصاريف', 'صافي', 'هامش'],
                ...report.days.map((d) => [d.date, d.sales, d.expenses, d.net, d.margin] as Cell[]),
            ],
        },
        {
            name: 'المصاريف',
            widths: [20, 26, 14],
            rows: [['اليوم', 'البيان', 'المبلغ'], ...report.expenseRows.map((e) => [e.date, e.name, e.amount] as Cell[])],
        },
        {
            name: 'المطالبات',
            widths: [24, 14, 14, 14, 34, 16, 20],
            rows: [
                ['الشركة', 'المبلغ', 'المدفوع', 'الباقي', 'الدفعات (المبلغ والتاريخ)', 'الميعاد', 'الحالة'],
                ...report.claimRows.map((c) => [c.company, c.amount, c.paid, c.remaining, c.payments, c.due, c.state] as Cell[]),
            ],
        },
    ];
}

export function downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(url);
    }, 4000);
}
