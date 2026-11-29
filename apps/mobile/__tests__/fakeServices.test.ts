import { fakeServices } from '@/test/fakeServices';

// The fake of the services module is built from the real one, so it can't drift from it.

describe('fakeServices', () => {
  it('fakes every function the real module exports and keeps its classes and constants', () => {
    const real = jest.requireActual<typeof import('@ghostaff/shared/services')>('@ghostaff/shared/services');
    const fake = fakeServices();
    expect(Object.keys(fake).filter((k) => k !== '__esModule').sort()).toEqual(Object.keys(real).sort());
    expect(jest.isMockFunction(fake.getAgent)).toBe(true);
    expect(fake.EngineError).toBe(real.EngineError);
    expect(fake.MESSAGE_COLUMNS).toBe(real.MESSAGE_COLUMNS);
  });

  it('uses an override, and keeps a helper real when asked', () => {
    const getAgent = jest.fn();
    const fake = fakeServices({ getAgent }, { real: ['sortSpaces'] });
    expect(fake.getAgent).toBe(getAgent);
    expect(jest.isMockFunction(fake.sortSpaces)).toBe(false);
    expect(jest.isMockFunction(fake.listMessages)).toBe(true);
  });

  it('keeps every export not overridden real with `all`', () => {
    const fake = fakeServices({ getAgent: jest.fn() }, { real: 'all' });
    expect(jest.isMockFunction(fake.getAgent)).toBe(true);
    expect(jest.isMockFunction(fake.listMessages)).toBe(false);
  });

  it('throws when an override names a function the module does not export', () => {
    expect(() => fakeServices({ getAgentThatWasRenamed: jest.fn() } as never)).toThrow(
      'fakeServices: getAgentThatWasRenamed is not exported by @ghostaff/shared/services',
    );
    expect(() => fakeServices({}, { real: ['gone' as never] })).toThrow('gone is not exported');
  });
});
