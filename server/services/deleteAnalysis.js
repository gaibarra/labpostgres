const { AppError } = require('../utils/errors');

const PACKAGE_CONSTRAINT = 'analysis_package_items_analysis_ref_fkey';

async function packagesUsing(pool, analysisId) {
  const { rows } = await pool.query(`
    SELECT DISTINCT p.id, p.name
    FROM analysis_package_items i
    JOIN analysis_packages p ON p.id = i.package_id
    WHERE i.item_type = 'analysis' AND i.item_id = $1
    ORDER BY p.name, p.id`, [analysisId]);
  return rows;
}

function inPackageError(packages) {
  const names = packages.map(p => p.name).join(', ');
  return new AppError(409,
    `No se puede eliminar el estudio porque pertenece a ${names ? `estos paquetes: ${names}` : 'un paquete'}. Retíralo de los paquetes antes de eliminarlo.`,
    'ANALYSIS_IN_PACKAGE', { packages });
}

async function deleteAnalysis(pool, analysisId) {
  const packages = await packagesUsing(pool, analysisId);
  if (packages.length) throw inPackageError(packages);
  try {
    const { rowCount } = await pool.query('DELETE FROM analysis WHERE id=$1', [analysisId]);
    if (!rowCount) throw new AppError(404, 'Estudio no encontrado', 'ANALYSIS_NOT_FOUND');
  } catch (error) {
    // The FK is the final authority if a package was linked after the pre-check.
    if (error.code === '23503' && error.constraint === PACKAGE_CONSTRAINT) {
      throw inPackageError(await packagesUsing(pool, analysisId));
    }
    throw error;
  }
}

function deleteAnalysisHandler(poolForRequest) {
  return async (req, res, next) => {
    try {
      await deleteAnalysis(poolForRequest(req), req.params.id);
      res.status(204).send();
    } catch (error) {
      if (error.code === 'ANALYSIS_IN_PACKAGE') {
        // Both fields support already-deployed clients (message) and the API contract (error).
        return res.status(409).json({ error: error.message, message: error.message, code: error.code, details: error.details });
      }
      if (error instanceof AppError) return next(error);
      console.error(error);
      next(new AppError(500, 'Error eliminando estudio', 'ANALYSIS_DELETE_FAIL'));
    }
  };
}

module.exports = { deleteAnalysis, deleteAnalysisHandler, PACKAGE_CONSTRAINT };
