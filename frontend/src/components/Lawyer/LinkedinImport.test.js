import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import LinkedinImport, { takenRows } from './LinkedinImport';

vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k) }) }));
const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);

test('что взяли: только новое, по строке на поле или список', () => {
  const before = { professionalTitle: 'Юрист', experiences: [{}], educations: [], certificates: [], skills: [], specializations: ['A'], languages: ['ru'] };
  const after = { ...before, description: 'о себе', experience: 7, experiences: [{}, { organization: 'Адвокатура' }, { organization: 'Банк' }], educations: [{ university: 'ТГЮУ' }], skills: ['x', 'y'] };
  expect(takenRows(before, after, t)).toEqual(['liImport.about', 'liImport.years:{"n":7}', 'liImport.jobs:{"n":2} — Адвокатура, Банк', 'liImport.edu:{"n":1} — ТГЮУ', 'liImport.skills:{"n":2}']);
});

test('шаги с ссылкой на свой профиль; после разбора — список и отмена; PDF можно бросить на блок', () => {
  const onFile = vi.fn(); const onUndo = vi.fn();
  const { container, rerender } = render(<LinkedinImport busy={false} result={null} onFile={onFile} onUndo={onUndo} />);
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://www.linkedin.com/in/me/');
  const pdf = new File(['%PDF'], 'Profile.pdf', { type: 'application/pdf' });
  fireEvent.drop(container.querySelector('.li-import'), { dataTransfer: { files: [new File(['x'], 'a.png', { type: 'image/png' }), pdf] } });
  expect(onFile).toHaveBeenCalledWith(pdf);
  rerender(<LinkedinImport busy={false} result={{ rows: ['liImport.about'] }} onFile={onFile} onUndo={onUndo} />);
  expect(screen.getByRole('status').textContent).toContain('liImport.about');
  fireEvent.click(screen.getByText('liImport.undo'));
  expect(onUndo).toHaveBeenCalled();
});
