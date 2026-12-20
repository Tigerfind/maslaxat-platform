import clientService from '../services/clientService';
import { withUndo } from '../components/UI/SwipeRow';
import { tellNews } from './news';

// Беседы, которые уже убраны с экрана, но ещё ждут «Вернуть»: списки в меню и в чате их не показывают
const gone = new Set();
export const notGone = (c) => !gone.has(c.id);

export const removeChat = (id, t, { onError } = {}) => {
  const show = () => { gone.delete(id); tellNews(); };
  gone.add(id); tellNews();
  withUndo({ text: t('swipe.chatGone'), back: t('swipe.undo'), undo: show, commit: () => clientService.aiChat.deleteConversation(id).then(() => tellNews()).catch((err) => { show(); onError?.(err); }) });
};
