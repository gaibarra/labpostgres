import { apiClient } from '@/lib/apiClient';

export async function sendResultReportEmail({ order, patient, labName, buildPdf, client = apiClient }) {
  const pdfBase64 = await buildPdf();
  let isPdf = false;
  try {
    isPdf = typeof pdfBase64 === 'string' && atob(pdfBase64).startsWith('%PDF-');
  } catch { /* Invalid or missing PDF must never reach the email endpoint. */ }
  if (!isPdf) throw new Error('No se pudo preparar el PDF adjunto. Vuelve a generar el reporte e inténtalo de nuevo.');

  const result = await client.post(`/work-orders/${order.id}/send-report/email`, {
    pdfBase64,
    to: patient.email?.trim() || undefined,
    patient: { full_name: patient.full_name, email: patient.email },
    labName,
  });
  if (!result?.ok || !Array.isArray(result.sendResult?.accepted) || result.sendResult.accepted.length === 0) {
    throw new Error('El servidor de correo no confirmó la aceptación del envío.');
  }
  return result;
}
