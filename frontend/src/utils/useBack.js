import { useLocation, useNavigate } from 'react-router-dom';

/** «Назад» туда, откуда пришли; по прямой ссылке (истории нет) — на запасной адрес. */
export const useBack = (fallback) => {
  const navigate = useNavigate();
  const { key } = useLocation();
  return () => (key === 'default' ? navigate(fallback) : navigate(-1));
};
