import { render, screen } from '@testing-library/react';
import AnalysisProgress from './AnalysisProgress';

vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (k, p) => (p ? `${k}:${Object.values(p).join('/')}` : k) }) }));

const now = new Date().toISOString();
const pct = () => Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'));

test('этап с сервера: поиск — шаг 2 из 5 и число найденных статей', () => {
  render(<AnalysisProgress startedAt={now} progress={{ stage: 'search', found: 7 }} />);
  expect(screen.getByText('analysisProgress.search')).toBeInTheDocument();
  expect(screen.getByText(/analysisProgress\.step:2\/5/)).toHaveTextContent('analysisProgress.found:7');
  expect(pct()).toBeGreaterThanOrEqual(18);
});

test('вторая часть письма — цепь; старый сервер без этапа — чтение', () => {
  const { unmount } = render(<AnalysisProgress startedAt={now} progress={{ stage: 'write', part: 'chain' }} />);
  expect(screen.getByText('analysisProgress.chain')).toBeInTheDocument();
  expect(pct()).toBeGreaterThanOrEqual(64);
  unmount();
  render(<AnalysisProgress startedAt={now} progress={null} />);
  expect(screen.getByText('analysisProgress.read')).toBeInTheDocument();
});

test('дольше шести минут — честная строка вместо «обычно 2–4 минуты»', () => {
  render(<AnalysisProgress startedAt={new Date(Date.now() - 7 * 60000).toISOString()} progress={{ stage: 'check' }} />);
  expect(screen.getByText('analysisProgress.long')).toBeInTheDocument();
  expect(screen.queryByText(/analysisProgress\.usual/)).not.toBeInTheDocument();
});

test('документ: четыре шага без цепи, найденные статьи строкой', () => {
  render(<AnalysisProgress kind="doc" startedAt={now} progress={{ stage: 'write', part: 'documentType', found: 3, refs: ['ст. 161 ТК РУз', 'ст. 100 ТК РУз'] }} />);
  expect(screen.getByText('analysisProgress.writeDoc')).toBeInTheDocument();
  expect(screen.getByText(/analysisProgress\.step:3\/4/)).toBeInTheDocument();
  expect(screen.getByText(/ст\. 161 ТК РУз · ст\. 100 ТК РУз/)).toBeInTheDocument();
});
