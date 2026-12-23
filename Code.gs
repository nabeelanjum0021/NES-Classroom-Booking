const ADMIN = 'nabeel.anjum', EMAIL = 'nabeel.anjum@pkli.org.pk', FIRST_PASSWORD = '123456';
const props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('NES Classroom Booking')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) { // requests from the Vercel site
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    out = { data: api(q.name, q.args, q.token) };
  } catch (err) {
    out = { error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function hash_(t) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'nes:' + t));
}
function check_(password) {
  const temp = cache.get('temp');
  return hash_(password) === (props.getProperty('password') || hash_(FIRST_PASSWORD)) || hash_(password) === temp;
}
function bookings_() {
  const all = props.getProperties();
  return Object.keys(all).filter(k => k.indexOf('b_') === 0).map(k => JSON.parse(all[k]))
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}
function options_() {
  const d = ['Nursing Education Services', 'Emergency', 'ICU', 'Medical', 'Surgical', 'Pediatrics'];
  return JSON.parse(props.getProperty('options') || JSON.stringify({ reserving: d, training: d }));
}
function public_(b) { // no names or contact details
  const copy = Object.assign({}, b);
  delete copy.personName; delete copy.contactNo; delete copy.email;
  return copy;
}

function api(name, args, token) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return run_(name, args, token); } finally { lock.releaseLock(); }
}

function run_(name, p, token) {
  if (name === 'getBookingOptions') return options_();
  if (name === 'getBusy') return bookings_().map(b => ({ date: b.date, startTime: b.startTime, endTime: b.endTime, status: b.status }));
  if (name === 'getCancellationNotifications') return bookings_().filter(b => b.status === 'Cancelled').slice(-20).reverse().map(public_);
  if (name === 'createBooking') {
    if (!(p.startTime >= '08:30' && p.endTime <= '17:30' && p.startTime < p.endTime)) throw new Error('Choose a time from 8:30 AM to 5:30 PM.');
    if (new Date(p.date + 'T' + p.startTime + ':00+05:00') < new Date()) throw new Error('That time has already passed.');
    if (bookings_().some(b => b.date === p.date && b.status !== 'Cancelled' && p.startTime < b.endTime && p.endTime > b.startTime))
      throw new Error('The classroom is already booked during that time.');
    const id = Utilities.getUuid();
    props.setProperty('b_' + id, JSON.stringify(Object.assign({}, p, { id: id, status: 'Booked' })));
    return { message: 'Reservation submitted successfully.' };
  }
  if (name === 'adminLogin') {
    const fails = Number(cache.get('fails') || 0);
    if (fails >= 5) throw new Error('Too many attempts. Wait 15 minutes.');
    if (p.username !== ADMIN || !check_(p.password)) {
      cache.put('fails', String(fails + 1), 900);
      throw new Error('Wrong username or password.');
    }
    const t = Utilities.getUuid();
    cache.put('t_' + t, '1', 21600);
    return { token: t };
  }
  if (name === 'requestPasswordReset') {
    if (cache.get('temp')) return { message: 'A temporary password was already sent. Check your email.' };
    const temp = Utilities.getUuid().slice(0, 10);
    MailApp.sendEmail(EMAIL, 'NES Classroom Booking: temporary password',
      'Temporary password (valid 30 minutes): ' + temp + '\nLog in, then use Change Password.');
    cache.put('temp', hash_(temp), 1800);
    return { message: 'Temporary password sent to your registered email.' };
  }

  // Admin only
  if (!token || !cache.get('t_' + token)) throw new Error('Please log in again.');
  if (name === 'getAdminBookings') return bookings_();
  if (name === 'changePassword') {
    if (!check_(p.oldPassword)) throw new Error('Current password is wrong.');
    if (String(p.newPassword).length < 8) throw new Error('Use at least 8 characters.');
    props.setProperty('password', hash_(p.newPassword));
    cache.remove('temp');
    return { message: 'Password changed.' };
  }
  if (name === 'cancelBooking') {
    const b = JSON.parse(props.getProperty('b_' + p.bookingId));
    props.setProperty('b_' + b.id, JSON.stringify(Object.assign(b, { status: 'Cancelled', reason: p.reason })));
    return { message: 'Booking cancelled.' };
  }
  if (name === 'deleteBooking') {
    props.deleteProperty('b_' + p.bookingId);
    return { message: 'Entry deleted.' };
  }
  if (name === 'manageBookingOptions') {
    const o = options_();
    o[p.type] = o[p.type].filter(v => v !== p.value);
    if (p.action === 'add') o[p.type].push(p.value);
    props.setProperty('options', JSON.stringify(o));
    return { message: 'Saved.' };
  }
  throw new Error('Unknown request.');
}
