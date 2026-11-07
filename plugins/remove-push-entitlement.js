// Убирает entitlement «aps-environment» (push-уведомления), который
// expo-notifications добавляет автоматически: бесплатная личная команда
// Apple его не поддерживает, а приложению хватает локальных уведомлений.
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = function removePushEntitlement(config) {
  return withEntitlementsPlist(config, (c) => {
    delete c.modResults['aps-environment'];
    return c;
  });
};
