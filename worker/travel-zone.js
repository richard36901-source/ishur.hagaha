/* Hostess travel free zone (Richard 07/12/26): Beer Sheva up to Herzliya,
   including Beit Shemesh. Jerusalem area is NOT in the zone.
   Matched by substring on the city the client types (quotes stripped).
   Browser copy: config.js HOSTESS.centerCities (kept equal by test/travel-zone.test.mjs). */
export const CENTER_CITIES = ['באר שבע','עומר','להבים','מיתר','אופקים','נתיבות','שדרות','רהט','באר טוביה','אשקלון','אשדוד','יבנה','גדרה','מזכרת בתיה','קריית עקרון','רחובות','נס ציונה','ראשון לציון','ראשלצ','חולון','בת ים','תל אביב','תא','יפו','רמת גן','גבעתיים','בני ברק','פתח תקווה','פת','ראש העין','כפר סבא','רעננה','הוד השרון','הרצליה','רמת השרון','מודיעין','לוד','רמלה','קריית אונו','אור יהודה','יהוד','גבעת שמואל','סביון','גני תקווה','שוהם','באר יעקב','קריית גת','קריית מלאכי','גן יבנה','בית דגן','אזור','כפר שמריהו','בית שמש'];
export function isCenterCity(city) {
  const c = String(city || '').replace(/[‎‏'"״׳]/g, '').trim();
  if (!c) return false;
  return CENTER_CITIES.some(n => c.indexOf(n) > -1 || n.indexOf(c) > -1);
}
