export function birthLabel(value) {
  const text=String(value || '').slice(0,10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return 'Nacimiento no registrado';
  const [y,m,d]=text.split('-');return `${d}/${m}/${y}`;
}
export function ageLabel(value, now=new Date()) {
  const birth=String(value||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(birth))return '';
  const [y,m,d]=birth.split('-').map(Number);const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Hermosillo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const part=k=>Number(parts.find(p=>p.type===k).value);
  let years=part('year')-y;if(part('month')<m||(part('month')===m&&part('day')<d))years--;
  if(years<0)return '';if(years>0)return `${years} años`;
  const days=Math.floor((Date.UTC(part('year'),part('month')-1,part('day'))-Date.UTC(y,m-1,d))/86400000);
  if(days<31)return `${days} días`;
  let months=(part('year')-y)*12+part('month')-m;if(part('day')<d)months--;return `${months} meses`;
}
export const recordLabel = patient => patient.record_number ? `P${String(patient.record_number).padStart(6,'0')}` : 'Sin número';
