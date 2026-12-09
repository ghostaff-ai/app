import { AGENT_GHOSTS } from '@ghostaff/shared';
import { agentSubtitle, departmentUnlessNamed, GHOSTS, GHOST_ORDER, ghostFor } from '@/lib/team';

describe('ghostFor', () => {
  it("draws Órdago's agents as the ghost of their job", () => {
    expect(ghostFor('correo')).toBe('secretaria');
    expect(ghostFor('direccion')).toBe('secretaria');
    expect(ghostFor('organico')).toBe('redes');
    expect(ghostFor('seo')).toBe('redes');
    expect(ghostFor('lamesa')).toBe('productor');
    expect(ghostFor(' Finanzas ')).toBe('finanzas');
  });

  it('draws any other agent as the plain ghost', () => {
    expect(ghostFor('legal')).toBe('base');
    expect(ghostFor('')).toBe('base');
  });
});

describe('GHOST_ORDER', () => {
  it('offers every ghost the database accepts, each once', () => {
    expect([...GHOST_ORDER].sort()).toEqual([...AGENT_GHOSTS].sort());
    for (const g of GHOST_ORDER) expect(GHOSTS[g]).toBeTruthy();
  });
});

describe('agentSubtitle', () => {
  it("says the agent's department, never the ghost it is drawn as", () => {
    expect(agentSubtitle({ name: 'Pedidos', department: 'producto' })).toBe('Producto');
    expect(agentSubtitle({ name: 'Facturas', department: 'finanzas' })).toBe('Finanzas');
  });

  it('gives a hint on a phone when the name already says the department, as the main agent’s does', () => {
    expect(agentSubtitle({ name: 'Dirección', department: 'direccion' })).toBe('Toca para ver su mesa');
    expect(agentSubtitle({ name: ' finanzas', department: 'finanzas' })).toBe('Toca para ver su mesa');
  });

  it('gives no hint on a desktop, where the desk stands beside the chat', () => {
    expect(agentSubtitle({ name: 'Dirección', department: 'direccion' }, true)).toBeNull();
    expect(agentSubtitle({ name: 'Pedidos', department: 'producto' }, true)).toBe('Producto');
  });
});

describe('departmentUnlessNamed', () => {
  it('is the department, or nothing when the name already says it', () => {
    expect(departmentUnlessNamed({ name: 'Pedidos', department: 'producto' })).toBe('Producto');
    expect(departmentUnlessNamed({ name: 'Dirección', department: 'direccion' })).toBeNull();
  });
});
