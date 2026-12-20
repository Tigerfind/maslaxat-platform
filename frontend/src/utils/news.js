import { useEffect, useRef } from 'react';

// Что-то изменилось: пришло уведомление или человек сам что-то сделал. Меню и открытая страница перечитывают своё без перезагрузки.
const EVENT = 'maslaxat:news';
export const tellNews = (detail = {}) => window.dispatchEvent(new CustomEvent(EVENT, { detail }));

export const useNews = (load) => {
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    const on = (e) => ref.current(e.detail || {});
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
};
