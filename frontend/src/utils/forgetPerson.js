const PERSONAL = ['ai-paper:', 'bookingDraft'];

/** Вышли из аккаунта: за этим же экраном может сесть другой человек. Убираем загруженные данные и черновики листов с реквизитами. */
export const forgetPerson = (queryClient) => {
  queryClient.clear();
  Object.keys(sessionStorage).filter((key) => PERSONAL.some((p) => key.startsWith(p))).forEach((key) => sessionStorage.removeItem(key));
};
