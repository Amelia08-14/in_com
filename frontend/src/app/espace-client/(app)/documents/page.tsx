'use client';
// Mes documents (espace client) : logos, charte graphique, photos et documents, déposés directement ici.
// L'équipe IN COM qui suit le client les retrouve aussitôt (plus de dossier Drive à partager).
import { PageHead } from '@/components/ui';
import ClientFiles from '@/components/ClientFiles';

export default function MesDocuments() {
  return (
    <>
      <PageHead title="Mes documents" sub="Déposez vos logos, votre charte graphique, vos photos et vos exemples : votre équipe IN COM les retrouve aussitôt pour créer vos contenus." />
      <ClientFiles title="Mes documents" />
    </>
  );
}
