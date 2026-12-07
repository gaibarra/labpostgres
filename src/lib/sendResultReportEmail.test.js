import { describe, it, expect, vi } from 'vitest';
import { sendResultReportEmail } from './sendResultReportEmail';
const order = { id:'o1' }, patient = { full_name:'Paciente de prueba', email:' prueba@example.invalid ' };
const pdfBase64 = btoa('%PDF-1.3\nTest PDF\n%%EOF');
const setup = () => ({ order, patient, labName:'Laboratorio de prueba', buildPdf:vi.fn().mockResolvedValue(pdfBase64), client:{post:vi.fn().mockResolvedValue({ok:true,sendResult:{accepted:['prueba@example.invalid']}})} });
describe('Result report email', () => {
  it('sends the generated PDF and intended recipient once', async () => {
    const args=setup(); await sendResultReportEmail(args);
    expect(args.buildPdf).toHaveBeenCalledTimes(1);
    expect(args.client.post).toHaveBeenCalledExactlyOnceWith('/work-orders/o1/send-report/email',expect.objectContaining({pdfBase64,to:'prueba@example.invalid'}));
  });
  it.each([undefined, '', 'invalid-base64', btoa('not a PDF')])('blocks missing or invalid attachment (%s)', async value => {
    const args=setup();args.buildPdf.mockResolvedValue(value);
    await expect(sendResultReportEmail(args)).rejects.toThrow('PDF adjunto');
    expect(args.client.post).not.toHaveBeenCalled();
  });
  it('propagates PDF generation failure without attempting to send', async () => {
    const args=setup();args.buildPdf.mockRejectedValue(new Error('PDF error'));
    await expect(sendResultReportEmail(args)).rejects.toThrow('PDF error');
    expect(args.client.post).not.toHaveBeenCalled();
  });
  it('reports transport failure without retrying automatically', async () => {
    const args=setup();args.client.post.mockRejectedValue(new Error('SMTP no configurado'));
    await expect(sendResultReportEmail(args)).rejects.toThrow('SMTP no configurado');
    expect(args.client.post).toHaveBeenCalledTimes(1);
  });
  it('does not report success when the recipient was rejected', async () => {
    const args=setup();args.client.post.mockResolvedValue({ok:true,sendResult:{accepted:[],rejected:['prueba@example.invalid']}});
    await expect(sendResultReportEmail(args)).rejects.toThrow('no confirmó');
  });
});
