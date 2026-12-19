import React from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Logo, { meetLogo } from './Logo';

describe('Logo', () => {
  it('стоит спокойно при загрузке и вплетает бронзовую реплику по событию, каждый раз заново', () => {
    const { container } = render(<Logo />);
    const svg = container.querySelector('svg');
    expect(svg.getAttribute('class')).toBeNull();
    act(() => meetLogo());
    expect(svg.getAttribute('class')).toBe('logo-meet-a');
    act(() => meetLogo());
    expect(svg.getAttribute('class')).toBe('logo-meet-b');
  });

  it('в кабинете юриста знак стоит на плашке', () => {
    expect(render(<Logo />).container.querySelector('rect[rx="34"]')).toBeNull();
    expect(render(<Logo tile />).container.querySelector('rect[rx="34"]')).not.toBeNull();
  });
});
