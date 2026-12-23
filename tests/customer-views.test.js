// Renders the customer app's Bookings and Profile screens from js/app.js with a stub DOM and checks what they show. Run: npm test
const fs = require('fs'), vm = require('vm'), path = require('path').join(__dirname, '..');
const el = () => ({ innerHTML: '', style: {}, querySelector: () => null, addEventListener() {}, focus() {} });
const ctx = { console, setTimeout, setInterval: () => 0, clearInterval() {}, Intl, Date, Math, JSON, Promise, URL,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  location: { hash: '#/k', pathname: '/' }, navigator: {}, matchMedia: () => ({ matches: false, addEventListener() {} }), Notification: undefined, atob, btoa, alert() {}, confirm: () => true,
  fetch: () => Promise.reject(new Error('offline')) };
ctx.window = ctx; ctx.self = ctx; ctx.addEventListener = () => {};
ctx.document = { querySelector: () => el(), querySelectorAll: () => [], addEventListener() {}, body: el(), documentElement: el(), createElement: el };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path + '/js/data.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path + '/js/app.js', 'utf8'), ctx);
const out = vm.runInContext(`
  const t = todayKey(), tm = addDays(t, 1), yd = addDays(t, -3);
  const mk = (id, date, start, status, extra = {}) => ({ id, salonId: 's1', salonName: 'Gents Point', barberName: 'Ravi', date, start, duration: 30, status,
    services: [{ name: 'Haircut', price: 150 }], total: 150, customerName: 'Anu K', holdUntil: Date.now() + 20 * 60e3, ...extra });
  ui.user = { id: 'u1', name: 'Anu K', email: 'anu@example.com', contactPhone: '9876543210' }; ui.mode = 'k'; token = 'test';
  db.mine = [mk('a', t, 23 * 60 + 30, 'confirmed'), mk('b', tm, 600, 'requested'), mk('c', yd, 600, 'confirmed'), mk('d', yd, 700, 'cancelled', { cancelledBy: 'customer' })];
  const r = { bookings: viewInviteBookings(), profile: viewInviteProfile(), home: (my.loaded = true, viewMySalons()), empty: (db.mine = [], viewInviteBookings()) };
  ui.user = null; token = null;
  Object.assign(r, { guestHome: viewMySalons(), guestBookings: viewInviteBookings(), guestProfile: viewInviteProfile() });
  r;
`, ctx);
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const order = s => ['>Today<', '>Upcoming<', '>Past<'].map(x => out.bookings.indexOf(x));
const [a, b, c] = order();
ok(a > -1 && b > a && c > b, 'Bookings shows Today, Upcoming, Past in that order');
ok((out.bookings.match(/data-href="#\/k\/req\//g) || []).length === 4, 'Bookings lists all 4 bookings');
ok(/status completed/.test(out.bookings) && /status cancelled/.test(out.bookings), 'past visit shows Completed, cancelled shows Cancelled');
ok(/class="tabbar"/.test(out.bookings) && /tab on" href="#\/k\/bookings"/.test(out.bookings), 'Bookings tab is on in the tab bar');
ok(/<span class="badge">2<\/span>/.test(out.bookings), 'tab badge counts the 2 upcoming bookings');
ok(!/#\/k\/req\//.test(out.profile), 'Profile shows no bookings');
ok(/support@ykyoo\.in/.test(out.profile) && /tel:\+919633799653/.test(out.profile), 'Profile shows Ykyoo support email and phone');
ok(/anu@example\.com/.test(out.profile) && /9876543210/.test(out.profile), 'Profile shows the customer email and mobile');
ok(/data-act="inviteLogout"/.test(out.profile) && /deleteAccount/.test(out.profile), 'Profile keeps sign out and delete account');
ok(/tab on" href="#\/k\/profile"/.test(out.profile), 'Profile tab is on');
ok(/tab on" href="#\/k"/.test(out.home) && /All bookings/.test(out.home), 'Home has the tab bar and an All bookings link');
ok(/No bookings yet/.test(out.empty), 'empty Bookings page has a message');
ok(/Kondotty, Kerala/.test(out.guestHome) && /Your chair is <span>ready<\/span>/.test(out.guestHome), 'guest home opens with the hero and Kondotty');
ok(['Haircut', 'Beard', 'Hair colour', 'Facial', 'Car rent'].every(t => out.guestHome.includes(`<span>${t}</span>`)), 'home shows unisex salon tiles and Car rent');
ok(/data-act="carSoon"/.test(out.guestHome) && /Book at my salon/.test(out.guestHome) && /data-act="openCode"/.test(out.guestHome), 'Car rent says coming soon; Book at my salon asks for the code');
ok(!/I own or work at a salon/.test(out.guestHome) && !/eauthBox/.test(out.guestHome), 'home has no sign-in form and no owner switch');
ok(/eauthBox/.test(out.guestBookings) && /Sign in to see your bookings/.test(out.guestBookings), 'guest Bookings asks to sign in');
ok(/I own or work at a salon/.test(out.guestProfile) && /eauthBox/.test(out.guestProfile) && /support@ykyoo\.in/.test(out.guestProfile), 'guest Profile has sign-in, support and the owner switch');
ok(/I own or work at a salon/.test(out.profile), 'signed-in Profile has the owner switch');
ok(!/<span class="badge">/.test(out.guestHome), 'no bookings badge for guests');
process.exit(fail ? 1 : 0);
