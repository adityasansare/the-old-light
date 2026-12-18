// Offline city list for the location fallback: [name, region, lat, lon, IANA timezone]
export type City = [string, string, number, number, string];

const IN = "Asia/Kolkata";
export const CITIES: City[] = [
  // India
  ["Mumbai", "Maharashtra", 19.076, 72.8777, IN], ["Delhi", "Delhi", 28.6139, 77.209, IN],
  ["Bengaluru", "Karnataka", 12.9716, 77.5946, IN], ["Hyderabad", "Telangana", 17.385, 78.4867, IN],
  ["Chennai", "Tamil Nadu", 13.0827, 80.2707, IN], ["Kolkata", "West Bengal", 22.5726, 88.3639, IN],
  ["Pune", "Maharashtra", 18.5204, 73.8567, IN], ["Ahmedabad", "Gujarat", 23.0225, 72.5714, IN],
  ["Jaipur", "Rajasthan", 26.9124, 75.7873, IN], ["Lucknow", "Uttar Pradesh", 26.8467, 80.9462, IN],
  ["Kanpur", "Uttar Pradesh", 26.4499, 80.3319, IN], ["Nagpur", "Maharashtra", 21.1458, 79.0882, IN],
  ["Indore", "Madhya Pradesh", 22.7196, 75.8577, IN], ["Bhopal", "Madhya Pradesh", 23.2599, 77.4126, IN],
  ["Thane", "Maharashtra", 19.2183, 72.9781, IN], ["Navi Mumbai", "Maharashtra", 19.033, 73.0297, IN],
  ["Patna", "Bihar", 25.5941, 85.1376, IN], ["Vadodara", "Gujarat", 22.3072, 73.1812, IN],
  ["Surat", "Gujarat", 21.1702, 72.8311, IN], ["Rajkot", "Gujarat", 22.3039, 70.8022, IN],
  ["Ludhiana", "Punjab", 30.901, 75.8573, IN], ["Amritsar", "Punjab", 31.634, 74.8723, IN],
  ["Chandigarh", "Chandigarh", 30.7333, 76.7794, IN], ["Agra", "Uttar Pradesh", 27.1767, 78.0081, IN],
  ["Varanasi", "Uttar Pradesh", 25.3176, 82.9739, IN], ["Prayagraj", "Uttar Pradesh", 25.4358, 81.8463, IN],
  ["Nashik", "Maharashtra", 19.9975, 73.7898, IN], ["Aurangabad", "Maharashtra", 19.8762, 75.3433, IN],
  ["Kolhapur", "Maharashtra", 16.705, 74.2433, IN], ["Goa (Panaji)", "Goa", 15.4909, 73.8278, IN],
  ["Mangaluru", "Karnataka", 12.9141, 74.856, IN], ["Mysuru", "Karnataka", 12.2958, 76.6394, IN],
  ["Hubballi", "Karnataka", 15.3647, 75.124, IN], ["Kochi", "Kerala", 9.9312, 76.2673, IN],
  ["Thiruvananthapuram", "Kerala", 8.5241, 76.9366, IN], ["Kozhikode", "Kerala", 11.2588, 75.7804, IN],
  ["Thrissur", "Kerala", 10.5276, 76.2144, IN], ["Coimbatore", "Tamil Nadu", 11.0168, 76.9558, IN],
  ["Madurai", "Tamil Nadu", 9.9252, 78.1198, IN], ["Tiruchirappalli", "Tamil Nadu", 10.7905, 78.7047, IN],
  ["Puducherry", "Puducherry", 11.9416, 79.8083, IN], ["Visakhapatnam", "Andhra Pradesh", 17.6868, 83.2185, IN],
  ["Vijayawada", "Andhra Pradesh", 16.5062, 80.648, IN], ["Tirupati", "Andhra Pradesh", 13.6288, 79.4192, IN],
  ["Warangal", "Telangana", 17.9689, 79.5941, IN], ["Bhubaneswar", "Odisha", 20.2961, 85.8245, IN],
  ["Cuttack", "Odisha", 20.4625, 85.883, IN], ["Ranchi", "Jharkhand", 23.3441, 85.3096, IN],
  ["Jamshedpur", "Jharkhand", 22.8046, 86.2029, IN], ["Raipur", "Chhattisgarh", 21.2514, 81.6296, IN],
  ["Guwahati", "Assam", 26.1445, 91.7362, IN], ["Shillong", "Meghalaya", 25.5788, 91.8933, IN],
  ["Imphal", "Manipur", 24.817, 93.9368, IN], ["Agartala", "Tripura", 23.8315, 91.2868, IN],
  ["Gangtok", "Sikkim", 27.3389, 88.6065, IN], ["Darjeeling", "West Bengal", 27.041, 88.2663, IN],
  ["Siliguri", "West Bengal", 26.7271, 88.3953, IN], ["Dehradun", "Uttarakhand", 30.3165, 78.0322, IN],
  ["Shimla", "Himachal Pradesh", 31.1048, 77.1734, IN], ["Srinagar", "Jammu and Kashmir", 34.0837, 74.7973, IN],
  ["Jammu", "Jammu and Kashmir", 32.7266, 74.857, IN], ["Leh", "Ladakh", 34.1526, 77.5771, IN],
  ["Hanle", "Ladakh (dark-sky reserve)", 32.7794, 78.9642, IN], ["Jodhpur", "Rajasthan", 26.2389, 73.0243, IN],
  ["Udaipur", "Rajasthan", 24.5854, 73.7125, IN], ["Jaisalmer", "Rajasthan", 26.9157, 70.9083, IN],
  ["Gwalior", "Madhya Pradesh", 26.2183, 78.1828, IN], ["Jabalpur", "Madhya Pradesh", 23.1815, 79.9864, IN],
  ["Meerut", "Uttar Pradesh", 28.9845, 77.7064, IN], ["Noida", "Uttar Pradesh", 28.5355, 77.391, IN],
  ["Gurugram", "Haryana", 28.4595, 77.0266, IN], ["Faridabad", "Haryana", 28.4089, 77.3178, IN],
  ["Port Blair", "Andaman and Nicobar", 11.6234, 92.7265, IN], ["Kanyakumari", "Tamil Nadu", 8.0883, 77.5385, IN],
  // South Asia & world
  ["Kathmandu", "Nepal", 27.7172, 85.324, "Asia/Kathmandu"], ["Dhaka", "Bangladesh", 23.8103, 90.4125, "Asia/Dhaka"],
  ["Colombo", "Sri Lanka", 6.9271, 79.8612, "Asia/Colombo"], ["Karachi", "Pakistan", 24.8607, 67.0011, "Asia/Karachi"],
  ["Lahore", "Pakistan", 31.5204, 74.3587, "Asia/Karachi"], ["Thimphu", "Bhutan", 27.4728, 89.639, "Asia/Thimphu"],
  ["Malé", "Maldives", 4.1755, 73.5093, "Indian/Maldives"], ["Dubai", "UAE", 25.2048, 55.2708, "Asia/Dubai"],
  ["Abu Dhabi", "UAE", 24.4539, 54.3773, "Asia/Dubai"], ["Doha", "Qatar", 25.2854, 51.531, "Asia/Qatar"],
  ["Muscat", "Oman", 23.588, 58.3829, "Asia/Muscat"], ["Riyadh", "Saudi Arabia", 24.7136, 46.6753, "Asia/Riyadh"],
  ["Kuwait City", "Kuwait", 29.3759, 47.9774, "Asia/Kuwait"], ["Singapore", "Singapore", 1.3521, 103.8198, "Asia/Singapore"],
  ["Kuala Lumpur", "Malaysia", 3.139, 101.6869, "Asia/Kuala_Lumpur"], ["Bangkok", "Thailand", 13.7563, 100.5018, "Asia/Bangkok"],
  ["Jakarta", "Indonesia", -6.2088, 106.8456, "Asia/Jakarta"], ["Manila", "Philippines", 14.5995, 120.9842, "Asia/Manila"],
  ["Hong Kong", "China", 22.3193, 114.1694, "Asia/Hong_Kong"], ["Shanghai", "China", 31.2304, 121.4737, "Asia/Shanghai"],
  ["Beijing", "China", 39.9042, 116.4074, "Asia/Shanghai"], ["Tokyo", "Japan", 35.6762, 139.6503, "Asia/Tokyo"],
  ["Seoul", "South Korea", 37.5665, 126.978, "Asia/Seoul"], ["Sydney", "Australia", -33.8688, 151.2093, "Australia/Sydney"],
  ["Melbourne", "Australia", -37.8136, 144.9631, "Australia/Melbourne"], ["Perth", "Australia", -31.9505, 115.8605, "Australia/Perth"],
  ["Auckland", "New Zealand", -36.8485, 174.7633, "Pacific/Auckland"], ["Nairobi", "Kenya", -1.2921, 36.8219, "Africa/Nairobi"],
  ["Johannesburg", "South Africa", -26.2041, 28.0473, "Africa/Johannesburg"], ["Cape Town", "South Africa", -33.9249, 18.4241, "Africa/Johannesburg"],
  ["Lagos", "Nigeria", 6.5244, 3.3792, "Africa/Lagos"], ["Cairo", "Egypt", 30.0444, 31.2357, "Africa/Cairo"],
  ["Istanbul", "Türkiye", 41.0082, 28.9784, "Europe/Istanbul"], ["Moscow", "Russia", 55.7558, 37.6173, "Europe/Moscow"],
  ["London", "United Kingdom", 51.5074, -0.1278, "Europe/London"], ["Edinburgh", "United Kingdom", 55.9533, -3.1883, "Europe/London"],
  ["Dublin", "Ireland", 53.3498, -6.2603, "Europe/Dublin"], ["Paris", "France", 48.8566, 2.3522, "Europe/Paris"],
  ["Berlin", "Germany", 52.52, 13.405, "Europe/Berlin"], ["Frankfurt", "Germany", 50.1109, 8.6821, "Europe/Berlin"],
  ["Amsterdam", "Netherlands", 52.3676, 4.9041, "Europe/Amsterdam"], ["Zurich", "Switzerland", 47.3769, 8.5417, "Europe/Zurich"],
  ["Madrid", "Spain", 40.4168, -3.7038, "Europe/Madrid"], ["Rome", "Italy", 41.9028, 12.4964, "Europe/Rome"],
  ["Stockholm", "Sweden", 59.3293, 18.0686, "Europe/Stockholm"], ["Reykjavík", "Iceland", 64.1466, -21.9426, "Atlantic/Reykjavik"],
  ["Toronto", "Canada", 43.6532, -79.3832, "America/Toronto"], ["Vancouver", "Canada", 49.2827, -123.1207, "America/Vancouver"],
  ["New York", "USA", 40.7128, -74.006, "America/New_York"], ["Boston", "USA", 42.3601, -71.0589, "America/New_York"],
  ["Washington, DC", "USA", 38.9072, -77.0369, "America/New_York"], ["Chicago", "USA", 41.8781, -87.6298, "America/Chicago"],
  ["Houston", "USA", 29.7604, -95.3698, "America/Chicago"], ["Dallas", "USA", 32.7767, -96.797, "America/Chicago"],
  ["Denver", "USA", 39.7392, -104.9903, "America/Denver"], ["Phoenix", "USA", 33.4484, -112.074, "America/Phoenix"],
  ["Los Angeles", "USA", 34.0522, -118.2437, "America/Los_Angeles"], ["San Francisco", "USA", 37.7749, -122.4194, "America/Los_Angeles"],
  ["Seattle", "USA", 47.6062, -122.3321, "America/Los_Angeles"], ["Honolulu", "USA", 21.3069, -157.8583, "Pacific/Honolulu"],
  ["Mexico City", "Mexico", 19.4326, -99.1332, "America/Mexico_City"], ["São Paulo", "Brazil", -23.5505, -46.6333, "America/Sao_Paulo"],
  ["Buenos Aires", "Argentina", -34.6037, -58.3816, "America/Argentina/Buenos_Aires"], ["Santiago", "Chile", -33.4489, -70.6693, "America/Santiago"],
  ["Lima", "Peru", -12.0464, -77.0428, "America/Lima"], ["Bogotá", "Colombia", 4.711, -74.0721, "America/Bogota"],
];

export function searchCities(q: string, limit = 8): City[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const starts = CITIES.filter((c) => c[0].toLowerCase().startsWith(s));
  const contains = CITIES.filter((c) => !starts.includes(c) && (c[0].toLowerCase().includes(s) || c[1].toLowerCase().includes(s)));
  return [...starts, ...contains].slice(0, limit);
}

/** A sensible default before the user chooses: match the browser's timezone. */
export function defaultCity(): City {
  let tz = "";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* ignore */ }
  if (tz === "Asia/Calcutta") tz = IN;
  return CITIES.find((c) => c[4] === tz && c[1] !== "Ladakh (dark-sky reserve)") ?? CITIES[0];
}
