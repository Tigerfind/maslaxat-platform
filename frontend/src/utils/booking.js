import { useEffect, useState } from 'react';
import api from '../services/api';

// Запись к юристу открывает сервер (/system/capabilities → booking): выключили оплату — кнопки пропадают без новой сборки.
// Старый сервер поля не знает — тогда запись открыта, как раньше.
let asked = null;
export const bookingOpen = () => {
  asked ||= api.get('/system/capabilities').then(({ data }) => data?.booking !== false).catch(() => { asked = null; return false; });
  return asked;
};

/** false, пока сервер не ответил: кнопка записи не мелькает и не исчезает у человека на глазах */
export const useBookingOpen = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    bookingOpen().then((value) => { if (live) setOpen(value); });
    return () => { live = false; };
  }, []);
  return open;
};
