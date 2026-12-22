export type Division =
  | "Dhaka"
  | "Chattogram"
  | "Rajshahi"
  | "Khulna"
  | "Barishal"
  | "Sylhet"
  | "Rangpur"
  | "Mymensingh";

export interface District {
  id: string;
  name: string;
  bnName: string;
  aliases: string[];
  division: Division;
  code: string;
  seedElo: number;
  seedWins: number;
  seedLosses: number;
  seedDraws: number;
  seedActivePlayers: number;
}

export const DIVISIONS: Division[] = [
  "Dhaka",
  "Chattogram",
  "Rajshahi",
  "Khulna",
  "Barishal",
  "Sylhet",
  "Rangpur",
  "Mymensingh",
];

// All 64 official districts (Zillas) of Bangladesh across all 8 divisions.
// Seeded ELOs are tightly clustered (1175-1385) so individual match swings can spark rank overtakes.
export const DISTRICTS: District[] = [
  // Dhaka Division (13)
  { id: "dhaka", name: "Dhaka", bnName: "ঢাকা", aliases: ["dacca"], division: "Dhaka", code: "DHK", seedElo: 1384, seedWins: 1482, seedLosses: 1120, seedDraws: 184, seedActivePlayers: 142 },
  { id: "gazipur", name: "Gazipur", bnName: "গাজীপুর", aliases: [], division: "Dhaka", code: "GZP", seedElo: 1318, seedWins: 612, seedLosses: 540, seedDraws: 81, seedActivePlayers: 46 },
  { id: "narayanganj", name: "Narayanganj", bnName: "নারায়ণগঞ্জ", aliases: ["narayangonj"], division: "Dhaka", code: "NRJ", seedElo: 1312, seedWins: 589, seedLosses: 525, seedDraws: 76, seedActivePlayers: 41 },
  { id: "tangail", name: "Tangail", bnName: "টাঙ্গাইল", aliases: [], division: "Dhaka", code: "TGL", seedElo: 1278, seedWins: 418, seedLosses: 398, seedDraws: 54, seedActivePlayers: 28 },
  { id: "narsingdi", name: "Narsingdi", bnName: "নরসিংদী", aliases: ["narshingdi"], division: "Dhaka", code: "NSD", seedElo: 1264, seedWins: 342, seedLosses: 334, seedDraws: 44, seedActivePlayers: 22 },
  { id: "munshiganj", name: "Munshiganj", bnName: "মুন্সীগঞ্জ", aliases: ["bikrampur"], division: "Dhaka", code: "MNS", seedElo: 1256, seedWins: 298, seedLosses: 292, seedDraws: 38, seedActivePlayers: 19 },
  { id: "faridpur", name: "Faridpur", bnName: "ফরিদপুর", aliases: [], division: "Dhaka", code: "FRD", seedElo: 1268, seedWins: 356, seedLosses: 340, seedDraws: 47, seedActivePlayers: 23 },
  { id: "kishoreganj", name: "Kishoreganj", bnName: "কিশোরগঞ্জ", aliases: ["kishorganj"], division: "Dhaka", code: "KSR", seedElo: 1251, seedWins: 304, seedLosses: 301, seedDraws: 40, seedActivePlayers: 20 },
  { id: "manikganj", name: "Manikganj", bnName: "মানিকগঞ্জ", aliases: [], division: "Dhaka", code: "MNK", seedElo: 1236, seedWins: 234, seedLosses: 242, seedDraws: 29, seedActivePlayers: 14 },
  { id: "madaripur", name: "Madaripur", bnName: "মাদারীপুর", aliases: [], division: "Dhaka", code: "MDR", seedElo: 1228, seedWins: 215, seedLosses: 228, seedDraws: 26, seedActivePlayers: 13 },
  { id: "gopalganj", name: "Gopalganj", bnName: "গোপালগঞ্জ", aliases: ["gopalgonj"], division: "Dhaka", code: "GPL", seedElo: 1244, seedWins: 271, seedLosses: 268, seedDraws: 33, seedActivePlayers: 17 },
  { id: "shariatpur", name: "Shariatpur", bnName: "শরীয়তপুর", aliases: ["shoriotpur"], division: "Dhaka", code: "SRP", seedElo: 1219, seedWins: 186, seedLosses: 204, seedDraws: 22, seedActivePlayers: 11 },
  { id: "rajbari", name: "Rajbari", bnName: "রাজবাড়ী", aliases: [], division: "Dhaka", code: "RJB", seedElo: 1222, seedWins: 194, seedLosses: 208, seedDraws: 24, seedActivePlayers: 12 },

  // Chattogram Division (11)
  { id: "chattogram", name: "Chattogram", bnName: "চট্টগ্রাম", aliases: ["chittagong", "ctg"], division: "Chattogram", code: "CTG", seedElo: 1372, seedWins: 1260, seedLosses: 974, seedDraws: 158, seedActivePlayers: 118 },
  { id: "cumilla", name: "Cumilla", bnName: "কুমিল্লা", aliases: ["comilla"], division: "Chattogram", code: "CML", seedElo: 1354, seedWins: 912, seedLosses: 742, seedDraws: 112, seedActivePlayers: 76 },
  { id: "noakhali", name: "Noakhali", bnName: "নোয়াখালী", aliases: ["noakali"], division: "Chattogram", code: "NKL", seedElo: 1347, seedWins: 834, seedLosses: 690, seedDraws: 98, seedActivePlayers: 71 },
  { id: "feni", name: "Feni", bnName: "ফেনী", aliases: [], division: "Chattogram", code: "FEN", seedElo: 1296, seedWins: 492, seedLosses: 452, seedDraws: 61, seedActivePlayers: 34 },
  { id: "brahmanbaria", name: "Brahmanbaria", bnName: "ব্রাহ্মণবাড়িয়া", aliases: ["brahamanbaria", "bbaria"], division: "Chattogram", code: "BBR", seedElo: 1304, seedWins: 531, seedLosses: 486, seedDraws: 65, seedActivePlayers: 39 },
  { id: "chandpur", name: "Chandpur", bnName: "চাঁদপুর", aliases: [], division: "Chattogram", code: "CNP", seedElo: 1286, seedWins: 446, seedLosses: 420, seedDraws: 56, seedActivePlayers: 31 },
  { id: "coxs-bazar", name: "Cox's Bazar", bnName: "কক্সবাজার", aliases: ["coxsbazar", "cox bazar", "coxs bazar"], division: "Chattogram", code: "CXB", seedElo: 1291, seedWins: 472, seedLosses: 438, seedDraws: 59, seedActivePlayers: 33 },
  { id: "lakshmipur", name: "Lakshmipur", bnName: "লক্ষ্মীপুর", aliases: ["laxmipur"], division: "Chattogram", code: "LXP", seedElo: 1249, seedWins: 288, seedLosses: 286, seedDraws: 36, seedActivePlayers: 19 },
  { id: "rangamati", name: "Rangamati", bnName: "রাঙ্গামাটি", aliases: [], division: "Chattogram", code: "RGM", seedElo: 1212, seedWins: 171, seedLosses: 192, seedDraws: 21, seedActivePlayers: 10 },
  { id: "khagrachhari", name: "Khagrachhari", bnName: "খাগড়াছড়ি", aliases: ["khagrachari"], division: "Chattogram", code: "KGC", seedElo: 1196, seedWins: 148, seedLosses: 174, seedDraws: 18, seedActivePlayers: 9 },
  { id: "bandarban", name: "Bandarban", bnName: "বান্দরবান", aliases: [], division: "Chattogram", code: "BDB", seedElo: 1188, seedWins: 132, seedLosses: 162, seedDraws: 16, seedActivePlayers: 8 },

  // Rajshahi Division (8)
  { id: "rajshahi", name: "Rajshahi", bnName: "রাজশাহী", aliases: [], division: "Rajshahi", code: "RJH", seedElo: 1341, seedWins: 785, seedLosses: 662, seedDraws: 94, seedActivePlayers: 64 },
  { id: "bogura", name: "Bogura", bnName: "বগুড়া", aliases: ["bogra"], division: "Rajshahi", code: "BGR", seedElo: 1308, seedWins: 562, seedLosses: 508, seedDraws: 69, seedActivePlayers: 40 },
  { id: "pabna", name: "Pabna", bnName: "পাবনা", aliases: [], division: "Rajshahi", code: "PBN", seedElo: 1272, seedWins: 382, seedLosses: 366, seedDraws: 49, seedActivePlayers: 25 },
  { id: "sirajganj", name: "Sirajganj", bnName: "সিরাজগঞ্জ", aliases: ["sirajgonj"], division: "Rajshahi", code: "SRJ", seedElo: 1258, seedWins: 318, seedLosses: 310, seedDraws: 42, seedActivePlayers: 21 },
  { id: "naogaon", name: "Naogaon", bnName: "নওগাঁ", aliases: [], division: "Rajshahi", code: "NGN", seedElo: 1239, seedWins: 252, seedLosses: 258, seedDraws: 32, seedActivePlayers: 16 },
  { id: "natore", name: "Natore", bnName: "নাটোর", aliases: [], division: "Rajshahi", code: "NTR", seedElo: 1232, seedWins: 229, seedLosses: 238, seedDraws: 29, seedActivePlayers: 14 },
  { id: "chapai-nawabganj", name: "Chapai Nawabganj", bnName: "চাঁপাইনবাবগঞ্জ", aliases: ["nawabganj", "chapai"], division: "Rajshahi", code: "CNW", seedElo: 1241, seedWins: 264, seedLosses: 268, seedDraws: 34, seedActivePlayers: 16 },
  { id: "joypurhat", name: "Joypurhat", bnName: "জয়পুরহাট", aliases: ["jaipurhat"], division: "Rajshahi", code: "JPH", seedElo: 1208, seedWins: 162, seedLosses: 184, seedDraws: 20, seedActivePlayers: 10 },

  // Khulna Division (10)
  { id: "khulna", name: "Khulna", bnName: "খুলনা", aliases: [], division: "Khulna", code: "KHL", seedElo: 1332, seedWins: 718, seedLosses: 618, seedDraws: 88, seedActivePlayers: 58 },
  { id: "jashore", name: "Jashore", bnName: "যশোর", aliases: ["jessore"], division: "Khulna", code: "JSR", seedElo: 1299, seedWins: 506, seedLosses: 465, seedDraws: 62, seedActivePlayers: 36 },
  { id: "kushtia", name: "Kushtia", bnName: "কুষ্টিয়া", aliases: [], division: "Khulna", code: "KST", seedElo: 1283, seedWins: 432, seedLosses: 408, seedDraws: 54, seedActivePlayers: 29 },
  { id: "satkhira", name: "Satkhira", bnName: "সাতক্ষীরা", aliases: [], division: "Khulna", code: "STK", seedElo: 1254, seedWins: 296, seedLosses: 294, seedDraws: 38, seedActivePlayers: 19 },
  { id: "bagerhat", name: "Bagerhat", bnName: "বাগেরহাট", aliases: [], division: "Khulna", code: "BGH", seedElo: 1234, seedWins: 236, seedLosses: 244, seedDraws: 30, seedActivePlayers: 14 },
  { id: "jhenaidah", name: "Jhenaidah", bnName: "ঝিনাইদহ", aliases: ["jhenidah"], division: "Khulna", code: "JND", seedElo: 1246, seedWins: 279, seedLosses: 278, seedDraws: 35, seedActivePlayers: 18 },
  { id: "chuadanga", name: "Chuadanga", bnName: "চুয়াডাঙ্গা", aliases: [], division: "Khulna", code: "CDG", seedElo: 1217, seedWins: 182, seedLosses: 200, seedDraws: 22, seedActivePlayers: 11 },
  { id: "magura", name: "Magura", bnName: "মাগুরা", aliases: [], division: "Khulna", code: "MGR", seedElo: 1214, seedWins: 176, seedLosses: 195, seedDraws: 21, seedActivePlayers: 11 },
  { id: "narail", name: "Narail", bnName: "নড়াইল", aliases: [], division: "Khulna", code: "NRL", seedElo: 1204, seedWins: 158, seedLosses: 181, seedDraws: 19, seedActivePlayers: 10 },
  { id: "meherpur", name: "Meherpur", bnName: "মেহেরপুর", aliases: [], division: "Khulna", code: "MHP", seedElo: 1192, seedWins: 138, seedLosses: 168, seedDraws: 17, seedActivePlayers: 8 },

  // Barishal Division (6)
  { id: "barishal", name: "Barishal", bnName: "বরিশাল", aliases: ["barisal"], division: "Barishal", code: "BRS", seedElo: 1344, seedWins: 810, seedLosses: 678, seedDraws: 96, seedActivePlayers: 66 },
  { id: "patuakhali", name: "Patuakhali", bnName: "পটুয়াখালী", aliases: [], division: "Barishal", code: "PTK", seedElo: 1261, seedWins: 328, seedLosses: 322, seedDraws: 42, seedActivePlayers: 21 },
  { id: "bhola", name: "Bhola", bnName: "ভোলা", aliases: [], division: "Barishal", code: "BHL", seedElo: 1248, seedWins: 284, seedLosses: 282, seedDraws: 36, seedActivePlayers: 18 },
  { id: "pirojpur", name: "Pirojpur", bnName: "পিরোজপুর", aliases: [], division: "Barishal", code: "PRJ", seedElo: 1226, seedWins: 208, seedLosses: 222, seedDraws: 26, seedActivePlayers: 13 },
  { id: "barguna", name: "Barguna", bnName: "বরগুনা", aliases: [], division: "Barishal", code: "BGN", seedElo: 1202, seedWins: 154, seedLosses: 179, seedDraws: 19, seedActivePlayers: 9 },
  { id: "jhalokati", name: "Jhalokati", bnName: "ঝালকাঠি", aliases: ["jhalakathi"], division: "Barishal", code: "JKT", seedElo: 1199, seedWins: 151, seedLosses: 176, seedDraws: 18, seedActivePlayers: 9 },

  // Sylhet Division (4)
  { id: "sylhet", name: "Sylhet", bnName: "সিলেট", aliases: [], division: "Sylhet", code: "SYL", seedElo: 1361, seedWins: 1024, seedLosses: 818, seedDraws: 128, seedActivePlayers: 88 },
  { id: "moulvibazar", name: "Moulvibazar", bnName: "মৌলভীবাজার", aliases: ["maulvibazar"], division: "Sylhet", code: "MVB", seedElo: 1280, seedWins: 424, seedLosses: 402, seedDraws: 53, seedActivePlayers: 28 },
  { id: "habiganj", name: "Habiganj", bnName: "হবিগঞ্জ", aliases: ["hobiganj"], division: "Sylhet", code: "HBG", seedElo: 1266, seedWins: 348, seedLosses: 336, seedDraws: 45, seedActivePlayers: 23 },
  { id: "sunamganj", name: "Sunamganj", bnName: "সুনামগঞ্জ", aliases: [], division: "Sylhet", code: "SNG", seedElo: 1242, seedWins: 266, seedLosses: 270, seedDraws: 34, seedActivePlayers: 17 },

  // Rangpur Division (8)
  { id: "rangpur", name: "Rangpur", bnName: "রংপুর", aliases: [], division: "Rangpur", code: "RGP", seedElo: 1315, seedWins: 598, seedLosses: 532, seedDraws: 75, seedActivePlayers: 43 },
  { id: "dinajpur", name: "Dinajpur", bnName: "দিনাজপুর", aliases: [], division: "Rangpur", code: "DNJ", seedElo: 1275, seedWins: 398, seedLosses: 382, seedDraws: 50, seedActivePlayers: 26 },
  { id: "gaibandha", name: "Gaibandha", bnName: "গাইবান্ধা", aliases: [], division: "Rangpur", code: "GBD", seedElo: 1224, seedWins: 201, seedLosses: 215, seedDraws: 25, seedActivePlayers: 12 },
  { id: "nilphamari", name: "Nilphamari", bnName: "নীলফামারী", aliases: ["saidpur"], division: "Rangpur", code: "NLP", seedElo: 1230, seedWins: 222, seedLosses: 232, seedDraws: 28, seedActivePlayers: 14 },
  { id: "kurigram", name: "Kurigram", bnName: "কুড়িগ্রাম", aliases: [], division: "Rangpur", code: "KRG", seedElo: 1185, seedWins: 126, seedLosses: 158, seedDraws: 15, seedActivePlayers: 8 },
  { id: "thakurgaon", name: "Thakurgaon", bnName: "ঠাকুরগাঁও", aliases: [], division: "Rangpur", code: "TKG", seedElo: 1206, seedWins: 160, seedLosses: 183, seedDraws: 20, seedActivePlayers: 9 },
  { id: "lalmonirhat", name: "Lalmonirhat", bnName: "লালমনিরহাট", aliases: [], division: "Rangpur", code: "LMH", seedElo: 1190, seedWins: 135, seedLosses: 165, seedDraws: 16, seedActivePlayers: 8 },
  { id: "panchagarh", name: "Panchagarh", bnName: "পঞ্চগড়", aliases: [], division: "Rangpur", code: "PCG", seedElo: 1179, seedWins: 118, seedLosses: 152, seedDraws: 14, seedActivePlayers: 7 },

  // Mymensingh Division (4)
  { id: "mymensingh", name: "Mymensingh", bnName: "ময়মনসিংহ", aliases: [], division: "Mymensingh", code: "MYM", seedElo: 1326, seedWins: 668, seedLosses: 582, seedDraws: 84, seedActivePlayers: 52 },
  { id: "jamalpur", name: "Jamalpur", bnName: "জামালপুর", aliases: [], division: "Mymensingh", code: "JMP", seedElo: 1245, seedWins: 274, seedLosses: 274, seedDraws: 34, seedActivePlayers: 17 },
  { id: "netrokona", name: "Netrokona", bnName: "নেত্রকোনা", aliases: ["netrakona"], division: "Mymensingh", code: "NTK", seedElo: 1221, seedWins: 191, seedLosses: 206, seedDraws: 23, seedActivePlayers: 12 },
  { id: "sherpur", name: "Sherpur", bnName: "শেরপুর", aliases: [], division: "Mymensingh", code: "SHP", seedElo: 1210, seedWins: 166, seedLosses: 188, seedDraws: 20, seedActivePlayers: 10 },
];

export const DISTRICT_MAP: Record<string, District> = Object.fromEntries(
  DISTRICTS.map((d) => [d.id, d])
);

export const POPULAR_DISTRICT_IDS = [
  "dhaka",
  "chattogram",
  "sylhet",
  "cumilla",
  "noakhali",
  "barishal",
  "rajshahi",
  "khulna",
];

export function getDistrictById(id: string): District {
  return DISTRICT_MAP[id] ?? DISTRICT_MAP["dhaka"];
}

export function searchDistricts(query: string, division?: Division | "All"): District[] {
  const q = query.trim().toLowerCase();
  return DISTRICTS.filter((d) => {
    if (division && division !== "All" && d.division !== division) return false;
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      d.bnName.includes(q) ||
      d.code.toLowerCase().includes(q) ||
      d.division.toLowerCase().includes(q) ||
      d.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });
}
