import type { WayKey } from '@ghostaff/shared';

/**
 * Where «Vamos» takes the person for a way done elsewhere in the app (direccion-goes-after-you.md):
 * the connection's page, Perfil for WhatsApp, Dirección's questions. Sharing has its steps in the card.
 */
export const WAY_SCREENS: Partial<Record<WayKey, string>> = {
  correo: '/empresa/conexiones/correo',
  calendario: '/empresa/conexiones/google',
  whatsapp: '/empresa',
  preguntas: '/empresa/preguntas',
};
