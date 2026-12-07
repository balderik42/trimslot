/* Demo data for TrimSlot. Swap with a real backend (Firebase / Supabase / your API) for production. */
const DEFAULT_CITY = 'Kondotty';
const CITIES = {
  // launch area first (Malappuram district, Kerala)
  Kondotty: { lat: 11.1474, lng: 75.9617 },
  Malappuram: { lat: 11.0510, lng: 76.0711 },
  Manjeri: { lat: 11.1203, lng: 76.1199 },
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.0760, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.2090 },
  Hyderabad: { lat: 17.3850, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Kochi: { lat: 9.9312, lng: 76.2673 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Kolkata: { lat: 22.5726, lng: 88.3639 },
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
  Kozhikode: { lat: 11.2588, lng: 75.7804 },
  Thiruvananthapuram: { lat: 8.5241, lng: 76.9366 },
};

// [name, category, minutes, base price ₹]
const SVC_MEN = [
  ['Haircut', 'Hair', 30, 300],
  ['Beard Trim & Styling', 'Beard', 20, 150],
  ['Haircut + Beard Combo', 'Combo', 45, 400],
  ['Clean Shave', 'Beard', 20, 120],
  ['Kids Haircut', 'Hair', 20, 200],
  ['Head Massage (Oil)', 'Spa', 20, 250],
  ['Global Hair Colour', 'Colour', 60, 900],
  ['De-Tan Face Pack', 'Skin', 30, 500],
];
const SVC_WOMEN = [
  ['Haircut & Styling', 'Hair', 45, 600],
  ['Blow Dry', 'Hair', 30, 450],
  ['Hair Spa', 'Spa', 60, 1200],
  ['Eyebrow Threading', 'Brows', 15, 60],
  ['Upper Lip Threading', 'Brows', 10, 40],
  ['Classic Manicure', 'Nails', 40, 500],
  ['Fruit Facial', 'Skin', 50, 900],
  ['Keratin Treatment', 'Treatment', 120, 3500],
];

const SEED_SALONS = [
  { name: "The Gentlemen's Den", owner: 'Rakesh Gowda', type: 'men', city: 'Bengaluru', area: 'Indiranagar', address: '12, 100 Feet Rd, HAL 2nd Stage, Indiranagar', lat: 12.9784, lng: 77.6408, open: '09:00', close: '21:00', closed: [], hue: 258, price: 12,
    about: 'Classic barbering with a modern twist. Hot towel shaves, sharp fades and premium grooming.',
    barbers: [['Ravi Kumar', 'Fades & Skin fades', 8], ['Imran Shaikh', 'Beard sculpting', 6], ['Arjun Mehta', 'Classic cuts', 4]] },
  { name: 'Glow & Grace Unisex Salon', owner: 'Divya Rao', type: 'unisex', city: 'Bengaluru', area: 'Koramangala', address: '80 Feet Rd, 4th Block, Koramangala', lat: 12.9352, lng: 77.6245, open: '10:00', close: '20:30', closed: [2], hue: 330, price: 13,
    about: 'Hair, skin and nail care for everyone. Certified stylists and hygienic, single-use kits.',
    barbers: [['Priya Sharma', 'Hair styling & colour', 9], ['Faisal Khan', "Men's grooming", 5], ['Kavya Menon', 'Skin & facials', 7]] },
  { name: 'Classic Cuts', owner: 'Manjunath S', type: 'men', city: 'Bengaluru', area: 'Jayanagar', address: '11th Main, 4th Block, Jayanagar', lat: 12.9250, lng: 77.5938, open: '08:00', close: '20:00', closed: [1], hue: 200, price: 8,
    about: 'Trusted neighbourhood barber since 1998. Quick, clean and affordable.',
    barbers: [['Suresh Nair', 'Traditional shaves', 15], ['Deepak Yadav', 'Kids & trendy cuts', 3]] },
  { name: 'Urban Fade Studio', owner: 'Karan Malhotra', type: 'men', city: 'Bengaluru', area: 'HSR Layout', address: '27th Main, Sector 2, HSR Layout', lat: 12.9116, lng: 77.6474, open: '10:00', close: '22:00', closed: [], hue: 160, price: 14,
    about: 'Street-style fades, hair tattoos and textured crops. Book your vibe.',
    barbers: [['Sameer Ali', 'Hair tattoos & designs', 6], ['Vikram Singh', 'Textured crops', 5], ['Rahul Verma', 'Beard & colour', 4]] },
  { name: 'Mane Street Salon', owner: 'Sneha Reddy', type: 'women', city: 'Bengaluru', area: 'Whitefield', address: 'ITPL Main Rd, Whitefield', lat: 12.9698, lng: 77.7500, open: '10:00', close: '20:00', closed: [], hue: 12, price: 15,
    about: 'Luxury hair and beauty studio for women. Bridal packages available.',
    barbers: [['Sneha Reddy', 'Bridal hair', 10], ['Meera Iyer', 'Keratin & spa', 6]] },
  { name: 'Bandra Barber Co.', owner: 'Rohit DSouza', type: 'men', city: 'Mumbai', area: 'Bandra West', address: 'Hill Road, Bandra West', lat: 19.0596, lng: 72.8295, open: '10:00', close: '22:00', closed: [], hue: 220, price: 15,
    about: 'Mumbai’s favourite gentlemen’s barbershop. Craft cuts and cold beer.',
    barbers: [['Joseph Mathew', 'Pompadours', 9], ['Aman Gupta', 'Skin fades', 4]] },
  { name: 'Style Junction', owner: 'Pooja Shah', type: 'unisex', city: 'Mumbai', area: 'Andheri West', address: 'Lokhandwala Complex, Andheri West', lat: 19.1364, lng: 72.8296, open: '09:30', close: '21:00', closed: [], hue: 290, price: 11,
    about: 'Fun, friendly unisex salon with trendy looks at honest prices.',
    barbers: [['Pooja Shah', 'Colour expert', 8], ['Nikhil Jain', "Men's styling", 5]] },
  { name: 'Hauz Khas Hair Lab', owner: 'Tanvi Kapoor', type: 'unisex', city: 'Delhi', area: 'Hauz Khas', address: 'Hauz Khas Village, New Delhi', lat: 28.5494, lng: 77.2001, open: '10:00', close: '21:00', closed: [], hue: 40, price: 14,
    about: 'Experimental cuts, bold colours and expert care in the heart of HKV.',
    barbers: [['Tanvi Kapoor', 'Creative colour', 7], ['Gurpreet Singh', 'Beard & turban-friendly grooming', 9]] },
  { name: 'Kerala Kuts', owner: 'Anwar Sadath', type: 'men', city: 'Kochi', area: 'Edappally', address: 'NH 66, near Lulu Mall, Edappally', lat: 10.0261, lng: 76.3125, open: '08:30', close: '21:00', closed: [], hue: 140, price: 8,
    about: 'Kochi’s go-to men’s salon. Ayurvedic head massage specialists.',
    barbers: [['Anwar Sadath', 'Classic & fade', 12], ['Jithin Thomas', 'Ayurvedic massage', 6], ['Shafeeq K', 'Beard styling', 3]] },
  { name: 'Jubilee Grooming Lounge', owner: 'Sai Charan', type: 'unisex', city: 'Hyderabad', area: 'Jubilee Hills', address: 'Road No. 36, Jubilee Hills', lat: 17.4326, lng: 78.4071, open: '10:00', close: '21:30', closed: [], hue: 270, price: 13,
    about: 'Premium lounge experience with complimentary Irani chai.',
    barbers: [['Sai Charan', 'Premium cuts', 8], ['Ayesha Begum', 'Skin & spa', 6]] },
  { name: 'T Nagar Trims', owner: 'Karthik R', type: 'men', city: 'Chennai', area: 'T Nagar', address: 'Usman Road, T Nagar', lat: 13.0418, lng: 80.2341, open: '07:30', close: '20:30', closed: [], hue: 190, price: 7,
    about: 'Fast, clean, budget-friendly grooming. Early-morning slots available.',
    barbers: [['Karthik R', 'Quick cuts', 10], ['Murugan S', 'Shaves', 14]] },
];

const SEED_NAMES = ['Aditya', 'Neha', 'Rohan', 'Fatima', 'Karthik', 'Pooja', 'Aman', 'Divya', 'Nikhil', 'Shreya', 'Abdul', 'Lakshmi', 'Varun', 'Ishita', 'Manoj', 'Anjali', 'Siddharth', 'Rahul'];
const SEED_COMMENTS = [
  'Super neat fade, exactly what I asked for!',
  'Very hygienic and professional.',
  'Best beard trim in the area 🔥',
  'Polite and patient, took time to understand what I wanted.',
  'On time, no waiting at all. Booking slot really works.',
  'Good cut but felt a bit rushed.',
  'Value for money. Will come again.',
  'Great head massage, totally relaxed.',
  'Loved the styling, got so many compliments!',
  'Friendly staff and a very clean place.',
  '',
  '',
];

// Shared with the Node server (used for seeding demo data)
if (typeof module !== 'undefined') module.exports = { DEFAULT_CITY, CITIES, SVC_MEN, SVC_WOMEN, SEED_SALONS, SEED_NAMES, SEED_COMMENTS };
