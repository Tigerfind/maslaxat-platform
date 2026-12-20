const { Notification, User } = require('../models');
const logger = require('../config/logger');
const { emitToUser } = require('../socket/io');
const pushService = require('./pushService');
const telegramBot = require('./telegramBot');

const TYPES = {
  BOOKING_NEW: 'booking_new',
  BOOKING_ACCEPTED: 'booking_accepted',
  BOOKING_REJECTED: 'booking_rejected',
  CONSULTATION_STARTED: 'consultation_started',
  CONSULTATION_COMPLETED: 'consultation_completed',
  CONSULTATION_CANCELLED: 'consultation_cancelled',
  CONSULTATION_RESCHEDULED: 'consultation_rescheduled',
  CONSULTATION_REMINDER: 'consultation_reminder',
  NEW_REVIEW: 'new_review',
  DOCUMENT_ANALYZED: 'document_analyzed',
  // Модерация юриста и документы по делу (используются напрямую в роутах —
  // здесь для полноты списка типов).
  VERIFICATION: 'verification',              // результат проверки → юристу
  VERIFICATION_REQUEST: 'verification_request', // заявка на проверку → админам
  CASE_DOCUMENT: 'case_document',            // новый документ по делу → другой стороне
};

async function createNotification(userId, type, title, message, metadata = {}, options = {}) {
  try {
    const notification = await Notification.create({ userId, type, title, message, metadata });
    // Мгновенный пуш через socket (если пользователь онлайн) — без ожидания опроса
    emitToUser(userId, 'notification:new', notification.toJSON());
    // Web-push на устройства (работает и когда вкладка закрыта). Fire-and-forget,
    // no-op если VAPID не настроен. Ошибки не должны ломать создание уведомления.
    // Выключатель «Push-уведомления» из настроек. Звонок идёт мимо этого места (signaling.js) и звонит всегда.
    User.findByPk(userId, { attributes: ['settings', 'telegramId'] })
      .then((user) => Promise.all([
        options.push !== false && user?.settings?.pushNotifications !== false && pushService.sendToUser(userId, { title, body: message, type, metadata }),
        user?.telegramId && options.telegram !== false && telegramBot.enqueue(notification),
      ]))
      .catch((err) => logger.error('[NotificationService] push failed:', err.message));
    return notification;
  } catch (err) {
    logger.error('[NotificationService] Error creating notification:', err.message);
    return null;
  }
}

// When a client books a consultation → notify the lawyer
async function notifyNewBooking(lawyerId, clientName, consultation) {
  return createNotification(
    lawyerId,
    TYPES.BOOKING_NEW,
    'Новая заявка на консультацию',
    `${clientName} записался на ${consultation.type === 'video' ? 'видео' : 'чат'}-консультацию на ${consultation.preferredDate} в ${consultation.preferredTime}`,
    { consultationId: consultation.id, clientName }
  );
}

// Оплата прошла: юристу — новая встреча, клиенту — что деньги дошли
async function notifyPaid({ id, clientId, lawyerId }) {
  await createNotification(lawyerId, 'new_booking', 'Новая консультация', 'Клиент оплатил консультацию. Подтвердите или отклоните.', { consultationId: id });
  await createNotification(clientId, 'payment_paid', 'Оплата прошла', 'Юрист получил заявку. Подтверждение придёт сюда же.', { consultationId: id });
}

// When a lawyer accepts → notify the client
async function notifyBookingAccepted(clientId, lawyerName, consultation) {
  return createNotification(
    clientId,
    TYPES.BOOKING_ACCEPTED,
    'Консультация подтверждена',
    `Юрист ${lawyerName} подтвердил вашу консультацию на ${consultation.preferredDate} в ${consultation.preferredTime}`,
    { consultationId: consultation.id, lawyerName }
  );
}

// When a lawyer rejects → notify the client
async function notifyBookingRejected(clientId, lawyerName, consultation) {
  return createNotification(
    clientId,
    TYPES.BOOKING_REJECTED,
    'Консультация отклонена',
    `Юрист ${lawyerName} отклонил заявку на консультацию. ${consultation.notes || ''}`.trim(),
    { consultationId: consultation.id, lawyerName }
  );
}

// When consultation starts → notify both
async function notifyConsultationStarted(userId, partnerName, consultation) {
  return createNotification(
    userId,
    TYPES.CONSULTATION_STARTED,
    'Консультация началась',
    `${consultation.type === 'video' ? 'Видеозвонок' : 'Чат'} с ${partnerName} начался`,
    { consultationId: consultation.id }
  );
}

// When consultation completes → notify both
async function notifyConsultationCompleted(userId, partnerName, consultation) {
  return createNotification(
    userId,
    TYPES.CONSULTATION_COMPLETED,
    'Консультация завершена',
    `Консультация с ${partnerName} завершена`,
    { consultationId: consultation.id }
  );
}

// When consultation cancelled → notify the other party
async function notifyConsultationCancelled(userId, cancellerName, consultation) {
  return createNotification(
    userId,
    TYPES.CONSULTATION_CANCELLED,
    'Консультация отменена',
    `${cancellerName} отменил консультацию. ${consultation.notes || ''}`.trim(),
    { consultationId: consultation.id }
  );
}

// When a consultation is rescheduled → notify the other party
async function notifyConsultationRescheduled(userId, byName, consultation) {
  return createNotification(
    userId,
    TYPES.CONSULTATION_RESCHEDULED,
    'Консультация перенесена',
    `${byName} перенёс консультацию на ${consultation.preferredDate} в ${consultation.preferredTime}`,
    { consultationId: consultation.id }
  );
}

// Reminder ~1 hour before a consultation → notify the participant
async function notifyConsultationReminder(userId, partnerName, consultation) {
  return createNotification(
    userId,
    TYPES.CONSULTATION_REMINDER,
    'Скоро консультация',
    `${consultation.type === 'video' ? 'Видео' : 'Чат'}-консультация с ${partnerName} начнётся примерно через час — в ${consultation.preferredTime}`,
    { consultationId: consultation.id }
  );
}

// When a client leaves a review → notify the lawyer
async function notifyNewReview(lawyerId, clientName, rating) {
  const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
  return createNotification(
    lawyerId,
    TYPES.NEW_REVIEW,
    'Новый отзыв',
    `${clientName} оставил отзыв ${stars}`,
    { clientName, rating }
  );
}

// When document is analyzed → notify the user
async function notifyDocumentAnalyzed(userId, documentName, score) {
  const status = score >= 80 ? 'прошёл проверку' : score >= 50 ? 'требует внимания' : 'имеет проблемы';
  return createNotification(
    userId,
    TYPES.DOCUMENT_ANALYZED,
    'AI анализ завершён',
    `Документ "${documentName}" ${status} (${score}/100)`,
    { documentName, score }
  );
}

module.exports = {
  TYPES,
  createNotification,
  notifyNewBooking,
  notifyPaid,
  notifyBookingAccepted,
  notifyBookingRejected,
  notifyConsultationStarted,
  notifyConsultationCompleted,
  notifyConsultationCancelled,
  notifyConsultationRescheduled,
  notifyConsultationReminder,
  notifyNewReview,
  notifyDocumentAnalyzed,
};
