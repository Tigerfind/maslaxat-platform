import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import SkillsField, { addSkill, MAX_SKILLS } from './SkillsField';
import { mergeLinkedin } from './onboardingDraft';

const t = (key, vars) => (vars ? `${key}:${Object.values(vars).join()}` : key);
const Host = ({ start }) => { const [v, setV] = useState(start); return <SkillsField value={v} onChange={setV} t={t} />; };

test('addSkill: без пустых, повторов и сверх предела', () => {
  expect(addSkill(['M&A'], ' m&a ')).toEqual(['M&A']);
  expect(addSkill(['M&A'], '  ')).toEqual(['M&A']);
  expect(addSkill(Array.from({ length: MAX_SKILLS }, (_, i) => `s${i}`), 'ещё')).toHaveLength(MAX_SKILLS);
});

test('Enter добавляет, × и Backspace снимают', () => {
  render(<Host start={['Переговоры']} />);
  const input = screen.getByLabelText('onboarding.skillAdd');
  fireEvent.change(input, { target: { value: 'Due diligence' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByText('Due diligence')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('onboarding.skillRemove:Переговоры'));
  expect(screen.queryByText('Переговоры')).toBeNull();
  fireEvent.keyDown(input, { key: 'Backspace' });
  expect(screen.queryByText('Due diligence')).toBeNull();
});

test('PDF LinkedIn дописывает навыки к уже введённым', () => {
  const data = { specializations: [], languages: [], skills: ['M&A'], experiences: [], educations: [], certificates: [] };
  const found = { specializations: [], languages: [], skills: ['m&a', 'Переговоры'], experiences: [], educations: [], certificates: [] };
  const { next, fields } = mergeLinkedin(data, found);
  expect(next.skills).toEqual(['M&A', 'Переговоры']);
  expect(fields).toBe(1);
});
