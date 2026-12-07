import React from 'react';
    import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
    import { Button } from '@/components/ui/button';
    import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
    import { Badge } from '@/components/ui/badge';
    import { Sparkles } from 'lucide-react';

    const AIAssistPreviewModal = ({ isOpen, onOpenChange, studyData, onAccept, onCancel }) => {
      if (!studyData) return null;

      return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
          <DialogContent className="lab-experience lab-study-dialog lab-panel sm:max-w-4xl max-h-[90vh] flex flex-col bg-card">
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center text-primary gap-2">
                <Sparkles className="h-5 w-5 shrink-0" />
                Previsualización de Datos Generados por IA
                {studyData?.ai_meta && (
                  <Badge variant={studyData.ai_meta.source === 'mock-fallback' ? 'destructive' : 'secondary'} className="ml-2">
                    {studyData.ai_meta.source === 'mock-fallback' ? 'SIMULADO' : 'REAL'}
                  </Badge>
                )}
              </DialogTitle>
              <DialogDescription>
                Revisa los datos generados. Si son correctos, acéptalos para cargarlos en el formulario.
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain pr-1">
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <h4 className="font-semibold text-foreground">Nombre del Estudio</h4>
                    <p>{studyData.name}</p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-foreground">Categoría</h4>
                    <div><Badge variant="secondary" className="lab-study-category">{studyData.category}</Badge></div>
                  </div>
                  <div>
                    <h4 className="font-semibold text-foreground">Tipo de Muestra</h4>
                    <p className="text-sm">{studyData.sample_type || <span className="italic opacity-60">(No provisto)</span>}</p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-foreground">Contenedor</h4>
                    <p className="text-sm">{studyData.sample_container || <span className="italic opacity-60">(No provisto)</span>}</p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-foreground">Tiempo de Proceso (h)</h4>
                    <p className="text-sm">{studyData.processing_time_hours != null ? studyData.processing_time_hours : <span className="italic opacity-60">(No provisto)</span>}</p>
                  </div>
                </div>
                <div>
                  <h4 className="font-semibold text-foreground">Descripción</h4>
                  <p className="text-sm text-muted-foreground">{studyData.description}</p>
                </div>
                <div>
                  <h4 className="font-semibold text-foreground">Indicaciones para el Paciente</h4>
                  <p className="text-sm text-muted-foreground">{studyData.indications}</p>
                </div>
                
                <div>
                  <h4 className="font-semibold text-foreground mb-2">Parámetros y Valores de Referencia</h4>
                  <div className="border rounded-lg overflow-hidden">
                    <Table className="lab-study-table min-w-[520px]">
                      <TableHeader className="bg-muted/50">
                        <TableRow>
                          <TableHead>Parámetro</TableHead>
                          <TableHead>Unidades</TableHead>
                          <TableHead>Valores de Referencia</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {studyData.parameters && studyData.parameters.map((param, index) => (
                          <TableRow key={index}>
                            <TableCell className="font-medium">{param.name}</TableCell>
                            <TableCell>{param.unit}</TableCell>
                            <TableCell>
                              <ul className="list-disc list-inside space-y-1 text-xs">
                                {param.valorReferencia && param.valorReferencia.filter(vr => !(vr.valorMin == null && vr.valorMax == null)).map((vr, vrIndex) => (
                                  <li key={vrIndex}>
                                    <strong>{vr.sexo} ({vr.edadMin}-{vr.edadMax} {vr.unidadEdad}):</strong> {vr.valorMin != null ? vr.valorMin : ''}{(vr.valorMin != null && vr.valorMax != null)?' - ': (vr.valorMax != null && vr.valorMin == null ? '≤':'')}{vr.valorMax != null ? vr.valorMax : ''}
                                  </li>
                                ))}
                                {param.valorReferencia && !param.valorReferencia.some(vr => vr.valorMin != null || vr.valorMax != null) && (
                                  <li className="italic opacity-70 list-none">(Sin valores cuantitativos definidos; revise antes de guardar)</li>
                                )}
                              </ul>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </div>
            </div>
            <DialogFooter className="pt-4 border-t border-border">
              <Button variant="outline" onClick={onCancel}>Cancelar</Button>
              <Button onClick={() => onAccept?.(studyData)} className="bg-primary text-primary-foreground hover:bg-primary/90">
                Aceptar y Usar Datos
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      );
    };

    export default AIAssistPreviewModal;
