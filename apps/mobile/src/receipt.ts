import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import QRCode from 'qrcode';
import { currencyName, dateTimeAr, methodLabel, num, type Payment } from '@alghadeer/shared';
import { SITE } from './supabase';
export const verifyUrl = (p: Payment) => `${SITE}/verify/${p.verify_token}`;
export const qrSvg = (text: string) => QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#102D49' } });
const esc = (v: unknown) => String(v ?? '—').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export async function receiptPdf(p: Payment): Promise<string> {
  const s = p.receipt_snapshot!, row = (k: string, v: unknown) => `<tr><td>${k}</td><td><bdi>${esc(v)}</bdi></td></tr>`;
  const html = `<html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>@page{margin:18mm}body{font-family:'IBM Plex Sans Arabic','Geeza Pro','Noto Naskh Arabic',sans-serif;color:#102D49}h1{margin:0}header{display:flex;justify-content:space-between;border-bottom:2px solid #102D49;padding-bottom:12px}.a{font-size:34px;font-weight:700;text-align:center;margin:26px}table{width:100%;border-collapse:collapse}td{padding:10px 0;border-bottom:1px solid #DFE5EA}td:last-child{font-weight:700;text-align:left}.w{background:#FBF0D6;padding:10px;border-radius:8px}.q{width:110px;margin-top:20px}</style></head><body><header><div><h1>مدينة الغدير</h1>Al Ghadeer Digital City</div><div><b>وصل استلام</b><br><bdi>${esc(p.receipt_number)}</bdi></div></header>${s.is_demo ? '<p class="w">وصل تجريبي بلا قيمة مالية.</p>' : ''}${p.refunded > 0 ? `<p class="w">استُرد منه ${num(p.refunded)} ${currencyName(p.currency)}.</p>` : ''}<div class="a"><bdi>${num(p.amount)}</bdi> ${currencyName(p.currency)}</div><table>${row('استلمنا من', s.payer)}${row('التاريخ والوقت', dateTimeAr(p.receipt_issued_at))}${row('العقد', s.contract ?? s.reservation)}${row('القطعة', s.property)}${row('طريقة الدفع', methodLabel[p.method])}${row('مرجع العملية', s.reference ?? s.payment_code)}</table><div class="q">${await qrSvg(verifyUrl(p))}</div><p>امسح الرمز للتحقق من صحة الوصل.</p></body></html>`;
  return (await Print.printToFileAsync({ html })).uri;
}
export async function shareReceipt(p: Payment) { await Sharing.shareAsync(await receiptPdf(p), { mimeType: 'application/pdf', dialogTitle: `وصل ${p.receipt_number}`, UTI: 'com.adobe.pdf' }); }
