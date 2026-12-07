const { z } = require('zod');

const email = z.string().email();
const uuid = z.string().uuid();

// Auth
const registerSchema = z.object({
  body: z.object({
    email,
    password: z.string().min(6),
    full_name: z.string().min(1).optional().nullable(),
    role: z.string().optional()
  })
});

const loginSchema = z.object({
  body: z.object({
    email,
    password: z.string().min(1),
    tenant: z.string().regex(/^[a-z0-9_-]{1,60}$/i).optional()
  })
});

// Patients
// Política civil date:
//  - Aceptar YYYY-MM-DD directamente.
//  - Aceptar ISO con tiempo (ej: 1990-03-05T10:15:30.000Z) y truncar a la parte de fecha.
//  - Rechazar cadena vacía.
//  - Permitir null.
//  - Validación lógica (mes/día válidos, bisiesto) antes de ir a la BD.
const { isValidCivilDateString, normalizeCivilDate } = require('../utils/dates');
const dateInput = z.string().refine(v=>{
  if (v.includes('T')) {
    const base = v.split('T')[0];
    return /^\d{4}-\d{2}-\d{2}$/.test(base) && isValidCivilDateString(base);
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && isValidCivilDateString(v);
}, 'Formato de fecha debe ser YYYY-MM-DD (opcional sufijo ISO) y ser una fecha válida');
const nullableDateInput = dateInput.optional().nullable();

// Ajuste multi-tenant mínimo: sólo validamos campos realmente presentes
const createPatientSchema = z.object({
  body: z.object({
    full_name: z.string().trim().min(2).max(250),
    date_of_birth: nullableDateInput.refine(v => !v || normalizeCivilDate(v) <= new Date().toISOString().slice(0,10), 'La fecha de nacimiento no puede estar en el futuro'),
    sex: z.string().optional().nullable(),
    email: z.string().trim().email().optional().nullable(),
  phone_number: z.string().trim().transform(v=>v.replace(/[\s().-]/g,'')).refine(v=>/^\+?\d{7,15}$/.test(v),'Teléfono inválido').optional().nullable(),
  address: z.string().optional().nullable(),
  contact_name: z.string().optional().nullable(),
  contact_phone: z.string().trim().transform(v=>v.replace(/[\s().-]/g,'')).refine(v=>/^\+?\d{7,15}$/.test(v),'Teléfono de contacto inválido').optional().nullable(),
  clinical_history: z.string().max(20000).optional().nullable(),
  preferred_contact: z.enum(['email','phone','whatsapp','in_person']).optional().nullable(),
  contact_relationship: z.string().max(100).optional().nullable()
  })
});

const updatePatientSchema = z.object({
  body: createPatientSchema.shape.body.partial(),
  params: z.object({ id: uuid })
});

// Work Orders
const createWorkOrderSchema = z.object({
  body: z.object({
    quote_id: uuid.optional().nullable(),
    folio: z.string().optional().nullable(),
    patient_id: uuid.optional().nullable(),
    referring_entity_id: uuid.optional().nullable(),
    referring_doctor_id: uuid.optional().nullable(),
  institution_reference: z.string().optional().nullable(),
  order_date: z.string().datetime().optional().nullable(),
    status: z.string().optional().nullable(),
    selected_items: z.any().optional().nullable(),
  subtotal: z.number().nonnegative().optional().nullable(),
  descuento: z.number().nonnegative().optional().nullable(),
  anticipo: z.number().nonnegative().optional().nullable(),
  total_price: z.number().nonnegative().optional().nullable(),
  notas: z.string().optional().nullable(),
  results: z.any().optional().nullable(),
  validation_notes: z.string().optional().nullable(),
  report_extra_description: z.string().optional().nullable(),
  report_extra_diagnosis: z.string().optional().nullable(),
  report_extra_notes: z.string().optional().nullable()
  })
});

const updateWorkOrderSchema = z.object({
  body: createWorkOrderSchema.shape.body.partial().extend({
    results_finalized: z.boolean().optional(),
    receipt_generated: z.boolean().optional()
  }),
  params: z.object({ id: uuid })
});

// Quotes: lifecycle actions have separate endpoints; monetary totals are server-calculated.
const recipientSchema = z.object({
  type: z.enum(['Institución pública','Institución privada','Profesional independiente','Empresa','Particular']).default('Institución pública'),
  legal_nature: z.enum(['','Física','Moral']).default(''),
  name: z.string().trim().max(300).default(''),
  unit: z.string().trim().max(300).default(''), area: z.string().trim().max(300).default(''),
  contact_name: z.string().trim().max(250).default(''), contact_role: z.string().trim().max(200).default(''),
  email: z.union([z.literal(''),z.string().email()]).default(''), phone: z.string().trim().max(50).default(''),
  rfc: z.string().trim().max(20).default(''), address: z.string().trim().max(1000).default('')
});
const quoteItemSchema = z.object({
  item_type: z.enum(['study','package']), item_id: uuid, item_name: z.string().max(500),
  base_price: z.number().nonnegative(), final_price: z.number().nonnegative().optional(),
  quantity: z.number().int().min(1).max(1000000).nullable().optional(),
  discount_mode: z.enum(['price','amount','percent']).optional(), discount_value: z.number().nonnegative().optional(),
  discount_amount: z.number().nonnegative().optional(), discount_percent: z.number().min(0).max(100).optional(),
});
const quoteBody = z.object({
  referring_entity_id: uuid.nullable().optional(), customer_id: uuid.nullable().optional(),
  mode: z.enum(['services','tariff']).default('services'), recipient: recipientSchema.default({}),
  subject: z.string().trim().max(500).default(''), responsible_name: z.string().trim().max(250).default(''),
  request_reference: z.string().trim().max(300).default(''),
  quote_date: z.string().datetime().nullable().optional(), expires_at: z.string().datetime().nullable().optional(),
  service_start: nullableDateInput, service_end: nullableDateInput,
  conditions: z.object({payment:z.string().max(3000).default(''),collection:z.string().max(3000).default(''),delivery:z.string().max(3000).default(''),scope:z.string().max(3000).default(''),exclusions:z.string().max(3000).default(''),comments:z.string().max(3000).default('')}).default({}),
  notes: z.string().max(10000).nullable().optional(),
  discount_mode: z.enum(['amount','percent']).default('amount'), discount_value: z.number().nonnegative().optional(),
  descuento: z.number().nonnegative().optional(), items: z.array(quoteItemSchema).max(500).default([]),
  expected_version: z.number().int().positive().optional()
});
const createQuoteSchema = z.object({body:quoteBody});
const updateQuoteSchema = z.object({body:quoteBody.extend({expected_version:z.number().int().positive()}),params:z.object({id:uuid})});

module.exports = {
  registerSchema,
  loginSchema,
  createPatientSchema,
  updatePatientSchema,
  createWorkOrderSchema,
  updateWorkOrderSchema,
  createQuoteSchema,
  updateQuoteSchema,
  // extended schemas added below
};

// --- Extended domain schemas (analysis, referrers, packages) ---
const analysisCreateSchema = z.object({
  body: z.object({
    clave: z.string().optional().nullable(),
    name: z.string().min(3),
    category: z.string().optional().nullable(),
    description: z.string().optional().nullable(),
    indications: z.string().optional().nullable(),
    sample_type: z.string().optional().nullable(),
    sample_container: z.string().optional().nullable(),
    processing_time_hours: z.number().int().min(0).optional().nullable(),
    general_units: z.string().optional().nullable(),
    price: z.number().nonnegative().optional().nullable()
  })
});

const analysisUpdateSchema = z.object({
  params: z.object({ id: uuid }),
  body: analysisCreateSchema.shape.body.partial()
});

// Normalización de entity_type entrante a solo 'Médico' | 'Institución'
function normalizeEntityType(v){
  if (!v) return null;
  const s = String(v).trim().toLowerCase();
  if (['medico','médico','doctor','dr','dra'].includes(s)) return 'Médico';
  if (['institucion','institución','institución','institucion'].includes(s) || s.startsWith('inst')) return 'Institución';
  return null; // cualquier otro valor se tratará como inválido si es requerido
}

const allowedEntityTypes = ['Médico','Institución'];

const referrerCreateSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2),
    entity_type: z.preprocess(v=>normalizeEntityType(v), z.enum(['Médico','Institución']).nullable().optional()),
    specialty: z.string().optional().nullable(),
    // email opcional: permitir cadena vacía y normalizar a null antes de validar.
    // Usamos preprocess para convertir '' -> null y luego validamos email | null | undefined.
    email: z.preprocess(
      (v) => {
        // Tratar '', '@' (artefacto observado tras sanitize) o undefined/null como null lógico
        if (v === '' || v === '@' || v == null) return null;
        return v;
      },
      z.union([ z.string().email(), z.null() ]).optional().nullable()
    ),
    phone_number: z.preprocess(
      v => (v === '' ? null : v),
      z.union([
        z.string().regex(/^[+\d\s-]{7,20}$/,"Teléfono debe tener entre 7 y 20 caracteres válidos"),
        z.null()
      ]).optional().nullable()
    ),
    address: z.string().optional().nullable(),
    contact_name: z.string().optional().nullable(),
    contact_phone: z.preprocess(
      v => (v === '' ? null : v),
      z.union([
        z.string().regex(/^[+\d\s-]{7,20}$/,"Celular debe tener entre 7 y 20 caracteres válidos"),
        z.null()
      ]).optional().nullable()
    ),
    social_media: z.any().optional().nullable(),
    listaprecios: z.any().optional().nullable()
  })
});
const referrerUpdateSchema = z.object({ params: z.object({ id: uuid }), body: referrerCreateSchema.shape.body.partial() });

const packageCreateSchema = z.object({
  body: z.object({
    name: z.string().min(2),
    description: z.string().optional().nullable(),
    price: z.number().nonnegative().optional().nullable()
  })
});
const packageUpdateSchema = z.object({ params: z.object({ id: uuid }), body: packageCreateSchema.shape.body.partial() });

module.exports.analysisCreateSchema = analysisCreateSchema;
module.exports.analysisUpdateSchema = analysisUpdateSchema;
module.exports.referrerCreateSchema = referrerCreateSchema;
module.exports.referrerUpdateSchema = referrerUpdateSchema;
module.exports.packageCreateSchema = packageCreateSchema;
module.exports.packageUpdateSchema = packageUpdateSchema;

