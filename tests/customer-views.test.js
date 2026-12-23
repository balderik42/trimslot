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
  const mkA = (id, name, service, gender, salon) => ({ id, name, service, gender, city: 'Kondotty', area: 'Market Road', about: '', priceFrom: 15000, hue: 200, active: true, barberId: null, photoV: 0, salon });
  art.list = [mkA('a1', 'Shabna', 'bride', 'ladies', { id: 's1', name: 'Glow Salon', area: 'Market Road', city: 'Kondotty' }), mkA('a2', 'Faisal', 'groom', 'gents', null), mkA('a3', 'Rinsha', 'mehendi', 'ladies', null)];
  r.bride = viewArtistList('bride'); r.groomList = viewArtistList('groom'); art.gender = 'gents'; r.groomGents = viewArtistList('groom'); art.filter = 'mehendi'; art.gender = 'all'; r.mehendi = viewArtistList('groom'); art.filter = 'all'; r.allArt = viewArtistList('groom');
  art.detail.a1 = { today: t, artist: art.list[0], booked: [addDays(t, 3)] }; art.pick.a1 = addDays(t, 5);
  r.artistPage = viewArtistProfile('a1');
  ui.user = { id: 'u1', name: 'Anu K', email: 'anu@example.com', contactPhone: '9876543210' }; token = 'test';
  art.mine = [{ id: 'w1', artistId: 'a1', artistName: 'Shabna', service: 'bride', date: addDays(t, 9), status: 'requested', code: '123456', note: '' }];
  r.bookingsWed = viewInviteBookings();
  art.me = { today: t, artists: [art.list[0]], bookings: [{ id: 'w1', artistId: 'a1', artistName: 'Shabna', date: addDays(t, 9), status: 'requested', customerName: 'Anu K', customerPhone: '9876543210', note: 'Wedding at 11' }] };
  r.reqCard = artistRequestsCard();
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
ok(/<img class="kh-chair" src="assets\/home-chair\.webp"/.test(out.guestHome) && fs.existsSync(path + '/assets/home-chair.webp'), 'home shows the chair photo');
ok(/Kondotty, Kerala/.test(out.guestHome) && /Your chair is <span>ready<\/span>/.test(out.guestHome), 'guest home opens with the hero and Kondotty');
ok(["Men's", "Women's", 'Bride', 'Grooming'].every(t => out.guestHome.includes(`<span>${t}</span>`)) && !/Car rent/.test(out.guestHome), "home tiles are Men's, Women's, Bride and Grooming, with no Car rent");
ok(/data-href="#\/k\/wedding\/bride"/.test(out.guestHome) && /data-href="#\/k\/wedding\/groom"/.test(out.guestHome) && /Book at my salon/.test(out.guestHome) && /data-act="openCode"/.test(out.guestHome), 'Bride and Grooming open the artist lists; Book at my salon asks for the code');
ok(!/I own or work at a salon/.test(out.guestHome) && !/eauthBox/.test(out.guestHome), 'home has no sign-in form and no owner switch');
ok(/eauthBox/.test(out.guestBookings) && /Sign in to see your bookings/.test(out.guestBookings), 'guest Bookings asks to sign in');
ok(/I own or work at a salon/.test(out.guestProfile) && /eauthBox/.test(out.guestProfile) && /support@ykyoo\.in/.test(out.guestProfile), 'guest Profile has sign-in, support and the owner switch');
ok(/I own or work at a salon/.test(out.profile), 'signed-in Profile has the owner switch');
ok(!/<span class="badge">/.test(out.guestHome), 'no bookings badge for guests');
ok(/Shabna/.test(out.bride) && !/Faisal/.test(out.bride) && !/Rinsha/.test(out.bride) && /<h1>Bride<\/h1>/.test(out.bride), 'Bride tile lists bride stylists only');
ok(/Faisal/.test(out.groomList) && !/Shabna/.test(out.groomList) && /<h1>Grooming<\/h1>/.test(out.groomList), 'Grooming tile lists groom stylists only');
ok(/Faisal/.test(out.groomGents) && !/chip on" data-act="artistFilter" data-g="all"/.test(out.groomGents), 'Gents filter works');
ok(/Shabna/.test(out.allArt) && /Faisal/.test(out.allArt) && /Rinsha/.test(out.allArt), 'All shows every wedding artist');
ok(/Rinsha/.test(out.mehendi) && !/Faisal/.test(out.mehendi), 'Mehendi chip lists mehendi artists');
ok(/Glow Salon/.test(out.bride) || /Glow Salon/.test(out.groomList), 'a salon artist shows their salon');
ok(/cal-day booked/.test(out.artistPage) && /data-form="artistRequest"/.test(out.artistPage) && /cal-day\s+on/.test(out.artistPage), 'artist page: booked days greyed, picked day, request form');
ok(/>Wedding</.test(out.bookingsWed) && /Shabna/.test(out.bookingsWed) && />Waiting</.test(out.bookingsWed), 'Bookings tab shows wedding requests');
ok(/data-a="accept"/.test(out.reqCard) && /data-a="decline"/.test(out.reqCard) && /Wedding at 11/.test(out.reqCard), 'artist side sees the request with Accept and Decline');
// Book with a stylist from a salon page opened by its code: must stay on the invite booking page, not fall back to home.
const went = vm.runInContext(`
  location.hash = '#/k/salon/s1'; db.barbers.push({ id: 'b1', salonId: 's1', name: 'Niyas', serviceIds: [] });
  A.bookWith({ dataset: { id: 'b1' } }); location.hash;
`, ctx);
ok(went === '#/k/book/s1', 'Book with a stylist opens the booking page for that salon');
ok(!/go\('#\/c\/book\//.test(fs.readFileSync(path + '/js/app.js', 'utf8')), 'no booking button jumps to the open-sign-up address');
process.exit(fail ? 1 : 0);
