import React from 'react';
import { Button } from '@/components/ui/button';
import { DialogClose } from "@/components/ui/dialog";
import { Printer, Mail, Send, XCircle, Sparkles } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';

const ReportFooter = ({ generatePDF, handleSendAction, onOpenChange, onAIAssist, isSendingEmail = false }) => {
  return (
    <div className="w-full flex flex-col sm:flex-row flex-wrap items-center justify-between gap-4">
        <div className="flex gap-2 flex-wrap justify-center sm:justify-start">
          <Button variant="outline" disabled={isSendingEmail} aria-busy={isSendingEmail} onClick={() => handleSendAction('Email')} className="text-xs px-3 py-2 h-auto">
            <Mail className="mr-1.5 h-3.5 w-3.5" /> {isSendingEmail ? 'Enviando…' : 'Email'}
          </Button>
          <Button variant="outline" onClick={() => handleSendAction('WhatsApp')} className="text-xs px-3 py-2 h-auto">
            <FaWhatsapp className="mr-1.5 h-4 w-4" /> WhatsApp
          </Button>
          <Button variant="outline" onClick={() => handleSendAction('Telegram')} className="text-xs px-3 py-2 h-auto">
            <Send className="mr-1.5 h-3.5 w-3.5" /> Telegram
          </Button>
        </div>
        <div className="flex gap-2 flex-wrap justify-center sm:justify-end">
          <Button 
            variant="outline" 
            onClick={onAIAssist} 
            className="text-xs px-3 py-2 h-auto"
          >
            <Sparkles className="mr-2 h-4 w-4" /> Asistente IA
          </Button>
          <Button 
            variant="default" 
            onClick={generatePDF} 
            className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs px-4 py-2 h-auto shadow-md hover:shadow-lg transition-shadow"
          >
            <Printer className="mr-2 h-4 w-4" /> Imprimir / Guardar PDF
          </Button>
          <DialogClose asChild>
            <Button variant="ghost" onClick={() => onOpenChange(false)} className="text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700 text-xs px-3 py-1.5 h-auto">
                <XCircle className="mr-1.5 h-4 w-4"/> Cerrar
            </Button>
          </DialogClose>
        </div>
    </div>
  );
};

export default ReportFooter;