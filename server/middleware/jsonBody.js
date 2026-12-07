const express = require('express');
const { AppError } = require('../utils/errors');

// Base64 expands the PDF by about a third. Reserve enough space for an 8 MB
// report plus its metadata, while keeping the default limit on other routes.
const reportEmailPath = /^\/api\/work-orders\/[^/]+\/send-report\/email\/?$/;
const reportParser = express.json({ limit: '12mb' });
const quotePath = /^\/api\/quotes(?:\/[^/]+)?\/?$/;
const quoteParser = express.json({ limit: '1mb' });
const directoryImportParser = express.json({ limit: '2mb' });
const defaultParser = express.json();

function jsonBody(req, res, next) {
  const isReportEmail = req.method === 'POST' && reportEmailPath.test(req.path);
  const isQuote = ['POST','PUT'].includes(req.method) && quotePath.test(req.path);
  const isDirectoryImport = req.method === 'POST' && req.path === '/api/platform/directory/import';
  const parser = isReportEmail ? reportParser : isQuote ? quoteParser : isDirectoryImport ? directoryImportParser : defaultParser;
  parser(req, res, error => {
    if (error?.type === 'entity.too.large') {
      return next(new AppError(413,
        isReportEmail ? 'El reporte supera el tamaño permitido para enviarlo por correo.' : 'La solicitud supera el tamaño permitido.',
        'PAYLOAD_TOO_LARGE'));
    }
    return next(error);
  });
}

module.exports = jsonBody;
