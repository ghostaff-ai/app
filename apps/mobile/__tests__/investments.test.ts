import { EngineError } from '@ghostaff/shared/services';
import { e164Phone, investmentErrorMessage } from '@/lib/investments';

// What Conexiones says when the engine refuses Trade Republic or MyInvestor (personal-finance.md).

describe('investmentErrorMessage', () => {
  it.each([
    ['login_failed', 502, 'Trade Republic no ha aceptado el acceso. Revisa el teléfono y el PIN y prueba otra vez.'],
    ['bad_phone', 400, 'El teléfono tiene que llevar el prefijo del país, como +34 600 000 000.'],
    ['bad_pin', 400, 'El PIN de Trade Republic son cuatro cifras.'],
    ['no_mail', 409, 'No encontramos correos de MyInvestor en tus buzones conectados.'],
    ['mail_unavailable', 502, 'No hemos podido leer tus buzones. Prueba otra vez en un momento.'],
  ])('%s: the engine’s own words', (code, status, message) => {
    expect(investmentErrorMessage(new EngineError(code, status, message), 'Trade Republic')).toBe(message);
  });

  it('outside the preview, by name; the codes every connection shares, as banks say them; anything else, to try again', () => {
    expect(investmentErrorMessage(new EngineError('not_in_preview', 403, 'not in preview'), 'MyInvestor')).toBe('MyInvestor aún no está disponible en este espacio.');
    expect(investmentErrorMessage(new EngineError('not_owner', 403, 'only owners'), 'MyInvestor')).toBe('Solo quien es propietario de la empresa puede cambiar las conexiones.');
    expect(investmentErrorMessage(new EngineError('failed', 500, 'internal detail'), 'MyInvestor')).toBe('No se ha podido. Inténtalo otra vez.');
    expect(investmentErrorMessage(new Error('boom'), 'MyInvestor')).toBe('No se ha podido. Inténtalo otra vez.');
  });
});

describe('e164Phone', () => {
  it('takes 8 to 15 digits after the +, as the engine does', () => {
    expect(e164Phone('+1234567')).toBeNull();
    expect(e164Phone('+12345678')).toBe('+12345678');
    expect(e164Phone('+123456789012345')).toBe('+123456789012345');
    expect(e164Phone('+1234567890123456')).toBeNull();
  });
});
