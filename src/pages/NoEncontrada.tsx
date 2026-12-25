import { Compass } from 'lucide-react';
import { ROUTES } from '@/routes';
import { EmptyState, LinkButton, PageHeader } from '@/ui';

/** Ruta desconocida. Se pinta dentro del armazón, que ya aporta el `<main>`. */
export default function NoEncontradaPage() {
  return (
    <div className="page page--medium">
      <PageHeader title="Página no encontrada" />
      <EmptyState
        icon={Compass}
        title="Esta dirección no existe"
        description="La dirección que abriste no corresponde a ninguna pantalla de la aplicación. Tus datos siguen intactos."
        action={
          <LinkButton to={ROUTES.inicio} variant="primary">
            Volver al inicio
          </LinkButton>
        }
      />
    </div>
  );
}
