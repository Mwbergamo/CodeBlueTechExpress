/* SAMPLE inventory used only while TE_CONFIG.inventoryUrl is null (public site) and in the
   manager demo. Names, part numbers, prices and quantities are placeholders for design review.
   Shape of one live item: { id, mfg, name, brand, category, description, price, qty, images: [url, ...up to 5] }
   where qty is what can be sold or held right now (on hand minus active holds). */
window.TE_SAMPLE_INVENTORY = [
 {
  "id": "S-1001",
  "mfg": "SAMPLE-1001",
  "name": "HP 15.6\" Laptop, Ryzen 5, 16 GB, 512 GB SSD",
  "brand": "HP",
  "category": "Laptops",
  "description": "Everyday laptop for email, video calls, school and home office.",
  "price": 589.99,
  "qty": 4,
  "images": [
   "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22800%22%20height%3D%22600%22%20viewBox%3D%220%200%20800%20600%22%3E%3Crect%20width%3D%22800%22%20height%3D%22600%22%20fill%3D%22hsl(210%2C45%25%2C88%25)%22%2F%3E%3Crect%20x%3D%22170%22%20y%3D%22150%22%20width%3D%22460%22%20height%3D%22290%22%20rx%3D%2222%22%20fill%3D%22hsl(210%2C40%25%2C35%25)%22%2F%3E%3Crect%20x%3D%22195%22%20y%3D%22175%22%20width%3D%22410%22%20height%3D%22240%22%20rx%3D%2210%22%20fill%3D%22hsl(210%2C50%25%2C78%25)%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%22460%22%20width%3D%22620%22%20height%3D%2226%22%20rx%3D%2213%22%20fill%3D%22hsl(210%2C40%25%2C35%25)%22%2F%3E%3Ctext%20x%3D%22400%22%20y%3D%22310%22%20font-family%3D%22Arial%22%20font-size%3D%2234%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(210%2C45%25%2C22%25)%22%3ESample%20photo%201%3C%2Ftext%3E%3Ctext%20x%3D%22400%22%20y%3D%22355%22%20font-family%3D%22Arial%22%20font-size%3D%2222%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(210%2C45%25%2C28%25)%22%3EFront%20view%3C%2Ftext%3E%3C%2Fsvg%3E",
   "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22800%22%20height%3D%22600%22%20viewBox%3D%220%200%20800%20600%22%3E%3Crect%20width%3D%22800%22%20height%3D%22600%22%20fill%3D%22hsl(150%2C45%25%2C88%25)%22%2F%3E%3Crect%20x%3D%22170%22%20y%3D%22150%22%20width%3D%22460%22%20height%3D%22290%22%20rx%3D%2222%22%20fill%3D%22hsl(150%2C40%25%2C35%25)%22%2F%3E%3Crect%20x%3D%22195%22%20y%3D%22175%22%20width%3D%22410%22%20height%3D%22240%22%20rx%3D%2210%22%20fill%3D%22hsl(150%2C50%25%2C78%25)%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%22460%22%20width%3D%22620%22%20height%3D%2226%22%20rx%3D%2213%22%20fill%3D%22hsl(150%2C40%25%2C35%25)%22%2F%3E%3Ctext%20x%3D%22400%22%20y%3D%22310%22%20font-family%3D%22Arial%22%20font-size%3D%2234%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(150%2C45%25%2C22%25)%22%3ESample%20photo%202%3C%2Ftext%3E%3Ctext%20x%3D%22400%22%20y%3D%22355%22%20font-family%3D%22Arial%22%20font-size%3D%2222%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(150%2C45%25%2C28%25)%22%3EPorts%20and%20sides%3C%2Ftext%3E%3C%2Fsvg%3E",
   "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22800%22%20height%3D%22600%22%20viewBox%3D%220%200%20800%20600%22%3E%3Crect%20width%3D%22800%22%20height%3D%22600%22%20fill%3D%22hsl(30%2C45%25%2C88%25)%22%2F%3E%3Crect%20x%3D%22170%22%20y%3D%22150%22%20width%3D%22460%22%20height%3D%22290%22%20rx%3D%2222%22%20fill%3D%22hsl(30%2C40%25%2C35%25)%22%2F%3E%3Crect%20x%3D%22195%22%20y%3D%22175%22%20width%3D%22410%22%20height%3D%22240%22%20rx%3D%2210%22%20fill%3D%22hsl(30%2C50%25%2C78%25)%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%22460%22%20width%3D%22620%22%20height%3D%2226%22%20rx%3D%2213%22%20fill%3D%22hsl(30%2C40%25%2C35%25)%22%2F%3E%3Ctext%20x%3D%22400%22%20y%3D%22310%22%20font-family%3D%22Arial%22%20font-size%3D%2234%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(30%2C45%25%2C22%25)%22%3ESample%20photo%203%3C%2Ftext%3E%3Ctext%20x%3D%22400%22%20y%3D%22355%22%20font-family%3D%22Arial%22%20font-size%3D%2222%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(30%2C45%25%2C28%25)%22%3EIn%20the%20box%3C%2Ftext%3E%3C%2Fsvg%3E"
  ],
  "listed": true
 },
 {
  "id": "S-1002",
  "mfg": "SAMPLE-1002",
  "name": "Dell Inspiron 14 Laptop, Core i5, 16 GB, 512 GB SSD",
  "brand": "Dell",
  "category": "Laptops",
  "description": "Lightweight 14 inch laptop with a long-lasting battery.",
  "price": 649.99,
  "qty": 2,
  "images": [
   "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22800%22%20height%3D%22600%22%20viewBox%3D%220%200%20800%20600%22%3E%3Crect%20width%3D%22800%22%20height%3D%22600%22%20fill%3D%22hsl(250%2C45%25%2C88%25)%22%2F%3E%3Crect%20x%3D%22170%22%20y%3D%22150%22%20width%3D%22460%22%20height%3D%22290%22%20rx%3D%2222%22%20fill%3D%22hsl(250%2C40%25%2C35%25)%22%2F%3E%3Crect%20x%3D%22195%22%20y%3D%22175%22%20width%3D%22410%22%20height%3D%22240%22%20rx%3D%2210%22%20fill%3D%22hsl(250%2C50%25%2C78%25)%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%22460%22%20width%3D%22620%22%20height%3D%2226%22%20rx%3D%2213%22%20fill%3D%22hsl(250%2C40%25%2C35%25)%22%2F%3E%3Ctext%20x%3D%22400%22%20y%3D%22310%22%20font-family%3D%22Arial%22%20font-size%3D%2234%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(250%2C45%25%2C22%25)%22%3ESample%20photo%201%3C%2Ftext%3E%3Ctext%20x%3D%22400%22%20y%3D%22355%22%20font-family%3D%22Arial%22%20font-size%3D%2222%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(250%2C45%25%2C28%25)%22%3EFront%20view%3C%2Ftext%3E%3C%2Fsvg%3E",
   "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22800%22%20height%3D%22600%22%20viewBox%3D%220%200%20800%20600%22%3E%3Crect%20width%3D%22800%22%20height%3D%22600%22%20fill%3D%22hsl(190%2C45%25%2C88%25)%22%2F%3E%3Crect%20x%3D%22170%22%20y%3D%22150%22%20width%3D%22460%22%20height%3D%22290%22%20rx%3D%2222%22%20fill%3D%22hsl(190%2C40%25%2C35%25)%22%2F%3E%3Crect%20x%3D%22195%22%20y%3D%22175%22%20width%3D%22410%22%20height%3D%22240%22%20rx%3D%2210%22%20fill%3D%22hsl(190%2C50%25%2C78%25)%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%22460%22%20width%3D%22620%22%20height%3D%2226%22%20rx%3D%2213%22%20fill%3D%22hsl(190%2C40%25%2C35%25)%22%2F%3E%3Ctext%20x%3D%22400%22%20y%3D%22310%22%20font-family%3D%22Arial%22%20font-size%3D%2234%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(190%2C45%25%2C22%25)%22%3ESample%20photo%202%3C%2Ftext%3E%3Ctext%20x%3D%22400%22%20y%3D%22355%22%20font-family%3D%22Arial%22%20font-size%3D%2222%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(190%2C45%25%2C28%25)%22%3EPorts%20and%20sides%3C%2Ftext%3E%3C%2Fsvg%3E",
   "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22800%22%20height%3D%22600%22%20viewBox%3D%220%200%20800%20600%22%3E%3Crect%20width%3D%22800%22%20height%3D%22600%22%20fill%3D%22hsl(70%2C45%25%2C88%25)%22%2F%3E%3Crect%20x%3D%22170%22%20y%3D%22150%22%20width%3D%22460%22%20height%3D%22290%22%20rx%3D%2222%22%20fill%3D%22hsl(70%2C40%25%2C35%25)%22%2F%3E%3Crect%20x%3D%22195%22%20y%3D%22175%22%20width%3D%22410%22%20height%3D%22240%22%20rx%3D%2210%22%20fill%3D%22hsl(70%2C50%25%2C78%25)%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%22460%22%20width%3D%22620%22%20height%3D%2226%22%20rx%3D%2213%22%20fill%3D%22hsl(70%2C40%25%2C35%25)%22%2F%3E%3Ctext%20x%3D%22400%22%20y%3D%22310%22%20font-family%3D%22Arial%22%20font-size%3D%2234%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(70%2C45%25%2C22%25)%22%3ESample%20photo%203%3C%2Ftext%3E%3Ctext%20x%3D%22400%22%20y%3D%22355%22%20font-family%3D%22Arial%22%20font-size%3D%2222%22%20text-anchor%3D%22middle%22%20fill%3D%22hsl(70%2C45%25%2C28%25)%22%3EIn%20the%20box%3C%2Ftext%3E%3C%2Fsvg%3E"
  ],
  "listed": true
 },
 {
  "id": "S-1003",
  "mfg": "SAMPLE-1003",
  "name": "HP 14\" Chromebook, 8 GB, 128 GB",
  "brand": "HP",
  "category": "Laptops",
  "description": "Simple, fast and secure for browsing, streaming and schoolwork.",
  "price": 299.99,
  "qty": 6,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1004",
  "mfg": "SAMPLE-1004",
  "name": "Dell Small Desktop, Core i5, 16 GB, 512 GB SSD",
  "brand": "Dell",
  "category": "Desktops",
  "description": "Compact tower that fits on a desk or under it.",
  "price": 699.99,
  "qty": 3,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1005",
  "mfg": "SAMPLE-1005",
  "name": "HP All-in-One 24\" Desktop, Core i5, 16 GB",
  "brand": "HP",
  "category": "Desktops",
  "description": "Screen and computer in one, with a clean setup and fewer cables.",
  "price": 849.99,
  "qty": 1,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1006",
  "mfg": "SAMPLE-1006",
  "name": "Brother Wireless Monochrome Laser Printer",
  "brand": "Brother",
  "category": "Printers & Ink",
  "description": "Fast black and white printing for the home office.",
  "price": 159.99,
  "qty": 5,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1007",
  "mfg": "SAMPLE-1007",
  "name": "Brother Color Inkjet All-in-One Printer",
  "brand": "Brother",
  "category": "Printers & Ink",
  "description": "Print, scan and copy in color from your computer or phone.",
  "price": 129.99,
  "qty": 3,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1008",
  "mfg": "SAMPLE-1008",
  "name": "Brother High-Yield Black Toner Cartridge",
  "brand": "Brother",
  "category": "Printers & Ink",
  "description": "Replacement toner for compatible Brother laser printers.",
  "price": 74.99,
  "qty": 8,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1009",
  "mfg": "SAMPLE-1009",
  "name": "Dell 24\" Monitor, 1080p",
  "brand": "Dell",
  "category": "Monitors",
  "description": "Crisp full HD display with thin bezels.",
  "price": 149.99,
  "qty": 4,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1010",
  "mfg": "SAMPLE-1010",
  "name": "HP 27\" Monitor, 1080p",
  "brand": "HP",
  "category": "Monitors",
  "description": "Larger screen for spreadsheets, photos and video.",
  "price": 199.99,
  "qty": 0,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1011",
  "mfg": "SAMPLE-1011",
  "name": "Wi-Fi 6 Router, Dual Band",
  "brand": "",
  "category": "Networking",
  "description": "Stronger, steadier Wi-Fi for a busy household.",
  "price": 119.99,
  "qty": 5,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1012",
  "mfg": "SAMPLE-1012",
  "name": "Business Wireless Access Point",
  "brand": "",
  "category": "Networking",
  "description": "Ceiling or wall mount coverage for a small office.",
  "price": 149.99,
  "qty": 5,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1013",
  "mfg": "SAMPLE-1013",
  "name": "8-Port Gigabit Switch",
  "brand": "",
  "category": "Networking",
  "description": "Add wired connections for desktops, printers and cameras.",
  "price": 49.99,
  "qty": 7,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1014",
  "mfg": "SAMPLE-1014",
  "name": "Wireless Keyboard and Mouse Combo",
  "brand": "",
  "category": "Accessories",
  "description": "Quiet keys and a comfortable mouse that share one USB receiver.",
  "price": 34.99,
  "qty": 9,
  "images": [],
  "listed": true
 },
 {
  "id": "S-1015",
  "mfg": "SAMPLE-1015",
  "name": "USB-C Hub, 7-in-1",
  "brand": "",
  "category": "Accessories",
  "description": "HDMI, USB and card reader ports from one USB-C connection.",
  "price": 39.99,
  "qty": 3,
  "images": [],
  "listed": true
 }
];
