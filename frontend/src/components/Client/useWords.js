import { useQuery } from 'react-query';
import { useTranslation } from '../../i18n';

/**
 * Слова доски на языке экрана: сервер переводит их один раз и хранит в деле.
 * stamp меняется вместе с разбором. Недоведённый перевод досматриваем, но не больше трёх раз: каждая попытка — вопрос к модели.
 */
const useWords = ({ id, stamp, chain, first, load }) => {
  const { uiLang } = useTranslation();
  const { data, isLoading } = useQuery(['board-words', id, uiLang, stamp], load, {
    enabled: Boolean(id && chain?.length), staleTime: Infinity, retry: false, refetchOnWindowFocus: false,
    refetchInterval: (d, q) => (d && !d.done && q.state.dataUpdateCount < 4 ? 6000 : false),
  });
  return { words: data?.words || first, wordsBusy: isLoading || data?.done === false };
};

export default useWords;
