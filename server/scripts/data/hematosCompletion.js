// Clinical catalog additions, 2026-12-06. No diagnostic cutoffs or automatic formulas.
// Sources and unresolved method-dependent definitions are recorded with each rule.
const sources = {
  preparation: 'https://medlineplus.gov/spanish/pruebas-de-laboratorio/como-prepararse-para-una-prueba-de-laboratorio/',
  blood: 'https://www.medlineplus.gov/spanish/ency/article/003642.htm',
  hepatitis: 'https://www.medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-hepatitis/',
  stool: 'https://medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-huevos-y-parasitos/',
  semen: 'https://iris.who.int/bitstream/handle/10665/343208/9789240030787-eng.pdf',
  pap: 'https://www.medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-papanicolaou/',
  gastrin: 'https://www.mayocliniclabs.com/api/sitecore/TestCatalog/DownloadTestCatalog?testId=8512',
  gas: 'https://www.medlineplus.gov/spanish/ency/article/003855.htm',
  ck: 'https://medlineplus.gov/spanish/pruebas-de-laboratorio/creatina-cinasa/',
  glucose: 'https://www.niddk.nih.gov/health-information/informacion-de-la-salud/diabetes/informacion-general/pruebas-diagnostico',
  pregnancy: 'https://medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-embarazo/',
  qft: 'https://ltd.aruplab.com/Tests/Pub/3017554',
  coombs: 'https://www.mayocliniclabs.com/test-catalog/pod/MayoTestCatalog-Rochester-LaboratoryReferenceEdition-SortedByTestName-duplex.pdf',
  orthin: 'https://orthinlab.com.mx/wp-content/uploads/2025/04/Catalogo_servicios_Orthinlab.pdf',
  tamiz: 'https://orthinlab.com.mx/areas/tamiz-neonatal/',
  electrophoresis: 'https://medlineplus.gov/spanish/ency/article/003540.htm',
  aldolase: 'https://www.mayocliniclabs.com/test-catalog/overview/606872/aldolase-serum',
  uptake: 'https://www.crlcorp.com/tests/t3-uptake',
  gasSpecimen: 'https://www.mayocliniclabs.com/api/sitecore/TestCatalog/DownloadTestCatalog?testId=39421',
};

const indications = {};
function instruction(codes, text, source = 'preparation') {
  for (const code of codes.split('|')) indications[code] = { text, source };
}
const medicines = ' Informe los medicamentos y suplementos que utiliza; no los suspenda por cuenta propia.';
instruction('ALCOHOLETILICO', 'Confirme si la solicitud requiere suero u orina. Informe la hora de la última ingesta de alcohol y de la recolección. Acuda para la toma en el momento indicado; si es una prueba con fines legales, coordine identificación y cadena de custodia.');
instruction('ANTIDOPING12', 'Acuda con identificación y la lista de medicamentos. Recolecte la orina en el recipiente proporcionado, siguiendo las instrucciones del personal; evite beber agua en exceso antes de la toma.');
instruction('BILIRRUBINAS', 'Consulte si los estudios solicitados junto con bilirrubinas requieren ayuno. Informe medicamentos y suplementos; no los suspenda sin indicación médica.');
instruction('CITOLOGIADEMOCONASAL', 'La muestra se obtiene de la mucosa nasal por personal capacitado. Informe el uso reciente de aerosoles, lavados y medicamentos nasales para que el personal coordine la toma.');
instruction('CITOQUIMICO', 'Presente la orden que especifique el líquido corporal y el sitio de obtención. La toma debe realizarla personal de salud; confirme la preparación y el recipiente según el procedimiento. La muestra requiere traslado oportuno al laboratorio.');
instruction('COMPLEMENTOHEMOLITIC', 'Coordine previamente la toma con el laboratorio por los requisitos de conservación y traslado de la muestra.' + medicines);
instruction('COOMBSDIRECTO', 'No requiere ayuno por sí solo. Informe transfusiones recientes, embarazo y medicamentos. La muestra se toma por venopunción en tubo con EDTA.', 'coombs');
instruction('COPROPARASITOSCOPICO', 'Recolecte tres muestras de evacuaciones de días distintos, cada una en un recipiente separado, identificado con nombre, fecha y hora. Evite mezclar con orina, agua o papel. Acuerde con el laboratorio los días de recolección, conservación y entrega; informe antiparasitarios, antibióticos o contrastes recientes.', 'stool');
instruction('CREATINFOSFOQUINASAC|CREATINAQUINASAMBCKM', 'Informe ejercicio intenso, lesiones musculares o inyecciones recientes. Para una toma programada, consulte si debe evitar ejercicio intenso antes del estudio. No retrase una toma urgente para cumplir preparación.' + medicines, 'ck');
instruction('CRISTALOGRAFIA', 'La muestra debe obtenerla el personal de salud. Informe la salida de líquido y productos vaginales usados recientemente; ante sospecha de ruptura de membranas, acuda a valoración obstétrica sin demorar por preparación.');
instruction('CULTIVOSVARIOS', 'Presente la orden que identifique el sitio del cultivo. La preparación y el recipiente dependen del sitio de toma; coordínelos antes de recolectar. Informe antimicrobianos actuales y su última dosis; no suspenda ni retrase tratamiento indicado.');
instruction('CELULASLE', 'Acuda con la orden médica y confirme previamente con el laboratorio la técnica y la toma requeridas.' + medicines);
instruction('DHEA', 'Acuda en el horario indicado por su médico e informe el uso de DHEA, hormonas, esteroides y suplementos. No cambie el tratamiento sin indicación médica.');
instruction('DENGUE', 'Informe la fecha de inicio de fiebre o síntomas y antecedentes de dengue. No retrase la toma por ayuno salvo indicación específica para otros estudios.');
instruction('ELECTROFORESISDEPROT', 'Confirme si la orden solicita suero u orina y, en este último caso, si es muestra aislada o de 24 horas. Solicite las instrucciones correspondientes antes de recolectar y consulte si requiere ayuno.' + medicines, 'electrophoresis');
instruction('ELECTROFORESISDEHEMO', 'Informe transfusiones recientes y su fecha, así como antecedentes familiares de hemoglobinopatías. Confirme el tipo de muestra con el laboratorio antes de la toma.');
instruction('ELECTROLITOSENORINA', 'Confirme si se requiere orina aislada o de 24 horas; no son intercambiables. Solicite al laboratorio el recipiente y las instrucciones de recolección. Mantenga su dieta e hidratación habituales salvo indicación médica; informe diuréticos y suplementos.');
instruction('ELECTROLITOSSERICOS3|ELECTROLITOSSERICOS4|ELECTROLITOSSERICOS5', 'No requiere ayuno por sí solo; confirme si otros estudios de la misma orden lo requieren. Mantenga su hidratación habitual salvo indicación médica e informe diuréticos y suplementos de minerales.');
instruction('ESPERMATOBIOSCOPIADI', 'Programe la toma. Mantenga abstinencia de eyaculación de 2 a 7 días. Recolecte todo el eyaculado por masturbación en el recipiente indicado, sin lubricantes ni preservativos comunes. Registre la hora e informe pérdidas de muestra. Coordine entrega inmediata para iniciar el análisis dentro de la primera hora.', 'semen');
instruction('FORMULABLANCA|FORMULAROJA', 'No requiere ayuno por sí solo. Informe medicamentos y transfusiones recientes; si tiene otros estudios en la orden, siga su preparación específica.', 'blood');
instruction('GASOMETRIAARTERIALOV', 'La toma debe realizarla personal de salud, especificando si es arterial o venosa. Informe anticoagulantes y oxigenoterapia; no modifique el oxígeno por cuenta propia. La muestra se analiza inmediatamente tras la toma.', 'gas');
instruction('GASTRINA', 'Para adultos, programe la toma con ayuno de 12 horas; confirme con el laboratorio las instrucciones para agua y, en menores o personas con diabetes, la preparación individual. Informe omeprazol y otros supresores de ácido, biotina y medicamentos. Cualquier suspensión debe indicarla su médico.', 'gastrin');
instruction('GLUCOSABASALYPOSPAND', 'Acuda con ayuno de al menos 8 horas para la muestra basal; puede beber agua simple. Confirme la comida y el intervalo indicado para la muestra posprandial. Registre el inicio de la comida y respete el horario de la segunda toma. Consulte previamente cómo manejar sus medicamentos para diabetes.', 'glucose');
instruction('HEPATITISA|HEPATITISA IGG|HEPATITISACROMATOGRA|HEPATITISAIGGEIGM|HEPATITISBAGCROMATOG|HEPATITISCCROMATOGRA', 'No requiere ayuno por sí solo. Informe la fecha de una posible exposición, síntomas y vacunación reciente contra hepatitis; siga las instrucciones de preparación de otros estudios solicitados.', 'hepatitis');
instruction('HLB27PCRDETECCIONDEA', 'Acuda con la orden médica para verificar el método solicitado (detección molecular o antígeno). Informe trasplante de médula ósea previo.');
instruction('HEMOCULTIVO', 'La muestra la obtiene personal capacitado con técnica aséptica. Informe antibióticos y la hora de la última dosis. Cuando sea posible se toma antes de iniciar antibióticos, sin retrasar el tratamiento urgente indicado.');
instruction('INMUNOGLOBULINADIGD|PERFILINMUNOGLOBULIN', 'Informe tratamientos con inmunoglobulinas, inmunosupresores y transfusiones recientes. Consulte la preparación de otros estudios de la misma orden.' + medicines);
instruction('PAPANICOLAU', 'Programe preferentemente fuera de la menstruación. Durante las 48 horas previas evite relaciones sexuales vaginales, tampones, duchas y productos vaginales; si usa un tratamiento prescrito consulte antes de modificarlo. Informe embarazo, fecha de última menstruación y resultados previos.', 'pap');
instruction('PRENUPCIALESPAREJA|PRENUPCIALESPAREJAVI', 'Ambas personas deben acudir con identificación y los requisitos de la institución que solicita el certificado. Cada persona requiere registro, muestras y resultados propios. Informe transfusiones recientes; confirme la preparación si se solicitan estudios adicionales.');
instruction('PRUEBADEEMBARAZO', 'Recolecte preferentemente la primera orina de la mañana en un recipiente limpio indicado por el laboratorio. Evite beber líquidos en exceso antes de la toma e informe la fecha de última menstruación y medicamentos de fertilidad.', 'pregnancy');
instruction('PRUEBADEEMBARAZOSUER', 'No requiere ayuno por sí solo. Informe fecha de última menstruación y tratamientos de fertilidad que contengan hCG.', 'pregnancy');
instruction('QUANTIFERONTBGOLDPLU', 'Coordine la toma con el laboratorio por los requisitos de tubos e incubación. Informe vacunación reciente con vacunas vivas, tratamiento inmunosupresor y antecedentes de tuberculosis. No suspenda medicamentos por su cuenta.', 'qft');
instruction('QS3|QS4|QS5', 'Acuda con ayuno de al menos 8 horas por la determinación de glucosa; puede beber agua simple. Evite ejercicio intenso durante la espera. Si tiene diabetes, está embarazada o es menor de edad, confirme la preparación y el manejo de medicamentos con su médico.', 'glucose');
instruction('REACCIONESFEBRILES', 'Informe fecha de inicio de fiebre, antibióticos actuales y vacunación reciente. No retrase una valoración médica por esperar el estudio; los resultados requieren interpretación junto con los síntomas.');
instruction('SUBPLOBACIONDELINFOC', 'Coordine la toma y el envío con el laboratorio. Informe infección reciente y tratamientos inmunosupresores; para seguimiento procure conservar un horario similar de toma.');
instruction('TUPTAKE|T4YODO|YODOBUTANOLICOIB|YODOPROTEICOIP|INDICEDETIROXINALIBR', 'Informe hormonas tiroideas, biotina, amiodarona, suplementos de yodo y contraste yodado reciente. Acuda en el horario indicado para su seguimiento; no suspenda medicamentos por cuenta propia.');
instruction('TPYTTPA', 'Informe todos los anticoagulantes y la hora de la última dosis; no los suspenda por cuenta propia. La toma se realiza por venopunción en tubo con citrato.');
instruction('TAMIZNEONATALAMPLIAD|TAMIZNEONATALBASICO', 'Programe la toma conforme a la indicación del pediatra y el programa de tamiz. No someta al recién nacido a ayuno. Informe fecha y hora de nacimiento, semanas de gestación, alimentación, transfusiones y nutrición parenteral. La sangre en papel filtro debe obtenerla personal capacitado.', 'tamiz');
instruction('TROPONINATDEALTASENS', 'No retrase la toma por ayuno. Informe la hora de inicio de síntomas y siga los horarios de muestras seriadas indicados. Ante dolor torácico u otros síntomas agudos, acuda a urgencias.');
instruction('PHYAZUCARESREDUCTORE', 'Recolecte heces frescas en el recipiente indicado, evitando orina, agua, papel y material absorbente del pañal. Coordine su entrega inmediata con el laboratorio e informe dieta y medicamentos; no cambie la alimentación del lactante por cuenta propia.');

const p = (name, unit = null, decimal_places = null) => ({ name, unit, decimal_places });
const copy = (code, names) => ({ copy: code, names });
const parameters = {
  ASO: [copy('ASO_ANTIESTREPTOLISINA_O')],
  ALDOLASA: [p('Aldolasa', 'U/L', 1)],
  CITOLOGIADEMOCONASAL: [p('Eosinófilos', '%', 0), p('Neutrófilos', '%', 0), p('Linfocitos', '%', 0), p('Células epiteliales'), p('Observaciones citológicas')],
  CLOSTRIDIUM: [p('Toxinas A y B de Clostridioides difficile')],
  COPROPARASITOSCOPICO: [1, 2, 3].flatMap(n => [p(`Muestra ${n}: fecha de recolección`), p(`Muestra ${n}: examen parasitológico`)]).concat(p('Observaciones')),
  CULTIVOSVARIOS: [p('Sitio anatómico y tipo de muestra'), p('Tinción de Gram'), p('Desarrollo e identificación microbiológica'), p('Observaciones del cultivo')],
  ELECTROFORESISDEHEMO: [p('Hemoglobina A', '%', 1), p('Hemoglobina A2', '%', 1), p('Hemoglobina F', '%', 1), p('Hemoglobina S', '%', 1), p('Hemoglobina C', '%', 1), p('Otras variantes / interpretación')],
  ESPERMATOBIOSCOPIADI: [p('Días de abstinencia', 'días', 0), p('Hora de recolección'), p('Hora de análisis'), p('Integridad de la muestra'), p('Volumen', 'mL', 1), p('Aspecto'), p('Licuefacción', 'min', 0), p('Viscosidad'), p('pH', null, 1), p('Concentración espermática', 'millones/mL', 1), p('Número total de espermatozoides', 'millones/eyaculado', 1), p('Movilidad progresiva', '%', 0), p('Movilidad no progresiva', '%', 0), p('Inmóviles', '%', 0), p('Vitalidad', '%', 0), p('Formas normales', '%', 0), p('Aglutinación'), p('Células redondas', 'millones/mL', 1), p('Observaciones')],
  FORMULABLANCA: [copy('BH', ['Leucocitos Totales', 'Neutrófilos Segmentados', 'Neutrófilos Banda', 'Linfocitos', 'Monocitos', 'Eosinófilos', 'Basófilos', 'Metamielocitos', 'Mielocitos', 'Promielocitos', 'Blastos', 'Observaciones'])],
  FORMULAROJA: [copy('BH', ['Eritrocitos', 'Hemoglobina', 'Hematocrito', 'VCM', 'HCM', 'CHCM', 'RDW', 'Observaciones'])],
  GASOMETRIAARTERIALOV: [p('Tipo de muestra: arterial o venosa'), p('Oxigenoterapia / FiO2'), p('pH', null, 3), p('pCO2', 'mmHg', 1), p('pO2', 'mmHg', 1), p('Bicarbonato', 'mmol/L', 1), p('Exceso de base', 'mmol/L', 1), p('Saturación de oxígeno (indicar medida o calculada)', '%', 1), p('Observaciones')],
  HEMOCULTIVO: [p('Sitio, fecha y hora de toma'), p('Identificación de frascos'), p('Estado del informe: preliminar o final'), p('Desarrollo e identificación microbiológica'), p('Tinción de Gram'), p('Observaciones')],
  HEPATITISCCROMATOGRA: [p('Anticuerpos anti-VHC (cualitativo)')],
  INMUNOGLOBULINADIGD: [p('Inmunoglobulina D (IgD)'), p('Unidad y método del laboratorio de referencia')],
  MYCOPLASMAYUREAPLASM: [p('Sitio anatómico y tipo de muestra'), p('Mycoplasma hominis'), p('Ureaplasma spp.'), p('Observaciones')],
  NT_PROBNP: [p('NT-proBNP', 'pg/mL', 1)],
  PSA_LIBRE: [p('PSA libre', 'ng/mL', 2)],
  PAPANICOLAU: [p('Tipo y sitio de muestra'), p('Adecuación de la muestra'), p('Categorización general'), p('Interpretación citológica (Bethesda)'), p('Microorganismos y otros hallazgos'), p('Observaciones y recomendaciones')],
  PERFILINMUNOGLOBULIN: [copy('IGG_SERICA'), copy('IGM_SERICA'), copy('IGE_TOTAL'), copy('IGA_SERICA')],
  PRENUPCIALESPAREJA: [p('Grupo ABO'), p('Rh (D)'), p('VDRL cualitativo'), p('VDRL título, si reactivo')],
  PRENUPCIALESPAREJAVI: [p('Grupo ABO'), p('Rh (D)'), p('VDRL cualitativo'), p('VDRL título, si reactivo'), p('Tamizaje VIH (especificar método)'), p('Observaciones')],
  PRUEBADEEMBARAZO: [p('hCG en orina (cualitativa)')],
  QUANTIFERONTBGOLDPLU: [p('QuantiFERON-TB Gold Plus: interpretación'), p('NIL', 'UI/mL', 2), p('TB1 menos NIL', 'UI/mL', 2), p('TB2 menos NIL', 'UI/mL', 2), p('Mitógeno menos NIL', 'UI/mL', 2)],
  SATURACION_DE_TRANSFERRINA_REPOR: [copy('INDICE_DE_SATURACION_DE_TRANSFER')],
  SUBPLOBACIONDELINFOC: [p('Leucocitos totales', 'células/µL', 0), p('Linfocitos totales', 'células/µL', 0), ...['CD3+', 'CD3+/CD4+', 'CD3+/CD8+'].flatMap(n => [p(`Linfocitos ${n}`, '%', 1), p(`Linfocitos ${n} absolutos`, 'células/µL', 0)]), p('Relación CD4/CD8', null, 2)],
  TPYTTPA: [copy('TP_TIEMPO_DE_PROTROMBINA'), copy('TTPA_PF')],
  PHYAZUCARESREDUCTORE: [p('pH fecal', null, 1), p('Azúcares reductores (cualitativo / semicuantitativo)'), p('Método y observaciones')],
};

const deferred = [
  { code: 'CITOQUIMICO', fields: ['parameters', 'sample_type'], reason: 'Falta identificar el líquido (LCR, pleural, ascítico, sinovial u otro); no asignar un panel o muestra por suposición.' },
  { code: 'ELECTROFORESISDEPROT', fields: ['parameters'], reason: 'El registro reúne suero (68) y orina (50). Deben distinguirse las variantes y sus unidades antes de publicar un panel.' },
  { code: 'TAMIZNEONATALBASICO', fields: ['parameters'], reason: 'El código 1779 coincide con Orthin, pero falta confirmar proveedor/panel vigente y unidades del informe neonatal; no usar referencias de adultos.' },
  { code: 'TAMIZNEONATALAMPLIAD', fields: ['parameters'], reason: 'El código 1782 coincide con el panel completo de Orthin, distinto de 4850. Falta confirmar panel contratado e informe vigente antes de cargar determinaciones.' },
];
const samples = {
  GASOMETRIAARTERIALOV: { sample_type: 'Sangre total arterial o venosa heparinizada (especificar origen)', sample_container: 'Jeringa para gasometría con heparina balanceada', source: 'gasSpecimen' },
  TUPTAKE: { sample_type: 'Suero', sample_container: 'Tubo para suero', source: 'uptake' },
  T4YODO: { sample_type: 'Suero', sample_container: 'Tubo para suero', source: 'catalog' },
};
const proposedTimes = {
  CITOQUIMICO: { hours: 4, basis: 'Propuesta para estudio básico tras recepción; depende del líquido y pruebas solicitadas.' },
  COMPLEMENTOHEMOLITIC: { hours: 120, basis: 'Propuesta de reserva operativa; depende de envío, estabilidad y calendario del laboratorio de referencia.' },
  COPROPARASITOSCOPICO: { hours: 24, basis: 'Propuesta desde recepción de la tercera muestra; COPRO local ya registra 24 h.' },
  ELECTROLITOSENORINA: { hours: 24, basis: 'Propuesta desde recepción completa; no incluye las 24 h de recolección cuando proceda.' },
  ELECTROLITOSSERICOS3: { hours: 4, basis: 'Propuesta de servicio para química rutinaria, sujeta a capacidad local.' },
  ELECTROLITOSSERICOS4: { hours: 4, basis: 'Propuesta de servicio para química rutinaria, sujeta a capacidad local.' },
  ELECTROLITOSSERICOS5: { hours: 4, basis: 'Propuesta de servicio para química rutinaria, sujeta a capacidad local.' },
  GASOMETRIAARTERIALOV: { hours: 1, basis: 'Meta de liberación; la muestra exige análisis inmediato. No representa estabilidad ni espera permitida.' },
  PAPANICOLAU: { hours: 168, basis: 'Propuesta de planificación de siete días naturales, por confirmar con citopatología.' },
  PRUEBADETOLERANCIAAL: { hours: 4, basis: 'Propuesta desde última muestra; no incluye la curva de dos horas.' },
  TUPTAKE: { hours: 24, basis: 'Propuesta coherente con derivados tiroideos locales; confirmar método y calendario.' },
  T4YODO: { hours: 24, basis: 'Propuesta coherente con derivados tiroideos locales; confirmar método y calendario.' },
};

module.exports = { sources, indications, parameters, samples, deferred, proposedTimes };
