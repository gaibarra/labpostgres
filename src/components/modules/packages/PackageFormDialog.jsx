import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import PackageForm from './PackageForm';

const PackageFormDialog = ({ isOpen, onOpenChange, currentPackage, onSubmit, availableStudies, availablePackagesForSelection, initialPackageForm, isSubmitting }) => {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="lab-experience lab-package-dialog lab-panel sm:max-w-4xl bg-card">
        <DialogHeader>
          <DialogTitle className="text-primary">{currentPackage.id ? 'Editar Paquete' : 'Crear Nuevo Paquete'}</DialogTitle>
          <DialogDescription>
            Define un nuevo paquete de estudios o modifica uno existente.
          </DialogDescription>
        </DialogHeader>
        <PackageForm
          currentPackage={currentPackage}
          onSubmit={onSubmit}
          availableStudies={availableStudies}
          availablePackagesForSelection={availablePackagesForSelection}
          initialPackageForm={initialPackageForm}
          closeForm={() => onOpenChange(false)}
          isSubmitting={isSubmitting}
          // embedded mode expects closeForm prop
        />
      </DialogContent>
    </Dialog>
  );
};

export default PackageFormDialog;