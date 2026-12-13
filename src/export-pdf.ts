import { reportHtml, type ReportData } from './report';

export async function exportPdf(report: ReportData, fileName: string): Promise<void> {
    const [html2canvasModule, jspdfModule] = await Promise.all([import('html2canvas'), import('jspdf')]);
    const html2canvas = html2canvasModule.default;
    const { jsPDF } = jspdfModule;

    const host = document.createElement('div');
    host.setAttribute('data-report', 'pdf');
    host.style.cssText = 'position:fixed;top:0;left:-10000px;width:794px;background:#ffffff;';
    host.innerHTML = reportHtml(report);
    document.body.appendChild(host);

    try {
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        const canvas = await html2canvas(host, {
            scale: 2,
            backgroundColor: '#ffffff',
            windowWidth: 794,
            scrollX: 0,
            scrollY: 0,
        });

        const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const pagePx = Math.floor((pageHeight * canvas.width) / pageWidth);

        let offset = 0;
        while (offset < canvas.height) {
            const sliceHeight = Math.min(pagePx, canvas.height - offset);
            const slice = document.createElement('canvas');
            slice.width = canvas.width;
            slice.height = sliceHeight;
            const ctx = slice.getContext('2d');
            if (ctx) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, slice.width, slice.height);
                ctx.drawImage(canvas, 0, offset, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
            }
            if (offset > 0) pdf.addPage();
            pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pageWidth, (sliceHeight * pageWidth) / canvas.width);
            offset += sliceHeight;
        }
        pdf.save(fileName);
    } finally {
        host.remove();
    }
}
