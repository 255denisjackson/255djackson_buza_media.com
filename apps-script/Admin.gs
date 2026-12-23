/**
 * Admin.gs — admin login for the Excel database (replaces Supabase Auth for admins).
 *
 * Passwords are NEVER stored or sent in plain text:
 *  - Stored: SHA-256(salt + ":" + password) with a per-admin random salt (admins tab).
 *  - Login from the browser: first ask for a one-time challenge (adminChallenge returns the
 *    salt + a 5-minute nonce). The browser proves knowledge of the password with
 *    proof = SHA-256(nonce + ":" + SHA-256(salt + ":" + password)) — the plain password
 *    never travels. (Direct {password} login also works for curl/Postman over HTTPS.)
 *  - On success a random session token (7 days, admin_sessions tab) is returned; the website
 *    stores it and sends it as `token` on admin actions. bzIsAdminParam_ (Code.gs) accepts it.
 *
 * First admin: Sheet menu "Buza Media -> Create / reset admin…", OR call
 *   ?action=setupAdmin&email=you@…&password=…   (only while the admins tab is empty,
 *   afterwards it needs the ADMIN_TOKEN Script Property).
 */

var BZ_SESSION_DAYS = 7;
var BZ_MAX_FAILED_LOGINS = 5;
var BZ_LOCK_MINUTES = 15;

function bzSha256Hex_(s) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2); }).join('');
}
function bzSafeEqual_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function bzAdminByEmail_(email) {
  var t = bzReadTable_('admins');
  var e = String(email || '').toLowerCase().trim();
  for (var i = 0; i < t.rows.length; i++) if (String(t.rows[i].email || '').toLowerCase() === e) return t.rows[i];
  return null;
}
function bzIsAdminTokenOnly_(p) {
  var t = String((p && p.token) || '');
  return !!t && ((bzAdminToken_() && t === bzAdminToken_()) || (bzProp_('CRON_SECRET') && t === bzProp_('CRON_SECRET')));
}
/** Who is calling? {kind:'token'} | {kind:'session', admin} | null */
function bzActor_(p) {
  if (bzIsAdminTokenOnly_(p)) return { kind: 'token', admin: null };
  var admin = bzValidSessionToken_(p && (p.session_token || p.token));
  return admin ? { kind: 'session', admin: admin } : null;
}
function bzPublicAdmin_(r) {
  if (!r) return null;
  return { user_id: r.user_id, email: r.email, label: r.label || '', role: r.role || 'admin', active: r.active !== false && String(r.active) !== 'FALSE', created_at: r.created_at || '', last_login_at: r.last_login_at || '' };
}

function bzCreateAdminRow_(email, password, label, role) {
  email = String(email || '').toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Give a valid email address.');
  if (!password || String(password).length < 8) throw new Error('Password must be at least 8 characters.');
  if (bzAdminByEmail_(email)) throw new Error('An admin with that email already exists.');
  var salt = bzNewId_().replace(/-/g, '') + bzNewId_().replace(/-/g, '').slice(0, 8);
  var row = {
    user_id: bzNewId_(), email: email, label: label || email.split('@')[0], created_at: bzNowISO_(),
    password_hash: bzSha256Hex_(salt + ':' + password), salt: salt, role: role || 'admin',
    active: true, last_login_at: '', failed_logins: 0, locked_until: ''
  };
  bzAppendRow_('admins', row);
  return bzPublicAdmin_(row);
}
function bzCreateSession_(admin) {
  var token = (bzNewId_() + bzNewId_()).replace(/-/g, '');
  var now = Date.now();
  var row = {
    token: token, admin_user_id: admin.user_id, email: admin.email, created_at: new Date(now).toISOString(),
    expires_at: new Date(now + BZ_SESSION_DAYS * 24 * 3600e3).toISOString(), last_seen_at: new Date(now).toISOString()
  };
  bzAppendRow_('admin_sessions', row);
  return row;
}
function bzValidSessionToken_(token) {
  token = String(token || '');
  if (!token || token.length < 32) return null;
  var f = bzFindRow_('admin_sessions', 'token', token);
  if (!f.row) return null;
  if (String(f.row.expires_at || '') <= bzNowISO_()) { bzDeleteRow_('admin_sessions', 'token', token); return null; }
  var admin = bzAdminByEmail_(f.row.email);
  if (!admin || admin.active === false || String(admin.active) === 'FALSE') return null;
  try { bzUpdateRow_('admin_sessions', 'token', token, { last_seen_at: bzNowISO_() }); } catch (e) { /* ignore */ }
  return admin;
}
function bzRevokeSession_(token) { return bzDeleteRow_('admin_sessions', 'token', String(token || '')); }

function bzAdminChallenge_(p) {
  var admin = bzAdminByEmail_(p.email);
  if (!admin) return { error: 'Invalid email or password.' };
  var nonce = (bzNewId_() + bzNewId_()).replace(/-/g, '');
  try { CacheService.getScriptCache().put('bzlogin_' + nonce, String(admin.email), 300); } catch (e) { /* cache unavailable: client falls back to plain password */ }
  return { salt: String(admin.salt || ''), nonce: nonce, expires_in: 300 };
}
function bzAdminLogin_(p) {
  var admin = bzAdminByEmail_(p.email);
  if (!admin) return { error: 'Invalid email or password.' };
  if (admin.active === false || String(admin.active) === 'FALSE') return { error: 'This admin account is turned off. Ask a superadmin.' };
  if (admin.locked_until && String(admin.locked_until) > bzNowISO_()) return { error: 'Too many wrong tries. Locked until ' + admin.locked_until + '. Try again later.' };

  var ok = false;
  if (p.proof && p.nonce) {
    var expected = bzSha256Hex_(String(p.nonce) + ':' + String(admin.password_hash || ''));
    var cached = '';
    try { cached = CacheService.getScriptCache().get('bzlogin_' + String(p.nonce)) || ''; CacheService.getScriptCache().remove('bzlogin_' + String(p.nonce)); } catch (e) { /* ignore */ }
    ok = !!cached && bzSafeEqual_(p.proof, expected);
  } else if (p.password) {
    ok = bzSafeEqual_(bzSha256Hex_(String(admin.salt || '') + ':' + String(p.password)), String(admin.password_hash || ''));
  }
  if (!ok) {
    var fails = (parseInt(admin.failed_logins, 10) || 0) + 1;
    var patch = { failed_logins: fails };
    if (fails >= BZ_MAX_FAILED_LOGINS) patch.locked_until = new Date(Date.now() + BZ_LOCK_MINUTES * 60000).toISOString();
    bzUpdateRow_('admins', 'user_id', admin.user_id, patch);
    bzLog_('warn', 'adminLogin', 'failed login for ' + admin.email + ' (' + fails + ')');
    return { error: 'Invalid email or password.' };
  }
  bzUpdateRow_('admins', 'user_id', admin.user_id, { failed_logins: 0, locked_until: '', last_login_at: bzNowISO_() });
  var session = bzCreateSession_(admin);
  bzLog_('info', 'adminLogin', admin.email + ' signed in');
  return { ok: true, session_token: session.token, expires_at: session.expires_at, admin: bzPublicAdmin_(admin) };
}
function bzSetupAdmin_(p) {
  var count = bzReadTable_('admins').rows.length;
  if (count > 0 && !bzIsAdminTokenOnly_(p)) return { error: 'Admins already exist. Send the ADMIN_TOKEN to add another (action=createAdmin).' };
  var admin = bzCreateAdminRow_(p.email, p.password, p.label, count === 0 ? 'superadmin' : 'admin');
  var session = bzCreateSession_(bzAdminByEmail_(admin.email));
  return { ok: true, created: admin, session_token: session.token, expires_at: session.expires_at };
}
function bzCreateAdmin_(p) {
  var actor = bzActor_(p);
  if (!actor || (actor.kind === 'session' && actor.admin.role !== 'superadmin')) return { error: 'Only a superadmin (or the ADMIN_TOKEN) can create admins.' };
  var admin = bzCreateAdminRow_(p.email, p.password, p.label, p.role || 'admin');
  bzLog_('info', 'createAdmin', admin.email);
  return { ok: true, admin: admin };
}
function bzUpdateAdmin_(p) {
  var actor = bzActor_(p);
  var isSelf = actor && actor.kind === 'session' && String(actor.admin.user_id) === String(p.user_id || p.email && bzAdminByEmail_(p.email) && bzAdminByEmail_(p.email).user_id);
  if (!actor || (actor.kind === 'session' && actor.admin.role !== 'superadmin' && !isSelf)) return { error: 'Not allowed to change this admin.' };
  var target = p.user_id ? bzFindRow_('admins', 'user_id', p.user_id).row : bzAdminByEmail_(p.email);
  if (!target) return { error: 'Admin not found.' };
  var patch = {};
  if (p.label != null) patch.label = p.label;
  if (actor.kind === 'token' || (actor.admin && actor.admin.role === 'superadmin')) {
    if (p.role) patch.role = p.role;
    if (p.active != null) patch.active = (p.active === true || p.active === 'TRUE' || p.active === '1');
  }
  if (p.password) {
    if (String(p.password).length < 8) return { error: 'Password must be at least 8 characters.' };
    patch.salt = target.salt || bzNewId_().replace(/-/g, '');
    patch.password_hash = bzSha256Hex_(patch.salt + ':' + String(p.password));
    patch.failed_logins = 0; patch.locked_until = '';
  }
  var updated = bzUpdateRow_('admins', 'user_id', target.user_id, patch);
  return { ok: true, admin: bzPublicAdmin_(updated) };
}
function bzDeleteAdmin_(p) {
  var actor = bzActor_(p);
  if (!actor || (actor.kind === 'session' && actor.admin.role !== 'superadmin')) return { error: 'Only a superadmin (or the ADMIN_TOKEN) can remove admins.' };
  var target = p.user_id ? bzFindRow_('admins', 'user_id', p.user_id).row : bzAdminByEmail_(p.email);
  if (!target) return { error: 'Admin not found.' };
  if (bzReadTable_('admins').rows.filter(function (r) { return r.role === 'superadmin' && r.active !== false; }).length <= 1 && target.role === 'superadmin') return { error: 'You cannot remove the last superadmin.' };
  var sessions = bzReadTable_('admin_sessions').rows.filter(function (s) { return String(s.admin_user_id) === String(target.user_id); });
  var self = this;
  sessions.forEach(function (s) { bzDeleteRow_('admin_sessions', 'token', s.token); });
  return { ok: true, deleted: bzDeleteRow_('admins', 'user_id', target.user_id) };
}
function bzListAdmins_() {
  return { admins: bzReadTable_('admins').rows.map(bzPublicAdmin_) };
}

/** Sheet menu: create/reset an admin by prompt (runs as you, in the editor — safest way). */
function bzMenuCreateAdmin_() {
  var ui = SpreadsheetApp.getUi();
  var emailRes = ui.prompt('Buza Media admin', 'Admin email:', ui.ButtonSet.OK_CANCEL);
  if (emailRes.getSelectedButton() !== ui.Button.OK) return;
  var passRes = ui.prompt('Buza Media admin', 'Password (at least 8 characters):', ui.ButtonSet.OK_CANCEL);
  if (passRes.getSelectedButton() !== ui.Button.OK) return;
  var email = emailRes.getResponseText().toLowerCase().trim();
  var password = passRes.getResponseText();
  var existing = bzAdminByEmail_(email);
  var role = bzReadTable_('admins').rows.length === 0 ? 'superadmin' : 'admin';
  if (existing) {
    var salt = existing.salt || bzNewId_().replace(/-/g, '');
    bzUpdateRow_('admins', 'user_id', existing.user_id, { salt: salt, password_hash: bzSha256Hex_(salt + ':' + password), failed_logins: 0, locked_until: '', active: true });
    ui.alert('Password reset for ' + email + '. You can now log in at admin.html with the new password.');
  } else {
    bzCreateAdminRow_(email, password, email.split('@')[0], role);
    ui.alert('Admin created: ' + email + ' (' + role + '). Log in at admin.html.');
  }
}
