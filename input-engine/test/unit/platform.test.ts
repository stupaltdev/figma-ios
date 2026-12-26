import { describe, expect, it } from 'vitest';
import { isFigmaPage, macMediaQuery } from '../../src/platform';

const ALWAYS = '(min-width: 0px)';
const NEVER = '(max-width: 0px)';

describe('macMediaQuery', () => {
  it('answers pointer and hover questions as a Mac with a mouse', () => {
    expect(macMediaQuery('(pointer: fine)')).toBe(ALWAYS);
    expect(macMediaQuery('(pointer:coarse)')).toBe(NEVER);
    expect(macMediaQuery('(any-pointer: coarse)')).toBe(NEVER);
    expect(macMediaQuery('(pointer: none)')).toBe(NEVER);
    expect(macMediaQuery('(hover: hover)')).toBe(ALWAYS);
    expect(macMediaQuery('( any-hover : none )')).toBe(NEVER);
    expect(macMediaQuery('(hover)')).toBe(ALWAYS);
  });

  it('keeps the rest of the query', () => {
    expect(macMediaQuery('screen and (max-width: 600px) and (pointer: coarse)')).toBe(`screen and (max-width: 600px) and ${NEVER}`);
    expect(macMediaQuery('not all and (hover: none), print')).toBe(`not all and ${NEVER}, print`);
    expect(macMediaQuery('(prefers-color-scheme: dark)')).toBe('(prefers-color-scheme: dark)');
  });
});

describe('isFigmaPage', () => {
  it('covers figma.com, its subdomains and local test pages only', () => {
    expect(isFigmaPage({ protocol: 'https:', hostname: 'www.figma.com' })).toBe(true);
    expect(isFigmaPage({ protocol: 'https:', hostname: 'figma.com' })).toBe(true);
    expect(isFigmaPage({ protocol: 'file:', hostname: '' })).toBe(true);
    expect(isFigmaPage({ protocol: 'https:', hostname: 'accounts.google.com' })).toBe(false);
    expect(isFigmaPage({ protocol: 'https:', hostname: 'notfigma.com' })).toBe(false);
    expect(isFigmaPage({ protocol: 'https:', hostname: 'figma.com.evil.example' })).toBe(false);
  });
});
