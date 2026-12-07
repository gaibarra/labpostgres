import React from 'react';
import { Building2, Stethoscope, Users } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ReferrerActions from './ReferrerActions';
import { isParticular } from '../../../../shared/referrerPricing.mjs';

export default function ReferrersCardView({ referrers, ...actions }) {
  return <div className="lab-stagger grid grid-cols-1 gap-4 p-4">
    {referrers.map(referrer => {
      const particular = isParticular(referrer);
      const tone = particular ? 'teal' : 'blue';
      const Icon = particular ? Users : referrer.entity_type === 'Institución' ? Building2 : Stethoscope;
      return <Card key={referrer.id} className={`lab-panel lab-referrer-card lab-lift lab-tone-${tone}`}>
        <CardHeader className="p-4">
          <div className="flex items-start gap-3">
            <span className="lab-icon"><Icon aria-hidden="true" className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <CardTitle className="text-base font-semibold leading-snug break-words">{referrer.name}</CardTitle>
            </div>
            <ReferrerActions referrer={referrer} {...actions} />
          </div>
          <div><span className="lab-status mt-2">{particular ? 'Particular' : referrer.entity_type || 'Sin tipo'}</span></div>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <dl className="text-sm space-y-2 break-words">
            {[
              ['Especialidad', referrer.specialty],
              ['Contacto', referrer.contact_name],
              ['Teléfono', referrer.phone_number || referrer.contact_phone],
              ['Correo', referrer.email],
              ['Dirección', referrer.address],
            ].map(([label, value]) => <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value || 'Sin registrar'}</dd>
            </div>)}
          </dl>
        </CardContent>
      </Card>;
    })}
  </div>;
}
