import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Splitter from './Splitter';

const width = () => document.documentElement.style.getPropertyValue('--w-test');
const show = () => {
  render(<div data-testid="row"><aside><Splitter name="test" edge="left" min={300} keep={400} label="Граница" /></aside></div>);
  const line = screen.getByRole('separator');
  Object.defineProperty(screen.getByTestId('row'), 'clientWidth', { value: 1000 });
  line.parentElement.getBoundingClientRect = () => ({ width: parseInt(width(), 10) || 500 });
  return line;
};

describe('Splitter', () => {
  beforeEach(() => { localStorage.clear(); document.documentElement.removeAttribute('style'); });
  it('стрелки двигают границу, ширина помнится, Home возвращает', () => {
    const line = show();
    fireEvent.keyDown(line, { key: 'ArrowLeft' }); // граница влево — правая колонка шире
    expect(width()).toBe('524px');
    expect(localStorage.getItem('split:test')).toBe('524px');
    fireEvent.keyDown(line, { key: 'Home' });
    expect(width()).toBe('');
    expect(localStorage.getItem('split:test')).toBeNull();
  });
  it('не сжимает колонку меньше минимума и оставляет место соседям', () => {
    const line = show();
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(line, { key: 'ArrowLeft' });
    expect(width()).toBe('600px');
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(line, { key: 'ArrowRight' });
    expect(width()).toBe('300px');
  });
});
