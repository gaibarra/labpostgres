const nodemailer = require('nodemailer');
const { jsPDF } = require('jspdf');
const { sendReportEmail } = require('../services/emailReportSender');

describe('Result report attachment', () => {
  afterEach(() => vi.restoreAllMocks());
  it('preserves the entire supplied PDF as a MIME attachment without connecting to SMTP', async () => {
    const transport = nodemailer.createTransport({streamTransport:true,buffer:true,newline:'unix'});
    const originalSend = transport.sendMail.bind(transport);
    let message;
    vi.spyOn(transport,'sendMail').mockImplementation(async options => {
      const info=await originalSend(options); message=info.message.toString();
      return {...info,accepted:['paciente@example.invalid'],rejected:[]};
    });
    vi.spyOn(nodemailer,'createTransport').mockReturnValue(transport);
    const doc=new jsPDF();doc.text('RESULTADO COMPLETO 95 mg/dL',10,10);
    const pdfBuffer=Buffer.from(doc.output('arraybuffer'));
    const result=await sendReportEmail({smtp:{host:'unused.invalid',user:'laboratorio@example.invalid',pass:'unused'},to:'paciente@example.invalid',order:{folio:'TEST-001'},patient:{full_name:'Paciente de prueba'},labName:'Laboratorio de prueba',pdfBuffer});
    expect(result.accepted).toEqual(['paciente@example.invalid']);
    const attachment=message.split(/\r?\n--/).find(part=>part.includes('Content-Disposition: attachment'));
    expect(attachment).toContain('reporte-TEST-001.pdf');
    expect(attachment).toContain('Content-Type: application/pdf');
    const content=attachment.split(/\r?\n\r?\n/).slice(1).join('\n\n').trim();
    expect(Buffer.from(content,'base64').equals(pdfBuffer)).toBe(true);
  });
});
