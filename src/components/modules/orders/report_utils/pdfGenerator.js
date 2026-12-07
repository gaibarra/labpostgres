import { formatInTimeZone } from '@/lib/dateUtils';
import { loadJsPdf } from '@/lib/dynamicImports';
import { createResultReportRenderer } from '../../../../../shared/resultReportPdf.mjs';

export const generatePdfContent = createResultReportRenderer({ loadJsPdf, formatInTimeZone });
