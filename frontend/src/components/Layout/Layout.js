import React from 'react';
import { useLocation, useOutlet } from 'react-router-dom';
import './layout.css';

// Страница проявляется CSS-анимацией: без framer-motion в главном файле и без паузы на исчезание старой
const Layout = () => {
  const location = useLocation();
  // Не <Outlet />: уходящая страница показала бы содержимое новой, и та смонтировалась бы дважды
  const page = useOutlet();
  return (
    <div className="layout-root">
      <div key={location.pathname} className="page-in">{page}</div>
    </div>
  );
};

export default Layout;
