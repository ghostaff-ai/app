import { describe, expect, it } from 'vitest';
import { MAX_LINK } from '@ghostaff/shared';
import { linkToOpen } from '../src/pastedLink';

const OPEN = ['https://jobs.acme.co.uk/login', 'https://acme.github.io/'];

describe('linkToOpen', () => {
  it('takes a link of a site already open, on any of its hosts, trimmed', () => {
    expect(linkToOpen(' https://mail.acme.co.uk/confirm?t=1#a\n', OPEN)).toBe('https://mail.acme.co.uk/confirm?t=1#a');
    expect(linkToOpen('https://acme.github.io/x', OPEN)).toBe('https://acme.github.io/x');
  });

  it.each([
    ['another site', 'https://evil.example/'],
    ['another company of the same public suffix', 'https://other.co.uk/'],
    ['another customer of a shared host', 'https://other.github.io/'],
    ['a site that only starts alike', 'https://jobs.acme.co.uk.evil.example/'],
    ['one hidden behind a user name', 'https://jobs.acme.co.uk@evil.example/'],
    ['no https', 'http://jobs.acme.co.uk/'],
    ['a script', 'javascript:alert(1)'],
    ['a file', 'file:///etc/passwd'],
    ['the machine itself', 'https://127.0.0.1/'],
    ['no link', 'tu código es 1234'],
    ['one too long', `https://jobs.acme.co.uk/${'a'.repeat(MAX_LINK)}`],
  ])('refuses %s', (_, link) => expect(linkToOpen(link, OPEN)).toBeNull());

  it('a blank or local page has no site to match', () => {
    expect(linkToOpen('https://127.0.0.1/', ['about:blank', 'https://127.0.0.1/'])).toBeNull();
  });
});
